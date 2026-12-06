import { env } from "../src/core/config/env.js";
import { getAllCommandDefinitions } from "../src/core/discord/registry.js";
import { putGuildCommands } from "../src/core/discord/rest.js";

async function main(): Promise<void> {
  const runtime = globalThis as { process?: { argv?: string[] } };
  const shouldClear = runtime.process?.argv?.includes("--clear") ?? false;
  const definitions = shouldClear ? [] : getAllCommandDefinitions();

  await putGuildCommands(env.discordAppId, env.discordGuildId, definitions);

  if (shouldClear) {
    console.log(
      `Cleared all guild commands for app ${env.discordAppId} in server ${env.discordGuildId}.`,
    );
    return;
  }

  console.log(
    `Registered ${definitions.length} guild commands for server ${env.discordGuildId} successfully.`,
  );
}

await main();
