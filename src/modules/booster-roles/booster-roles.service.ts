import {
  ButtonStyle,
  ComponentType,
  type APIChatInputApplicationCommandInteraction,
  type APIComponentInContainer,
} from "discord-api-types/v10";
import { env } from "../../core/config/env.js";
import {
  botCanManageRoles,
  findTargetRolePosition,
  userIsAdmin,
  userIsBooster,
} from "../../core/discord/permissions.js";
import {
  infoCard,
  successCard,
  type InteractionReplyPayload,
} from "../../core/discord/responses.js";
import {
  addMemberRole,
  createGuildRole,
  DiscordApiError,
  getGuild,
  getGuildMember,
  getGuildRoles,
  modifyGuildRole,
  modifyGuildRolePositions,
  removeMemberRole,
  type CreateOrModifyRolePayload,
  type GuildRoleWithColors,
  type RoleColorsPayload,
} from "../../core/discord/rest.js";
import {
  ConflictError,
  NotFoundError,
  PermissionError,
  ValidationError,
} from "../../core/errors/app-error.js";
import {
  fetchAttachmentAsDataUri,
  formatHexColor,
  getBlockedRoleNameReason,
  parseHexColor,
  validateRoleName,
  type AttachmentLike,
} from "../../core/utils/validators.js";
import { runCustomRolesSync } from "./booster-roles.job.js";
import {
  deleteCustomRole,
  getCustomRole,
  getCustomRoleByRoleId,
  listCustomRolesPage,
  markDetached,
  setRoleTypeGrant,
  upsertCustomRole,
  type CustomRoleRecord,
  type CustomRoleType,
  type RoleListFilter,
} from "./booster-roles.repo.js";

type GuildMemberContext = NonNullable<APIChatInputApplicationCommandInteraction["member"]>;

export type ClearTarget = "secondary_color" | "colors" | "icon" | "all";

const LIST_PAGE_SIZE = 8;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
export const LIST_COMPONENT_PREFIX = "br_list:";

const ROLE_TYPE_LABELS: Record<CustomRoleType, string> = {
  booster: "Booster",
  permanent: "Vĩnh viễn",
};

export interface CustomizeRoleInput {
  guildId: string;
  appId: string;
  appPermissions: string | undefined;
  member: GuildMemberContext;
  rawName?: string;
  rawColor1?: string;
  rawColor2?: string;
  attachment?: AttachmentLike;
}

export interface ClearRoleInput {
  guildId: string;
  appPermissions: string | undefined;
  member: GuildMemberContext;
  target: ClearTarget;
}

export interface RoleInfoInput {
  guildId: string;
  appPermissions: string | undefined;
  member: GuildMemberContext;
}

export interface GrantPermanentInput {
  guildId: string;
  appPermissions: string | undefined;
  invokerPermissions: string | undefined;
  targetUserId: string;
  targetRoleId?: string;
}

export interface RevokePermanentInput {
  guildId: string;
  invokerPermissions: string | undefined;
  targetUserId: string;
}

export interface ListCustomRolesInput {
  guildId: string;
  invokerPermissions: string | undefined;
  filter: RoleListFilter;
  page: number;
}

function getRoleIconUrl(role: GuildRoleWithColors): string | undefined {
  if (!role.icon) {
    return undefined;
  }
  return `https://cdn.discordapp.com/role-icons/${role.id}/${role.icon}.png?size=128`;
}

