import { and, count, desc, eq, ne, sql } from "drizzle-orm";
import { db } from "../../db/client.js";
import {
  confessionConfigs,
  confessionReplies,
  confessions,
  type ConfessionConfigRecord,
  type ConfessionMode,
  type ConfessionRecord,
  type ConfessionReplyRecord,
  type ConfessionStatus,
} from "./confessions.schema.js";
import type { ConfessionStatusFilter } from "./confessions.shared.js";

export type {
  ConfessionConfigRecord,
  ConfessionMode,
  ConfessionRecord,
  ConfessionReplyRecord,
  ConfessionStatus,
};

/**
 * Fetches the confession configuration for a guild, or returns null if not set up yet.
 */
export async function getConfessionConfig(guildId: string): Promise<ConfessionConfigRecord | null> {
  const rows = await db
    .select()
    .from(confessionConfigs)
    .where(eq(confessionConfigs.guildId, guildId))
    .limit(1);

  return rows[0] ?? null;
}

/**
 * Inserts or updates the confession configuration for a guild.
 */
export async function upsertConfessionConfig(input: {
  guildId: string;
  forumChannelId: string;
  reviewChannelId: string;
  nextNumber?: number;
}): Promise<ConfessionConfigRecord> {
  const now = Date.now();
  const nextNumber = input.nextNumber ?? 1;

  const rows = await db
    .insert(confessionConfigs)
    .values({
      guildId: input.guildId,
      forumChannelId: input.forumChannelId,
      reviewChannelId: input.reviewChannelId,
      nextNumber,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [confessionConfigs.guildId],
      set: {
        forumChannelId: input.forumChannelId,
        reviewChannelId: input.reviewChannelId,
        ...(input.nextNumber !== undefined ? { nextNumber: input.nextNumber } : {}),
        updatedAt: now,
      },
    })
    .returning();

  return rows[0]!;
}

/**
 * Updates the pinned panel thread ID stored in the guild's confession config.
 */
export async function updateConfessionPanelThreadId(
  guildId: string,
  panelThreadId: string | null,
): Promise<void> {
  await db
    .update(confessionConfigs)
    .set({
      panelThreadId,
      updatedAt: Date.now(),
    })
    .where(eq(confessionConfigs.guildId, guildId));
}

/**
 * Updates the next confession sequence number for a guild.
 */
export async function updateConfessionNextNumber(
  guildId: string,
  nextNumber: number,
): Promise<void> {
  await db
    .update(confessionConfigs)
    .set({
      nextNumber,
      updatedAt: Date.now(),
    })
    .where(eq(confessionConfigs.guildId, guildId));
}

/**
 * Atomically reserves and returns the next confession sequence number for publication.
 */
export async function allocateNextConfessionNumber(guildId: string): Promise<number | null> {
  const rows = await db
    .update(confessionConfigs)
    .set({
      nextNumber: sql`${confessionConfigs.nextNumber} + 1`,
      updatedAt: Date.now(),
    })
    .where(eq(confessionConfigs.guildId, guildId))
    .returning({ nextNumber: confessionConfigs.nextNumber });

  const updatedNext = rows[0]?.nextNumber;
  return updatedNext !== undefined ? updatedNext - 1 : null;
}

/**
 * Releases a newly allocated confession number if Forum thread creation failed immediately after.
 */
export async function releaseAllocatedConfessionNumber(
  guildId: string,
  assignedNumber: number,
): Promise<void> {
  await db
    .update(confessionConfigs)
    .set({
      nextNumber: assignedNumber,
      updatedAt: Date.now(),
    })
    .where(
      and(
        eq(confessionConfigs.guildId, guildId),
        eq(confessionConfigs.nextNumber, assignedNumber + 1),
      ),
    );
}

/**
 * Creates a new pending confession row and returns the inserted record with its queue ID.
 */
