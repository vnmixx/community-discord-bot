import {
  ComponentType,
  type APIComponentInContainer,
  type APIModalInteractionResponseCallbackData,
} from "discord-api-types/v10";
import {
  botCanManageRoles,
  buildNewRolePositionUpdates,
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
import { NotFoundError, PermissionError, ValidationError } from "../../core/errors/app-error.js";
import {
  fetchAttachmentAsDataUri,
  formatHexColor,
  getBlockedRoleNameReason,
  parseHexColor,
  validateRoleName,
  type AttachmentLike,
} from "../../core/utils/validators.js";
import {
  buildMemberEditModal,
  buildMemberPanelCard,
  memberResultActionsRow,
} from "./booster-roles.member-ui.js";
import {
  getCustomRole,
  markDetached,
  upsertCustomRole,
  type CustomRoleRecord,
  type CustomRoleType,
} from "./booster-roles.repo.js";
import {
  getRoleIconUrl,
  ROLE_TYPE_LABELS,
  type ClearTarget,
  type GuildMemberContext,
} from "./booster-roles.shared.js";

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
        ? `${formatHexColor(primary)} → ${formatHexColor(secondary)}, 2 màu`
        : formatHexColor(primary);

  const lines = [`• **Vai trò:** <@&${role.id}>`, `• **Màu sắc:** ${colorText}`];
  if (roleType) {
    lines.push(`• **Loại:** ${ROLE_TYPE_LABELS[roleType]}`);
  }

  const description = lines.join("\n");
  const thumbnailUrl = getRoleIconUrl(role);
  const extraComponents: APIComponentInContainer[] = [];
  if (notices && notices.length > 0) {
    extraComponents.push({ type: ComponentType.TextDisplay, content: notices.join("\n") });
  }
  extraComponents.push(memberResultActionsRow());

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

/**
 * Displays the invoking member's /role panel with current role status and action buttons.
 */
export async function getMemberRolePanel(input: RoleInfoInput): Promise<InteractionReplyPayload> {
  const { guildId, appPermissions, member } = input;
  const userId = member.user.id;
  const { record, roleType } = await ensureEligibleMember(guildId, appPermissions, member);

  if (!record?.roleId) {
    return buildMemberPanelCard({ roleType });
  }

  const roles = await getGuildRoles(guildId);
  const existingRole = roles.find((r) => r.id === record.roleId);
  if (!existingRole) {
    return buildMemberPanelCard({ roleType });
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
  }

  return buildMemberPanelCard({ role: existingRole, roleType });
}

/**
 * Builds the pre-filled edit/create modal for an eligible member.
 */
export async function getMemberEditModalData(
  input: RoleInfoInput,
): Promise<APIModalInteractionResponseCallbackData> {
  const { guildId, appPermissions, member } = input;
  const { record } = await ensureEligibleMember(guildId, appPermissions, member);

  if (!record?.roleId) {
    return buildMemberEditModal();
  }

  const roles = await getGuildRoles(guildId);
  const existingRole = roles.find((r) => r.id === record.roleId);
  return buildMemberEditModal(existingRole);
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
      skippedNotices.push("Đã bỏ qua **màu thứ 2** vì máy chủ chưa mở khóa tính năng **2 màu**.");
    }
    if (needsIconFeature && !features.has("ROLE_ICONS")) {
      skipIcon = true;
      skippedNotices.push(
        "Đã bỏ qua **ảnh biểu tượng** vì máy chủ chưa mở khóa tính năng **biểu tượng vai trò**.",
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

  const positionUpdates = buildNewRolePositionUpdates(
    roles,
    newRole,
    appId,
    botMember?.roles ?? [],
  );
  await Promise.all([
    positionUpdates.length > 0
      ? modifyGuildRolePositions(guildId, positionUpdates).catch((posError: unknown) => {
          if (!(posError instanceof DiscordApiError && posError.isMissingPermissions())) {
            throw posError;
          }
        })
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
      return infoCard("Không có màu phụ", "Vai trò của bạn hiện không bật chế độ 2 màu.", [
        memberResultActionsRow(),
      ]);
    }
    patchPayload.colors = { primary_color: primary, secondary_color: null };
  } else if (target === "colors") {
    patchPayload.colors = { primary_color: 0, secondary_color: null };
  } else if (target === "icon") {
    if (!existingRole.icon) {
      return infoCard("Không có biểu tượng", "Vai trò của bạn hiện chưa gắn ảnh biểu tượng.", [
        memberResultActionsRow(),
      ]);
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
