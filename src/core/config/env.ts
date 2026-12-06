/**
 * Reads a trimmed runtime environment variable without assuming ambient Node types.
 */
export function getEnv(name: string): string | undefined {
  const runtime = globalThis as { process?: { env?: Record<string, string | undefined> } };
  return runtime.process?.env?.[name]?.trim() || undefined;
}

function requireEnv(name: string): string {
  const value = getEnv(name);
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

/**
 * Centralized typed environment configuration for the application.
 */
export const env = {
  get discordAppId(): string {
    return requireEnv("DISCORD_APP_ID");
  },
  get discordPublicKey(): string {
    return requireEnv("DISCORD_PUBLIC_KEY");
  },
  get discordBotToken(): string {
    return requireEnv("DISCORD_BOT_TOKEN");
  },
  get discordGuildId(): string {
    const guildId = getEnv("DISCORD_GUILD_ID") ?? getEnv("DISCORD_DEV_GUILD_ID");
    if (!guildId) {
      throw new Error("Missing required environment variable: DISCORD_GUILD_ID");
    }
    return guildId;
  },
  get tursoDatabaseUrl(): string {
    return getEnv("TURSO_DATABASE_URL") || "file:local.db";
  },
  get tursoAuthToken(): string | undefined {
    return getEnv("TURSO_AUTH_TOKEN");
  },
  get roleGracePeriodMs(): number {
    const days = Number(getEnv("ROLE_GRACE_DAYS") ?? "7");
    const validDays = Number.isFinite(days) && days >= 0 ? days : 7;
    return validDays * 24 * 60 * 60 * 1000;
  },
  get errorWebhookUrl(): string | undefined {
    return getEnv("ERROR_WEBHOOK_URL");
  },
};
