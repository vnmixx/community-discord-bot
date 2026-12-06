import { drizzle } from "drizzle-orm/libsql";
import { env } from "../core/config/env.ts";
import { relations } from "./relations.ts";

export const db = drizzle({
  connection: {
    url: env.tursoDatabaseUrl,
    authToken: env.tursoAuthToken,
  },
  relations,
});