function buildRoleReplyCard(
  role: GuildRoleWithColors,
  title: string,
  kind: "success" | "info" = "success",
  roleType?: CustomRoleType,
  notices?: string[],
): InteractionReplyPayload {
  const primary = role.colors?.primary_color ?? role.color;
  const secondary = role.colors?.secondary_color ?? null;

  const colorText =
    primary === 0
      ? "Mặc định"
      : secondary !== null
        ? `${formatHexColor(primary)} → ${formatHexColor(secondary)} (2 màu)`
        : formatHexColor(primary);

  const lines = [`• **Vai trò:** <@&${role.id}> (\`${role.name}\`)`, `• **Màu sắc:** ${colorText}`];
  if (roleType) {
    lines.push(`• **Loại quyền:** ${ROLE_TYPE_LABELS[roleType]}`);
  }

  const description = lines.join("\n");
  const thumbnailUrl = getRoleIconUrl(role);
  const extraComponents: APIComponentInContainer[] | undefined =
    notices && notices.length > 0
      ? [{ type: ComponentType.TextDisplay, content: notices.join("\n") }]
      : undefined;

  return kind === "info"
    ? infoCard(title, description, extraComponents, undefined, thumbnailUrl)
    : successCard(title, description, extraComponents, undefined, thumbnailUrl);
}

/**
 * Ensures bot has Manage Roles and member is either an active Booster or permanent-grant holder.
 */
async function ensureEligibleMember(
  guildId: string,
  appPermissions: string | undefined,
  member: GuildMemberContext,
): Promise<{ record: CustomRoleRecord | null; roleType: CustomRoleType }> {
  if (!botCanManageRoles(appPermissions)) {
    throw new PermissionError(
      "Bot đang thiếu quyền **Quản lý vai trò**. Vui lòng nhờ Quản trị viên cấp quyền này cho Bot.",
    );
  }

  const userId = member.user.id;
  const record = await getCustomRole(guildId, userId);
  const roleType = record?.type ?? "booster";
  const isEligible = userIsBooster(member) || roleType === "permanent";

  if (!isEligible) {
    if (record?.roleId && record.detachedAt === null) {
      await removeMemberRole(guildId, userId, record.roleId);
      await markDetached(guildId, userId);
    }
    throw new PermissionError(
      "Chỉ **Booster** (hoặc thành viên được Quản trị viên cấp quyền vĩnh viễn) mới có thể dùng lệnh `/role`.",
    );
  }

  return { record, roleType };
}

function formatItemStatus(
  record: CustomRoleRecord,
  guildRoleMap: Map<string, GuildRoleWithColors>,
  now: number,
  graceMs: number,
): string {
  if (!record.roleId) {
    return "⏳ Chưa tạo vai trò";
  }

  const liveRole = guildRoleMap.get(record.roleId);
  if (!liveRole) {
    return "⚠️ Đã bị xóa khỏi máy chủ";
  }

  if (record.detachedAt !== null) {
    const remainingMs = Math.max(0, graceMs - (now - record.detachedAt));
    const remainingDays = Math.ceil(remainingMs / MS_PER_DAY);
    return remainingDays > 0 ? `⏸️ Tạm tháo (còn ${remainingDays} ngày)` : "🗑️ Chờ xóa tự động";
  }

  return "🟢 Đang hoạt động";
}

function buildListComponents(
  filter: RoleListFilter,
  page: number,
  totalPages: number,
): APIComponentInContainer[] {
  const filterRow: APIComponentInContainer = {
    type: ComponentType.ActionRow,
    components: [
      {
        type: ComponentType.Button,
        style: filter === "all" ? ButtonStyle.Primary : ButtonStyle.Secondary,
        label: "Tất cả",
        custom_id: `${LIST_COMPONENT_PREFIX}all:1:filter`,
      },
      {
        type: ComponentType.Button,
        style: filter === "booster" ? ButtonStyle.Primary : ButtonStyle.Secondary,
        label: "Booster",
        custom_id: `${LIST_COMPONENT_PREFIX}booster:1:filter`,
      },
      {
        type: ComponentType.Button,
        style: filter === "permanent" ? ButtonStyle.Primary : ButtonStyle.Secondary,
        label: "Vĩnh viễn",
        custom_id: `${LIST_COMPONENT_PREFIX}permanent:1:filter`,
      },
    ],
  };

  const navRow: APIComponentInContainer = {
    type: ComponentType.ActionRow,
    components: [
      {
        type: ComponentType.Button,
        style: ButtonStyle.Secondary,
        label: "◀ Trước",
        custom_id: `${LIST_COMPONENT_PREFIX}${filter}:${Math.max(1, page - 1)}:prev`,
        disabled: page <= 1,
      },
      {
        type: ComponentType.Button,
        style: ButtonStyle.Secondary,
        label: `Trang ${page}/${totalPages}`,
        custom_id: `${LIST_COMPONENT_PREFIX}noop`,
        disabled: true,
      },
      {
        type: ComponentType.Button,
        style: ButtonStyle.Secondary,
        label: "Sau ▶",
        custom_id: `${LIST_COMPONENT_PREFIX}${filter}:${Math.min(totalPages, page + 1)}:next`,
        disabled: page >= totalPages,
      },
    ],
  };

  return [filterRow, navRow];
}

