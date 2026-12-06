import type {
  APIChatInputApplicationCommandInteraction,
  APIMessageApplicationCommandInteraction,
  APIMessageComponentInteraction,
  APIModalInteractionResponseCallbackData,
  APIModalSubmitInteraction,
  ApplicationCommandType,
} from "discord-api-types/v10";
import type { InteractionReplyPayload } from "./responses.js";

export interface CommandDefinition {
  name: string;
  type: ApplicationCommandType.ChatInput;
  description: string;
  default_member_permissions: string | null;
  options: unknown[];
}

export interface MessageCommandDefinition {
  name: string;
  type: ApplicationCommandType.Message;
  default_member_permissions: string | null;
}

export type AnyCommandDefinition = CommandDefinition | MessageCommandDefinition;

export interface BotCommand {
  definition: CommandDefinition;
  openModal?: (
    interaction: APIChatInputApplicationCommandInteraction,
  ) => Promise<APIModalInteractionResponseCallbackData | null>;
  execute: (
    interaction: APIChatInputApplicationCommandInteraction,
  ) => Promise<InteractionReplyPayload>;
}

export interface BotMessageCommand {
  definition: MessageCommandDefinition;
  openModal?: (
    interaction: APIMessageApplicationCommandInteraction,
  ) => Promise<APIModalInteractionResponseCallbackData | null>;
  execute: (
    interaction: APIMessageApplicationCommandInteraction,
  ) => Promise<InteractionReplyPayload>;
}

export type AnyBotCommand = BotCommand | BotMessageCommand;

export interface BotComponentHandler {
  prefix: string;
  modalErrorReply?: "update_message" | "ephemeral_message";
  openModal?: (
    interaction: APIMessageComponentInteraction,
  ) => Promise<APIModalInteractionResponseCallbackData | null>;
  execute: (interaction: APIMessageComponentInteraction) => Promise<InteractionReplyPayload>;
}

export interface BotModalHandler {
  prefix: string;
  deferType?: "message_update" | "channel_ephemeral";
  execute: (interaction: APIModalSubmitInteraction) => Promise<InteractionReplyPayload | null>;
}
