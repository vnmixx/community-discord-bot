import {
  ApplicationCommandOptionType,
  ApplicationCommandType,
  ComponentType,
  type APIChatInputApplicationCommandInteractionData,
  type APIModalSubmissionComponent,
} from "discord-api-types/v10";
import type {
  AnyBotCommand,
  BotCommand,
  BotComponentHandler,
  BotMessageCommand,
  BotModalHandler,
} from "../../core/discord/types.js";
import { PermissionError, ValidationError } from "../../core/errors/app-error.js";
import {
  approveConfessionFromAdminPanel,
  approveConfessionFromReviewCard,
  getAdminConfessionDetailCard,
  getConfessionAdminConfigCard,
  getConfessionAdminHomePanel,
  getEditNextNumberModal,
  getRejectModalForConfession,
  listAdminConfessionsCard,
  publishOrUpdatePinnedPanel,
  refreshReviewCardView,
  saveConfessionAdminConfig,
  saveConfessionNextNumber,
  submitRejectConfession,
} from "./confessions.admin.service.js";
import {
  getMemberConfessionDetailCard,
  getReplyModalForConfessionNumber,
  getReplyModalForThread,
  getSubmitConfessionModal,
  listMemberConfessionsCard,
  submitConfession,
  submitConfessionReply,
} from "./confessions.member.service.js";
import {
  CFS_ADMIN_PREFIX,
  CFS_LIST_PREFIX,
  CFS_NEXT_NUMBER_MODAL_ID,
  CFS_PANEL_PREFIX,
  CFS_POST_PREFIX,
  CFS_REJECT_MODAL_PREFIX,
  CFS_REPLY_MODAL_PREFIX,
  CFS_REVIEW_PREFIX,
  CFS_SUBMIT_MODAL_PREFIX,
  type ConfessionStatusFilter,
  type GuildMemberContext,
} from "./confessions.shared.js";

function requireGuildMember(
  interaction: { guild_id?: string; member?: GuildMemberContext },
  errorMessage: string,
): { guildId: string; member: GuildMemberContext } {
  const guildId = interaction.guild_id;
  const member = interaction.member;
  if (!guildId || !member) {
    throw new PermissionError(errorMessage);
  }
  return { guildId, member };
}

function parseFilter(raw: string | undefined): ConfessionStatusFilter {
  return raw === "pending" || raw === "approved" || raw === "rejected" ? raw : "all";
}

