import {
  ButtonStyle,
  ComponentType,
  SeparatorSpacingSize,
  TextInputStyle,
  type APIComponentInContainer,
  type APIModalInteractionResponseCallbackData,
  type APISelectMenuOption,
} from "discord-api-types/v10";
import {
  COLOR_INFO,
  containerCard,
  errorCard,
  successCard,
  type InteractionReplyPayload,
} from "../../core/discord/responses.js";
import type { ConfessionMode, ConfessionRecord } from "./confessions.schema.js";
import {
  buildChannelUrl,
  CFS_LIST_PREFIX,
  CFS_PAGE_SIZE,
  CFS_PANEL_PREFIX,
  CFS_REPLY_MODAL_PREFIX,
  CFS_SUBMIT_MODAL_PREFIX,
  formatConfessionCode,
  formatConfessionMode,
  formatConfessionStatus,
  formatDiscordTimestamp,
  MAX_CONFESSION_CONTENT_LENGTH,
  MAX_CONFESSION_FILE_MB,
  MAX_REPLY_CONTENT_LENGTH,
  MIN_CONFESSION_CONTENT_LENGTH,
  MIN_REPLY_CONTENT_LENGTH,
  STATUS_FILTER_LABELS,
  truncatePreview,
  type ConfessionStatusFilter,
} from "./confessions.shared.js";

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

const DETAIL_CONTENT_PREVIEW_LIMIT = 3300;

function safeCardContent(content: string): string {
  if (content.length <= DETAIL_CONTENT_PREVIEW_LIMIT) {
    return content;
  }
  return `${content.slice(0, DETAIL_CONTENT_PREVIEW_LIMIT).trimEnd()}...\n-# *(Nội dung quá dài nên chỉ hiển thị phần đầu trong thẻ xem trước)*`;
}

/**
 * Builds the public pinned + locked panel posted inside the |confession Forum channel.
 */
export function buildPinnedPanelPayload(): InteractionReplyPayload {
  return containerCard(COLOR_INFO, [
    {
      type: ComponentType.TextDisplay,
      content: [
        "### Hướng dẫn gửi Confession",
        "Chia sẻ những tâm tư, tình cảm, câu chuyện hoặc lời nhắn về NMIXX hoặc về cuộc sống xung quanh bạn.",
        "Có 2 loại confession:",
        "- **Ẩn danh:** Danh tính của bạn sẽ được ẩn hoàn toàn kể cả với quản trị viên.",
        "- **Công khai:** Tên của bạn sẽ xuất hiện ở cuối bài đăng.",
      ].join("\n"),
    },
    DIVIDER_LINE,
    {
      type: ComponentType.ActionRow,
      components: [
        {
          type: ComponentType.Button,
          style: ButtonStyle.Primary,
          label: "Gửi ẩn danh",
          custom_id: `${CFS_PANEL_PREFIX}open:anonymous`,
        },
        {
          type: ComponentType.Button,
          style: ButtonStyle.Secondary,
          label: "Gửi công khai",
          custom_id: `${CFS_PANEL_PREFIX}open:public`,
        },
      ],
    },
  ]);
}

/**
 * Builds the single-step Modal for submitting an anonymous or public confession.
 */
export function buildConfessionSubmitModal(
  mode: ConfessionMode,
): APIModalInteractionResponseCallbackData {
  return {
    custom_id: `${CFS_SUBMIT_MODAL_PREFIX}${mode}`,
    title: mode === "anonymous" ? "Gửi Confession Ẩn Danh" : "Gửi Confession Công Khai",
    components: [
      {
        type: ComponentType.Label,
        label: "Nội dung Confession",
        description: `Từ ${MIN_CONFESSION_CONTENT_LENGTH} đến ${MAX_CONFESSION_CONTENT_LENGTH} ký tự`,
        component: {
          type: ComponentType.TextInput,
          custom_id: "content",
          style: TextInputStyle.Paragraph,
          placeholder: "Nhập tâm sự của bạn...",
          min_length: MIN_CONFESSION_CONTENT_LENGTH,
          max_length: MAX_CONFESSION_CONTENT_LENGTH,
          required: true,
        },
      },
      {
        type: ComponentType.Label,
        label: "Ảnh hoặc Video đính kèm (tùy chọn)",
        description: `Tối đa 1 ảnh hoặc video (<= ${MAX_CONFESSION_FILE_MB}MB)`,
        component: {
          type: ComponentType.FileUpload,
          custom_id: "image",
          min_values: 0,
          max_values: 1,
          required: false,
          file_types: ["image", "video"],
        },
      },
    ],
  };
}

