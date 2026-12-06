import {
  ButtonStyle,
  ChannelType,
  ComponentType,
  SelectMenuDefaultValueType,
  SeparatorSpacingSize,
  TextInputStyle,
  type APIComponentInContainer,
  type APIModalInteractionResponseCallbackData,
  type APISelectMenuOption,
} from "discord-api-types/v10";
import {
  COLOR_INFO,
  containerCard,
  type InteractionReplyPayload,
} from "../../core/discord/responses.js";
import type { ConfessionConfigRecord, ConfessionRecord } from "./confessions.schema.js";
import {
  assertConfessionAdmin,
  buildChannelUrl,
  CFS_ADMIN_PREFIX,
  CFS_NEXT_NUMBER_MODAL_ID,
  CFS_PAGE_SIZE,
  CFS_REJECT_MODAL_PREFIX,
  CFS_REVIEW_PREFIX,
  formatConfessionCode,
  formatConfessionMode,
  formatConfessionStatus,
  formatDiscordTimestamp,
  isVisualMediaAttachment,
  STATUS_FILTER_LABELS,
  truncatePreview,
  type ConfessionStatusFilter,
  type InteractiveButtonStyle,
} from "./confessions.shared.js";

const COLOR_SUCCESS = 0x22c55e;
const COLOR_ERROR = 0xef4444;
const CARD_CONTENT_PREVIEW_LIMIT = 3100;

const DIVIDER_LINE: APIComponentInContainer = {
  type: ComponentType.Separator,
  divider: true,
  spacing: SeparatorSpacingSize.Small,
};

const SUBTLE_DIVIDER: APIComponentInContainer = {
  type: ComponentType.Separator,
  divider: false,
  spacing: SeparatorSpacingSize.Small,
};

function safeCardContent(content: string): string {
  if (content.length <= CARD_CONTENT_PREVIEW_LIMIT) {
    return content;
  }
  return `${content.slice(0, CARD_CONTENT_PREVIEW_LIMIT).trimEnd()}...\n-# *(Nội dung dài được rút gọn trong thẻ duyệt; toàn văn sẽ được đăng đầy đủ khi duyệt)*`;
}

function panelSection(
  title: string,
  description: string,
  buttonLabel: string,
  buttonStyle: InteractiveButtonStyle,
  customId: string,
  disabled = false,
): APIComponentInContainer {
  return {
    type: ComponentType.Section,
    components: [
      {
        type: ComponentType.TextDisplay,
        content: `**${title}**\n-# ${description}`,
      },
    ],
    accessory: {
      type: ComponentType.Button,
      style: buttonStyle,
      label: buttonLabel,
      custom_id: customId,
      disabled,
    },
  };
}

function panelHeaderSection(
  title: string,
  subtitle: string,
  backLabel = "Quay lại",
  backCustomId = `${CFS_ADMIN_PREFIX}home`,
): APIComponentInContainer {
  return {
    type: ComponentType.Section,
    components: [
      {
        type: ComponentType.TextDisplay,
        content: `### ${title}\n-# ${subtitle}`,
      },
    ],
    accessory: {
      type: ComponentType.Button,
      style: ButtonStyle.Secondary,
      label: backLabel,
      custom_id: backCustomId,
    },
  };
}

function formatAuthorPrivacyLine(record: ConfessionRecord): string {
  if (record.mode === "public") {
    return `📢 Công khai — <@${record.authorId}>`;
  }
  return "🕵️ Ẩn danh *(Danh tính đã ẩn)*";
}

/**
 * Builds the main /cfs-admin panel matching the /role-admin flat section layout.
 */
