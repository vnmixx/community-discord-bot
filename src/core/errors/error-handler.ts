import { ButtonStyle, ComponentType, type APIComponentInContainer } from "discord-api-types/v10";
import { errorCard, type InteractionReplyPayload } from "../discord/responses.js";
import { DiscordApiError } from "../discord/rest.js";
import { createLogger } from "../logger/logger.js";
import { AppError } from "./app-error.js";
import { notifyCriticalError } from "./error-notifier.js";

const log = createLogger("error-handler");

export interface ErrorContext {
  commandName?: string;
  customId?: string;
  guildId?: string;
  userId?: string;
}

function buildErrorRecoveryComponents(customId?: string): APIComponentInContainer[] | undefined {
  if (!customId) {
    return undefined;
  }

  if (customId.startsWith("br_adm:grant")) {
    return [
      {
        type: ComponentType.ActionRow,
        components: [
          {
            type: ComponentType.Button,
            style: ButtonStyle.Primary,
            label: "Chọn lại",
            custom_id: "br_adm:grant_open",
          },
          {
            type: ComponentType.Button,
            style: ButtonStyle.Secondary,
            label: "Quay lại bảng quản trị",
            custom_id: "br_adm:home",
          },
        ],
      },
    ];
  }

  if (customId.startsWith("br_adm:revoke")) {
    return [
      {
        type: ComponentType.ActionRow,
        components: [
          {
            type: ComponentType.Button,
            style: ButtonStyle.Primary,
            label: "Chọn lại",
            custom_id: "br_adm:revoke_open",
          },
          {
            type: ComponentType.Button,
            style: ButtonStyle.Secondary,
            label: "Quay lại bảng quản trị",
            custom_id: "br_adm:home",
          },
        ],
      },
    ];
  }

  if (customId.startsWith("br_adm:") || customId.startsWith("br_list:")) {
    return [
      {
        type: ComponentType.ActionRow,
        components: [
          {
            type: ComponentType.Button,
            style: ButtonStyle.Secondary,
            label: "Quay lại bảng quản trị",
            custom_id: "br_adm:home",
          },
        ],
      },
    ];
  }

  if (customId.startsWith("br_role:")) {
    return [
      {
        type: ComponentType.ActionRow,
        components: [
          {
            type: ComponentType.Button,
            style: ButtonStyle.Primary,
            label: "Chỉnh sửa lại",
            custom_id: "br_role:edit_open",
          },
          {
            type: ComponentType.Button,
            style: ButtonStyle.Secondary,
            label: "Quay lại",
            custom_id: "br_role:home",
          },
        ],
      },
    ];
  }

  return undefined;
}

/**
 * Maps any thrown error during command or component execution to a Components V2 error card,
 * logging and alerting unexpected or upstream failures via ERROR_WEBHOOK_URL.
 */
export async function mapErrorToUserReply(
  error: unknown,
  context: ErrorContext = {},
): Promise<InteractionReplyPayload> {
  const recovery = buildErrorRecoveryComponents(context.customId);

  if (error instanceof AppError) {
    return errorCard("Không thể thực hiện", error.userMessage, recovery);
  }

  if (error instanceof DiscordApiError) {
    if (error.isMissingPermissions()) {
      return errorCard(
        "Thiếu quyền thao tác",
        "Bot không đủ quyền thao tác vai trò này do vai trò của Bot đang nằm thấp hơn `@Server Booster` hoặc thấp hơn vai trò cần sửa. Hãy nhờ Quản trị viên kéo vai trò của Bot lên cao hơn trong **Cài đặt máy chủ → Vai trò**.",
        recovery,
      );
    }

    log.error("Discord API request failed", {
      ...context,
      status: error.status,
      code: error.code,
      message: error.message,
    });
    await notifyCriticalError("Lỗi Discord API", error, {
      ...context,
      status: error.status,
      code: error.code,
    });
    return errorCard(
      "Lỗi kết nối Discord",
      "Hệ thống Discord đang gặp sự cố tạm thời. Vui lòng thử lại sau.",
      recovery,
    );
  }

  log.error("Unhandled error during interaction", {
    ...context,
    err: error,
  });
  await notifyCriticalError("Lỗi hệ thống (Interaction)", error, { ...context });
  return errorCard(
    "Lỗi hệ thống",
    "Đã xảy ra lỗi ngoài ý muốn khi xử lý lệnh. Vui lòng thử lại sau.",
    recovery,
  );
}