/**
 * Builds the Modal for submitting an anonymous comment or message-targeted reply in a confession thread.
 */
export function buildConfessionReplyModal(
  confessionNumber: number,
  targetMessageId?: string,
): APIModalInteractionResponseCallbackData {
  const safeTarget = targetMessageId ?? "none";
  const isTargetedReply = Boolean(targetMessageId);

  return {
    custom_id: `${CFS_REPLY_MODAL_PREFIX}${confessionNumber}:${safeTarget}`,
    title: isTargetedReply
      ? `Trả lời ẩn danh • Confession #${confessionNumber}`
      : `Bình luận ẩn danh • Confession #${confessionNumber}`,
    components: [
      {
        type: ComponentType.Label,
        label: isTargetedReply ? "Nội dung trả lời ẩn danh" : "Nội dung bình luận ẩn danh",
        description: `Từ ${MIN_REPLY_CONTENT_LENGTH} đến ${MAX_REPLY_CONTENT_LENGTH} ký tự`,
        component: {
          type: ComponentType.TextInput,
          custom_id: "content",
          style: TextInputStyle.Paragraph,
          placeholder: "Nhập nội dung...",
          min_length: MIN_REPLY_CONTENT_LENGTH,
          max_length: MAX_REPLY_CONTENT_LENGTH,
          required: true,
        },
      },
      {
        type: ComponentType.Label,
        label: "Ảnh hoặc Video đính kèm (tùy chọn)",
        description: `Tối đa 1 ảnh hoặc video (<= ${MAX_CONFESSION_FILE_MB}MB)`,
        component: {
          type: ComponentType.FileUpload,
          custom_id: "image",
          min_values: 0,
          max_values: 1,
          required: false,
          file_types: ["image", "video"],
        },
      },
    ],
  };
}

/**
 * Builds the ephemeral confirmation card shown after a member submits a confession.
 */
export function buildConfessionSubmittedCard(input: {
  record: ConfessionRecord;
}): InteractionReplyPayload {
  return successCard(
    "Đã gửi Confession vào hàng chờ",
    [
      `• **Mã theo dõi:** \`${formatConfessionCode(input.record)}\``,
      `• **Chế độ:** ${formatConfessionMode(input.record.mode)}`,
      `• **Ảnh / Video đính kèm:** ${input.record.hasImage ? "Có" : "Không"}`,
    ].join("\n"),
    undefined,
    "Dùng lệnh /cfs list bất cứ lúc nào để theo dõi trạng thái duyệt.",
  );
}

function buildMemberListFilterRow(filter: ConfessionStatusFilter): APIComponentInContainer {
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
      custom_id: `${CFS_LIST_PREFIX}${btn.value}:1:filter`,
    })),
  };
}

function buildMemberListNavRow(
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
        custom_id: `${CFS_LIST_PREFIX}${filter}:${Math.max(1, page - 1)}:prev`,
        disabled: page <= 1,
      },
      {
        type: ComponentType.Button,
        style: ButtonStyle.Secondary,
        label: `Trang ${page}/${totalPages}`,
        custom_id: `${CFS_LIST_PREFIX}noop`,
        disabled: true,
      },
      {
        type: ComponentType.Button,
        style: ButtonStyle.Secondary,
        label: "Sau",
        custom_id: `${CFS_LIST_PREFIX}${filter}:${Math.min(totalPages, page + 1)}:next`,
        disabled: page >= totalPages,
      },
    ],
  };
}

/**
 * Renders the paginated /cfs list card for a member's own confession submissions.
 */
