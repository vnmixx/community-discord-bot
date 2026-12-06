import type {
  APIChannel,
  APIGuild,
  APIGuildMember,
  APIMessage,
  APIRole,
} from "discord-api-types/v10";
import { env } from "../config/env.js";
import { sleep } from "../utils/sleep.js";
import type { InteractionReplyPayload } from "./responses.js";

const DISCORD_API_BASE = "https://discord.com/api/v10";

export interface RoleColorsPayload {
  primary_color: number;
  secondary_color?: number | null;
  tertiary_color?: number | null;
}

export interface CreateOrModifyRolePayload {
  name?: string;
  colors?: RoleColorsPayload;
  icon?: string | null;
}

export type GuildRoleWithColors = APIRole & {
  colors?: { primary_color: number; secondary_color?: number | null };
};

/**
 * Represents a structured error returned by the Discord REST API.
 */
export class DiscordApiError extends Error {
  readonly status: number;
  readonly code: number | undefined;
  readonly retryAfter: number | undefined;

  constructor(status: number, message: string, code?: number, retryAfter?: number) {
    super(message);
    this.name = "DiscordApiError";
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }

  /**
   * Returns true when Discord rejected the operation due to missing permissions or role hierarchy.
   */
  isMissingPermissions(): boolean {
    return this.status === 403 || this.code === 50013;
  }

  /**
   * Returns true when the requested Discord resource no longer exists.
   */
  isUnknownResource(): boolean {
    return (
      this.status === 404 ||
      this.code === 10003 ||
      this.code === 10007 ||
      this.code === 10008 ||
      this.code === 10011
    );
  }
}

/**
 * Executes an authenticated request against Discord REST API v10 with automatic 429 backoff.
 */
