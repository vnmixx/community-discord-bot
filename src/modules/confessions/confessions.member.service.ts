import { createMessage, type UploadFilePayload } from "../../core/discord/rest.js";
import { NotFoundError, ValidationError } from "../../core/errors/app-error.js";
import { fetchDiscordAttachment, type AttachmentLike } from "../../core/utils/validators.js";
import { buildReviewMessagePayload } from "./confessions.admin-ui.js";
import {
  buildConfessionReplyModal,
  buildConfessionSubmitModal,
  buildConfessionSubmittedCard,
  buildMemberConfessionDetailCard,
  buildMemberConfessionsListCard,
} from "./confessions.member-ui.js";
import {
  createConfessionReply,
  createPendingConfession,
  getApprovedConfessionByNumber,
  getApprovedConfessionByThreadId,
  getConfessionById,
  getConfessionConfig,
  listMemberConfessionsPage,
  setConfessionReviewMessageId,
  type ConfessionConfigRecord,
  type ConfessionMode,
} from "./confessions.repo.js";
import {
  CFS_PAGE_SIZE,
  isVisualMediaAttachment,
  MAX_CONFESSION_CONTENT_LENGTH,
  MAX_CONFESSION_FILE_BYTES,
  MAX_CONFESSION_FILE_MB,
  MAX_REPLY_CONTENT_LENGTH,
  MIN_CONFESSION_CONTENT_LENGTH,
  MIN_REPLY_CONTENT_LENGTH,
  type ConfessionStatusFilter,
} from "./confessions.shared.js";
import type { InteractionReplyPayload } from "../../core/discord/responses.js";

async function requireConfiguredGuild(guildId: string): Promise<ConfessionConfigRecord> {
  const config = await getConfessionConfig(guildId);
  if (!config) {
    throw new NotFoundError(
      "Hệ thống Confession chưa được thiết lập. Vui lòng nhờ Quản trị viên chạy `/cfs-admin` để cấu hình.",
    );
  }
  return config;
}

async function downloadOptionalConfessionAttachment(
  attachment: AttachmentLike | undefined,
): Promise<UploadFilePayload | undefined> {
  if (!attachment) {
    return undefined;
  }

  if (!isVisualMediaAttachment(attachment.content_type, attachment.filename)) {
    throw new ValidationError(
      `Chỉ hỗ trợ đính kèm **Ảnh** hoặc **Video** (tối đa ${MAX_CONFESSION_FILE_MB} MB).`,
    );
  }

  const downloaded = await fetchDiscordAttachment(attachment, {
    maxBytes: MAX_CONFESSION_FILE_BYTES,
    tooLargeMessage: `Ảnh hoặc video vượt quá giới hạn tối đa ${MAX_CONFESSION_FILE_MB} MB.`,
  });

  return {
    filename: downloaded.filename,
    data: downloaded.data,
    contentType: downloaded.contentType,
  };
}

/**
 * Prepares the confession submission Modal.
 */
export async function getSubmitConfessionModal(input: { guildId: string; mode: ConfessionMode }) {
  await requireConfiguredGuild(input.guildId);
  return buildConfessionSubmitModal(input.mode);
}

/**
 * Validates and queues a member's confession submission, forwarding it to the private review channel.
 */
export async function submitConfession(input: {
  guildId: string;
  authorId: string;
  mode: ConfessionMode;
  rawContent: string;
  attachment?: AttachmentLike;
}): Promise<InteractionReplyPayload> {
  const config = await requireConfiguredGuild(input.guildId);
  const trimmedContent = input.rawContent.trim();

  if (
    trimmedContent.length < MIN_CONFESSION_CONTENT_LENGTH ||
    trimmedContent.length > MAX_CONFESSION_CONTENT_LENGTH
  ) {
    throw new ValidationError(
      `Nội dung Confession phải dài từ ${MIN_CONFESSION_CONTENT_LENGTH} đến ${MAX_CONFESSION_CONTENT_LENGTH} ký tự.`,
    );
  }

  const attachmentFile = await downloadOptionalConfessionAttachment(input.attachment);

  const record = await createPendingConfession({
    guildId: input.guildId,
    authorId: input.authorId,
    mode: input.mode,
    content: trimmedContent,
    hasImage: Boolean(attachmentFile),
  });

  const reviewPayload = buildReviewMessagePayload({
    guildId: input.guildId,
    record,
    mediaUrl: attachmentFile ? `attachment://${attachmentFile.filename}` : undefined,
  });

  const reviewMessage = await createMessage(
    config.reviewChannelId,
    {
      flags: reviewPayload.flags,
      components: reviewPayload.components,
      allowed_mentions: { parse: [] },
    },
    attachmentFile ? [attachmentFile] : undefined,
  );

  await setConfessionReviewMessageId(input.guildId, record.id, reviewMessage.id);

  return buildConfessionSubmittedCard({
    record,
  });
}

/**
 * Validates an approved confession in DB and opens the anonymous reply Modal.
 */
