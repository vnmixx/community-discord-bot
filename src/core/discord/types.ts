import type {
  APIChatInputApplicationCommandInteraction,
  APIMessageComponentInteraction,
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

export interface BotCommand {
  definition: CommandDefinition;
  execute: (
    interaction: APIChatInputApplicationCommandInteraction,
  ) => Promise<InteractionReplyPayload>;
}

export interface BotComponentHandler {
  prefix: string;
  execute: (interaction: APIMessageComponentInteraction) => Promise<InteractionReplyPayload>;
}
