import {
  ApplicationCommandOptionType,
  ApplicationCommandType,
  type APIApplicationCommandInteractionDataOption,
} from "discord-api-types/v10";
import type { BotCommand, BotComponentHandler } from "../../core/discord/types.ts";
import { NotFoundError, PermissionError, ValidationError } from "../../core/errors/app-error.ts";
import type { RoleListFilter } from "./booster-roles.repo.ts";
import {
  clearMemberRole,
  customizeMemberRole,
  getMemberRoleInfo,
  grantPermanentRole,
  LIST_COMPONENT_PREFIX,
  listCustomRolesCard,
  revokePermanentRole,
  runManualRoleSync,
  type ClearTarget,
} from "./booster-roles.service.ts";

function getStringOption(
  options: APIApplicationCommandInteractionDataOption[] | undefined,
  name: string,
): string | undefined {
  const opt = options?.find(
    (item) => item.name === name && item.type === ApplicationCommandOptionType.String,
  );
  return opt && opt.type === ApplicationCommandOptionType.String ? opt.value : undefined;
}

function getIdOption(
  options: APIApplicationCommandInteractionDataOption[] | undefined,
  name: string,
  expectedType:
    | ApplicationCommandOptionType.Attachment
    | ApplicationCommandOptionType.User
    | ApplicationCommandOptionType.Role,
): string | undefined {
  const opt = options?.find((item) => item.name === name && item.type === expectedType);
  if (!opt) return undefined;
  if (
    opt.type === ApplicationCommandOptionType.Attachment ||
    opt.type === ApplicationCommandOptionType.User ||
    opt.type === ApplicationCommandOptionType.Role
  ) {
    return opt.value;
  }
  return undefined;
}

function parseFilter(raw: string | undefined): RoleListFilter {
  if (raw === "booster" || raw === "permanent") {
    return raw;
  }
  return "all";
}

function parseClearTarget(raw: string | undefined): ClearTarget {
  if (raw === "secondary_color" || raw === "colors" || raw === "icon" || raw === "all") {
    return raw;
  }
  throw new ValidationError("Vui lòng chọn mục cần xóa hợp lệ.");
}

const roleCommand: BotCommand = {
  definition: {
    name: "role",
    type: ApplicationCommandType.ChatInput,
    description: "Quản lý vai trò riêng của bạn (Booster / Vĩnh viễn)",
    default_member_permissions: null,
    options: [
      {
        name: "edit",
        type: ApplicationCommandOptionType.Subcommand,
        description: "Tạo mới hoặc chỉnh sửa tên, màu sắc, biểu tượng vai trò",
        options: [
          {
            name: "name",
            type: ApplicationCommandOptionType.String,
            description: "Tên vai trò (tối đa 100 ký tự)",
            required: false,
            max_length: 100,
          },
          {
            name: "color1",
            type: ApplicationCommandOptionType.String,
            description: "Mã màu chính Hex (vd: #ff5500)",
            required: false,
          },
          {
            name: "color2",
            type: ApplicationCommandOptionType.String,
            description: "Mã màu thứ 2 cho hiệu ứng 2 màu (Hex, vd: #00ff00)",
            required: false,
          },
          {
            name: "icon",
            type: ApplicationCommandOptionType.Attachment,
            description: "Ảnh biểu tượng cho vai trò (PNG/JPG/WebP <= 256KB)",
            required: false,
          },
        ],
      },
      {
        name: "clear",
        type: ApplicationCommandOptionType.Subcommand,
        description: "Xóa màu hoặc ảnh biểu tượng khỏi vai trò riêng",
        options: [
          {
            name: "target",
            type: ApplicationCommandOptionType.String,
            description: "Chọn phần muốn xóa về mặc định",
            required: true,
            choices: [
              { name: "Xóa màu phụ (chỉ giữ 1 màu)", value: "secondary_color" },
              { name: "Xóa toàn bộ màu (về mặc định)", value: "colors" },
              { name: "Xóa ảnh biểu tượng", value: "icon" },
              { name: "Xóa cả màu và biểu tượng", value: "all" },
            ],
          },
        ],
      },
      {
        name: "info",
        type: ApplicationCommandOptionType.Subcommand,
        description: "Xem thông tin vai trò riêng và quyền hiện tại của bạn",
      },
    ],
  },
  async execute(interaction) {
    const guildId = interaction.guild_id;
    const member = interaction.member;
    if (!guildId || !member) {
      throw new PermissionError("Lệnh `/role` chỉ sử dụng được bên trong máy chủ.");
    }

    const subcommand = interaction.data.options?.[0];
    if (!subcommand || subcommand.type !== ApplicationCommandOptionType.Subcommand) {
      throw new ValidationError("Cú pháp lệnh không hợp lệ.");
    }

    if (subcommand.name === "info") {
      return getMemberRoleInfo({
        guildId,
        appPermissions: interaction.app_permissions,
        member,
      });
    }

    if (subcommand.name === "clear") {
      return clearMemberRole({
        guildId,
        appPermissions: interaction.app_permissions,
        member,
        target: parseClearTarget(getStringOption(subcommand.options, "target")),
      });
    }

    if (subcommand.name === "edit") {
      const attachmentId = getIdOption(
        subcommand.options,
        "icon",
        ApplicationCommandOptionType.Attachment,
      );
      const attachment = attachmentId
        ? interaction.data.resolved?.attachments?.[attachmentId]
        : undefined;

      if (attachmentId && !attachment) {
        throw new NotFoundError("Không tìm thấy tệp ảnh đính kèm.");
      }

      return customizeMemberRole({
        guildId,
        appId: interaction.application_id,
        appPermissions: interaction.app_permissions,
        member,
        rawName: getStringOption(subcommand.options, "name"),
        rawColor1: getStringOption(subcommand.options, "color1"),
        rawColor2: getStringOption(subcommand.options, "color2"),
        attachment,
      });
    }

    throw new ValidationError("Lệnh phụ không được hỗ trợ.");
  },
};