function parsePositiveInt(raw: string | undefined, fallback = 1): number {
  const parsed = Number.parseInt(raw ?? "", 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function parseOptionalId(raw: string | undefined): string | undefined {
  return raw && raw !== "none" ? raw : undefined;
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

function getSubcommand(data: APIChatInputApplicationCommandInteractionData): {
  name: string;
  options: Array<{ name: string; type: number; value?: string | number | boolean }>;
} | null {
  const first = data.options?.[0];
  if (!first || first.type !== ApplicationCommandOptionType.Subcommand) {
    return null;
  }
  return {
    name: first.name,
    options: (first.options ?? []) as Array<{
      name: string;
      type: number;
      value?: string | number | boolean;
    }>,
  };
}

const cfsCommand: BotCommand = {
  definition: {
    name: "cfs",
    type: ApplicationCommandType.ChatInput,
    description: "Theo dõi và bình luận ẩn danh Confession",
    default_member_permissions: null,
    options: [
      {
        name: "list",
        type: ApplicationCommandOptionType.Subcommand,
        description: "Xem lịch sử các confession bạn đã gửi",
      },
      {
        name: "comment",
        type: ApplicationCommandOptionType.Subcommand,
        description: "Bình luận ẩn danh trong bài Confession hiện tại",
      },
    ],
  },
  async openModal(interaction) {
    const sub = getSubcommand(interaction.data);
    if (!sub || sub.name !== "comment") {
      return null;
    }

    const { guildId } = requireGuildMember(
      interaction,
      "Lệnh `/cfs comment` chỉ sử dụng được bên trong máy chủ.",
    );

    return getReplyModalForThread({
      guildId,
      threadId: interaction.channel_id,
    });
  },
  async execute(interaction) {
    const { guildId, member } = requireGuildMember(
      interaction,
      "Lệnh `/cfs` chỉ sử dụng được bên trong máy chủ.",
    );

    const sub = getSubcommand(interaction.data);
    if (sub?.name === "list") {
      return listMemberConfessionsCard({
        guildId,
        authorId: member.user.id,
        filter: "all",
        page: 1,
      });
    }

    throw new ValidationError("Vui lòng chọn lệnh con `/cfs list` hoặc `/cfs comment`.");
  },
};

const cfsContextReplyCommand: BotMessageCommand = {
  definition: {
    name: "Trả lời ẩn danh",
    type: ApplicationCommandType.Message,
    default_member_permissions: null,
  },
  async openModal(interaction) {
    const { guildId } = requireGuildMember(
      interaction,
      "Tính năng **Trả lời ẩn danh** chỉ sử dụng được bên trong máy chủ.",
    );

    return getReplyModalForThread({
      guildId,
      threadId: interaction.channel_id,
      targetMessageId: interaction.data.target_id,
    });
  },
  async execute() {
    throw new ValidationError("Thao tác này yêu cầu mở hộp thoại trả lời.");
  },
};

const cfsAdminCommand: BotCommand = {
  definition: {
    name: "cfs-admin",
    type: ApplicationCommandType.ChatInput,
    description: "Mở bảng quản trị Confession (Quản trị viên)",
    default_member_permissions: "0",
    options: [],
  },
  async execute(interaction) {
    const { guildId, member } = requireGuildMember(
      interaction,
      "Lệnh `/cfs-admin` chỉ sử dụng được bên trong máy chủ.",
    );

    return getConfessionAdminHomePanel({
      guildId,
      invokerPermissions: member.permissions,
    });
  },
};

const cfsPanelHandler: BotComponentHandler = {
  prefix: CFS_PANEL_PREFIX,
  modalErrorReply: "ephemeral_message",
  async openModal(interaction) {
    const { guildId } = requireGuildMember(
      interaction,
      "Thao tác này chỉ dùng được bên trong máy chủ.",
    );
    const payload = interaction.data.custom_id.slice(CFS_PANEL_PREFIX.length);
    const [action, rawMode] = payload.split(":");

    if (action !== "open" || (rawMode !== "anonymous" && rawMode !== "public")) {
      throw new ValidationError("Nút gửi confession không hợp lệ.");
    }

    return getSubmitConfessionModal({
      guildId,
      mode: rawMode,
    });
  },
  async execute() {
    throw new ValidationError("Thao tác không được hỗ trợ.");
  },
};

const cfsPostHandler: BotComponentHandler = {
  prefix: CFS_POST_PREFIX,
  modalErrorReply: "ephemeral_message",
  async openModal(interaction) {
    const { guildId } = requireGuildMember(
      interaction,
      "Thao tác này chỉ dùng được bên trong máy chủ.",
    );
    const payload = interaction.data.custom_id.slice(CFS_POST_PREFIX.length);
    const [action, rawNumber] = payload.split(":");

    if (action !== "reply") {
      throw new ValidationError("Nút trả lời confession không hợp lệ.");
    }

    return getReplyModalForConfessionNumber({
      guildId,
      confessionNumber: parsePositiveInt(rawNumber, 0),
    });
  },
  async execute() {
    throw new ValidationError("Thao tác không được hỗ trợ.");
  },
};

const cfsListHandler: BotComponentHandler = {
  prefix: CFS_LIST_PREFIX,
  async execute(interaction) {
    const { guildId, member } = requireGuildMember(
      interaction,
      "Thao tác này chỉ dùng được bên trong máy chủ.",
    );
    const payload = interaction.data.custom_id.slice(CFS_LIST_PREFIX.length);
    const [rawFilter, rawPage, action] = payload.split(":");
    const filter = parseFilter(rawFilter);
    const page = parsePositiveInt(rawPage, 1);

    if (action === "select") {
      if (interaction.data.component_type !== ComponentType.StringSelect) {
        throw new ValidationError("Thao tác chọn confession không hợp lệ.");
      }
      const confessionId = parsePositiveInt(interaction.data.values[0], 0);
      if (confessionId <= 0) {
        throw new ValidationError("Vui lòng chọn một confession hợp lệ.");
      }

      return getMemberConfessionDetailCard({
        guildId,
        authorId: member.user.id,
        confessionId,
        returnFilter: filter,
        returnPage: page,
      });
    }

    return listMemberConfessionsCard({
      guildId,
      authorId: member.user.id,
      filter,
      page,
    });
  },
};

const cfsAdminHandler: BotComponentHandler = {
  prefix: CFS_ADMIN_PREFIX,
  async openModal(interaction) {
    const { guildId, member } = requireGuildMember(
      interaction,
      "Thao tác này chỉ dùng được bên trong máy chủ.",
    );
    const payload = interaction.data.custom_id.slice(CFS_ADMIN_PREFIX.length);
    const [action, arg1, arg2, arg3] = payload.split(":");

    if (action === "cfg_num_open") {
      return getEditNextNumberModal({
        guildId,
        invokerPermissions: member.permissions,
      });
    }

    if (action === "detail_reject") {
      const confessionId = parsePositiveInt(arg1, 0);
      if (confessionId <= 0) {
        throw new ValidationError("Thiếu mã confession cần từ chối.");
      }
      return getRejectModalForConfession({
        guildId,
        invokerPermissions: member.permissions,
        confessionId,
        source: "adm",
        returnFilter: parseFilter(arg2),
        returnPage: parsePositiveInt(arg3, 1),
      });
    }

    return null;
  },
  async execute(interaction) {
    const { guildId, member } = requireGuildMember(
      interaction,
      "Thao tác này chỉ dùng được bên trong máy chủ.",
    );
    const payload = interaction.data.custom_id.slice(CFS_ADMIN_PREFIX.length);
    const [action, arg1, arg2, arg3] = payload.split(":");

    if (action === "home") {
      return getConfessionAdminHomePanel({
        guildId,
        invokerPermissions: member.permissions,
      });
    }

    if (action === "cfg_open") {
      return getConfessionAdminConfigCard({
        guildId,
        invokerPermissions: member.permissions,
      });
    }

    if (action === "cfg_forum") {
      if (interaction.data.component_type !== ComponentType.ChannelSelect) {
        throw new ValidationError("Thao tác chọn kênh Forum không hợp lệ.");
      }
      return getConfessionAdminConfigCard({
        guildId,
        invokerPermissions: member.permissions,
        draftForumId: interaction.data.values[0],
        draftReviewId: parseOptionalId(arg1),
      });
    }

    if (action === "cfg_review") {
      if (interaction.data.component_type !== ComponentType.ChannelSelect) {
        throw new ValidationError("Thao tác chọn kênh duyệt không hợp lệ.");
      }
      return getConfessionAdminConfigCard({
        guildId,
        invokerPermissions: member.permissions,
        draftForumId: parseOptionalId(arg1),
        draftReviewId: interaction.data.values[0],
      });
    }

    if (action === "cfg_save") {
      const forumChannelId = parseOptionalId(arg1);
      const reviewChannelId = parseOptionalId(arg2);
      if (!forumChannelId || !reviewChannelId) {
        throw new ValidationError("Vui lòng chọn đầy đủ kênh Forum và kênh duyệt trước khi lưu.");
      }
      return saveConfessionAdminConfig({
        guildId,
        invokerPermissions: member.permissions,
        forumChannelId,
        reviewChannelId,
      });
    }

    if (action === "pin_panel") {
      return publishOrUpdatePinnedPanel({
        guildId,
        invokerPermissions: member.permissions,
      });
    }

    if (action === "list") {
      return listAdminConfessionsCard({
        guildId,
        invokerPermissions: member.permissions,
        filter: "all",
        page: 1,
      });
    }

    if (action === "list_page") {
      return listAdminConfessionsCard({
        guildId,
        invokerPermissions: member.permissions,
        filter: parseFilter(arg1),
        page: parsePositiveInt(arg2, 1),
      });
    }

    if (action === "list_select") {
      if (interaction.data.component_type !== ComponentType.StringSelect) {
        throw new ValidationError("Thao tác chọn confession không hợp lệ.");
      }
      const confessionId = parsePositiveInt(interaction.data.values[0], 0);
      if (confessionId <= 0) {
        throw new ValidationError("Vui lòng chọn một confession hợp lệ.");
      }
      return getAdminConfessionDetailCard({
        guildId,
        invokerPermissions: member.permissions,
        confessionId,
        returnFilter: parseFilter(arg1),
        returnPage: parsePositiveInt(arg2, 1),
      });
    }

    if (action === "detail_approve") {
      const confessionId = parsePositiveInt(arg1, 0);
      if (confessionId <= 0) {
        throw new ValidationError("Thiếu mã confession cần duyệt.");
      }
      return approveConfessionFromAdminPanel({
        guildId,
        invokerPermissions: member.permissions,
        adminUserId: member.user.id,
        confessionId,
        returnFilter: parseFilter(arg2),
        returnPage: parsePositiveInt(arg3, 1),
      });
    }

    throw new ValidationError("Thao tác quản trị confession không được hỗ trợ.");
  },
};

const cfsReviewHandler: BotComponentHandler = {
  prefix: CFS_REVIEW_PREFIX,
  async openModal(interaction) {
    const { guildId, member } = requireGuildMember(
      interaction,
      "Thao tác này chỉ dùng được bên trong máy chủ.",
    );
    const payload = interaction.data.custom_id.slice(CFS_REVIEW_PREFIX.length);
    const [action, rawId] = payload.split(":");

    if (action !== "reject_open") {
      return null;
    }

    const confessionId = parsePositiveInt(rawId, 0);
    if (confessionId <= 0) {
      throw new ValidationError("Thiếu mã confession cần từ chối.");
    }

    return getRejectModalForConfession({
      guildId,
      invokerPermissions: member.permissions,
      confessionId,
      source: "rev",
    });
  },
  async execute(interaction) {
    const { guildId, member } = requireGuildMember(
      interaction,
      "Thao tác này chỉ dùng được bên trong máy chủ.",
    );
    const payload = interaction.data.custom_id.slice(CFS_REVIEW_PREFIX.length);
    const [action, rawId] = payload.split(":");
    const confessionId = parsePositiveInt(rawId, 0);

    if (confessionId <= 0) {
      throw new ValidationError("Thiếu mã confession.");
    }

    if (action === "approve") {
      return approveConfessionFromReviewCard({
        guildId,
        invokerPermissions: member.permissions,
        adminUserId: member.user.id,
        confessionId,
      });
    }

    if (action === "refresh") {
      return refreshReviewCardView({
        guildId,
        invokerPermissions: member.permissions,
        confessionId,
        reviewMessage: interaction.message,
      });
    }

    throw new ValidationError("Thao tác duyệt confession không hợp lệ.");
  },
};

const cfsSubmitModalHandler: BotModalHandler = {
  prefix: CFS_SUBMIT_MODAL_PREFIX,
  deferType: "channel_ephemeral",
  async execute(interaction) {
    const { guildId, member } = requireGuildMember(
      interaction,
      "Thao tác này chỉ dùng được bên trong máy chủ.",
    );
    const rawMode = interaction.data.custom_id.slice(CFS_SUBMIT_MODAL_PREFIX.length);
    if (rawMode !== "anonymous" && rawMode !== "public") {
      throw new ValidationError("Chế độ gửi confession không hợp lệ.");
    }

    const components = interaction.data.components;
    const rawContent = extractModalTextValue(components, "content") ?? "";
    const attachmentId = extractModalFileAttachmentId(components, "image");
    const attachment = attachmentId
      ? interaction.data.resolved?.attachments?.[attachmentId]
      : undefined;

    return submitConfession({
      guildId,
      authorId: member.user.id,
      mode: rawMode,
      rawContent,
      attachment,
    });
  },
};

const cfsReplyModalHandler: BotModalHandler = {
  prefix: CFS_REPLY_MODAL_PREFIX,
  deferType: "channel_ephemeral",
  async execute(interaction) {
    const { guildId, member } = requireGuildMember(
      interaction,
      "Thao tác này chỉ dùng được bên trong máy chủ.",
    );
    const payload = interaction.data.custom_id.slice(CFS_REPLY_MODAL_PREFIX.length);
    const [rawNumber, rawTargetId] = payload.split(":");
    const confessionNumber = parsePositiveInt(rawNumber, 0);
    if (confessionNumber <= 0) {
      throw new ValidationError("Số confession không hợp lệ.");
    }

    const components = interaction.data.components;
    const rawContent = extractModalTextValue(components, "content") ?? "";
    const attachmentId = extractModalFileAttachmentId(components, "image");
    const attachment = attachmentId
      ? interaction.data.resolved?.attachments?.[attachmentId]
      : undefined;

    return submitConfessionReply({
      guildId,
      authorId: member.user.id,
      confessionNumber,
      targetMessageId: parseOptionalId(rawTargetId),
      rawContent,
      attachment,
    });
  },
};

const cfsRejectModalHandler: BotModalHandler = {
  prefix: CFS_REJECT_MODAL_PREFIX,
  deferType: "message_update",
  async execute(interaction) {
    const { guildId, member } = requireGuildMember(
      interaction,
      "Thao tác này chỉ dùng được bên trong máy chủ.",
    );
    const payload = interaction.data.custom_id.slice(CFS_REJECT_MODAL_PREFIX.length);
    const [rawSource, rawId, rawFilter, rawPage] = payload.split(":");
    const source = rawSource === "adm" ? "adm" : "rev";
    const confessionId = parsePositiveInt(rawId, 0);

    if (confessionId <= 0) {
      throw new ValidationError("Thiếu mã confession cần từ chối.");
    }

    const rawReason = extractModalTextValue(interaction.data.components, "reason");

    return submitRejectConfession({
      guildId,
      invokerPermissions: member.permissions,
      adminUserId: member.user.id,
      confessionId,
      rawReason,
      source,
      returnFilter: parseFilter(rawFilter),
      returnPage: parsePositiveInt(rawPage, 1),
      reviewMessage: interaction.message,
    });
  },
};

const cfsNextNumberModalHandler: BotModalHandler = {
  prefix: CFS_NEXT_NUMBER_MODAL_ID,
  deferType: "message_update",
  async execute(interaction) {
    const { guildId, member } = requireGuildMember(
      interaction,
      "Thao tác này chỉ dùng được bên trong máy chủ.",
    );
    const rawNextNumber = extractModalTextValue(interaction.data.components, "next_number") ?? "";

    return saveConfessionNextNumber({
      guildId,
      invokerPermissions: member.permissions,
      rawNextNumber,
    });
  },
};

export const confessionCommands: AnyBotCommand[] = [
  cfsCommand,
  cfsContextReplyCommand,
  cfsAdminCommand,
];
export const confessionComponents: BotComponentHandler[] = [
  cfsPanelHandler,
  cfsPostHandler,
  cfsListHandler,
  cfsAdminHandler,
  cfsReviewHandler,
];
export const confessionModals: BotModalHandler[] = [
  cfsSubmitModalHandler,
  cfsReplyModalHandler,
  cfsRejectModalHandler,
  cfsNextNumberModalHandler,
];
