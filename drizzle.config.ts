import { defineConfig } from "drizzle-kit";

export default defineConfig({
  out: "./drizzle",
  schema: "./src/db/schema/index.ts",
  dialect: "turso",
  tablesFilter: ["!__turso*"],
  dbCredentials: {
    url: process.env.TURSO_DATABASE_URL?.trim() || "file:local.db",
    authToken: process.env.TURSO_AUTH_TOKEN?.trim() || undefined,
  },
});
