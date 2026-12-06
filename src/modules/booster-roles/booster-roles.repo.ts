import { and, count, desc, eq, sql } from "drizzle-orm";
import { db } from "../../db/client.js";
import { customRoles, type CustomRoleRecord, type CustomRoleType } from "./booster-roles.schema.js";

export type { CustomRoleRecord, CustomRoleType };

/**
 * Fetches the custom role record for a user within a guild, if present.
 */
export async function getCustomRole(
  guildId: string,
  userId: string,
): Promise<CustomRoleRecord | null> {
  const row = await db.query.customRoles.findFirst({
    where: { guildId, userId },
  });

  return row ?? null;
}

/**
 * Finds the custom role record that owns a given Discord role ID, if any.
 */
export async function getCustomRoleByRoleId(
  guildId: string,
  roleId: string,
): Promise<CustomRoleRecord | null> {
  const row = await db.query.customRoles.findFirst({
    where: { guildId, roleId },
  });

  return row ?? null;
}

/**
 * Inserts or updates a user's custom role record.
 */
export async function upsertCustomRole(input: {
  guildId: string;
  userId: string;
  roleId: string | null;
  type?: CustomRoleType;
  detachedAt?: number | null;
}): Promise<void> {
  const now = Date.now();
  const type = input.type ?? "booster";
  const detachedAt = input.detachedAt ?? null;

  await db
    .insert(customRoles)
    .values({
      guildId: input.guildId,
      userId: input.userId,
      roleId: input.roleId,
      type,
      detachedAt,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [customRoles.guildId, customRoles.userId],
      set: {
        roleId: input.roleId,
        type,
        detachedAt,
        updatedAt: now,
      },
    });
}

/**
 * Sets a member's custom role type ("permanent" or "booster") for /role-grant.
 * When upgrading to "permanent", existing roleId is preserved unless explicitly overridden.
 */
export async function setRoleTypeGrant(input: {
  guildId: string;
  userId: string;
  type: CustomRoleType;
  roleId?: string | null;
}): Promise<void> {
  const now = Date.now();

  await db
    .insert(customRoles)
    .values({
      guildId: input.guildId,
      userId: input.userId,
      roleId: input.roleId ?? null,
      type: input.type,
      detachedAt: null,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [customRoles.guildId, customRoles.userId],
      set: {
        ...(input.roleId !== undefined ? { roleId: input.roleId } : {}),
        type: input.type,
        detachedAt: input.type === "permanent" ? null : sql`${customRoles.detachedAt}`,
        updatedAt: now,
      },
    });
}

/**
 * Marks a role as detached (unboosted or permanent grant removed) to start grace period countdown.
 */
export async function markDetached(
  guildId: string,
  userId: string,
  detachedAt = Date.now(),
): Promise<void> {
  await db
    .update(customRoles)
    .set({
      detachedAt,
      updatedAt: Date.now(),
    })
    .where(and(eq(customRoles.guildId, guildId), eq(customRoles.userId, userId)));
}

/**
 * Clears detached_at when a member re-boosts and their role is re-attached.
 */
export async function markRestored(guildId: string, userId: string): Promise<void> {
  await db
    .update(customRoles)
    .set({
      detachedAt: null,
      updatedAt: Date.now(),
    })
    .where(and(eq(customRoles.guildId, guildId), eq(customRoles.userId, userId)));
}

/**
 * Deletes a custom role tracking record from the database.
 */
export async function deleteCustomRole(guildId: string, userId: string): Promise<void> {
  await db
    .delete(customRoles)
    .where(and(eq(customRoles.guildId, guildId), eq(customRoles.userId, userId)));
}

/**
 * Lists all "booster" type records for periodic boost status and grace-period cleanup.
 */
export async function listBoosterRolesForSync(): Promise<CustomRoleRecord[]> {
  return db.query.customRoles.findMany({
    where: { type: "booster" },
  });
}

export type RoleListFilter = "all" | CustomRoleType;

/**
 * Returns a paginated slice of custom roles for a guild along with total record count.
 */
export async function listCustomRolesPage(input: {
  guildId: string;
  filter: RoleListFilter;
  page: number;
  pageSize: number;
}): Promise<{ items: CustomRoleRecord[]; total: number }> {
  const whereCondition =
    input.filter === "all"
      ? eq(customRoles.guildId, input.guildId)
      : and(eq(customRoles.guildId, input.guildId), eq(customRoles.type, input.filter));

  const [countRows, items] = await Promise.all([
    db.select({ total: count() }).from(customRoles).where(whereCondition),
    db
      .select()
      .from(customRoles)
      .where(whereCondition)
      .orderBy(desc(customRoles.updatedAt))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize),
  ]);

  return {
    items,
    total: Number(countRows[0]?.total ?? 0),
  };
}
