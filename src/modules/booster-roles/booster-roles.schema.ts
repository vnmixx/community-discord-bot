import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const customRoles = sqliteTable(
  "custom_roles",
  {
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    roleId: text("role_id"),
    type: text("type", { enum: ["booster", "permanent"] })
      .notNull()
      .default("booster"),
    detachedAt: integer("detached_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.guildId, table.userId] }),
    index("idx_custom_roles_cleanup").on(table.type, table.detachedAt),
  ],
);

export type CustomRoleType = "booster" | "permanent";
export type CustomRoleRecord = typeof customRoles.$inferSelect;
export type NewCustomRoleRecord = typeof customRoles.$inferInsert;
