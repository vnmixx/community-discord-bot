import { ApplicationCommandType } from "discord-api-types/v10";
import {
  boosterRoleCommands,
  boosterRoleComponents,
  boosterRoleModals,
} from "../../modules/booster-roles/booster-roles.commands.js";
import {
  confessionCommands,
  confessionComponents,
  confessionModals,
} from "../../modules/confessions/confessions.commands.js";
import type {
  AnyBotCommand,
  AnyCommandDefinition,
  BotComponentHandler,
  BotModalHandler,
} from "./types.js";

// Register each feature module's commands, component handlers, and modal handlers here.
const registeredCommands: AnyBotCommand[] = [...boosterRoleCommands, ...confessionCommands];
const registeredComponents: BotComponentHandler[] = [
  ...boosterRoleComponents,
  ...confessionComponents,
];
const registeredModals: BotModalHandler[] = [...boosterRoleModals, ...confessionModals];

const commandMap = new Map<string, AnyBotCommand>(
  registeredCommands.map((cmd) => [`${cmd.definition.type}:${cmd.definition.name}`, cmd]),
);

/**
 * Looks up a registered application command handler by command name and type.
 */
export function getCommand(
  name: string,
  type: ApplicationCommandType = ApplicationCommandType.ChatInput,
): AnyBotCommand | undefined {
  return commandMap.get(`${type}:${name}`);
}

/**
 * Looks up a registered message component handler matching the custom_id prefix.
 */
export function getComponentHandler(customId: string): BotComponentHandler | undefined {
  return registeredComponents.find((handler) => customId.startsWith(handler.prefix));
}

/**
 * Looks up a registered modal submit handler matching the custom_id prefix.
 */
export function getModalHandler(customId: string): BotModalHandler | undefined {
  return registeredModals.find((handler) => customId.startsWith(handler.prefix));
}

/**
 * Returns all command definitions for registration with Discord.
 */
export function getAllCommandDefinitions(): AnyCommandDefinition[] {
  return registeredCommands.map((cmd) => cmd.definition);
}
