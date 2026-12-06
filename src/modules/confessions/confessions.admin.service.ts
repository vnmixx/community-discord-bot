import {
  ButtonStyle,
  ChannelFlags,
  ChannelType,
  ComponentType,
  type APIMessage,
} from "discord-api-types/v10";
import { successCard, type InteractionReplyPayload } from "../../core/discord/responses.js";
import {
  createForumThread,
  createMessage,
  DiscordApiError,
  editMessage,
  getChannel,
  getChannelMessage,
  modifyChannel,
  sendDirectMessage,
  type UploadFilePayload,
} from "../../core/discord/rest.js";
import { ConflictError, NotFoundError, ValidationError } from "../../core/errors/app-error.js";
import { createLogger } from "../../core/logger/logger.js";
import {
  buildAdminConfessionDetailCard,
  buildAdminConfessionsListCard,
  buildAdminConfigPanel,
  buildAdminHomePanel,
  buildNextNumberModal,
  buildRejectReasonModal,
  buildReviewMessagePayload,
  type DetailAttachmentMeta,
} from "./confessions.admin-ui.js";
import { buildAuthorDecisionDmCard, buildPinnedPanelPayload } from "./confessions.member-ui.js";
import {
  allocateNextConfessionNumber,
  claimConfessionForApproval,
  countPendingConfessions,
  finalizeConfessionApproval,
  getConfessionById,
  getConfessionConfig,
  listAdminConfessionsPage,
  rejectConfession,
  releaseAllocatedConfessionNumber,
  revertConfessionApproval,
  updateConfessionNextNumber,
  updateConfessionPanelThreadId,
  upsertConfessionConfig,
  type ConfessionConfigRecord,
  type ConfessionRecord,
} from "./confessions.repo.js";
import {
  assertConfessionAdmin,
  buildChannelUrl,
  CFS_ADMIN_PREFIX,
  CFS_PAGE_SIZE,
  CFS_POST_PREFIX,
  formatConfessionCode,
  splitConfessionContent,
  type ConfessionStatusFilter,
} from "./confessions.shared.js";

const log = createLogger("confessions:admin");

async function notifyAuthorDecisionSafely(
  guildId: string,
  record: ConfessionRecord,
): Promise<void> {
  try {
    const dmPayload = buildAuthorDecisionDmCard({ guildId, record });
    const sent = await sendDirectMessage(record.authorId, {
      flags: dmPayload.flags,
      components: dmPayload.components,
      allowed_mentions: { parse: [] },
    });
    if (!sent) {
      log.info("Skipped confession decision DM (user has DMs disabled)", {
        guildId,
        confessionId: record.id,
      });
    }
  } catch (error) {
    log.warn("Failed to send confession decision DM", {
      guildId,
      confessionId: record.id,
      err: error,
    });
  }
}

async function requireConfiguredAdminGuild(
  guildId: string,
  invokerPermissions: string | undefined,
): Promise<ConfessionConfigRecord> {
  assertConfessionAdmin(invokerPermissions);
  const config = await getConfessionConfig(guildId);
  if (!config) {
    throw new ValidationError(
      "Hệ thống Confession chưa được cấu hình. Hãy chọn kênh Forum và kênh duyệt trước.",
    );
  }
  return config;
}

interface ExtractedMessageMedia {
  url: string;
  filename: string;
  contentType?: string;
  displayUrl: string;
}

function filenameFromMediaUrl(url: string): string {
  try {
    const segment = new URL(url).pathname.split("/").pop() ?? "confession-media";
    return segment.replace(/[^a-zA-Z0-9._-]/g, "_") || "confession-media";
  } catch {
    return "confession-media";
  }
}

