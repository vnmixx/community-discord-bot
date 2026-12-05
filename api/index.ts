import { Hono } from "hono";

const app = new Hono();

app.get("/", (c) => {
  return c.json({
    message: "Hello World from vnmixx-discord-bot!",
    runtime: `Bun ${Bun.version}`,
  });
});

app.get("/api/health", (c) => {
  return c.json({ ok: true });
});

export default app;
