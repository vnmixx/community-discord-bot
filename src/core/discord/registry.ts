import {
  boosterRoleCommands,
  boosterRoleComponents,
  boosterRoleModals,
} from "../../modules/booster-roles/booster-roles.commands.js";
import type {
  BotCommand,
  BotComponentHandler,
  BotModalHandler,
  CommandDefinition,
} from "./types.js";

// Register each feature module's commands, component handlers, and modal handlers here.
const registeredCommands: BotCommand[] = [...boosterRoleCommands];
const registeredComponents: BotComponentHandler[] = [...boosterRoleComponents];
const registeredModals: BotModalHandler[] = [...boosterRoleModals];

const commandMap = new Map<string, BotCommand>(
  registeredCommands.map((cmd) => [cmd.definition.name, cmd]),
);

/**
 * Looks up a registered slash command handler by command name.
 */
export function getCommand(name: string): BotCommand | undefined {
  return commandMap.get(name);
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
export function getAllCommandDefinitions(): CommandDefinition[] {
  return registeredCommands.map((cmd) => cmd.definition);
}
