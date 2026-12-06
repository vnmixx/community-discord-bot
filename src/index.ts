import { waitUntil } from "@vercel/functions";
import {
  ApplicationCommandType,
  InteractionResponseType,
  InteractionType,
  MessageFlags,
  type APIChatInputApplicationCommandInteraction,
  type APIInteraction,
  type APIMessageComponentInteraction,
} from "discord-api-types/v10";
import { verifyKey } from "discord-interactions";
import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { getEnv } from "./core/config/env.js";
import { getCommand, getComponentHandler } from "./core/discord/registry.js";
import { errorCard, type InteractionReplyPayload } from "./core/discord/responses.js";
import { editOriginalInteractionResponse } from "./core/discord/rest.js";
import { AppError } from "./core/errors/app-error.js";
import { mapErrorToUserReply } from "./core/errors/error-handler.js";
import { notifyCriticalError } from "./core/errors/error-notifier.js";
import { createLogger } from "./core/logger/logger.js";

const log = createLogger("http");

async function editSafe(
  appId: string,
  token: string,
  reply: InteractionReplyPayload,
): Promise<void> {
  try {
    await editOriginalInteractionResponse(appId, token, reply);
  } catch (replyError) {
    log.error("Failed to edit original interaction response", { err: replyError });
  }
}

/**
 * Dispatches an application command in the background and edits the deferred response.
 */
async function processCommand(
  interaction: APIChatInputApplicationCommandInteraction,
): Promise<void> {
  const command = getCommand(interaction.data.name);
  let reply: InteractionReplyPayload;

  if (!command) {
    reply = errorCard("Lệnh không hợp lệ", "Lệnh này hiện không được hỗ trợ.");
  } else {
    try {
      reply = await command.execute(interaction);
    } catch (error) {
      reply = await mapErrorToUserReply(error, {
        commandName: interaction.data.name,
        guildId: interaction.guild_id,
        userId: interaction.member?.user.id,
      });
    }
  }

  await editSafe(interaction.application_id, interaction.token, reply);
}

/**
 * Dispatches a message component (button/select) interaction and edits the message in place.
 */
async function processComponent(interaction: APIMessageComponentInteraction): Promise<void> {
  const customId = interaction.data.custom_id;
  const handler = getComponentHandler(customId);
  let reply: InteractionReplyPayload;

  if (!handler) {
    reply = errorCard("Thao tác không hợp lệ", "Nút bấm này không còn được hỗ trợ.");
  } else {
    try {
      reply = await handler.execute(interaction);
    } catch (error) {
      reply = await mapErrorToUserReply(error, {
        customId,
        guildId: interaction.guild_id,
        userId: interaction.member?.user.id,
      });
    }
  }

  await editSafe(interaction.application_id, interaction.token, reply);
}

export function createApp(): Hono {
  const app = new Hono();

  app.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json(
        { error: err.code, message: err.userMessage },
        err.httpStatus as ContentfulStatusCode,
      );
    }
    log.error("Unhandled HTTP error", { path: c.req.path, method: c.req.method, err });
    waitUntil(
      notifyCriticalError("Lỗi HTTP không xác định", err, {
        path: c.req.path,
        method: c.req.method,
      }),
    );
    return c.json({ error: "INTERNAL_ERROR", message: "Internal server error" }, 500);
  });

  app.get("/", (c) => {
    return c.json({
      service: "vnmixx-discord-bot",
      status: "ok",
    });
  });

  app.get("/api/health", (c) => {
    return c.json({ ok: true });
  });

  app.post("/api/interactions", async (c) => {
    log.debug("Incoming interactions POST");
    const publicKey = getEnv("DISCORD_PUBLIC_KEY");
    if (!publicKey) {
      return c.json({ error: "Missing DISCORD_PUBLIC_KEY" }, 500);
    }

    const signature = c.req.header("x-signature-ed25519");
    const timestamp = c.req.header("x-signature-timestamp");
    if (!signature || !timestamp) {
      return c.text("Missing signature headers", 401);
    }

    const rawBody = await c.req.text();
    const isValid = await verifyKey(rawBody, signature, timestamp, publicKey);
    if (!isValid) {
      log.warn("Invalid interaction signature (check DISCORD_PUBLIC_KEY)");
      return c.text("Invalid request signature", 401);
    }

    const interaction = JSON.parse(rawBody) as APIInteraction;

    if (interaction.type === InteractionType.Ping) {
      log.info("Verified PING -> returning PONG");
      return c.json({ type: InteractionResponseType.Pong });
    }

    if (
      interaction.type === InteractionType.ApplicationCommand &&
      interaction.data.type === ApplicationCommandType.ChatInput
    ) {
      const chatInteraction = interaction as APIChatInputApplicationCommandInteraction;
      waitUntil(processCommand(chatInteraction));

      return c.json({
        type: InteractionResponseType.DeferredChannelMessageWithSource,
        data: {
          flags: MessageFlags.Ephemeral,
        },
      });
    }

    if (interaction.type === InteractionType.MessageComponent) {
      const componentInteraction = interaction as APIMessageComponentInteraction;
      waitUntil(processComponent(componentInteraction));

      return c.json({
        type: InteractionResponseType.DeferredMessageUpdate,
      });
    }

    return c.json({ error: "Unsupported interaction type" }, 400);
  });

  return app;
}

const app = createApp();

export default app;