function findMediaInComponents(components: unknown): ExtractedMessageMedia | undefined {
  if (!Array.isArray(components)) {
    return undefined;
  }

  for (const item of components) {
    if (typeof item !== "object" || item === null) {
      continue;
    }
    const comp = item as Record<string, unknown>;

    if (comp.type === ComponentType.MediaGallery && Array.isArray(comp.items)) {
      const firstItem = comp.items[0] as
        | { media?: { url?: string; content_type?: string } }
        | undefined;
      const mediaUrl = firstItem?.media?.url;
      if (typeof mediaUrl === "string" && mediaUrl.length > 0) {
        return {
          url: mediaUrl,
          filename: filenameFromMediaUrl(mediaUrl),
          contentType: firstItem?.media?.content_type,
          displayUrl: mediaUrl,
        };
      }
    }

    if (comp.type === ComponentType.Container && Array.isArray(comp.components)) {
      const nested = findMediaInComponents(comp.components);
      if (nested) {
        return nested;
      }
    }
  }

  return undefined;
}

function extractReviewMedia(
  msg: Pick<APIMessage, "attachments" | "components"> | null | undefined,
): ExtractedMessageMedia | undefined {
  if (!msg) {
    return undefined;
  }

  const att = msg.attachments?.[0];
  if (att) {
    const safeFilename = att.filename.replace(/[^a-zA-Z0-9._-]/g, "_") || "confession-media";
    return {
      url: att.url,
      filename: safeFilename,
      contentType: att.content_type,
      displayUrl: `attachment://${safeFilename}`,
    };
  }

  return findMediaInComponents(msg.components);
}

async function fetchReviewAttachmentInfo(
  reviewChannelId: string,
  reviewMessageId: string | null,
): Promise<{ file?: UploadFilePayload; mediaUrl?: string }> {
  if (!reviewMessageId) {
    return {};
  }

  const msg = await getChannelMessage(reviewChannelId, reviewMessageId);
  const media = extractReviewMedia(msg);
  if (!media) {
    return {};
  }

  const response = await fetch(media.url);
  if (!response.ok) {
    return { mediaUrl: media.displayUrl };
  }

  const contentType =
    media.contentType?.split(";")[0]?.trim() ||
    response.headers.get("content-type")?.split(";")[0]?.trim() ||
    "application/octet-stream";
  const data = await response.arrayBuffer();

  return {
    mediaUrl: media.displayUrl,
    file: {
      filename: media.filename,
      data,
      contentType,
    },
  };
}

async function refreshReviewMessageInChannel(input: {
  guildId: string;
  config: ConfessionConfigRecord;
  record: ConfessionRecord;
}): Promise<void> {
  if (!input.record.reviewMessageId) {
    return;
  }

  const existingMsg = await getChannelMessage(
    input.config.reviewChannelId,
    input.record.reviewMessageId,
  );
  if (!existingMsg) {
    return;
  }

  const media = extractReviewMedia(existingMsg);
  const payload = buildReviewMessagePayload({
    guildId: input.guildId,
    record: input.record,
    mediaUrl: media?.displayUrl,
  });

  await editMessage(input.config.reviewChannelId, input.record.reviewMessageId, {
    flags: payload.flags,
    components: payload.components,
    allowed_mentions: { parse: [] },
  });
}

