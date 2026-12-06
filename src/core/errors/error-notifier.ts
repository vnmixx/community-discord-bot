import { env } from "../config/env.ts";
import { createLogger } from "../logger/logger.ts";

const log = createLogger("error-notifier");
const MAX_STACK_LENGTH = 900;

function formatErrorDetails(error: unknown): { summary: string; stack?: string } {
  if (error instanceof Error) {
    const rawStack = error.stack?.trim();
    const stack =
      rawStack && rawStack.length > MAX_STACK_LENGTH
        ? `${rawStack.slice(0, MAX_STACK_LENGTH)}...`
        : rawStack;

    return {
      summary: `${error.name}: ${error.message}`,
      stack,
    };
  }

  return {
    summary: typeof error === "string" ? error : JSON.stringify(error),
  };
}

/**
 * Sends a structured critical error alert to the configured Discord Webhook URL.
 * Never throws so alerting issues never disrupt primary command or cron execution.
 */
export async function notifyCriticalError(
  title: string,
  error: unknown,
  context: Record<string, unknown> = {},
): Promise<void> {
  const webhookUrl = env.errorWebhookUrl;
  if (!webhookUrl) {
    return;
  }

  const { summary, stack } = formatErrorDetails(error);
  const contextEntries = Object.entries(context)
    .filter(([, val]) => val !== undefined)
    .map(([key, val]) => `**${key}:** \`${String(val)}\``);

  const descriptionParts = [`**Lỗi:** \`${summary}\``];
  if (contextEntries.length > 0) {
    descriptionParts.push(contextEntries.join(" · "));
  }
  if (stack) {
    descriptionParts.push(`\`\`\`\n${stack}\n\`\`\``);
  }

  try {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        embeds: [
          {
            color: 0xef4444,
            title: `🚨 ${title}`,
            description: descriptionParts.join("\n"),
            timestamp: new Date().toISOString(),
          },
        ],
      }),
    });

    if (!response.ok) {
      log.warn("Failed to deliver error webhook", { status: response.status });
    }
  } catch (webhookErr) {
    log.warn("Error while sending error webhook", { err: webhookErr });
  }
}
