import { serve } from "@hono/node-server";
import { getEnv } from "../src/core/config/env.js";
import app from "../src/index.js";

const port = Number(getEnv("PORT") ?? "3000");

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`Server listening at http://localhost:${info.port}`);
});