/**
 * Lists all custom roles (Booster and permanent) with live status and stateless navigation.
 */
export async function listCustomRolesCard(
  input: ListCustomRolesInput,
): Promise<InteractionReplyPayload> {
  if (!userIsAdmin(input.invokerPermissions)) {
    throw new PermissionError("Chỉ **Quản trị viên** mới có quyền xem danh sách vai trò riêng.");
  }

  const requestedPage = Math.max(1, input.page);
  const firstFetch = await listCustomRolesPage({
    guildId: input.guildId,
    filter: input.filter,
    page: requestedPage,
    pageSize: LIST_PAGE_SIZE,
  });

  const totalPages = Math.max(1, Math.ceil(firstFetch.total / LIST_PAGE_SIZE));
  const safePage = Math.min(requestedPage, totalPages);

  const { items, total } =
    safePage === requestedPage
      ? firstFetch
      : await listCustomRolesPage({
          guildId: input.guildId,
          filter: input.filter,
          page: safePage,
          pageSize: LIST_PAGE_SIZE,
        });

  const filterLabel = input.filter === "all" ? "Tất cả" : ROLE_TYPE_LABELS[input.filter];
  const components = buildListComponents(input.filter, safePage, totalPages);

  if (items.length === 0) {
    return infoCard(
      `Danh sách vai trò riêng (${filterLabel})`,
      "Chưa có dữ liệu vai trò riêng nào khớp với bộ lọc hiện tại.",
      components,
      "Trang 1/1 • Tổng: 0 vai trò",
    );
  }

  const guildRoles = await getGuildRoles(input.guildId);
  const guildRoleMap = new Map<string, GuildRoleWithColors>(guildRoles.map((r) => [r.id, r]));
  const now = Date.now();
  const graceMs = env.roleGracePeriodMs;

  const lines = items.map((record, index) => {
    const order = (safePage - 1) * LIST_PAGE_SIZE + index + 1;
    const typeLabel = ROLE_TYPE_LABELS[record.type];
    const roleMention = record.roleId ? `<@&${record.roleId}>` : "_Chưa tạo_";
    const statusText = formatItemStatus(record, guildRoleMap, now, graceMs);
    return `**${order}.** <@${record.userId}> — ${roleMention}\n└ Loại: **${typeLabel}** · Trạng thái: ${statusText}`;
  });

  return infoCard(
    `Danh sách vai trò riêng (${filterLabel})`,
    lines.join("\n\n"),
    components,
    `Trang ${safePage}/${totalPages} • Tổng: ${total} vai trò`,
  );
}

/**
 * Displays the invoking member's current custom role info, entitlement type, and icon thumbnail.
 */