async function publishApprovedConfession(input: {
  guildId: string;
  confessionId: number;
  adminUserId: string;
  config: ConfessionConfigRecord;
}): Promise<{
  published: ConfessionRecord;
  reviewMediaUrl?: string;
}> {
  const existing = await getConfessionById(input.guildId, input.confessionId);
  if (!existing) {
    throw new NotFoundError("Không tìm thấy confession này trong hệ thống.");
  }
  if (existing.status === "approved") {
    throw new ConflictError("Confession này đã được duyệt và đăng trước đó.");
  }

  const attachmentInfo = existing.hasImage
    ? await fetchReviewAttachmentInfo(input.config.reviewChannelId, existing.reviewMessageId)
    : {};

  const claimed = await claimConfessionForApproval(
    input.guildId,
    input.confessionId,
    input.adminUserId,
  );
  if (!claimed) {
    throw new ConflictError("Confession này đã được duyệt trước đó.");
  }

  const assignedNumber = await allocateNextConfessionNumber(input.guildId);
  if (assignedNumber === null) {
    await revertConfessionApproval(input.guildId, input.confessionId, existing);
    throw new NotFoundError("Không tìm thấy cấu hình Confession của máy chủ.");
  }

  const signature = existing.mode === "public" ? `\n\n- *Gửi bởi <@${existing.authorId}>*` : "";
  const allowedMentions =
    existing.mode === "public"
      ? { parse: [] as string[], users: [existing.authorId] }
      : { parse: [] as string[] };

  const replyActionRow = {
    type: ComponentType.ActionRow,
    components: [
      {
        type: ComponentType.Button,
        style: ButtonStyle.Secondary,
        label: "💬 Bình luận ẩn danh",
        custom_id: `${CFS_POST_PREFIX}reply:${assignedNumber}`,
      },
    ],
  };

  const { part1, part2 } = splitConfessionContent(existing.content);
  const attachmentFiles = attachmentInfo.file ? [attachmentInfo.file] : undefined;

  let createdThreadId: string;
  try {
    if (part2 === null) {
      const thread = await createForumThread(
        input.config.forumChannelId,
        {
          name: `Confession #${assignedNumber}`,
          message: {
            content: `${part1}${signature}`,
            components: [replyActionRow],
            allowed_mentions: allowedMentions,
          },
        },
        attachmentFiles,
      );
      createdThreadId = thread.id;
    } else {
      const thread = await createForumThread(input.config.forumChannelId, {
        name: `Confession #${assignedNumber}`,
        message: {
          content: part1,
          allowed_mentions: { parse: [] },
        },
      });
      createdThreadId = thread.id;

      await createMessage(
        thread.id,
        {
          content: `${part2}${signature}`,
          components: [replyActionRow],
          allowed_mentions: allowedMentions,
        },
        attachmentFiles,
      );
    }
  } catch (error) {
    await releaseAllocatedConfessionNumber(input.guildId, assignedNumber);
    await revertConfessionApproval(input.guildId, input.confessionId, existing);
    throw error;
  }

  const published = (await finalizeConfessionApproval(
    input.guildId,
    input.confessionId,
    assignedNumber,
    createdThreadId,
  )) ?? {
    ...claimed,
    confessionNumber: assignedNumber,
    forumThreadId: createdThreadId,
  };

  await notifyAuthorDecisionSafely(input.guildId, published);

  return {
    published,
    reviewMediaUrl: attachmentInfo.mediaUrl,
  };
}

/**
 * Returns the /cfs-admin home panel card with live configuration and pending count summary.
 */
export async function getConfessionAdminHomePanel(input: {
  guildId: string;
  invokerPermissions: string | undefined;
}): Promise<InteractionReplyPayload> {
  assertConfessionAdmin(input.invokerPermissions);
  const [config, pendingCount] = await Promise.all([
    getConfessionConfig(input.guildId),
    countPendingConfessions(input.guildId),
  ]);

  return buildAdminHomePanel({
    invokerPermissions: input.invokerPermissions,
    config,
    pendingCount,
  });
}

/**
 * Returns the system configuration card inside /cfs-admin.
 */
export async function getConfessionAdminConfigCard(input: {
  guildId: string;
  invokerPermissions: string | undefined;
  draftForumId?: string;
  draftReviewId?: string;
}): Promise<InteractionReplyPayload> {
  assertConfessionAdmin(input.invokerPermissions);
  const config = await getConfessionConfig(input.guildId);

  return buildAdminConfigPanel({
    invokerPermissions: input.invokerPermissions,
    config,
    draftForumId: input.draftForumId,
    draftReviewId: input.draftReviewId,
  });
}

/**
 * Validates and saves the Forum channel and review channel.
 */
