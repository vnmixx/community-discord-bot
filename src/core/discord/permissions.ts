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

/**
 * Computes the target hierarchy position immediately above the default @Server Booster role,
 * staying strictly below the bot's highest role.
 */
export function findTargetRolePosition(
  roles: APIRole[],
  botUserId: string,
  botMemberRoleIds: string[] = [],
): number | null {
  const botRoleSet = new Set(botMemberRoleIds);
  const botRoles = roles.filter(
    (role) => role.tags?.bot_id === botUserId || botRoleSet.has(role.id),
  );
  const botTopPosition = Math.max(0, ...botRoles.map((role) => role.position));

  if (botTopPosition <= 1) {
    return null;
  }

  const boosterRole = roles.find(
    (role) => role.tags !== undefined && "premium_subscriber" in role.tags,
  );

  if (boosterRole && boosterRole.position < botTopPosition) {
    return boosterRole.position + 1 < botTopPosition
      ? boosterRole.position + 1
      : boosterRole.position;
  }

  return botTopPosition - 1;
}