export async function getMemberRoleInfo(input: RoleInfoInput): Promise<InteractionReplyPayload> {
  const { guildId, appPermissions, member } = input;
  const userId = member.user.id;
  const { record, roleType } = await ensureEligibleMember(guildId, appPermissions, member);
  const typeLabel = ROLE_TYPE_LABELS[roleType];

  if (!record?.roleId) {
    return infoCard(
      "Chưa có vai trò riêng",
      `Bạn đang có quyền **${typeLabel}**, hãy dùng \`/role edit\` để tạo vai trò riêng cho mình.`,
    );
  }

  const roles = await getGuildRoles(guildId);
  const existingRole = roles.find((r) => r.id === record.roleId);
  if (!existingRole) {
    return infoCard(
      "Chưa có vai trò riêng",
      `Vai trò cũ đã bị xóa khỏi máy chủ. Hãy dùng \`/role edit\` để tạo lại vai trò mới.`,
    );
  }

  const wasDetached = record.detachedAt !== null || !member.roles.includes(existingRole.id);
  if (wasDetached) {
    await addMemberRole(guildId, userId, existingRole.id);
    await upsertCustomRole({
      guildId,
      userId,
      roleId: existingRole.id,
      type: roleType,
      detachedAt: null,
    });
    return buildRoleReplyCard(
      existingRole,
      "Đã gắn lại vai trò riêng của bạn",
      "success",
      roleType,
    );
  }

  return buildRoleReplyCard(existingRole, "Thông tin vai trò riêng của bạn", "info", roleType);
}

/**
 * Creates, restores, or updates a member's custom booster/permanent role.
 */