export async function saveConfessionAdminConfig(input: {
  guildId: string;
  invokerPermissions: string | undefined;
  forumChannelId: string;
  reviewChannelId: string;
}): Promise<InteractionReplyPayload> {
  assertConfessionAdmin(input.invokerPermissions);

  const [forumChannel, reviewChannel, existingConfig] = await Promise.all([
    getChannel(input.forumChannelId),
    getChannel(input.reviewChannelId),
    getConfessionConfig(input.guildId),
  ]);

  if (forumChannel.type !== ChannelType.GuildForum) {
    throw new ValidationError("Kênh đăng Confession bắt buộc phải là kênh **Diễn đàn (Forum)**.");
  }

  if (reviewChannel.type !== ChannelType.GuildText) {
    throw new ValidationError("Kênh duyệt Confession phải là kênh **Văn bản (Text Channel)**.");
  }

  const saved = await upsertConfessionConfig({
    guildId: input.guildId,
    forumChannelId: input.forumChannelId,
    reviewChannelId: input.reviewChannelId,
    nextNumber: existingConfig?.nextNumber ?? 1,
  });

  return buildAdminConfigPanel({
    invokerPermissions: input.invokerPermissions,
    config: saved,
  });
}

/**
 * Prepares the Modal to edit the next confession sequence number.
 */
export async function getEditNextNumberModal(input: {
  guildId: string;
  invokerPermissions: string | undefined;
}) {
  const config = await requireConfiguredAdminGuild(input.guildId, input.invokerPermissions);
  return buildNextNumberModal(config.nextNumber);
}

/**
 * Updates the next confession sequence number from the admin Modal submission.
 */
export async function saveConfessionNextNumber(input: {
  guildId: string;
  invokerPermissions: string | undefined;
  rawNextNumber: string;
}): Promise<InteractionReplyPayload> {
  await requireConfiguredAdminGuild(input.guildId, input.invokerPermissions);

  const parsed = Number.parseInt(input.rawNextNumber.trim(), 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 1_000_000) {
    throw new ValidationError("Số thứ tự tiếp theo phải là số nguyên từ `1` đến `1.000.000`.");
  }

  await updateConfessionNextNumber(input.guildId, parsed);
  const refreshed = await getConfessionConfig(input.guildId);

  return buildAdminConfigPanel({
    invokerPermissions: input.invokerPermissions,
    config: refreshed,
  });
}

/**
 * Creates or updates the pinned + locked Confession guide panel inside the Forum channel.
 */
export async function publishOrUpdatePinnedPanel(input: {
  guildId: string;
  invokerPermissions: string | undefined;
}): Promise<InteractionReplyPayload> {
  const config = await requireConfiguredAdminGuild(input.guildId, input.invokerPermissions);
  const panelPayload = buildPinnedPanelPayload();

  let targetThreadId = config.panelThreadId;
  let updatedExisting = false;

  if (targetThreadId) {
    try {
      await editMessage(targetThreadId, targetThreadId, {
        flags: panelPayload.flags,
        components: panelPayload.components,
        allowed_mentions: { parse: [] },
      });
      await modifyChannel(targetThreadId, {
        name: "Hướng dẫn gửi Confession",
        locked: true,
      });
      updatedExisting = true;
    } catch (error) {
      if (!(error instanceof DiscordApiError && error.isUnknownResource())) {
        throw error;
      }
      targetThreadId = null;
    }
  }

  if (!targetThreadId) {
    const createdThread = await createForumThread(config.forumChannelId, {
      name: "Hướng dẫn gửi Confession",
      message: {
        flags: panelPayload.flags,
        components: panelPayload.components,
        allowed_mentions: { parse: [] },
      },
    });
    targetThreadId = createdThread.id;
    await updateConfessionPanelThreadId(input.guildId, targetThreadId);
    await modifyChannel(targetThreadId, { locked: true });
  }

  let pinnedOk = true;
  try {
    await modifyChannel(targetThreadId, { flags: ChannelFlags.Pinned });
  } catch (error) {
    if (error instanceof DiscordApiError && error.status === 400) {
      pinnedOk = false;
    } else {
      throw error;
    }
  }

  return successCard(
    updatedExisting ? "Đã cập nhật Panel ghim" : "Đã tạo và ghim Panel Confession",
    pinnedOk
      ? `Bài viết Panel đã được **ghim (Pin)** và **khóa bình luận (Lock)** tại <#${config.forumChannelId}>.`
      : `Bài viết Panel đã được **khóa bình luận (Lock)** tại <#${config.forumChannelId}>, nhưng **chưa ghim được** do Forum đang có 1 bài khác được ghim. Hãy bỏ ghim bài cũ rồi bấm **Tạo / Sửa Panel** lại.`,
    [
      {
        type: ComponentType.ActionRow,
        components: [
          {
            type: ComponentType.Button,
            style: ButtonStyle.Link,
            label: "Mở Panel trong Forum",
            url: buildChannelUrl(input.guildId, targetThreadId),
          },
          {
            type: ComponentType.Button,
            style: ButtonStyle.Secondary,
            label: "Quay lại bảng quản trị",
            custom_id: `${CFS_ADMIN_PREFIX}home`,
          },
        ],
      },
    ],
  );
}