async function discordRequest<T>(
  path: string,
  init: RequestInit = {},
  options: { auth?: boolean; retriesLeft?: number } = {},
): Promise<T> {
  const auth = options.auth ?? true;
  const retriesLeft = options.retriesLeft ?? 1;

  const headers = new Headers(init.headers);
  if (auth) {
    headers.set("Authorization", `Bot ${env.discordBotToken}`);
  }
  if (init.body !== undefined && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${DISCORD_API_BASE}${path}`, {
    ...init,
    headers,
  });

  if (response.status === 429 && retriesLeft > 0) {
    const body = (await response.json().catch(() => null)) as { retry_after?: number } | null;
    const retryAfterSec = body?.retry_after ?? Number(response.headers.get("Retry-After") ?? "1");
    if (Number.isFinite(retryAfterSec) && retryAfterSec > 0 && retryAfterSec <= 5) {
      await sleep(Math.ceil(retryAfterSec * 1000));
      return discordRequest<T>(path, init, { auth, retriesLeft: retriesLeft - 1 });
    }
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  const parsed = text ? (JSON.parse(text) as Record<string, unknown>) : null;

  if (!response.ok) {
    const code = typeof parsed?.code === "number" ? parsed.code : undefined;
    const message =
      typeof parsed?.message === "string" ? parsed.message : `Discord API HTTP ${response.status}`;
    const retryAfter = typeof parsed?.retry_after === "number" ? parsed.retry_after : undefined;
    throw new DiscordApiError(response.status, message, code, retryAfter);
  }

  return parsed as T;
}

/**
 * Fetches guild metadata including active boost features (ENHANCED_ROLE_COLORS, ROLE_ICONS).
 */
export async function getGuild(guildId: string): Promise<APIGuild> {
  return discordRequest<APIGuild>(`/guilds/${guildId}`);
}

/**
 * Fetches all roles in a guild.
 */
export async function getGuildRoles(guildId: string): Promise<GuildRoleWithColors[]> {
  return discordRequest<GuildRoleWithColors[]>(`/guilds/${guildId}/roles`);
}

/**
 * Fetches a single guild member, or returns null if the user is no longer in the guild.
 */
export async function getGuildMember(
  guildId: string,
  userId: string,
): Promise<APIGuildMember | null> {
  try {
    return await discordRequest<APIGuildMember>(`/guilds/${guildId}/members/${userId}`);
  } catch (error) {
    if (error instanceof DiscordApiError && error.isUnknownResource()) {
      return null;
    }
    throw error;
  }
}

/**
 * Creates a new custom role in the guild.
 */
export async function createGuildRole(
  guildId: string,
  payload: CreateOrModifyRolePayload & { name: string },
): Promise<GuildRoleWithColors> {
  return discordRequest<GuildRoleWithColors>(`/guilds/${guildId}/roles`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/**
 * Updates an existing role's name, colors, or icon.
 */
export async function modifyGuildRole(
  guildId: string,
  roleId: string,
  payload: CreateOrModifyRolePayload,
): Promise<GuildRoleWithColors> {
  return discordRequest<GuildRoleWithColors>(`/guilds/${guildId}/roles/${roleId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

/**
 * Updates the position of one or more roles in the guild hierarchy.
 */
export async function modifyGuildRolePositions(
  guildId: string,
  positions: Array<{ id: string; position: number }>,
): Promise<GuildRoleWithColors[]> {
  return discordRequest<GuildRoleWithColors[]>(`/guilds/${guildId}/roles`, {
    method: "PATCH",
    body: JSON.stringify(positions),
  });
}

/**
 * Deletes a guild role; ignores 404 if the role was already deleted.
 */
export async function deleteGuildRole(guildId: string, roleId: string): Promise<void> {
  try {
    await discordRequest<void>(`/guilds/${guildId}/roles/${roleId}`, {
      method: "DELETE",
    });
  } catch (error) {
    if (error instanceof DiscordApiError && error.isUnknownResource()) {
      return;
    }
    throw error;
  }
}

/**
 * Assigns a role to a guild member.
 */
export async function addMemberRole(
  guildId: string,
  userId: string,
  roleId: string,
): Promise<void> {
  await discordRequest<void>(`/guilds/${guildId}/members/${userId}/roles/${roleId}`, {
    method: "PUT",
  });
}

/**
 * Removes a role from a guild member; ignores 404 if member or role no longer exists.
 */
export async function removeMemberRole(
  guildId: string,
  userId: string,
  roleId: string,
): Promise<void> {
  try {
    await discordRequest<void>(`/guilds/${guildId}/members/${userId}/roles/${roleId}`, {
      method: "DELETE",
    });
  } catch (error) {
    if (error instanceof DiscordApiError && error.isUnknownResource()) {
      return;
    }
    throw error;
  }
}

export interface UploadFilePayload {
  filename: string;
  data: ArrayBuffer;
  contentType: string;
}

export interface DiscordMessagePayload {
  content?: string;
  flags?: number;
  components?: unknown[];
  message_reference?: {
    message_id: string;
    channel_id?: string;
    fail_if_not_exists?: boolean;
  };
  allowed_mentions?: {
    parse?: string[];
    users?: string[];
    roles?: string[];
    replied_user?: boolean;
  };
  attachments?: Array<{ id: number; filename: string }>;
}

export interface CreateForumThreadPayload {
  name: string;
  applied_tags?: string[];
  message: DiscordMessagePayload;
}

function buildMessageRequestBody(
  payload: DiscordMessagePayload,
  files?: UploadFilePayload[],
  wrapForumPayload?: Omit<CreateForumThreadPayload, "message">,
): BodyInit {
  if (!files || files.length === 0) {
    return JSON.stringify(wrapForumPayload ? { ...wrapForumPayload, message: payload } : payload);
  }

  const attachments = files.map((file, index) => ({
    id: index,
    filename: file.filename,
  }));

  const fullPayload = wrapForumPayload
    ? { ...wrapForumPayload, message: { ...payload, attachments } }
    : { ...payload, attachments };

  const formData = new FormData();
  formData.append("payload_json", JSON.stringify(fullPayload));
  files.forEach((file, index) => {
    formData.append(
      `files[${index}]`,
      new Blob([file.data], { type: file.contentType }),
      file.filename,
    );
  });
  return formData;
}

/**
 * Fetches metadata for a Discord channel or thread (including Forum available_tags).
 */
export async function getChannel(channelId: string): Promise<APIChannel> {
  return discordRequest<APIChannel>(`/channels/${channelId}`);
}

/**
 * Updates channel or thread properties (e.g. locking, pinning, or updating applied_tags).
 */
export async function modifyChannel(
  channelId: string,
  payload: {
    name?: string;
    locked?: boolean;
    flags?: number;
    applied_tags?: string[];
  },
): Promise<APIChannel> {
  return discordRequest<APIChannel>(`/channels/${channelId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

/**
 * Fetches a single message from a channel, or returns null if deleted.
 */
export async function getChannelMessage(
  channelId: string,
  messageId: string,
): Promise<APIMessage | null> {
  try {
    return await discordRequest<APIMessage>(`/channels/${channelId}/messages/${messageId}`);
  } catch (error) {
    if (error instanceof DiscordApiError && error.isUnknownResource()) {
      return null;
    }
    throw error;
  }
}

/**
 * Posts a new message (plain text or Components V2, optionally with uploaded files) to a channel or thread.
 */
export async function createMessage(
  channelId: string,
  payload: DiscordMessagePayload,
  files?: UploadFilePayload[],
): Promise<APIMessage> {
  return discordRequest<APIMessage>(`/channels/${channelId}/messages`, {
    method: "POST",
    body: buildMessageRequestBody(payload, files),
  });
}

/**
 * Edits an existing bot message in a channel or thread.
 */
export async function editMessage(
  channelId: string,
  messageId: string,
  payload: DiscordMessagePayload,
): Promise<APIMessage> {
  return discordRequest<APIMessage>(`/channels/${channelId}/messages/${messageId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

/**
 * Creates a new post (thread) inside a Discord Forum channel.
 */
export async function createForumThread(
  forumChannelId: string,
  payload: CreateForumThreadPayload,
  files?: UploadFilePayload[],
): Promise<APIChannel> {
  return discordRequest<APIChannel>(`/channels/${forumChannelId}/threads`, {
    method: "POST",
    body: buildMessageRequestBody(payload.message, files, {
      name: payload.name,
      ...(payload.applied_tags ? { applied_tags: payload.applied_tags } : {}),
    }),
  });
}

/**
 * Opens a DM channel with a user and sends a message to them.
 * Returns false if the user has DMs disabled (50007 / 403), instead of throwing.
 */
export async function sendDirectMessage(
  userId: string,
  payload: DiscordMessagePayload,
): Promise<boolean> {
  try {
    const dmChannel = await discordRequest<APIChannel>("/users/@me/channels", {
      method: "POST",
      body: JSON.stringify({ recipient_id: userId }),
    });
    await createMessage(dmChannel.id, payload);
    return true;
  } catch (error) {
    if (error instanceof DiscordApiError && (error.status === 403 || error.code === 50007)) {
      return false;
    }
    throw error;
  }
}

/**
 * Overwrites all guild-scoped slash commands for an application.
 */
export async function putGuildCommands(
  appId: string,
  guildId: string,
  commands: unknown[],
): Promise<void> {
  await discordRequest<unknown>(`/applications/${appId}/guilds/${guildId}/commands`, {
    method: "PUT",
    body: JSON.stringify(commands),
  });
}

async function withWebhookRetry(fn: () => Promise<void>): Promise<void> {
  const retryDelaysMs = [300, 600, 1000];

  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt += 1) {
    try {
      await fn();
      return;
    } catch (error) {
      const delayMs = retryDelaysMs[attempt];
      const isUnknownWebhook =
        error instanceof DiscordApiError && (error.status === 404 || error.code === 10015);
      if (!isUnknownWebhook || delayMs === undefined) {
        throw error;
      }
      await sleep(delayMs);
    }
  }
}

/**
 * Edits the deferred original response of an interaction using its webhook token.
 * Retries briefly on 10015 (Unknown Webhook) in case the PATCH beats Discord processing the type-5 ack.
 */
export async function editOriginalInteractionResponse(
  appId: string,
  interactionToken: string,
  payload: InteractionReplyPayload,
): Promise<void> {
  await withWebhookRetry(async () => {
    await discordRequest<unknown>(
      `/webhooks/${appId}/${interactionToken}/messages/@original`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
      { auth: false },
    );
  });
}

/**
 * Deletes the deferred original response of an interaction (used for silent success).
 */
export async function deleteOriginalInteractionResponse(
  appId: string,
  interactionToken: string,
): Promise<void> {
  await withWebhookRetry(async () => {
    await discordRequest<void>(
      `/webhooks/${appId}/${interactionToken}/messages/@original`,
      {
        method: "DELETE",
      },
      { auth: false },
    );
  });
}