export async function customizeMemberRole(
  input: CustomizeRoleInput,
): Promise<InteractionReplyPayload> {
  const { guildId, appId, appPermissions, member } = input;
  const userId = member.user.id;
  const { record, roleType } = await ensureEligibleMember(guildId, appPermissions, member);

  let validatedName: string | undefined;
  if (input.rawName !== undefined) {
    const parsed = validateRoleName(input.rawName);
    if (!parsed) {
      throw new ValidationError("Tên vai trò không hợp lệ (cần từ 1 đến 100 ký tự).");
    }
    validatedName = parsed;
  }

  let primaryColor: number | undefined;
  if (input.rawColor1 !== undefined) {
    const parsed = parseHexColor(input.rawColor1);
    if (parsed === null) {
      throw new ValidationError(
        "Mã màu `color1` không hợp lệ. Vui lòng nhập dạng Hex, ví dụ `#ff5500`.",
      );
    }
    primaryColor = parsed;
  }

  let secondaryColor: number | null | undefined;
  if (input.rawColor2 !== undefined) {
    const parsed = parseHexColor(input.rawColor2);
    if (parsed === null) {
      throw new ValidationError(
        "Mã màu `color2` không hợp lệ. Vui lòng nhập dạng Hex, ví dụ `#00ff00`.",
      );
    }
    secondaryColor = parsed;
  }

  const needsGradientFeature = typeof secondaryColor === "number";
  const needsIconFeature = input.attachment !== undefined;
  const skippedNotices: string[] = [];
  let skipIcon = false;

  let roles: GuildRoleWithColors[];
  if (needsGradientFeature || needsIconFeature) {
    const [guild, guildRoles] = await Promise.all([getGuild(guildId), getGuildRoles(guildId)]);
    const features = new Set<string>(guild.features);

    if (needsGradientFeature && !features.has("ENHANCED_ROLE_COLORS")) {
      secondaryColor = undefined;
      skippedNotices.push(
        "⚠️ Đã bỏ qua **màu thứ 2** (`color2`) vì máy chủ chưa mở khóa tính năng **2 màu**.",
      );
    }
    if (needsIconFeature && !features.has("ROLE_ICONS")) {
      skipIcon = true;
      skippedNotices.push(
        "⚠️ Đã bỏ qua **ảnh biểu tượng** (`icon`) vì máy chủ chưa mở khóa tính năng **biểu tượng vai trò**.",
      );
    }

    roles = guildRoles;
  } else {
    roles = await getGuildRoles(guildId);
  }

  const iconDataUri =
    input.attachment && !skipIcon ? await fetchAttachmentAsDataUri(input.attachment) : undefined;

  const existingRole = record?.roleId ? roles.find((r) => r.id === record.roleId) : undefined;

  if (validatedName !== undefined) {
    const blockedReason = getBlockedRoleNameReason(validatedName, roles);
    if (blockedReason) {
      throw new ValidationError(blockedReason);
    }
  }

  let colorsPayload: RoleColorsPayload | undefined;
  if (primaryColor !== undefined || secondaryColor !== undefined) {
    const resolvedPrimary =
      primaryColor ?? existingRole?.colors?.primary_color ?? existingRole?.color;
    if (resolvedPrimary === undefined || (primaryColor === undefined && resolvedPrimary === 0)) {
      throw new ValidationError(
        "Vui lòng nhập kèm `color1` (mã màu chính) khi thiết lập màu lần đầu.",
      );
    }

    const resolvedSecondary =
      secondaryColor !== undefined
        ? secondaryColor
        : (existingRole?.colors?.secondary_color ?? null);

    colorsPayload = {
      primary_color: resolvedPrimary,
      secondary_color: resolvedSecondary,
    };
  }

  if (existingRole) {
    const wasDetached =
      (record?.detachedAt ?? null) !== null || !member.roles.includes(existingRole.id);
    if (wasDetached) {
      await addMemberRole(guildId, userId, existingRole.id);
    }

    const patchPayload: CreateOrModifyRolePayload = {};
    if (validatedName !== undefined) patchPayload.name = validatedName;
    if (colorsPayload !== undefined) patchPayload.colors = colorsPayload;
    if (iconDataUri !== undefined) patchPayload.icon = iconDataUri;

    const hasChanges = Object.keys(patchPayload).length > 0;
    const updatedRole = hasChanges
      ? await modifyGuildRole(guildId, existingRole.id, patchPayload)
      : existingRole;

    await upsertCustomRole({
      guildId,
      userId,
      roleId: updatedRole.id,
      type: roleType,
      detachedAt: null,
    });

    if (!hasChanges && !wasDetached) {
      const title =
        skippedNotices.length > 0
          ? "Không có thay đổi nào được áp dụng"
          : "Thông tin vai trò riêng của bạn";
      return buildRoleReplyCard(updatedRole, title, "info", roleType, skippedNotices);
    }

    const title = hasChanges
      ? wasDetached
        ? "Đã khôi phục và cập nhật vai trò riêng"
        : "Đã cập nhật vai trò riêng"
      : "Đã gắn lại vai trò riêng";

    return buildRoleReplyCard(updatedRole, title, "success", roleType, skippedNotices);
  }

  if (
    validatedName === undefined &&
    colorsPayload === undefined &&
    iconDataUri === undefined &&
    skippedNotices.length > 0
  ) {
    return infoCard("Chưa áp dụng thay đổi nào", skippedNotices.join("\n"));
  }

  const defaultName =
    member.nick ?? member.user.global_name ?? member.user.username ?? "Booster Role";
  const createPayload: CreateOrModifyRolePayload & { name: string } = {
    name: validatedName ?? defaultName.slice(0, 100),
  };
  if (colorsPayload !== undefined) createPayload.colors = colorsPayload;
  if (iconDataUri !== undefined) createPayload.icon = iconDataUri;

  const [newRole, botMember] = await Promise.all([
    createGuildRole(guildId, createPayload),
    getGuildMember(guildId, appId),
  ]);

  const targetPos = findTargetRolePosition(roles, appId, botMember?.roles ?? []);
  await Promise.all([
    targetPos !== null
      ? modifyGuildRolePositions(guildId, [{ id: newRole.id, position: targetPos }]).catch(
          (posError: unknown) => {
            if (!(posError instanceof DiscordApiError && posError.isMissingPermissions())) {
              throw posError;
            }
          },
        )
      : Promise.resolve(),
    addMemberRole(guildId, userId, newRole.id),
  ]);

  await upsertCustomRole({
    guildId,
    userId,
    roleId: newRole.id,
    type: roleType,
    detachedAt: null,
  });

  return buildRoleReplyCard(
    newRole,
    "Đã tạo và gắn vai trò riêng",
    "success",
    roleType,
    skippedNotices,
  );
}

/**
 * Resets selected visual attributes (secondary color, all colors, icon, or all) on a member's custom role.
 */