export function buildMemberConfessionsListCard(input: {
  filter: ConfessionStatusFilter;
  page: number;
  totalPages: number;
  total: number;
  items: ConfessionRecord[];
}): InteractionReplyPayload {
  const title =
    input.filter === "all"
      ? "Confession của bạn"
      : `Confession của bạn — ${STATUS_FILTER_LABELS[input.filter]}`;

  const header: APIComponentInContainer = {
    type: ComponentType.TextDisplay,
    content: `### ${title}\n-# Trang ${input.page}/${input.totalPages} • Tổng: ${input.total} bài`,
  };

  const filterRow = buildMemberListFilterRow(input.filter);
  const navRow = buildMemberListNavRow(input.filter, input.page, input.totalPages);

  if (input.items.length === 0) {
    return containerCard(COLOR_INFO, [
      header,
      filterRow,
      DIVIDER_LINE,
      {
        type: ComponentType.TextDisplay,
        content: "_Bạn chưa có confession nào khớp với bộ lọc hiện tại._",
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
    const extraLine =
      record.status === "rejected" && record.rejectReason
        ? `Lý do: ${truncatePreview(record.rejectReason, 60)}`
        : `"${preview}"`;

    itemBlocks.push({
      type: ComponentType.TextDisplay,
      content: `**${order}.** \`${code}\` — ${statusText}\n-# ${modeText} · ${extraLine}`,
    });

    return {
      label: `${order}. ${code} (${statusText})`.slice(0, 100),
      value: String(record.id),
      description: preview.slice(0, 100),
    };
  });

  const selectRow: APIComponentInContainer = {
    type: ComponentType.ActionRow,
    components: [
      {
        type: ComponentType.StringSelect,
        custom_id: `${CFS_LIST_PREFIX}${input.filter}:${input.page}:select`,
        placeholder: "Chọn bài để xem chi tiết...",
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
 * Renders the detail view of a member's own confession submission.
 */
export function buildMemberConfessionDetailCard(input: {
  guildId: string;
  record: ConfessionRecord;
  returnFilter: ConfessionStatusFilter;
  returnPage: number;
}): InteractionReplyPayload {
  const { record } = input;
  const code = formatConfessionCode(record);

  const infoLines = [
    `• **Trạng thái:** ${formatConfessionStatus(record.status)}`,
    `• **Chế độ:** ${formatConfessionMode(record.mode)}`,
    `• **Ảnh / Video đính kèm:** ${record.hasImage ? "Có" : "Không"}`,
  ];

  if (record.status === "rejected") {
    infoLines.push(`• **Lý do từ chối:** ${record.rejectReason ?? "_Không ghi lý do cụ thể_"}`);
  }

  const children: APIComponentInContainer[] = [
    {
      type: ComponentType.Section,
      components: [
        {
          type: ComponentType.TextDisplay,
          content: `### Chi tiết Confession \`${code}\`\n-# Gửi lúc: ${formatDiscordTimestamp(record.createdAt, "f")}`,
        },
      ],
      accessory: {
        type: ComponentType.Button,
        style: ButtonStyle.Secondary,
        label: "Quay lại danh sách",
        custom_id: `${CFS_LIST_PREFIX}${input.returnFilter}:${input.returnPage}:page`,
      },
    },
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

  if (record.status === "approved" && record.forumThreadId) {
    children.push(DIVIDER_LINE, {
      type: ComponentType.ActionRow,
      components: [
        {
          type: ComponentType.Button,
          style: ButtonStyle.Link,
          label: `Xem Confession ${code}`,
          url: buildChannelUrl(input.guildId, record.forumThreadId),
        },
      ],
    });
  }

  return containerCard(COLOR_INFO, children);
}

/**
 * Builds the private DM notification card sent to the confession author on approval or rejection.
 * Never reveals moderator identity to the author.
 */
export function buildAuthorDecisionDmCard(input: {
  guildId: string;
  record: ConfessionRecord;
}): InteractionReplyPayload {
  const { record } = input;
  const preview = truncatePreview(record.content, 120);

  if (record.status === "approved" && record.forumThreadId) {
    const code = formatConfessionCode(record);
    return successCard(
      `Confession ${code} của bạn đã được duyệt`,
      [
        `• **Mã theo dõi:** \`#Q-${record.id}\``,
        `• **Chế độ:** ${formatConfessionMode(record.mode)}`,
        `• **Nội dung:** "${preview}"`,
      ].join("\n"),
      [
        {
          type: ComponentType.ActionRow,
          components: [
            {
              type: ComponentType.Button,
              style: ButtonStyle.Link,
              label: `Xem Confession ${code}`,
              url: buildChannelUrl(input.guildId, record.forumThreadId),
            },
          ],
        },
      ],
    );
  }

  return errorCard(
    `Confession #Q-${record.id} của bạn đã bị từ chối`,
    [
      `• **Chế độ:** ${formatConfessionMode(record.mode)}`,
      `• **Lý do:** ${record.rejectReason ?? "_Không ghi lý do cụ thể_"}`,
      `• **Nội dung:** "${preview}"`,
    ].join("\n"),
  );
}