export async function getReplyModalForConfessionNumber(input: {
  guildId: string;
  confessionNumber: number;
}) {
  await requireConfiguredGuild(input.guildId);

  if (!Number.isInteger(input.confessionNumber) || input.confessionNumber <= 0) {
    throw new ValidationError("Số Confession phải là một số nguyên dương.");
  }

  const record = await getApprovedConfessionByNumber(input.guildId, input.confessionNumber);
  if (!record || !record.forumThreadId) {
    throw new NotFoundError(
      `Không tìm thấy Confession \`#${input.confessionNumber}\` đã đăng trong hệ thống.`,
    );
  }

  return buildConfessionReplyModal(input.confessionNumber);
}

/**
 * Validates an approved confession thread from /cfs comment or Message Context Menu and opens the Modal.
 */
export async function getReplyModalForThread(input: {
  guildId: string;
  threadId: string;
  targetMessageId?: string;
}) {
  await requireConfiguredGuild(input.guildId);

  const record = await getApprovedConfessionByThreadId(input.guildId, input.threadId);
  if (!record || record.confessionNumber === null) {
    throw new ValidationError(
      input.targetMessageId
        ? "Tính năng **Trả lời ẩn danh** chỉ dùng được trên tin nhắn bên trong bài Confession đã đăng."
        : "Lệnh `/cfs comment` chỉ dùng được trực tiếp bên trong bài viết Confession đã đăng.",
    );
  }

  return buildConfessionReplyModal(record.confessionNumber, input.targetMessageId);
}

/**
 * Posts an anonymous comment or targeted reply into an approved confession thread and logs it in DB.
 */
export async function submitConfessionReply(input: {
  guildId: string;
  authorId: string;
  confessionNumber: number;
  targetMessageId?: string;
  rawContent: string;
  attachment?: AttachmentLike;
}): Promise<null> {
  await requireConfiguredGuild(input.guildId);
  const trimmedContent = input.rawContent.trim();

  if (
    trimmedContent.length < MIN_REPLY_CONTENT_LENGTH ||
    trimmedContent.length > MAX_REPLY_CONTENT_LENGTH
  ) {
    throw new ValidationError(
      `Nội dung bình luận phải dài từ ${MIN_REPLY_CONTENT_LENGTH} đến ${MAX_REPLY_CONTENT_LENGTH} ký tự.`,
    );
  }

  const record = await getApprovedConfessionByNumber(input.guildId, input.confessionNumber);
  if (!record || !record.forumThreadId) {
    throw new NotFoundError(
      `Không tìm thấy Confession \`#${input.confessionNumber}\` đã đăng trong hệ thống.`,
    );
  }

  const attachmentFile = await downloadOptionalConfessionAttachment(input.attachment);

  const postedMessage = await createMessage(
    record.forumThreadId,
    {
      content: trimmedContent,
      ...(input.targetMessageId
        ? {
            message_reference: {
              message_id: input.targetMessageId,
              channel_id: record.forumThreadId,
              fail_if_not_exists: false,
            },
          }
        : {}),
      allowed_mentions: { parse: [], replied_user: false },
    },
    attachmentFile ? [attachmentFile] : undefined,
  );

  await createConfessionReply({
    confessionId: record.id,
    authorId: input.authorId,
    content: trimmedContent,
    messageId: postedMessage.id,
    replyToMessageId: input.targetMessageId ?? null,
    hasImage: Boolean(attachmentFile),
  });

  return null;
}

/**
 * Lists a member's own confession submissions with pagination and status filtering.
 */
export async function listMemberConfessionsCard(input: {
  guildId: string;
  authorId: string;
  filter: ConfessionStatusFilter;
  page: number;
}): Promise<InteractionReplyPayload> {
  await requireConfiguredGuild(input.guildId);

  const firstQuery = await listMemberConfessionsPage({
    guildId: input.guildId,
    authorId: input.authorId,
    filter: input.filter,
    page: Math.max(1, input.page),
    pageSize: CFS_PAGE_SIZE,
  });

  const totalPages = Math.max(1, Math.ceil(firstQuery.total / CFS_PAGE_SIZE));
  const clampedPage = Math.min(Math.max(1, input.page), totalPages);
  const pageData =
    clampedPage === Math.max(1, input.page)
      ? firstQuery
      : await listMemberConfessionsPage({
          guildId: input.guildId,
          authorId: input.authorId,
          filter: input.filter,
          page: clampedPage,
          pageSize: CFS_PAGE_SIZE,
        });

  return buildMemberConfessionsListCard({
    filter: input.filter,
    page: clampedPage,
    totalPages,
    total: pageData.total,
    items: pageData.items,
  });
}

/**
 * Renders the detail view of one of the invoking member's own confessions.
 */
export async function getMemberConfessionDetailCard(input: {
  guildId: string;
  authorId: string;
  confessionId: number;
  returnFilter: ConfessionStatusFilter;
  returnPage: number;
}): Promise<InteractionReplyPayload> {
  await requireConfiguredGuild(input.guildId);
  const record = await getConfessionById(input.guildId, input.confessionId);

  if (!record || record.authorId !== input.authorId) {
    throw new NotFoundError("Không tìm thấy confession này trong lịch sử của bạn.");
  }

  return buildMemberConfessionDetailCard({
    guildId: input.guildId,
    record,
    returnFilter: input.returnFilter,
    returnPage: input.returnPage,
  });
}
