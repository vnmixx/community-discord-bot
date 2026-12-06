import { drizzle } from "drizzle-orm/libsql";
import { env } from "../core/config/env.js";
import { relations } from "./relations.js";

export const db = drizzle({
  connection: {
    url: env.tursoDatabaseUrl,
    authToken: env.tursoAuthToken,
  },
  relations,
});