export async function createPendingConfession(input: {
  guildId: string;
  authorId: string;
  mode: ConfessionMode;
  content: string;
  hasImage: boolean;
}): Promise<ConfessionRecord> {
  const now = Date.now();
  const rows = await db
    .insert(confessions)
    .values({
      guildId: input.guildId,
      authorId: input.authorId,
      mode: input.mode,
      status: "pending",
      content: input.content,
      hasImage: input.hasImage,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  return rows[0]!;
}

/**
 * Stores the review channel message ID on a pending confession.
 */
export async function setConfessionReviewMessageId(
  guildId: string,
  confessionId: number,
  reviewMessageId: string,
): Promise<void> {
  await db
    .update(confessions)
    .set({
      reviewMessageId,
      updatedAt: Date.now(),
    })
    .where(and(eq(confessions.guildId, guildId), eq(confessions.id, confessionId)));
}

/**
 * Fetches a single confession by queue ID within a guild.
 */
export async function getConfessionById(
  guildId: string,
  confessionId: number,
): Promise<ConfessionRecord | null> {
  const rows = await db
    .select()
    .from(confessions)
    .where(and(eq(confessions.guildId, guildId), eq(confessions.id, confessionId)))
    .limit(1);

  return rows[0] ?? null;
}

/**
 * Fetches a published confession by its public sequence number (#34, #35...) within a guild.
 */
export async function getApprovedConfessionByNumber(
  guildId: string,
  confessionNumber: number,
): Promise<ConfessionRecord | null> {
  const rows = await db
    .select()
    .from(confessions)
    .where(
      and(
        eq(confessions.guildId, guildId),
        eq(confessions.confessionNumber, confessionNumber),
        eq(confessions.status, "approved"),
      ),
    )
    .limit(1);

  return rows[0] ?? null;
}

/**
 * Fetches a published confession by its Forum thread ID within a guild.
 */
export async function getApprovedConfessionByThreadId(
  guildId: string,
  forumThreadId: string,
): Promise<ConfessionRecord | null> {
  const rows = await db
    .select()
    .from(confessions)
    .where(
      and(
        eq(confessions.guildId, guildId),
        eq(confessions.forumThreadId, forumThreadId),
        eq(confessions.status, "approved"),
      ),
    )
    .limit(1);

  return rows[0] ?? null;
}

/**
 * Atomically transitions a non-approved confession to approved to prevent double-publishing races.
 */
export async function claimConfessionForApproval(
  guildId: string,
  confessionId: number,
  adminUserId: string,
): Promise<ConfessionRecord | null> {
  const now = Date.now();
  const rows = await db
    .update(confessions)
    .set({
      status: "approved",
      reviewedBy: adminUserId,
      rejectReason: null,
      reviewedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(confessions.guildId, guildId),
        eq(confessions.id, confessionId),
        ne(confessions.status, "approved"),
      ),
    )
    .returning();

  return rows[0] ?? null;
}

/**
 * Stores the published confession number and Forum thread ID after Discord thread creation succeeds.
 */
export async function finalizeConfessionApproval(
  guildId: string,
  confessionId: number,
  confessionNumber: number,
  forumThreadId: string,
): Promise<ConfessionRecord | null> {
  const rows = await db
    .update(confessions)
    .set({
      confessionNumber,
      forumThreadId,
      updatedAt: Date.now(),
    })
    .where(and(eq(confessions.guildId, guildId), eq(confessions.id, confessionId)))
    .returning();

  return rows[0] ?? null;
}

/**
 * Reverts a claimed approval if Discord API thread creation failed.
 */
export async function revertConfessionApproval(
  guildId: string,
  confessionId: number,
  previous: Pick<ConfessionRecord, "status" | "reviewedBy" | "rejectReason" | "reviewedAt">,
): Promise<void> {
  await db
    .update(confessions)
    .set({
      status: previous.status,
      reviewedBy: previous.reviewedBy,
      rejectReason: previous.rejectReason,
      reviewedAt: previous.reviewedAt,
      updatedAt: Date.now(),
    })
    .where(and(eq(confessions.guildId, guildId), eq(confessions.id, confessionId)));
}

/**
 * Marks a non-approved confession as rejected with an optional reason.
 */
export async function rejectConfession(
  guildId: string,
  confessionId: number,
  adminUserId: string,
  rejectReason: string | null,
): Promise<ConfessionRecord | null> {
  const now = Date.now();
  const rows = await db
    .update(confessions)
    .set({
      status: "rejected",
      reviewedBy: adminUserId,
      rejectReason,
      reviewedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(confessions.guildId, guildId),
        eq(confessions.id, confessionId),
        ne(confessions.status, "approved"),
      ),
    )
    .returning();

  return rows[0] ?? null;
}

/**
 * Counts how many pending confessions exist in a guild.
 */
export async function countPendingConfessions(guildId: string): Promise<number> {
  const rows = await db
    .select({ total: count() })
    .from(confessions)
    .where(and(eq(confessions.guildId, guildId), eq(confessions.status, "pending")));

  return Number(rows[0]?.total ?? 0);
}

/**
 * Returns a paginated slice of confessions submitted by a specific member.
 */
export async function listMemberConfessionsPage(input: {
  guildId: string;
  authorId: string;
  filter: ConfessionStatusFilter;
  page: number;
  pageSize: number;
}): Promise<{ items: ConfessionRecord[]; total: number }> {
  const baseCond = and(
    eq(confessions.guildId, input.guildId),
    eq(confessions.authorId, input.authorId),
  );
  const whereCondition =
    input.filter === "all" ? baseCond : and(baseCond, eq(confessions.status, input.filter));

  const [countRows, items] = await Promise.all([
    db.select({ total: count() }).from(confessions).where(whereCondition),
    db
      .select()
      .from(confessions)
      .where(whereCondition)
      .orderBy(desc(confessions.createdAt), desc(confessions.id))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize),
  ]);

  return {
    items,
    total: Number(countRows[0]?.total ?? 0),
  };
}

/**
 * Returns a paginated slice of all confessions in a guild for admin management.
 */
export async function listAdminConfessionsPage(input: {
  guildId: string;
  filter: ConfessionStatusFilter;
  page: number;
  pageSize: number;
}): Promise<{ items: ConfessionRecord[]; total: number }> {
  const whereCondition =
    input.filter === "all"
      ? eq(confessions.guildId, input.guildId)
      : and(eq(confessions.guildId, input.guildId), eq(confessions.status, input.filter));

  const [countRows, items] = await Promise.all([
    db.select({ total: count() }).from(confessions).where(whereCondition),
    db
      .select()
      .from(confessions)
      .where(whereCondition)
      .orderBy(desc(confessions.createdAt), desc(confessions.id))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize),
  ]);

  return {
    items,
    total: Number(countRows[0]?.total ?? 0),
  };
}

/**
 * Records an anonymous comment or targeted reply posted to an approved confession thread.
 */
export async function createConfessionReply(input: {
  confessionId: number;
  authorId: string;
  content: string;
  messageId: string;
  replyToMessageId: string | null;
  hasImage: boolean;
}): Promise<ConfessionReplyRecord> {
  const rows = await db
    .insert(confessionReplies)
    .values({
      confessionId: input.confessionId,
      authorId: input.authorId,
      content: input.content,
      messageId: input.messageId,
      replyToMessageId: input.replyToMessageId,
      hasImage: input.hasImage,
      createdAt: Date.now(),
    })
    .returning();

  return rows[0]!;
}