export async function clearMemberRole(input: ClearRoleInput): Promise<InteractionReplyPayload> {
  const { guildId, appPermissions, member, target } = input;
  const userId = member.user.id;
  const { record, roleType } = await ensureEligibleMember(guildId, appPermissions, member);

  if (!record?.roleId) {
    throw new NotFoundError("Bạn chưa có vai trò riêng nào để xóa thuộc tính.");
  }

  const roles = await getGuildRoles(guildId);
  const existingRole = roles.find((r) => r.id === record.roleId);
  if (!existingRole) {
    throw new NotFoundError("Không tìm thấy vai trò riêng của bạn trên máy chủ.");
  }

  const patchPayload: CreateOrModifyRolePayload = {};
  if (target === "secondary_color") {
    const primary = existingRole.colors?.primary_color ?? existingRole.color;
    if (primary === 0 || (existingRole.colors?.secondary_color ?? null) === null) {
      return infoCard("Không có màu phụ", "Vai trò của bạn hiện không bật chế độ 2 màu.");
    }
    patchPayload.colors = { primary_color: primary, secondary_color: null };
  } else if (target === "colors") {
    patchPayload.colors = { primary_color: 0, secondary_color: null };
  } else if (target === "icon") {
    if (!existingRole.icon) {
      return infoCard("Không có biểu tượng", "Vai trò của bạn hiện chưa gắn ảnh biểu tượng.");
    }
    patchPayload.icon = null;
  } else {
    patchPayload.colors = { primary_color: 0, secondary_color: null };
    if (existingRole.icon) {
      patchPayload.icon = null;
    }
  }

  const wasDetached = record.detachedAt !== null || !member.roles.includes(existingRole.id);
  if (wasDetached) {
    await addMemberRole(guildId, userId, existingRole.id);
  }

  const updatedRole = await modifyGuildRole(guildId, existingRole.id, patchPayload);

  await upsertCustomRole({
    guildId,
    userId,
    roleId: updatedRole.id,
    type: roleType,
    detachedAt: null,
  });

  return buildRoleReplyCard(updatedRole, "Đã xóa thuộc tính vai trò", "success", roleType);
}

/**
 * Grants permanent custom role permission ("permanent" overrides "booster").
 */
export async function grantPermanentRole(
  input: GrantPermanentInput,
): Promise<InteractionReplyPayload> {
  const { guildId, appPermissions, invokerPermissions, targetUserId, targetRoleId } = input;

  if (!userIsAdmin(invokerPermissions)) {
    throw new PermissionError("Chỉ **Quản trị viên** mới có quyền sử dụng lệnh `/role-admin`.");
  }

  if (targetRoleId) {
    if (!botCanManageRoles(appPermissions)) {
      throw new PermissionError("Bot đang thiếu quyền **Quản lý vai trò** để gắn vai trò này.");
    }

    if (targetRoleId === guildId) {
      throw new ConflictError("Không thể liên kết vai trò `@everyone`.");
    }

    const [targetMember, roles, ownerRecord] = await Promise.all([
      getGuildMember(guildId, targetUserId),
      getGuildRoles(guildId),
      getCustomRoleByRoleId(guildId, targetRoleId),
    ]);

    if (!targetMember) {
      throw new NotFoundError("Thành viên này hiện không còn trong máy chủ.");
    }

    const targetRole = roles.find((r) => r.id === targetRoleId);
    if (!targetRole) {
      throw new NotFoundError("Không tìm thấy vai trò này trên máy chủ.");
    }
    if (targetRole.managed) {
      throw new ConflictError(
        "Không thể liên kết vai trò do hệ thống hoặc Bot quản lý (ví dụ `@Server Booster`).",
      );
    }

    if (ownerRecord && ownerRecord.userId !== targetUserId) {
      throw new ConflictError(
        `Vai trò <@&${targetRoleId}> hiện đã thuộc quyền quản lý của <@${ownerRecord.userId}>.`,
      );
    }

    if (!targetMember.roles.includes(targetRoleId)) {
      await addMemberRole(guildId, targetUserId, targetRoleId);
    }

    await setRoleTypeGrant({
      guildId,
      userId: targetUserId,
      type: "permanent",
      roleId: targetRoleId,
    });

    return successCard(
      "Đã cấp quyền vĩnh viễn",
      `Đã cấp quyền giữ vai trò riêng **vĩnh viễn** cho <@${targetUserId}> và liên kết với <@&${targetRoleId}>.`,
    );
  }

  const targetMember = await getGuildMember(guildId, targetUserId);
  if (!targetMember) {
    throw new NotFoundError("Thành viên này hiện không còn trong máy chủ.");
  }

  await setRoleTypeGrant({
    guildId,
    userId: targetUserId,
    type: "permanent",
  });

  return successCard(
    "Đã cấp quyền vĩnh viễn",
    `Đã cấp quyền giữ vai trò riêng **vĩnh viễn** cho <@${targetUserId}>. Họ có thể dùng \`/role edit\` để tự tạo hoặc chỉnh vai trò bất kỳ lúc nào.`,
  );
}

