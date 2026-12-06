function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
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
    const guildId = (process.env.DISCORD_GUILD_ID ?? process.env.DISCORD_DEV_GUILD_ID)?.trim();
    if (!guildId) {
      throw new Error("Missing required environment variable: DISCORD_GUILD_ID");
    }
    return guildId;
  },
  get tursoDatabaseUrl(): string {
    return process.env.TURSO_DATABASE_URL?.trim() || "file:local.db";
  },
  get tursoAuthToken(): string | undefined {
    return process.env.TURSO_AUTH_TOKEN?.trim() || undefined;
  },
  get roleGracePeriodMs(): number {
    const days = Number(process.env.ROLE_GRACE_DAYS ?? "7");
    const validDays = Number.isFinite(days) && days >= 0 ? days : 7;
    return validDays * 24 * 60 * 60 * 1000;
  },
  get errorWebhookUrl(): string | undefined {
    return process.env.ERROR_WEBHOOK_URL?.trim() || undefined;
  },
};
