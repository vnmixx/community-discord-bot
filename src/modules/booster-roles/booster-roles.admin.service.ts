import { ButtonStyle, ComponentType, type APIComponentInContainer } from "discord-api-types/v10";
import { env } from "../../core/config/env.js";
import { botCanManageRoles, userIsBooster } from "../../core/discord/permissions.js";
import {
  infoCard,
  successCard,
  type InteractionReplyPayload,
} from "../../core/discord/responses.js";
import {
  addMemberRole,
  getGuildMember,
  getGuildRoles,
  removeMemberRole,
  type GuildRoleWithColors,
} from "../../core/discord/rest.js";
import { ConflictError, NotFoundError, PermissionError } from "../../core/errors/app-error.js";
import {
  adminResultActionsRow,
  buildListRolesCard,
  buildMemberDetailCard,
} from "./booster-roles.admin-ui.js";
import { runCustomRolesSync } from "./booster-roles.job.js";
import {
  deleteCustomRole,
  getCustomRole,
  getCustomRoleByRoleId,
  listCustomRolesPage,
  markDetached,
  setRoleTypeGrant,
  type CustomRoleType,
  type RoleListFilter,
} from "./booster-roles.repo.js";
import {
  ADMIN_PANEL_PREFIX,
  assertAdmin,
  LIST_COMPONENT_PREFIX,
  LIST_PAGE_SIZE,
} from "./booster-roles.shared.js";

export interface GrantPermanentInput {
  guildId: string;
  appPermissions: string | undefined;
  invokerPermissions: string | undefined;
  targetUserId: string;
  targetRoleId?: string;
  actionsRow?: APIComponentInContainer;
}

export interface RevokePermanentInput {
  guildId: string;
  invokerPermissions: string | undefined;
  targetUserId: string;
  actionsRow?: APIComponentInContainer;
}

export interface ListCustomRolesInput {
  guildId: string;
  invokerPermissions: string | undefined;
  filter: RoleListFilter;
  page: number;
}

export interface MemberDetailInput {
  guildId: string;
  invokerPermissions: string | undefined;
  targetUserId: string;
  returnFilter: RoleListFilter;
  returnPage: number;
}

export interface SwitchRoleTypeInput extends MemberDetailInput {
  appPermissions: string | undefined;
  nextType: CustomRoleType;
}

/**
 * Fetches paginated custom roles with live Discord status and renders the list card.
 */
export async function listCustomRolesCard(
  input: ListCustomRolesInput,
): Promise<InteractionReplyPayload> {
  assertAdmin(input.invokerPermissions);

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

  if (items.length === 0) {
    return buildListRolesCard({
      filter: input.filter,
      page: safePage,
      totalPages,
      total,
      items: [],
      guildRoleMap: new Map(),
      guildMembers: [],
      now: Date.now(),
      graceMs: env.roleGracePeriodMs,
    });
  }

  const [guildRoles, guildMembers] = await Promise.all([
    getGuildRoles(input.guildId),
    Promise.all(items.map((record) => getGuildMember(input.guildId, record.userId))),
  ]);

  return buildListRolesCard({
    filter: input.filter,
    page: safePage,
    totalPages,
    total,
    items,
    guildRoleMap: new Map<string, GuildRoleWithColors>(guildRoles.map((r) => [r.id, r])),
    guildMembers,
    now: Date.now(),
    graceMs: env.roleGracePeriodMs,
  });
}

/**
 * Fetches a member's custom role record and Discord status, then renders the detail card.
 */
export async function getMemberAdminDetailCard(
  input: MemberDetailInput,
): Promise<InteractionReplyPayload> {
  assertAdmin(input.invokerPermissions);

  const [record, targetMember, guildRoles] = await Promise.all([
    getCustomRole(input.guildId, input.targetUserId),
    getGuildMember(input.guildId, input.targetUserId),
    getGuildRoles(input.guildId),
  ]);

  if (!record) {
    return infoCard(
      "Không tìm thấy dữ liệu",
      `Không còn dữ liệu vai trò riêng của <@${input.targetUserId}>.`,
      [
        {
          type: ComponentType.ActionRow,
          components: [
            {
              type: ComponentType.Button,
              style: ButtonStyle.Secondary,
              label: "Quay lại danh sách",
              custom_id: `${LIST_COMPONENT_PREFIX}${input.returnFilter}:${input.returnPage}:page`,
            },
          ],
        },
      ],
    );
  }

  return buildMemberDetailCard({
    record,
    isBoosting: targetMember ? userIsBooster(targetMember) : false,
    hasMember: targetMember !== null,
    guildRoleMap: new Map<string, GuildRoleWithColors>(guildRoles.map((r) => [r.id, r])),
    returnFilter: input.returnFilter,
    returnPage: input.returnPage,
    now: Date.now(),
    graceMs: env.roleGracePeriodMs,
  });
}

/**
 * Grants or revokes permanent status from the list detail view and returns a result card with navigation.
 */