export function buildAdminHomePanel(input: {
  invokerPermissions: string | undefined;
  config: ConfessionConfigRecord | null;
  pendingCount: number;
}): InteractionReplyPayload {
  assertConfessionAdmin(input.invokerPermissions);

  const summaryLine = input.config
    ? `Kênh Forum: <#${input.config.forumChannelId}> · Kênh duyệt: <#${input.config.reviewChannelId}> · Số tiếp theo: #${input.config.nextNumber} · Chờ duyệt: ${input.pendingCount} bài`
    : "Chưa cấu hình hệ thống Confession. Hãy bấm Cấu hình để thiết lập kênh.";

  return containerCard(COLOR_INFO, [
    {
      type: ComponentType.TextDisplay,
      content: `### Bảng quản trị Confession\n-# ${summaryLine}`,
    },
    DIVIDER_LINE,
    panelSection(
      "Cấu hình hệ thống",
      "Chọn kênh Forum, kênh duyệt và số bắt đầu",
      "Cấu hình",
      ButtonStyle.Secondary,
      `${CFS_ADMIN_PREFIX}cfg_open`,
    ),
    SUBTLE_DIVIDER,
    panelSection(
      "Panel ghim trong Forum",
      "Đăng hoặc cập nhật bài ghim hướng dẫn kèm nút gửi Confession",
      "Tạo / Sửa Panel",
      ButtonStyle.Success,
      `${CFS_ADMIN_PREFIX}pin_panel`,
      !input.config,
    ),
    SUBTLE_DIVIDER,
    panelSection(
      "Danh sách & Duyệt Confession",
      "Lọc, xem chi tiết, duyệt hoặc từ chối các bài gửi",
      "Danh sách bài",
      ButtonStyle.Primary,
      `${CFS_ADMIN_PREFIX}list`,
      !input.config,
    ),
  ]);
}

/**
 * Builds the system configuration sub-screen using ChannelSelect menus.
 */
export function buildAdminConfigPanel(input: {
  invokerPermissions: string | undefined;
  config: ConfessionConfigRecord | null;
  draftForumId?: string;
  draftReviewId?: string;
}): InteractionReplyPayload {
  assertConfessionAdmin(input.invokerPermissions);

  const forumId = input.draftForumId ?? input.config?.forumChannelId;
  const reviewId = input.draftReviewId ?? input.config?.reviewChannelId;
  const safeForum = forumId ?? "none";
  const safeReview = reviewId ?? "none";
  const nextNumber = input.config?.nextNumber ?? 1;
  const statusLine = input.config
    ? "• **Trạng thái:** Đã lưu cấu hình"
    : "• **Trạng thái:** _Chưa lưu cấu hình_";

  return containerCard(COLOR_INFO, [
    panelHeaderSection("Cấu hình Confession", "Chọn kênh Forum, kênh duyệt và số thứ tự nối tiếp."),
    DIVIDER_LINE,
    {
      type: ComponentType.TextDisplay,
      content: [
        `• **Kênh Forum:** ${forumId ? `<#${forumId}>` : "_Chưa chọn_"}`,
        `• **Kênh duyệt kín:** ${reviewId ? `<#${reviewId}>` : "_Chưa chọn_"}`,
        `• **Số thứ tự tiếp theo:** \`#${nextNumber}\``,
        statusLine,
      ].join("\n"),
    },
    {
      type: ComponentType.ActionRow,
      components: [
        {
          type: ComponentType.ChannelSelect,
          custom_id: `${CFS_ADMIN_PREFIX}cfg_forum:${safeReview}`,
          placeholder: "Chọn kênh Forum Confession...",
          channel_types: [ChannelType.GuildForum],
          min_values: 1,
          max_values: 1,
          ...(forumId
            ? { default_values: [{ id: forumId, type: SelectMenuDefaultValueType.Channel }] }
            : {}),
        },
      ],
    },
    {
      type: ComponentType.ActionRow,
      components: [
        {
          type: ComponentType.ChannelSelect,
          custom_id: `${CFS_ADMIN_PREFIX}cfg_review:${safeForum}`,
          placeholder: "Chọn kênh duyệt kín...",
          channel_types: [ChannelType.GuildText],
          min_values: 1,
          max_values: 1,
          ...(reviewId
            ? { default_values: [{ id: reviewId, type: SelectMenuDefaultValueType.Channel }] }
            : {}),
        },
      ],
    },
    {
      type: ComponentType.ActionRow,
      components: [
        {
          type: ComponentType.Button,
          style: ButtonStyle.Success,
          label: "Lưu cấu hình",
          custom_id: `${CFS_ADMIN_PREFIX}cfg_save:${safeForum}:${safeReview}`,
          disabled: !forumId || !reviewId,
        },
        {
          type: ComponentType.Button,
          style: ButtonStyle.Primary,
          label: "Đặt số tiếp theo",
          custom_id: `${CFS_ADMIN_PREFIX}cfg_num_open`,
          disabled: !input.config,
        },
      ],
    },
  ]);
}