const roleAdminCommand: BotCommand = {
  definition: {
    name: "role-admin",
    type: ApplicationCommandType.ChatInput,
    description: "Quản trị vai trò riêng vĩnh viễn, danh sách và đồng bộ (Quản trị viên)",
    default_member_permissions: "0",
    options: [
      {
        name: "grant",
        type: ApplicationCommandOptionType.Subcommand,
        description: "Cấp quyền giữ vai trò riêng vĩnh viễn cho thành viên",
        options: [
          {
            name: "user",
            type: ApplicationCommandOptionType.User,
            description: "Thành viên được cấp quyền",
            required: true,
          },
          {
            name: "role",
            type: ApplicationCommandOptionType.Role,
            description: "Vai trò có sẵn của họ (bỏ trống nếu để họ tự tạo)",
            required: false,
          },
        ],
      },
      {
        name: "revoke",
        type: ApplicationCommandOptionType.Subcommand,
        description: "Gỡ quyền giữ vai trò riêng vĩnh viễn khỏi thành viên",
        options: [
          {
            name: "user",
            type: ApplicationCommandOptionType.User,
            description: "Thành viên cần gỡ quyền",
            required: true,
          },
        ],
      },
      {
        name: "list",
        type: ApplicationCommandOptionType.Subcommand,
        description: "Xem danh sách vai trò riêng hiện tại (Booster & Vĩnh viễn)",
        options: [
          {
            name: "filter",
            type: ApplicationCommandOptionType.String,
            description: "Lọc theo loại vai trò",
            required: false,
            choices: [
              { name: "Tất cả", value: "all" },
              { name: "Booster", value: "booster" },
              { name: "Vĩnh viễn", value: "permanent" },
            ],
          },
        ],
      },
      {
        name: "sync",
        type: ApplicationCommandOptionType.Subcommand,
        description: "Chạy đồng bộ và dọn dẹp vai trò ngay lập tức",
      },
    ],
  },
  async execute(interaction) {
    const guildId = interaction.guild_id;
    const member = interaction.member;
    if (!guildId || !member) {
      throw new PermissionError("Lệnh `/role-admin` chỉ sử dụng được bên trong máy chủ.");
    }

    const subcommand = interaction.data.options?.[0];
    if (!subcommand || subcommand.type !== ApplicationCommandOptionType.Subcommand) {
      throw new ValidationError("Cú pháp lệnh không hợp lệ.");
    }

    if (subcommand.name === "list") {
      return listCustomRolesCard({
        guildId,
        invokerPermissions: member.permissions,
        filter: parseFilter(getStringOption(subcommand.options, "filter")),
        page: 1,
      });
    }

    if (subcommand.name === "sync") {
      return runManualRoleSync(member.permissions);
    }

    const targetUserId = getIdOption(subcommand.options, "user", ApplicationCommandOptionType.User);
    if (!targetUserId) {
      throw new ValidationError("Vui lòng chọn thành viên.");
    }

    if (subcommand.name === "grant") {
      return grantPermanentRole({
        guildId,
        appPermissions: interaction.app_permissions,
        invokerPermissions: member.permissions,
        targetUserId,
        targetRoleId: getIdOption(subcommand.options, "role", ApplicationCommandOptionType.Role),
      });
    }

    if (subcommand.name === "revoke") {
      return revokePermanentRole({
        guildId,
        invokerPermissions: member.permissions,
        targetUserId,
      });
    }

    throw new ValidationError("Lệnh phụ không được hỗ trợ.");
  },
};

const listPaginationHandler: BotComponentHandler = {
  prefix: LIST_COMPONENT_PREFIX,
  async execute(interaction) {
    const guildId = interaction.guild_id;
    const member = interaction.member;
    if (!guildId || !member) {
      throw new PermissionError("Thao tác này chỉ dùng được bên trong máy chủ.");
    }

    const payload = interaction.data.custom_id.slice(LIST_COMPONENT_PREFIX.length);
    const [rawFilter, rawPage] = payload.split(":");
    const page = Number.parseInt(rawPage ?? "1", 10);

    return listCustomRolesCard({
      guildId,
      invokerPermissions: member.permissions,
      filter: parseFilter(rawFilter),
      page: Number.isFinite(page) && page > 0 ? page : 1,
    });
  },
};

export const boosterRoleCommands: BotCommand[] = [roleCommand, roleAdminCommand];
export const boosterRoleComponents: BotComponentHandler[] = [listPaginationHandler];