export async function switchMemberRoleType(
  input: SwitchRoleTypeInput,
): Promise<InteractionReplyPayload> {
  assertAdmin(input.invokerPermissions);

  const actionsRow: APIComponentInContainer = {
    type: ComponentType.ActionRow,
    components: [
      {
        type: ComponentType.Button,
        style: ButtonStyle.Primary,
        label: "Xem lại chi tiết",
        custom_id: `${ADMIN_PANEL_PREFIX}detail:${input.targetUserId}:${input.returnFilter}:${input.returnPage}`,
      },
      {
        type: ComponentType.Button,
        style: ButtonStyle.Secondary,
        label: "Quay lại danh sách",
        custom_id: `${LIST_COMPONENT_PREFIX}${input.returnFilter}:${input.returnPage}:page`,
      },
      {
        type: ComponentType.Button,
        style: ButtonStyle.Secondary,
        label: "Quay lại bảng quản trị",
        custom_id: `${ADMIN_PANEL_PREFIX}home`,
      },
    ],
  };

  const existing = await getCustomRole(input.guildId, input.targetUserId);
  if (!existing) {
    return infoCard(
      "Không tìm thấy dữ liệu",
      `Không còn dữ liệu vai trò riêng của <@${input.targetUserId}>.`,
      [actionsRow],
    );
  }

  if (input.nextType === "permanent") {
    return grantPermanentRole({
      guildId: input.guildId,
      appPermissions: input.appPermissions,
      invokerPermissions: input.invokerPermissions,
      targetUserId: input.targetUserId,
      targetRoleId: existing.roleId ?? undefined,
      actionsRow,
    });
  }

  return revokePermanentRole({
    guildId: input.guildId,
    invokerPermissions: input.invokerPermissions,
    targetUserId: input.targetUserId,
    actionsRow,
  });
}

/**
 * Grants permanent custom role permission ("permanent" overrides "booster").
 */
export async function grantPermanentRole(
  input: GrantPermanentInput,
): Promise<InteractionReplyPayload> {
  const { guildId, appPermissions, invokerPermissions, targetUserId, targetRoleId } = input;
  assertAdmin(invokerPermissions);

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
      "Đã thêm vai trò vĩnh viễn",
      `Đã cấp vai trò riêng **vĩnh viễn** cho <@${targetUserId}> và liên kết với <@&${targetRoleId}>.`,
      [input.actionsRow ?? adminResultActionsRow("Thêm tiếp", "grant_open", ButtonStyle.Success)],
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
    "Đã thêm vai trò vĩnh viễn",
    `Đã thêm <@${targetUserId}> vào danh sách giữ vai trò riêng **vĩnh viễn**. Họ có thể dùng \`/role edit\` để tự tạo hoặc chỉnh vai trò bất kỳ lúc nào.`,
    [input.actionsRow ?? adminResultActionsRow("Thêm tiếp", "grant_open", ButtonStyle.Success)],
  );
}

/**
 * Revokes permanent custom role permission and starts grace-period cleanup if not boosting.
 */
export async function revokePermanentRole(
  input: RevokePermanentInput,
): Promise<InteractionReplyPayload> {
  const { guildId, invokerPermissions, targetUserId } = input;
  assertAdmin(invokerPermissions);

  const existing = await getCustomRole(guildId, targetUserId);
  if (!existing || existing.type !== "permanent") {
    return infoCard(
      "Chưa có vai trò vĩnh viễn",
      `<@${targetUserId}> hiện không nằm trong danh sách giữ vai trò riêng vĩnh viễn.`,
      [input.actionsRow ?? adminResultActionsRow("Chọn lại", "revoke_open", ButtonStyle.Danger)],
    );
  }

  if (!existing.roleId) {
    await deleteCustomRole(guildId, targetUserId);
    return successCard(
      "Đã gỡ vai trò vĩnh viễn",
      `Đã gỡ <@${targetUserId}> khỏi danh sách vai trò vĩnh viễn; dữ liệu đã được dọn vì chưa tạo vai trò.`,
      [input.actionsRow ?? adminResultActionsRow("Gỡ tiếp", "revoke_open", ButtonStyle.Danger)],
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
      "Đã gỡ và tháo vai trò",
      `Đã gỡ vai trò vĩnh viễn của <@${targetUserId}> và tháo <@&${existing.roleId}>. Vai trò sẽ tự động bị xóa hẳn nếu người này không Boost trong thời gian chờ.`,
      [input.actionsRow ?? adminResultActionsRow("Gỡ tiếp", "revoke_open", ButtonStyle.Danger)],
    );
  }

  return successCard(
    "Đã gỡ vai trò vĩnh viễn",
    `Đã gỡ chế độ vĩnh viễn của <@${targetUserId}>; vẫn giữ vai trò vì thành viên đang Boost.`,
    [input.actionsRow ?? adminResultActionsRow("Gỡ tiếp", "revoke_open", ButtonStyle.Danger)],
  );
}

/**
 * Triggers an immediate manual sync of all non-permanent custom roles.
 */
export async function runManualRoleSync(
  invokerPermissions: string | undefined,
): Promise<InteractionReplyPayload> {
  assertAdmin(invokerPermissions);

  const summary = await runCustomRolesSync();
  const lines = [
    `• **Đã kiểm tra:** ${summary.scanned} vai trò`,
    `• **Tạm tháo do hết Boost:** ${summary.detached}`,
    `• **Khôi phục khi Boost lại:** ${summary.restored}`,
    `• **Đã xóa hẳn / dọn rác:** ${summary.deleted}`,
    `• **Lỗi:** ${summary.errors}`,
  ];

  return successCard("Đã hoàn tất đồng bộ vai trò", lines.join("\n"), [
    adminResultActionsRow("Đồng bộ lại", "sync", ButtonStyle.Primary),
  ]);
}
