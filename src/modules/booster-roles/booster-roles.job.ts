import { env } from "../../core/config/env.js";
import { userIsBooster } from "../../core/discord/permissions.js";
import {
  addMemberRole,
  deleteGuildRole,
  DiscordApiError,
  getGuildMember,
  getGuildRoles,
  removeMemberRole,
} from "../../core/discord/rest.js";
import { notifyCriticalError } from "../../core/errors/error-notifier.js";
import { createLogger } from "../../core/logger/logger.js";
import { sleep } from "../../core/utils/sleep.js";
import {
  deleteCustomRole,
  listBoosterRolesForSync,
  markDetached,
  markRestored,
} from "./booster-roles.repo.js";

const log = createLogger("sync-roles-job");

const API_PACE_DELAY_MS = 50;

export interface SyncSummary {
  scanned: number;
  detached: number;
  restored: number;
  deleted: number;
  errors: number;
}

/**
 * Synchronizes tracked custom roles: cleans up manually deleted roles, detaches unboosted members,
 * restores re-boosted members, and permanently deletes roles past the grace period.
 * "permanent" type records are never touched.
 */
export async function runCustomRolesSync(): Promise<SyncSummary> {
  const records = await listBoosterRolesForSync();
  const graceMs = env.roleGracePeriodMs;
  const summary: SyncSummary = {
    scanned: records.length,
    detached: 0,
    restored: 0,
    deleted: 0,
    errors: 0,
  };

  if (records.length === 0) {
    return summary;
  }

  // Cache live guild role IDs per guild so manually deleted roles are cleaned up cleanly.
  const guildRoleIdsCache = new Map<string, Set<string>>();

  for (const [i, record] of records.entries()) {
    try {
      if (!record.roleId) {
        await deleteCustomRole(record.guildId, record.userId);
        summary.deleted += 1;
        continue;
      }

      let liveRoleIds = guildRoleIdsCache.get(record.guildId);
      if (!liveRoleIds) {
        const roles = await getGuildRoles(record.guildId);
        liveRoleIds = new Set(roles.map((r) => r.id));
        guildRoleIdsCache.set(record.guildId, liveRoleIds);
      }

      if (!liveRoleIds.has(record.roleId)) {
        await deleteCustomRole(record.guildId, record.userId);
        summary.deleted += 1;
        continue;
      }

      const now = Date.now();
      const member = await getGuildMember(record.guildId, record.userId);
      let effectiveDetachedAt = record.detachedAt;

      if (member === null) {
        if (effectiveDetachedAt === null) {
          effectiveDetachedAt = now;
          await markDetached(record.guildId, record.userId, now);
          summary.detached += 1;
        }
      } else if (userIsBooster(member)) {
        if (effectiveDetachedAt !== null) {
          try {
            await addMemberRole(record.guildId, record.userId, record.roleId);
            await markRestored(record.guildId, record.userId);
            effectiveDetachedAt = null;
            summary.restored += 1;
          } catch (error) {
            if (error instanceof DiscordApiError && error.isUnknownResource()) {
              await deleteCustomRole(record.guildId, record.userId);
              summary.deleted += 1;
              continue;
            }
            throw error;
          }
        }
      } else if (effectiveDetachedAt === null) {
        await removeMemberRole(record.guildId, record.userId, record.roleId);
        effectiveDetachedAt = now;
        await markDetached(record.guildId, record.userId, now);
        summary.detached += 1;
      }

      if (effectiveDetachedAt !== null && now - effectiveDetachedAt >= graceMs) {
        await deleteGuildRole(record.guildId, record.roleId);
        await deleteCustomRole(record.guildId, record.userId);
        summary.deleted += 1;
      }

      if (i < records.length - 1) {
        await sleep(API_PACE_DELAY_MS);
      }
    } catch (error) {
      summary.errors += 1;
      log.error("Failed to sync custom role record", {
        guildId: record.guildId,
        userId: record.userId,
        err: error,
      });
      await notifyCriticalError("Lỗi Cron đồng bộ vai trò", error, {
        guildId: record.guildId,
        userId: record.userId,
      });
    }
  }

  return summary;
}