/**
 * Builds the Modal for updating the next confession sequence number (e.g. 34).
 */
export function buildNextNumberModal(
  currentNextNumber: number,
): APIModalInteractionResponseCallbackData {
  return {
    custom_id: CFS_NEXT_NUMBER_MODAL_ID,
    title: "Đặt số Confession tiếp theo",
    components: [
      {
        type: ComponentType.Label,
        label: "Số thứ tự tiếp theo",
        description: "Ví dụ: bài mới nhất là #33 thì nhập 34",
        component: {
          type: ComponentType.TextInput,
          custom_id: "next_number",
          style: TextInputStyle.Short,
          min_length: 1,
          max_length: 8,
          required: true,
          value: String(currentNextNumber),
        },
      },
    ],
  };
}

/**
 * Builds the Modal for entering an optional rejection reason.
 */
export function buildRejectReasonModal(input: {
  confessionId: number;
  source: "rev" | "adm";
  returnFilter?: ConfessionStatusFilter;
  returnPage?: number;
}): APIModalInteractionResponseCallbackData {
  const filter = input.returnFilter ?? "all";
  const page = input.returnPage ?? 1;

  return {
    custom_id: `${CFS_REJECT_MODAL_PREFIX}${input.source}:${input.confessionId}:${filter}:${page}`,
    title: `Từ chối Confession #Q-${input.confessionId}`,
    components: [
      {
        type: ComponentType.Label,
        label: "Lý do từ chối (tùy chọn)",
        description: "Người gửi sẽ thấy lý do này khi xem /cfs list",
        component: {
          type: ComponentType.TextInput,
          custom_id: "reason",
          style: TextInputStyle.Paragraph,
          placeholder: "Ví dụ: Nội dung vi phạm quy định cộng đồng...",
          max_length: 300,
          required: false,
        },
      },
    ],
  };
}

export interface DetailAttachmentMeta {
  url: string;
  filename: string;
  contentType?: string;
}

/**
 * Builds the review card posted in the private review channel (never exposes anonymous authorId).
 */
export function buildReviewMessagePayload(input: {
  guildId: string;
  record: ConfessionRecord;
  mediaUrl?: string;
}): InteractionReplyPayload {
  const { record } = input;
  const code = formatConfessionCode(record);

  let accentColor = COLOR_INFO;
  let heading = `### 📬 Confession chờ duyệt \`${code}\``;
  const metaLines = [
    `• **Chế độ:** ${formatAuthorPrivacyLine(record)}`,
    `• **Thời gian:** ${formatDiscordTimestamp(record.createdAt, "R")}`,
  ];

  if (record.status === "approved") {
    accentColor = COLOR_SUCCESS;
    heading = `### ✅ Đã duyệt Confession \`${code}\``;
    if (record.reviewedBy) {
      metaLines.push(`• **Người duyệt:** <@${record.reviewedBy}>`);
    }
  } else if (record.status === "rejected") {
    accentColor = COLOR_ERROR;
    heading = `### ❌ Đã từ chối \`${code}\``;
    if (record.reviewedBy) {
      metaLines.push(`• **Người xử lý:** <@${record.reviewedBy}>`);
    }
    if (record.rejectReason) {
      metaLines.push(`• **Lý do:** ${record.rejectReason}`);
    }
  }

  const children: APIComponentInContainer[] = [
    {
      type: ComponentType.TextDisplay,
      content: `${heading}\n${metaLines.join("\n")}`,
    },
    DIVIDER_LINE,
    {
      type: ComponentType.TextDisplay,
      content: safeCardContent(record.content),
    },
  ];

  if (input.mediaUrl) {
    children.push({
      type: ComponentType.MediaGallery,
      items: [
        {
          media: {
            url: input.mediaUrl,
          },
        },
      ],
    });
  }

  if (record.status !== "approved") {
    children.push(DIVIDER_LINE, {
      type: ComponentType.ActionRow,
      components: [
        {
          type: ComponentType.Button,
          style: ButtonStyle.Success,
          label: record.status === "rejected" ? "Duyệt lại & Đăng" : "Duyệt & Đăng",
          custom_id: `${CFS_REVIEW_PREFIX}approve:${record.id}`,
        },
        ...(record.status === "pending"
          ? [
              {
                type: ComponentType.Button as const,
                style: ButtonStyle.Danger as const,
                label: "Từ chối",
                custom_id: `${CFS_REVIEW_PREFIX}reject_open:${record.id}`,
              },
            ]
          : []),
      ],
    });
  } else if (record.forumThreadId) {
    children.push(DIVIDER_LINE, {
      type: ComponentType.ActionRow,
      components: [
        {
          type: ComponentType.Button,
          style: ButtonStyle.Link,
          label: `Xem bài ${code}`,
          url: buildChannelUrl(input.guildId, record.forumThreadId),
        },
      ],
    });
  }

  return containerCard(accentColor, children);
}