/**
 * Lists confessions for /cfs-admin with status filter and pagination.
 */
export async function listAdminConfessionsCard(input: {
  guildId: string;
  invokerPermissions: string | undefined;
  filter: ConfessionStatusFilter;
  page: number;
}): Promise<InteractionReplyPayload> {
  await requireConfiguredAdminGuild(input.guildId, input.invokerPermissions);

  const firstQuery = await listAdminConfessionsPage({
    guildId: input.guildId,
    filter: input.filter,
    page: Math.max(1, input.page),
    pageSize: CFS_PAGE_SIZE,
  });

  const totalPages = Math.max(1, Math.ceil(firstQuery.total / CFS_PAGE_SIZE));
  const clampedPage = Math.min(Math.max(1, input.page), totalPages);
  const pageData =
    clampedPage === Math.max(1, input.page)
      ? firstQuery
      : await listAdminConfessionsPage({
          guildId: input.guildId,
          filter: input.filter,
          page: clampedPage,
          pageSize: CFS_PAGE_SIZE,
        });

  return buildAdminConfessionsListCard({
    invokerPermissions: input.invokerPermissions,
    filter: input.filter,
    page: clampedPage,
    totalPages,
    total: pageData.total,
    items: pageData.items,
  });
}

/**
 * Opens the admin detail card for a single confession.
 */
export async function getAdminConfessionDetailCard(input: {
  guildId: string;
  invokerPermissions: string | undefined;
  confessionId: number;
  returnFilter: ConfessionStatusFilter;
  returnPage: number;
}): Promise<InteractionReplyPayload> {
  const config = await requireConfiguredAdminGuild(input.guildId, input.invokerPermissions);
  const record = await getConfessionById(input.guildId, input.confessionId);
  if (!record) {
    throw new NotFoundError("Không tìm thấy confession này trong hệ thống.");
  }

  let attachment: DetailAttachmentMeta | undefined;
  if (record.hasImage && record.reviewMessageId) {
    const msg = await getChannelMessage(config.reviewChannelId, record.reviewMessageId);
    const media = extractReviewMedia(msg);
    if (media) {
      attachment = {
        url: media.url,
        filename: media.filename,
        contentType: media.contentType,
      };
    }
  }

  return buildAdminConfessionDetailCard({
    invokerPermissions: input.invokerPermissions,
    guildId: input.guildId,
    record,
    returnFilter: input.returnFilter,
    returnPage: input.returnPage,
    attachment,
  });
}

/**
 * Approves and publishes a confession directly from the review channel card.
 */
export async function approveConfessionFromReviewCard(input: {
  guildId: string;
  invokerPermissions: string | undefined;
  adminUserId: string;
  confessionId: number;
}): Promise<InteractionReplyPayload> {
  const config = await requireConfiguredAdminGuild(input.guildId, input.invokerPermissions);
  const { published, reviewMediaUrl } = await publishApprovedConfession({
    guildId: input.guildId,
    confessionId: input.confessionId,
    adminUserId: input.adminUserId,
    config,
  });

  return buildReviewMessagePayload({
    guildId: input.guildId,
    record: published,
    mediaUrl: reviewMediaUrl,
  });
}

/**
 * Approves and publishes a confession from /cfs-admin detail view and refreshes the review message.
 */
