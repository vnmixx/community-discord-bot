import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const confessionConfigs = sqliteTable("confession_configs", {
  guildId: text("guild_id").primaryKey(),
  forumChannelId: text("forum_channel_id").notNull(),
  reviewChannelId: text("review_channel_id").notNull(),
  panelThreadId: text("panel_thread_id"),
  nextNumber: integer("next_number").notNull().default(1),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const confessions = sqliteTable(
  "confessions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    guildId: text("guild_id").notNull(),
    authorId: text("author_id").notNull(),
    mode: text("mode", { enum: ["anonymous", "public"] }).notNull(),
    status: text("status", { enum: ["pending", "approved", "rejected"] })
      .notNull()
      .default("pending"),
    confessionNumber: integer("confession_number"),
    content: text("content").notNull(),
    hasImage: integer("has_image", { mode: "boolean" }).notNull().default(false),
    reviewMessageId: text("review_message_id"),
    forumThreadId: text("forum_thread_id"),
    reviewedBy: text("reviewed_by"),
    rejectReason: text("reject_reason"),
    reviewedAt: integer("reviewed_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("idx_cfs_guild_status").on(table.guildId, table.status, table.createdAt),
    index("idx_cfs_guild_author").on(table.guildId, table.authorId, table.createdAt),
    index("idx_cfs_guild_thread").on(table.guildId, table.forumThreadId),
    uniqueIndex("uniq_cfs_guild_number").on(table.guildId, table.confessionNumber),
  ],
);

export const confessionReplies = sqliteTable(
  "confession_replies",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    confessionId: integer("confession_id")
      .notNull()
      .references(() => confessions.id, { onDelete: "cascade" }),
    authorId: text("author_id").notNull(),
    content: text("content").notNull(),
    messageId: text("message_id").notNull(),
    replyToMessageId: text("reply_to_message_id"),
    hasImage: integer("has_image", { mode: "boolean" }).notNull().default(false),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [index("idx_cfs_replies_confession").on(table.confessionId, table.createdAt)],
);

export type ConfessionMode = "anonymous" | "public";
export type ConfessionStatus = "pending" | "approved" | "rejected";
export type ConfessionConfigRecord = typeof confessionConfigs.$inferSelect;
export type ConfessionRecord = typeof confessions.$inferSelect;
export type ConfessionReplyRecord = typeof confessionReplies.$inferSelect;