function buildAdminListFilterRow(filter: ConfessionStatusFilter): APIComponentInContainer {
  const buttons: { label: string; value: ConfessionStatusFilter }[] = [
    { label: STATUS_FILTER_LABELS.all, value: "all" },
    { label: STATUS_FILTER_LABELS.pending, value: "pending" },
    { label: STATUS_FILTER_LABELS.approved, value: "approved" },
    { label: STATUS_FILTER_LABELS.rejected, value: "rejected" },
  ];

  return {
    type: ComponentType.ActionRow,
    components: buttons.map((btn) => ({
      type: ComponentType.Button,
      style: filter === btn.value ? ButtonStyle.Primary : ButtonStyle.Secondary,
      label: btn.label,
      custom_id: `${CFS_ADMIN_PREFIX}list_page:${btn.value}:1`,
    })),
  };
}

function buildAdminListNavRow(
  filter: ConfessionStatusFilter,
  page: number,
  totalPages: number,
): APIComponentInContainer {
  return {
    type: ComponentType.ActionRow,
    components: [
      {
        type: ComponentType.Button,
        style: ButtonStyle.Secondary,
        label: "Trước",
        custom_id: `${CFS_ADMIN_PREFIX}list_page:${filter}:${Math.max(1, page - 1)}`,
        disabled: page <= 1,
      },
      {
        type: ComponentType.Button,
        style: ButtonStyle.Secondary,
        label: `Trang ${page}/${totalPages}`,
        custom_id: `${CFS_ADMIN_PREFIX}noop`,
        disabled: true,
      },
      {
        type: ComponentType.Button,
        style: ButtonStyle.Secondary,
        label: "Sau",
        custom_id: `${CFS_ADMIN_PREFIX}list_page:${filter}:${Math.min(totalPages, page + 1)}`,
        disabled: page >= totalPages,
      },
    ],
  };
}

/**
 * Renders the paginated confession list card inside /cfs-admin.
 */
export function buildAdminConfessionsListCard(input: {
  invokerPermissions: string | undefined;
  filter: ConfessionStatusFilter;
  page: number;
  totalPages: number;
  total: number;
  items: ConfessionRecord[];
}): InteractionReplyPayload {
  assertConfessionAdmin(input.invokerPermissions);

  const listTitle =
    input.filter === "all"
      ? "Danh sách Confession"
      : `Danh sách Confession — ${STATUS_FILTER_LABELS[input.filter]}`;

  const header = panelHeaderSection(
    listTitle,
    `Trang ${input.page}/${input.totalPages} • Tổng: ${input.total} bài`,
  );
  const filterRow = buildAdminListFilterRow(input.filter);
  const navRow = buildAdminListNavRow(input.filter, input.page, input.totalPages);

  if (input.items.length === 0) {
    return containerCard(COLOR_INFO, [
      header,
      filterRow,
      DIVIDER_LINE,
      {
        type: ComponentType.TextDisplay,
        content: "_Chưa có confession nào khớp với bộ lọc hiện tại._",
      },
      DIVIDER_LINE,
      navRow,
    ]);
  }

  const itemBlocks: APIComponentInContainer[] = [];
  const selectOptions: APISelectMenuOption[] = input.items.map((record, index) => {
    if (index > 0) {
      itemBlocks.push(SUBTLE_DIVIDER);
    }

    const order = (input.page - 1) * CFS_PAGE_SIZE + index + 1;
    const code = formatConfessionCode(record);
    const statusText = formatConfessionStatus(record.status);
    const modeText = formatConfessionMode(record.mode);
    const preview = truncatePreview(record.content, 65);

    itemBlocks.push({
      type: ComponentType.TextDisplay,
      content: `**${order}.** \`${code}\` — ${statusText}\n-# ${modeText} · "${preview}"`,
    });

    return {
      label: `${order}. ${code} [${statusText}]`.slice(0, 100),
      value: String(record.id),
      description: `${modeText} • ${preview}`.slice(0, 100),
    };
  });

  const selectRow: APIComponentInContainer = {
    type: ComponentType.ActionRow,
    components: [
      {
        type: ComponentType.StringSelect,
        custom_id: `${CFS_ADMIN_PREFIX}list_select:${input.filter}:${input.page}`,
        placeholder: "Chọn bài để xem chi tiết hoặc xử lý...",
        min_values: 1,
        max_values: 1,
        options: selectOptions,
      },
    ],
  };

  return containerCard(COLOR_INFO, [
    header,
    filterRow,
    DIVIDER_LINE,
    ...itemBlocks,
    DIVIDER_LINE,
    selectRow,
    navRow,
  ]);
}