export async function approveConfessionFromAdminPanel(input: {
  guildId: string;
  invokerPermissions: string | undefined;
  adminUserId: string;
  confessionId: number;
  returnFilter: ConfessionStatusFilter;
  returnPage: number;
}): Promise<InteractionReplyPayload> {
  const config = await requireConfiguredAdminGuild(input.guildId, input.invokerPermissions);
  const { published } = await publishApprovedConfession({
    guildId: input.guildId,
    confessionId: input.confessionId,
    adminUserId: input.adminUserId,
    config,
  });

  await refreshReviewMessageInChannel({
    guildId: input.guildId,
    config,
    record: published,
  });

  return getAdminConfessionDetailCard({
    guildId: input.guildId,
    invokerPermissions: input.invokerPermissions,
    confessionId: published.id,
    returnFilter: input.returnFilter,
    returnPage: input.returnPage,
  });
}

/**
 * Re-renders a review card cleanly (used by review card error recovery).
 */
export async function refreshReviewCardView(input: {
  guildId: string;
  invokerPermissions: string | undefined;
  confessionId: number;
  reviewMessage?: Pick<APIMessage, "attachments" | "components">;
}): Promise<InteractionReplyPayload> {
  await requireConfiguredAdminGuild(input.guildId, input.invokerPermissions);
  const record = await getConfessionById(input.guildId, input.confessionId);
  if (!record) {
    throw new NotFoundError("Không tìm thấy confession này trong hệ thống.");
  }

  const media = extractReviewMedia(input.reviewMessage);
  return buildReviewMessagePayload({
    guildId: input.guildId,
    record,
    mediaUrl: media?.displayUrl,
  });
}

/**
 * Prepares the rejection reason Modal if the confession is still pending.
 */
export async function getRejectModalForConfession(input: {
  guildId: string;
  invokerPermissions: string | undefined;
  confessionId: number;
  source: "rev" | "adm";
  returnFilter?: ConfessionStatusFilter;
  returnPage?: number;
}) {
  await requireConfiguredAdminGuild(input.guildId, input.invokerPermissions);
  const record = await getConfessionById(input.guildId, input.confessionId);
  if (!record) {
    throw new NotFoundError("Không tìm thấy confession này trong hệ thống.");
  }
  if (record.status === "approved") {
    throw new ConflictError(
      `Confession ${formatConfessionCode(record)} đã được duyệt nên không thể từ chối.`,
    );
  }

  return buildRejectReasonModal({
    confessionId: input.confessionId,
    source: input.source,
    returnFilter: input.returnFilter,
    returnPage: input.returnPage,
  });
}

/**
 * Rejects a confession and updates the appropriate review card or admin detail view.
 */
export async function submitRejectConfession(input: {
  guildId: string;
  invokerPermissions: string | undefined;
  adminUserId: string;
  confessionId: number;
  rawReason?: string;
  source: "rev" | "adm";
  returnFilter?: ConfessionStatusFilter;
  returnPage?: number;
  reviewMessage?: Pick<APIMessage, "attachments" | "components">;
}): Promise<InteractionReplyPayload> {
  const config = await requireConfiguredAdminGuild(input.guildId, input.invokerPermissions);
  const trimmedReason = input.rawReason?.trim();
  const reason = trimmedReason && trimmedReason.length > 0 ? trimmedReason.slice(0, 300) : null;

  const updated = await rejectConfession(
    input.guildId,
    input.confessionId,
    input.adminUserId,
    reason,
  );
  if (!updated) {
    throw new ConflictError("Confession này đã được duyệt hoặc không còn tồn tại.");
  }

  await notifyAuthorDecisionSafely(input.guildId, updated);

  if (input.source === "rev") {
    const media = extractReviewMedia(input.reviewMessage);
    return buildReviewMessagePayload({
      guildId: input.guildId,
      record: updated,
      mediaUrl: media?.displayUrl,
    });
  }

  await refreshReviewMessageInChannel({
    guildId: input.guildId,
    config,
    record: updated,
  });

  return getAdminConfessionDetailCard({
    guildId: input.guildId,
    invokerPermissions: input.invokerPermissions,
    confessionId: updated.id,
    returnFilter: input.returnFilter ?? "all",
    returnPage: input.returnPage ?? 1,
  });
}
