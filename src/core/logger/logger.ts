import { getEnv } from "../config/env.js";

export type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

function getMinLogLevel(): LogLevel {
  const raw = getEnv("LOG_LEVEL")?.toLowerCase();
  if (raw === "debug" || raw === "info" || raw === "warn" || raw === "error") {
    return raw;
  }
  return "info";
}

function serializeValue(value: unknown): unknown {
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
      stack: value.stack,
    };
  }
  return value;
}

function serializeMeta(meta?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  const result: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(meta)) {
    if (val !== undefined) {
      result[key] = serializeValue(val);
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function emit(
  level: LogLevel,
  scope: string,
  message: string,
  meta?: Record<string, unknown>,
): void {
  if (LEVEL_PRIORITY[level] < LEVEL_PRIORITY[getMinLogLevel()]) {
    return;
  }

  const normalizedMeta = serializeMeta(meta);
  const sink = level === "error" ? console.error : level === "warn" ? console.warn : console.log;

  if (getEnv("VERCEL")) {
    sink(
      JSON.stringify({
        ts: new Date().toISOString(),
        level,
        scope,
        msg: message,
        ...normalizedMeta,
      }),
    );
    return;
  }

  const time = new Date().toTimeString().slice(0, 8);
  const prefix = `[${time}] [${level.toUpperCase()}] [${scope}] ${message}`;
  if (normalizedMeta) {
    sink(prefix, JSON.stringify(normalizedMeta));
  } else {
    sink(prefix);
  }
}

export interface Logger {
  debug: (message: string, meta?: Record<string, unknown>) => void;
  info: (message: string, meta?: Record<string, unknown>) => void;
  warn: (message: string, meta?: Record<string, unknown>) => void;
  error: (message: string, meta?: Record<string, unknown>) => void;
}

/**
 * Creates a scoped structured logger (pretty-printed locally, single-line JSON on Vercel).
 */
export function createLogger(scope: string): Logger {
  return {
    debug: (message, meta) => emit("debug", scope, message, meta),
    info: (message, meta) => emit("info", scope, message, meta),
    warn: (message, meta) => emit("warn", scope, message, meta),
    error: (message, meta) => emit("error", scope, message, meta),
  };
}
