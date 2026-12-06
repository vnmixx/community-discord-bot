import {
  ApplicationCommandType,
  ComponentType,
  type APIChatInputApplicationCommandInteraction,
  type APIMessageComponentInteraction,
  type APIModalSubmissionComponent,
  type APIModalSubmitInteraction,
} from "discord-api-types/v10";
import type { BotCommand, BotComponentHandler, BotModalHandler } from "../../core/discord/types.js";
import { PermissionError, ValidationError } from "../../core/errors/app-error.js";
import {
  getMemberAdminDetailCard,
  grantPermanentRole,
  listCustomRolesCard,
  revokePermanentRole,
  runManualRoleSync,
  switchMemberRoleType,
} from "./booster-roles.admin.service.js";
import {
  buildGrantPanelCard,
  buildRevokePanelCard,
  getRoleAdminPanel,
} from "./booster-roles.admin-ui.js";
import {
  clearMemberRole,
  customizeMemberRole,
  getMemberEditModalData,
  getMemberRolePanel,
} from "./booster-roles.member.service.js";
import { buildMemberClearCard } from "./booster-roles.member-ui.js";
import type { RoleListFilter } from "./booster-roles.repo.js";
import {
  ADMIN_PANEL_PREFIX,
  LIST_COMPONENT_PREFIX,
  ROLE_EDIT_MODAL_ID,
  ROLE_PANEL_PREFIX,
  type ClearTarget,
  type GuildMemberContext,
} from "./booster-roles.shared.js";

function requireGuildMember(
  interaction:
    | APIChatInputApplicationCommandInteraction
    | APIMessageComponentInteraction
    | APIModalSubmitInteraction,
  errorMessage: string,
): { guildId: string; member: GuildMemberContext } {
  const guildId = interaction.guild_id;
  const member = interaction.member;
  if (!guildId || !member) {
    throw new PermissionError(errorMessage);
  }
  return { guildId, member };
}

function parseFilter(raw: string | undefined): RoleListFilter {
  return raw === "booster" || raw === "permanent" ? raw : "all";
}

