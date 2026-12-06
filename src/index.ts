import { waitUntil } from "@vercel/functions";
import {
  ApplicationCommandType,
  InteractionResponseType,
  InteractionType,
  MessageFlags,
  type APIChatInputApplicationCommandInteraction,
  type APIInteraction,
  type APIMessageComponentInteraction,
  type APIModalSubmitInteraction,
} from "discord-api-types/v10";
import { verifyKey } from "discord-interactions";
import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { getEnv } from "./core/config/env.js";
import { getCommand, getComponentHandler, getModalHandler } from "./core/discord/registry.js";
import { errorCard, type InteractionReplyPayload } from "./core/discord/responses.js";
import { editOriginalInteractionResponse } from "./core/discord/rest.js";
import { AppError } from "./core/errors/app-error.js";
import { mapErrorToUserReply, type ErrorContext } from "./core/errors/error-handler.js";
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

async function executeDeferredInteraction(
  interaction:
    | APIChatInputApplicationCommandInteraction
    | APIMessageComponentInteraction
    | APIModalSubmitInteraction,
  context: Omit<ErrorContext, "guildId" | "userId">,
  run: () => Promise<InteractionReplyPayload> | InteractionReplyPayload,
): Promise<void> {
  let reply: InteractionReplyPayload;
  try {
    reply = await run();
  } catch (error) {
    reply = await mapErrorToUserReply(error, {
      ...context,
      guildId: interaction.guild_id,
      userId: interaction.member?.user.id,
    });
  }

  await editSafe(interaction.application_id, interaction.token, reply);
}

/**
 * Dispatches an application command in the background and edits the deferred response.
 */
async function processCommand(
  interaction: APIChatInputApplicationCommandInteraction,
): Promise<void> {
  const command = getCommand(interaction.data.name);

  await executeDeferredInteraction(interaction, { commandName: interaction.data.name }, () =>
    command
      ? command.execute(interaction)
      : errorCard("Lệnh không hợp lệ", "Lệnh này hiện không được hỗ trợ."),
  );
}

/**
 * Dispatches a message component (button/select) interaction and edits the message in place.
 */
async function processComponent(interaction: APIMessageComponentInteraction): Promise<void> {
  const customId = interaction.data.custom_id;
  const handler = getComponentHandler(customId);

  await executeDeferredInteraction(interaction, { customId }, () =>
    handler
      ? handler.execute(interaction)
      : errorCard("Thao tác không hợp lệ", "Nút bấm này không còn được hỗ trợ."),
  );
}

/**
 * Dispatches a modal submission interaction and edits the source message in place.
 */
async function processModal(interaction: APIModalSubmitInteraction): Promise<void> {
  const customId = interaction.data.custom_id;
  const handler = getModalHandler(customId);

  await executeDeferredInteraction(interaction, { customId }, () =>
    handler
      ? handler.execute(interaction)
      : errorCard("Biểu mẫu không hợp lệ", "Biểu mẫu này không còn được hỗ trợ."),
  );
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
      const handler = getComponentHandler(componentInteraction.data.custom_id);
      if (handler?.openModal) {
        try {
          const modalData = await handler.openModal(componentInteraction);
          if (modalData) {
            return c.json({
              type: InteractionResponseType.Modal,
              data: modalData,
            });
          }
        } catch (error) {
          const reply = await mapErrorToUserReply(error, {
            customId: componentInteraction.data.custom_id,
            guildId: componentInteraction.guild_id,
            userId: componentInteraction.member?.user.id,
          });
          return c.json({
            type: InteractionResponseType.UpdateMessage,
            data: reply,
          });
        }
      }

      waitUntil(processComponent(componentInteraction));

      return c.json({
        type: InteractionResponseType.DeferredMessageUpdate,
      });
    }

    if (interaction.type === InteractionType.ModalSubmit) {
      const modalInteraction = interaction as APIModalSubmitInteraction;
      waitUntil(processModal(modalInteraction));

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
