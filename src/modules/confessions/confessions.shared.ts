import type { APIChatInputApplicationCommandInteraction, ButtonStyle } from "discord-api-types/v10";
import { userIsAdmin } from "../../core/discord/permissions.js";
import { PermissionError } from "../../core/errors/app-error.js";
import type { ConfessionMode, ConfessionRecord, ConfessionStatus } from "./confessions.schema.js";

export type GuildMemberContext = NonNullable<APIChatInputApplicationCommandInteraction["member"]>;

export type InteractiveButtonStyle =
  | ButtonStyle.Primary
  | ButtonStyle.Secondary
  | ButtonStyle.Success
  | ButtonStyle.Danger;

export type ConfessionStatusFilter = "all" | ConfessionStatus;

export const CFS_PAGE_SIZE = 6;
export const MIN_CONFESSION_CONTENT_LENGTH = 10;
export const MAX_CONFESSION_CONTENT_LENGTH = 3800;
export const SPLIT_CONFESSION_THRESHOLD = 1900;
export const MIN_REPLY_CONTENT_LENGTH = 2;
export const MAX_REPLY_CONTENT_LENGTH = 1900;
export const MAX_CONFESSION_FILE_MB = 10;
export const MAX_CONFESSION_FILE_BYTES = MAX_CONFESSION_FILE_MB * 1024 * 1024;
export const READ_MORE_SUFFIX = "\n\n-# Đọc tiếp bên dưới...";

const VISUAL_MEDIA_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".mp4",
  ".mov",
  ".webm",
  ".m4v",
]);

/**
 * Returns true if an attachment should render inside a MediaGallery (image or video).
 */
export function isVisualMediaAttachment(contentType?: string, filename?: string): boolean {
  const mime = contentType?.split(";")[0]?.trim().toLowerCase();
  if (mime && (mime.startsWith("image/") || mime.startsWith("video/"))) {
    return true;
  }
  const lower = filename?.toLowerCase() ?? "";
  for (const ext of VISUAL_MEDIA_EXTENSIONS) {
    if (lower.endsWith(ext)) {
      return true;
    }
  }
  return false;
}

export const CFS_PANEL_PREFIX = "cfs_panel:";
export const CFS_POST_PREFIX = "cfs_post:";
export const CFS_LIST_PREFIX = "cfs_list:";
export const CFS_ADMIN_PREFIX = "cfs_adm:";
export const CFS_REVIEW_PREFIX = "cfs_rev:";
export const CFS_SUBMIT_MODAL_PREFIX = "cfs_submit:";
export const CFS_REPLY_MODAL_PREFIX = "cfs_reply:";
export const CFS_REJECT_MODAL_PREFIX = "cfs_reject:";
export const CFS_NEXT_NUMBER_MODAL_ID = "cfs_adm_num:modal";

export const STATUS_FILTER_LABELS: Record<ConfessionStatusFilter, string> = {
  all: "Tất cả",
  pending: "Chờ duyệt",
  approved: "Đã duyệt",
  rejected: "Từ chối",
};

/**
 * Ensures the invoking member holds Administrator permission for /cfs-admin.
 */
export function assertConfessionAdmin(invokerPermissions: string | undefined): void {
  if (!userIsAdmin(invokerPermissions)) {
    throw new PermissionError("Chỉ **Quản trị viên** mới có quyền sử dụng `/cfs-admin`.");
  }
}

/**
 * Formats a confession's display code (#34 if published, otherwise #Q-<id>).
 */
export function formatConfessionCode(
  record: Pick<ConfessionRecord, "id" | "confessionNumber">,
): string {
  return record.confessionNumber !== null ? `#${record.confessionNumber}` : `#Q-${record.id}`;
}

/**
 * Formats a confession's submission mode with an icon.
 */
export function formatConfessionMode(mode: ConfessionMode): string {
  return mode === "anonymous" ? "🕵️ Ẩn danh" : "📢 Công khai";
}

/**
 * Formats a confession's moderation status with an icon.
 */
export function formatConfessionStatus(status: ConfessionStatus): string {
  if (status === "approved") {
    return "✅ Đã đăng";
  }
  if (status === "rejected") {
    return "❌ Từ chối";
  }
  return "⏳ Chờ duyệt";
}

/**
 * Collapses newlines and truncates text to a clean single-line preview.
 */
export function truncatePreview(text: string, maxLength = 70): string {
  const singleLine = text.replace(/\s+/g, " ").trim();
  if (singleLine.length <= maxLength) {
    return singleLine;
  }
  return `${singleLine.slice(0, Math.max(1, maxLength - 3)).trimEnd()}...`;
}

/**
 * Formats a Discord relative/short timestamp from a millisecond epoch.
 */
export function formatDiscordTimestamp(ms: number, style: "f" | "R" = "f"): string {
  return `<t:${Math.floor(ms / 1000)}:${style}>`;
}

/**
 * Builds a clickable Discord link to a thread or channel.
 */
export function buildChannelUrl(guildId: string, channelId: string): string {
  return `https://discord.com/channels/${guildId}/${channelId}`;
}

function findBestSplitIndex(content: string, minSplit: number, maxSplit: number): number {
  const slice = content.slice(0, maxSplit + 1);

  const paragraphIdx = slice.lastIndexOf("\n\n");
  if (paragraphIdx >= minSplit) {
    return paragraphIdx;
  }

  const lineIdx = slice.lastIndexOf("\n");
  if (lineIdx >= minSplit) {
    return lineIdx;
  }

  for (const boundary of [". ", "! ", "? ", " "]) {
    const idx = slice.lastIndexOf(boundary);
    if (idx >= minSplit) {
      return idx + (boundary === " " ? 0 : 1);
    }
  }

  return maxSplit;
}

/**
 * Splits long confession content (> 1900 chars) along paragraph/line/sentence boundaries
 * so both messages stay safely under Discord's 2000-char limit with READ_MORE_SUFFIX and public signature.
 */
export function splitConfessionContent(content: string): {
  part1: string;
  part2: string | null;
} {
  const trimmed = content.trim();
  if (trimmed.length <= SPLIT_CONFESSION_THRESHOLD) {
    return { part1: trimmed, part2: null };
  }

  const maxPart1 = 2000 - READ_MORE_SUFFIX.length - 5; // 1970 chars (leaves room for suffix <= 2000)
  const maxPart2 = 1940; // leaves room for public signature <= 2000
  const minSplit = Math.max(1, trimmed.length - maxPart2);
  const splitIndex = findBestSplitIndex(trimmed, minSplit, maxPart1);

  const rawPart1 = trimmed.slice(0, splitIndex).trimEnd();
  const rawPart2 = trimmed.slice(splitIndex).trimStart();

  if (!rawPart2) {
    return { part1: rawPart1, part2: null };
  }

  return {
    part1: `${rawPart1}${READ_MORE_SUFFIX}`,
    part2: rawPart2,
  };
}
