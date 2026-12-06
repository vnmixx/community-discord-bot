import { ValidationError } from "../errors/app-error.js";

const HEX_COLOR_REGEX = /^#?([0-9a-fA-F]{6})$/;
const MAX_ICON_BYTES = 256 * 1024;
const ALLOWED_ICON_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const BLOCKED_ROLE_KEYWORDS = [
  "admin",
  "administrator",
  "mod",
  "moderator",
  "owner",
  "founder",
  "staff",
  "helper",
  "support",
  "system",
  "discord",
  "everyone",
  "here",
];

const STAFF_PERMISSION_MASK =
  (1n << 3n) | // ADMINISTRATOR
  (1n << 5n) | // MANAGE_GUILD
  (1n << 28n); // MANAGE_ROLES

export interface AttachmentLike {
  url: string;
  content_type?: string;
  size: number;
  filename?: string;
}

export interface DownloadedImageAttachment {
  data: ArrayBuffer;
  contentType: string;
  filename: string;
}

/**
 * Parses a #RRGGBB or RRGGBB hex string into a 24-bit integer, or returns null if invalid.
 */
export function parseHexColor(input: string): number | null {
  const match = HEX_COLOR_REGEX.exec(input.trim());
  const hex = match?.[1];
  if (!hex) {
    return null;
  }
  return Number.parseInt(hex, 16);
}

/**
 * Formats a 24-bit color integer back into #RRGGBB notation.
 */
export function formatHexColor(color: number): string {
  return `#${color.toString(16).padStart(6, "0").toUpperCase()}`;
}

/**
 * Validates and trims a role name against Discord's 1..100 character constraint.
 */
export function validateRoleName(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed.length === 0 || trimmed.length > 100) {
    return null;
  }
  return trimmed;
}

/**
 * Checks if a role name contains blocked staff/system keywords or matches an existing staff role.
 * Returns a Vietnamese error message if blocked, or null when safe.
 */
export function getBlockedRoleNameReason(
  name: string,
  guildRoles: Array<{ id: string; name: string; permissions: string }> = [],
): string | null {
  const normalized = name.trim().toLowerCase();
  const tokens = new Set(normalized.split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean));

  const matchedKeyword = BLOCKED_ROLE_KEYWORDS.find((kw) => tokens.has(kw));
  if (matchedKeyword) {
    return `Tên vai trò không được chứa từ khóa nhạy cảm hoặc giả mạo ban quản trị (\`${matchedKeyword}\`).`;
  }

  const matchesStaffRole = guildRoles.some((role) => {
    const isStaff = (BigInt(role.permissions || "0") & STAFF_PERMISSION_MASK) !== 0n;
    return isStaff && role.name.trim().toLowerCase() === normalized;
  });

  if (matchesStaffRole) {
    return "Tên vai trò không được trùng với tên vai trò của ban quản trị trên máy chủ.";
  }

  return null;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Downloads and validates any Discord attachment against a maximum byte size limit.
 */
export async function fetchDiscordAttachment(
  attachment: AttachmentLike,
  options: {
    maxBytes: number;
    tooLargeMessage: string;
  },
): Promise<DownloadedImageAttachment> {
  if (attachment.size > options.maxBytes) {
    throw new ValidationError(options.tooLargeMessage);
  }

  const response = await fetch(attachment.url);
  if (!response.ok) {
    throw new ValidationError(`Không thể tải tệp từ Discord CDN (HTTP ${response.status}).`);
  }

  const data = await response.arrayBuffer();
  if (data.byteLength > options.maxBytes) {
    throw new ValidationError(options.tooLargeMessage);
  }

  const contentType =
    attachment.content_type?.split(";")[0]?.trim().toLowerCase() || "application/octet-stream";
  const rawName = attachment.filename?.trim() || "attachment";
  const safeName = rawName.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^_+|_+$/g, "");
  const filename = safeName.length > 0 ? safeName : "attachment";

  return {
    data,
    contentType,
    filename,
  };
}

/**
 * Downloads and validates an image attachment against allowed MIME types and byte size limits.
 */
export async function fetchImageAttachment(
  attachment: AttachmentLike,
  options: {
    allowedMimeTypes: Set<string>;
    maxBytes: number;
    invalidTypeMessage: string;
    tooLargeMessage: string;
  },
): Promise<DownloadedImageAttachment> {
  const mimeType = attachment.content_type?.split(";")[0]?.trim().toLowerCase();
  if (!mimeType || !options.allowedMimeTypes.has(mimeType)) {
    throw new ValidationError(options.invalidTypeMessage);
  }

  return fetchDiscordAttachment(attachment, {
    maxBytes: options.maxBytes,
    tooLargeMessage: options.tooLargeMessage,
  });
}

/**
 * Downloads a Discord attachment image and encodes it as a base64 Data URI for role icons.
 */
export async function fetchAttachmentAsDataUri(attachment: AttachmentLike): Promise<string> {
  const downloaded = await fetchImageAttachment(attachment, {
    allowedMimeTypes: ALLOWED_ICON_MIME_TYPES,
    maxBytes: MAX_ICON_BYTES,
    invalidTypeMessage: "Chỉ hỗ trợ ảnh PNG, JPEG hoặc WebP cho biểu tượng vai trò.",
    tooLargeMessage: "Ảnh biểu tượng vượt quá giới hạn 256 KB của Discord.",
  });

  const base64 = arrayBufferToBase64(downloaded.data);
  return `data:${downloaded.contentType};base64,${base64}`;
}
