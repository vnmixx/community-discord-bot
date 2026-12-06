import { env } from "../src/core/config/env.ts";
import { getAllCommandDefinitions } from "../src/core/discord/registry.ts";
import { putGuildCommands } from "../src/core/discord/rest.ts";

async function main(): Promise<void> {
  const definitions = getAllCommandDefinitions();
  await putGuildCommands(env.discordAppId, env.discordGuildId, definitions);
  console.log(
    `Registered ${definitions.length} guild commands for server ${env.discordGuildId} successfully.`,
  );
}

await main();