/**
 * Renders the admin detail view for a single confession (preserves anonymity when mode === "anonymous").
 */
export function buildAdminConfessionDetailCard(input: {
  invokerPermissions: string | undefined;
  guildId: string;
  record: ConfessionRecord;
  returnFilter: ConfessionStatusFilter;
  returnPage: number;
  attachment?: DetailAttachmentMeta;
}): InteractionReplyPayload {
  assertConfessionAdmin(input.invokerPermissions);

  const { record } = input;
  const code = formatConfessionCode(record);

  const infoLines = [
    `• **Trạng thái:** ${formatConfessionStatus(record.status)}`,
    `• **Chế độ:** ${formatAuthorPrivacyLine(record)}`,
    `• **Ảnh / Video đính kèm:** ${record.hasImage ? "Có" : "Không"}`,
  ];

  const isVisual =
    input.attachment &&
    isVisualMediaAttachment(input.attachment.contentType, input.attachment.filename);

  if (input.attachment && !isVisual) {
    infoLines.push(`• **Liên kết tệp:** [${input.attachment.filename}](${input.attachment.url})`);
  }

  if (record.reviewedBy) {
    infoLines.push(`• **Người xử lý:** <@${record.reviewedBy}>`);
  }
  if (record.status === "rejected" && record.rejectReason) {
    infoLines.push(`• **Lý do từ chối:** ${record.rejectReason}`);
  }

  const children: APIComponentInContainer[] = [
    panelHeaderSection(
      `Chi tiết Confession \`${code}\``,
      `Gửi lúc: ${formatDiscordTimestamp(record.createdAt, "f")}`,
      "Quay lại danh sách",
      `${CFS_ADMIN_PREFIX}list_page:${input.returnFilter}:${input.returnPage}`,
    ),
    DIVIDER_LINE,
    {
      type: ComponentType.TextDisplay,
      content: infoLines.join("\n"),
    },
    DIVIDER_LINE,
    {
      type: ComponentType.TextDisplay,
      content: safeCardContent(record.content),
    },
  ];

  if (input.attachment && isVisual) {
    children.push({
      type: ComponentType.MediaGallery,
      items: [{ media: { url: input.attachment.url } }],
    });
  }

  children.push(DIVIDER_LINE);

  if (record.status !== "approved") {
    children.push({
      type: ComponentType.ActionRow,
      components: [
        {
          type: ComponentType.Button,
          style: ButtonStyle.Success,
          label: record.status === "rejected" ? "Duyệt lại & Đăng" : "Duyệt & Đăng",
          custom_id: `${CFS_ADMIN_PREFIX}detail_approve:${record.id}:${input.returnFilter}:${input.returnPage}`,
        },
        ...(record.status === "pending"
          ? [
              {
                type: ComponentType.Button as const,
                style: ButtonStyle.Danger as const,
                label: "Từ chối",
                custom_id: `${CFS_ADMIN_PREFIX}detail_reject:${record.id}:${input.returnFilter}:${input.returnPage}`,
              },
            ]
          : []),
      ],
    });
  } else if (record.forumThreadId) {
    children.push({
      type: ComponentType.ActionRow,
      components: [
        {
          type: ComponentType.Button,
          style: ButtonStyle.Link,
          label: `Xem bài ${code}`,
          url: buildChannelUrl(input.guildId, record.forumThreadId),
        },
      ],
    });
  }

  return containerCard(COLOR_INFO, children);
}