function parsePositivePage(raw: string | undefined): number {
  const parsed = Number.parseInt(raw ?? "1", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

function parseOptionalId(raw: string | undefined): string | undefined {
  return raw && raw !== "none" ? raw : undefined;
}

function parseClearTarget(raw: string | undefined): ClearTarget {
  if (raw === "secondary_color" || raw === "colors" || raw === "icon" || raw === "all") {
    return raw;
  }
  throw new ValidationError("Vui lòng chọn mục cần xóa hợp lệ.");
}

function extractModalTextValue(
  components: APIModalSubmissionComponent[],
  customId: string,
): string | undefined {
  for (const item of components) {
    if (item.type === ComponentType.Label && item.component.type === ComponentType.TextInput) {
      if (item.component.custom_id === customId) {
        const trimmed = item.component.value.trim();
        return trimmed.length > 0 ? trimmed : undefined;
      }
    }
    if (item.type === ComponentType.ActionRow) {
      const child = item.components.find((c) => c.custom_id === customId);
      if (child) {
        const trimmed = child.value.trim();
        return trimmed.length > 0 ? trimmed : undefined;
      }
    }
  }
  return undefined;
}

function extractModalFileAttachmentId(
  components: APIModalSubmissionComponent[],
  customId: string,
): string | undefined {
  for (const item of components) {
    if (item.type === ComponentType.Label && item.component.type === ComponentType.FileUpload) {
      if (item.component.custom_id === customId) {
        return item.component.values[0];
      }
    }
  }
  return undefined;
}

const roleCommand: BotCommand = {
  definition: {
    name: "role",
    type: ApplicationCommandType.ChatInput,
    description: "Quản lý vai trò riêng của bạn",
    default_member_permissions: null,
    options: [],
  },
  async execute(interaction) {
    const { guildId, member } = requireGuildMember(
      interaction,
      "Lệnh `/role` chỉ sử dụng được bên trong máy chủ.",
    );

    return getMemberRolePanel({
      guildId,
      appPermissions: interaction.app_permissions,
      member,
    });
  },
};

const rolePanelHandler: BotComponentHandler = {
  prefix: ROLE_PANEL_PREFIX,
  async openModal(interaction) {
    if (interaction.data.custom_id !== `${ROLE_PANEL_PREFIX}edit_open`) {
      return null;
    }

    const { guildId, member } = requireGuildMember(
      interaction,
      "Thao tác này chỉ dùng được bên trong máy chủ.",
    );

    return getMemberEditModalData({
      guildId,
      appPermissions: interaction.app_permissions,
      member,
    });
  },
  async execute(interaction) {
    const { guildId, member } = requireGuildMember(
      interaction,
      "Thao tác này chỉ dùng được bên trong máy chủ.",
    );

    const payload = interaction.data.custom_id.slice(ROLE_PANEL_PREFIX.length);
    const [action, arg1] = payload.split(":");

    if (action === "home") {
      return getMemberRolePanel({
        guildId,
        appPermissions: interaction.app_permissions,
        member,
      });
    }

    if (action === "clear_open") {
      return buildMemberClearCard();
    }

    if (action === "clear") {
      return clearMemberRole({
        guildId,
        appPermissions: interaction.app_permissions,
        member,
        target: parseClearTarget(arg1),
      });
    }

    throw new ValidationError("Thao tác không được hỗ trợ.");
  },
};

const roleEditModalHandler: BotModalHandler = {
  prefix: ROLE_EDIT_MODAL_ID,
  async execute(interaction) {
    const { guildId, member } = requireGuildMember(
      interaction,
      "Thao tác này chỉ dùng được bên trong máy chủ.",
    );

    const components = interaction.data.components;
    const rawName = extractModalTextValue(components, "name");
    const rawColor1 = extractModalTextValue(components, "color1");
    const rawColor2 = extractModalTextValue(components, "color2");
    const attachmentId = extractModalFileAttachmentId(components, "icon");
    const attachment = attachmentId
      ? interaction.data.resolved?.attachments?.[attachmentId]
      : undefined;

    return customizeMemberRole({
      guildId,
      appId: interaction.application_id,
      appPermissions: interaction.app_permissions,
      member,
      rawName,
      rawColor1,
      rawColor2,
      attachment,
    });
  },
};

const roleAdminCommand: BotCommand = {
  definition: {
    name: "role-admin",
    type: ApplicationCommandType.ChatInput,
    description: "Mở bảng quản trị vai trò riêng (Quản trị viên)",
    default_member_permissions: "0",
    options: [],
  },
  async execute(interaction) {
    const { member } = requireGuildMember(
      interaction,
      "Lệnh `/role-admin` chỉ sử dụng được bên trong máy chủ.",
    );
    return getRoleAdminPanel(member.permissions);
  },
};

const listPaginationHandler: BotComponentHandler = {
  prefix: LIST_COMPONENT_PREFIX,
  async execute(interaction) {
    const { guildId, member } = requireGuildMember(
      interaction,
      "Thao tác này chỉ dùng được bên trong máy chủ.",
    );

    const payload = interaction.data.custom_id.slice(LIST_COMPONENT_PREFIX.length);
    const [rawFilter, rawPage, action] = payload.split(":");
    const safePage = parsePositivePage(rawPage);
    const filter = parseFilter(rawFilter);

    if (action === "select") {
      if (interaction.data.component_type !== ComponentType.StringSelect) {
        throw new ValidationError("Thao tác chọn thành viên không hợp lệ.");
      }
      const targetUserId = interaction.data.values[0];
      if (!targetUserId) {
        throw new ValidationError("Vui lòng chọn một thành viên.");
      }
      return getMemberAdminDetailCard({
        guildId,
        invokerPermissions: member.permissions,
        targetUserId,
        returnFilter: filter,
        returnPage: safePage,
      });
    }

    return listCustomRolesCard({
      guildId,
      invokerPermissions: member.permissions,
      filter,
      page: safePage,
    });
  },
};

const adminPanelHandler: BotComponentHandler = {
  prefix: ADMIN_PANEL_PREFIX,
  async execute(interaction) {
    const { guildId, member } = requireGuildMember(
      interaction,
      "Thao tác này chỉ dùng được bên trong máy chủ.",
    );

    const payload = interaction.data.custom_id.slice(ADMIN_PANEL_PREFIX.length);
    const [action, arg1, arg2, arg3, arg4] = payload.split(":");

    if (action === "home") {
      return getRoleAdminPanel(member.permissions);
    }

    if (action === "list") {
      return listCustomRolesCard({
        guildId,
        invokerPermissions: member.permissions,
        filter: "all",
        page: 1,
      });
    }

    if (action === "sync") {
      return runManualRoleSync(member.permissions);
    }

    if (action === "grant_open") {
      return buildGrantPanelCard(member.permissions);
    }

    if (action === "grant_user") {
      if (interaction.data.component_type !== ComponentType.UserSelect) {
        throw new ValidationError("Thao tác chọn thành viên không hợp lệ.");
      }
      return buildGrantPanelCard(
        member.permissions,
        interaction.data.values[0],
        parseOptionalId(arg1),
      );
    }

    if (action === "grant_role") {
      if (interaction.data.component_type !== ComponentType.RoleSelect) {
        throw new ValidationError("Thao tác chọn vai trò không hợp lệ.");
      }
      return buildGrantPanelCard(
        member.permissions,
        parseOptionalId(arg1),
        interaction.data.values[0],
      );
    }

    if (action === "grant_clear_role") {
      return buildGrantPanelCard(member.permissions, parseOptionalId(arg1), undefined);
    }

    if (action === "grant_confirm") {
      const targetUserId = parseOptionalId(arg1);
      if (!targetUserId) {
        throw new ValidationError("Vui lòng chọn thành viên trước khi xác nhận.");
      }
      return grantPermanentRole({
        guildId,
        appPermissions: interaction.app_permissions,
        invokerPermissions: member.permissions,
        targetUserId,
        targetRoleId: parseOptionalId(arg2),
      });
    }

    if (action === "revoke_open") {
      return buildRevokePanelCard(member.permissions);
    }

    if (action === "revoke_user") {
      if (interaction.data.component_type !== ComponentType.UserSelect) {
        throw new ValidationError("Thao tác chọn thành viên không hợp lệ.");
      }
      return buildRevokePanelCard(member.permissions, interaction.data.values[0]);
    }

    if (action === "revoke_confirm") {
      const targetUserId = parseOptionalId(arg1);
      if (!targetUserId) {
        throw new ValidationError("Vui lòng chọn thành viên trước khi xác nhận.");
      }
      return revokePermanentRole({
        guildId,
        invokerPermissions: member.permissions,
        targetUserId,
      });
    }

    if (action === "detail") {
      const targetUserId = parseOptionalId(arg1);
      if (!targetUserId) {
        throw new ValidationError("Thiếu thông tin thành viên.");
      }
      return getMemberAdminDetailCard({
        guildId,
        invokerPermissions: member.permissions,
        targetUserId,
        returnFilter: parseFilter(arg2),
        returnPage: parsePositivePage(arg3),
      });
    }

    if (action === "set_type") {
      const targetUserId = parseOptionalId(arg1);
      if (!targetUserId || (arg2 !== "permanent" && arg2 !== "booster")) {
        throw new ValidationError("Thao tác đổi loại vai trò không hợp lệ.");
      }
      return switchMemberRoleType({
        guildId,
        appPermissions: interaction.app_permissions,
        invokerPermissions: member.permissions,
        targetUserId,
        nextType: arg2,
        returnFilter: parseFilter(arg3),
        returnPage: parsePositivePage(arg4),
      });
    }

    throw new ValidationError("Thao tác quản trị không được hỗ trợ.");
  },
};

export const boosterRoleCommands: BotCommand[] = [roleCommand, roleAdminCommand];
export const boosterRoleComponents: BotComponentHandler[] = [
  rolePanelHandler,
  listPaginationHandler,
  adminPanelHandler,
];
export const boosterRoleModals: BotModalHandler[] = [roleEditModalHandler];
