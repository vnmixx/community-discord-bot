import type { APIRole } from "discord-api-types/v10";

export const PERMISSION_ADMINISTRATOR = 1n << 3n;
export const PERMISSION_MANAGE_ROLES = 1n << 28n;

/**
 * Checks whether a serialized Discord permission bitfield contains the requested flag.
 */
export function hasPermission(bitfield: string | undefined, flag: bigint): boolean {
  if (!bitfield) {
    return false;
  }
  const perms = BigInt(bitfield);
  return (perms & flag) !== 0n;
}

/**
 * Returns true if the bot holds ADMINISTRATOR or MANAGE_ROLES in the interaction context.
 */
export function botCanManageRoles(appPermissions: string | undefined): boolean {
  return (
    hasPermission(appPermissions, PERMISSION_ADMINISTRATOR) ||
    hasPermission(appPermissions, PERMISSION_MANAGE_ROLES)
  );
}

/**
 * Returns true if the invoking user holds ADMINISTRATOR permission.
 */
export function userIsAdmin(memberPermissions: string | undefined): boolean {
  return hasPermission(memberPermissions, PERMISSION_ADMINISTRATOR);
}

/**
 * Returns true if the guild member is currently boosting the server.
 */
export function userIsBooster(member: { premium_since?: string | null } | undefined): boolean {
  return Boolean(member?.premium_since);
}

export interface RolePositionUpdate {
  id: string;
  position: number;
}

/**
 * Computes position updates to place a newly created role directly above @Server Booster
 * (accounting for the +1 shift caused by inserting newRole) while staying below the bot's top role.
 */
export function buildNewRolePositionUpdates(
  rolesBeforeCreate: APIRole[],
  newRole: Pick<APIRole, "id" | "position">,
  botUserId: string,
  botMemberRoleIds: string[] = [],
): RolePositionUpdate[] {
  const shiftedRoles = rolesBeforeCreate.map((role) => ({
    ...role,
    position: role.position >= newRole.position ? role.position + 1 : role.position,
  }));

  const botRoleSet = new Set(botMemberRoleIds);
  const botTopPosition = Math.max(
    0,
    ...shiftedRoles
      .filter((role) => role.tags?.bot_id === botUserId || botRoleSet.has(role.id))
      .map((role) => role.position),
  );

  if (botTopPosition <= newRole.position) {
    return [];
  }

  const boosterRole = shiftedRoles.find(
    (role) => role.tags !== undefined && "premium_subscriber" in role.tags,
  );

  if (boosterRole && boosterRole.position < botTopPosition) {
    if (boosterRole.position <= newRole.position) {
      return [];
    }
    return [
      { id: newRole.id, position: boosterRole.position },
      { id: boosterRole.id, position: boosterRole.position - 1 },
    ];
  }

  const targetPos = botTopPosition - 1;
  if (targetPos <= newRole.position) {
    return [];
  }

  const anchorRole = shiftedRoles.find((role) => role.position === targetPos);
  if (anchorRole && anchorRole.id !== newRole.id) {
    return [
      { id: newRole.id, position: targetPos },
      { id: anchorRole.id, position: targetPos - 1 },
    ];
  }

  return [{ id: newRole.id, position: targetPos }];
}
