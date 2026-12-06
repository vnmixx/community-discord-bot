import type { APIChatInputApplicationCommandInteraction, ButtonStyle } from "discord-api-types/v10";
import { userIsAdmin } from "../../core/discord/permissions.js";
import type { GuildRoleWithColors } from "../../core/discord/rest.js";
import { PermissionError } from "../../core/errors/app-error.js";
import type { CustomRoleRecord, CustomRoleType } from "./booster-roles.repo.js";

export type GuildMemberContext = NonNullable<APIChatInputApplicationCommandInteraction["member"]>;

export type ClearTarget = "secondary_color" | "colors" | "icon" | "all";

export type InteractiveButtonStyle =
  | ButtonStyle.Primary
  | ButtonStyle.Secondary
  | ButtonStyle.Success
  | ButtonStyle.Danger;

export const LIST_PAGE_SIZE = 8;
export const MS_PER_DAY = 24 * 60 * 60 * 1000;
export const LIST_COMPONENT_PREFIX = "br_list:";
export const ADMIN_PANEL_PREFIX = "br_adm:";
export const ROLE_PANEL_PREFIX = "br_role:";
export const ROLE_EDIT_MODAL_ID = "br_role:edit_modal";

export const ROLE_TYPE_LABELS: Record<CustomRoleType, string> = {
  booster: "Booster",
  permanent: "Vĩnh viễn",
};

/**
 * Ensures the invoking member has Administrator permissions.
 */
export function assertAdmin(invokerPermissions: string | undefined): void {
  if (!userIsAdmin(invokerPermissions)) {
    throw new PermissionError("Chỉ **Quản trị viên** mới có quyền sử dụng `/role-admin`.");
  }
}

/**
 * Returns the CDN URL for a Discord role icon, if one is set.
 */
export function getRoleIconUrl(role: GuildRoleWithColors): string | undefined {
  if (!role.icon) {
    return undefined;
  }
  return `https://cdn.discordapp.com/role-icons/${role.id}/${role.icon}.png?size=128`;
}

/**
 * Formats a custom role record's live status for display in admin list and detail views.
 */
export function formatItemStatus(
  record: CustomRoleRecord,
  guildRoleMap: Map<string, GuildRoleWithColors>,
  now: number,
  graceMs: number,
): string {
  if (!record.roleId) {
    return "Chưa tạo vai trò";
  }

  const liveRole = guildRoleMap.get(record.roleId);
  if (!liveRole) {
    return "Đã bị xóa khỏi máy chủ";
  }

  if (record.detachedAt !== null) {
    const remainingMs = Math.max(0, graceMs - (now - record.detachedAt));
    const remainingDays = Math.ceil(remainingMs / MS_PER_DAY);
    return remainingDays > 0 ? `Tạm tháo, còn ${remainingDays} ngày` : "Chờ xóa tự động";
  }

  return "Đang hoạt động";
}