/**
 * Revokes permanent custom role permission and starts grace-period cleanup if not boosting.
 */
export async function revokePermanentRole(
  input: RevokePermanentInput,
): Promise<InteractionReplyPayload> {
  const { guildId, invokerPermissions, targetUserId } = input;

  if (!userIsAdmin(invokerPermissions)) {
    throw new PermissionError("Chỉ **Quản trị viên** mới có quyền sử dụng lệnh `/role-admin`.");
  }

  const existing = await getCustomRole(guildId, targetUserId);
  if (!existing || existing.type !== "permanent") {
    return infoCard(
      "Không có quyền vĩnh viễn",
      `<@${targetUserId}> hiện không nằm trong danh sách giữ vai trò riêng vĩnh viễn.`,
    );
  }

  if (!existing.roleId) {
    await deleteCustomRole(guildId, targetUserId);
    return successCard(
      "Đã gỡ quyền vĩnh viễn",
      `Đã gỡ quyền vĩnh viễn của <@${targetUserId}> (chưa tạo vai trò nên đã dọn khỏi dữ liệu).`,
    );
  }

  await setRoleTypeGrant({
    guildId,
    userId: targetUserId,
    type: "booster",
  });

  const targetMember = await getGuildMember(guildId, targetUserId);
  if (!targetMember || !userIsBooster(targetMember)) {
    if (targetMember) {
      await removeMemberRole(guildId, targetUserId, existing.roleId);
    }
    await markDetached(guildId, targetUserId);
    return successCard(
      "Đã gỡ quyền và tháo vai trò",
      `Đã gỡ quyền vĩnh viễn của <@${targetUserId}> và tháo vai trò <@&${existing.roleId}>. Vai trò sẽ tự động bị xóa hẳn nếu người này không Boost trong thời gian chờ.`,
    );
  }

  return successCard(
    "Đã gỡ quyền vĩnh viễn",
    `Đã gỡ quyền vĩnh viễn của <@${targetUserId}> (do vẫn đang Boost nên giữ lại vai trò theo quyền Booster).`,
  );
}

/**
 * Triggers an immediate manual sync of all non-permanent custom roles.
 */
export async function runManualRoleSync(
  invokerPermissions: string | undefined,
): Promise<InteractionReplyPayload> {
  if (!userIsAdmin(invokerPermissions)) {
    throw new PermissionError("Chỉ **Quản trị viên** mới có quyền chạy đồng bộ thủ công.");
  }

  const summary = await runCustomRolesSync();
  const lines = [
    `• **Đã kiểm tra:** ${summary.scanned} vai trò`,
    `• **Tạm tháo (hết Boost):** ${summary.detached}`,
    `• **Khôi phục (Boost lại):** ${summary.restored}`,
    `• **Đã xóa hẳn / dọn rác:** ${summary.deleted}`,
    `• **Lỗi:** ${summary.errors}`,
  ];

  return successCard("Đã hoàn tất đồng bộ vai trò", lines.join("\n"));
}
