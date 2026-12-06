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

  if (customId.startsWith("cfs_adm:cfg")) {
    return [
      {
        type: ComponentType.ActionRow,
        components: [
          {
            type: ComponentType.Button,
            style: ButtonStyle.Primary,
            label: "Quay lại cấu hình",
            custom_id: "cfs_adm:cfg_open",
          },
          {
            type: ComponentType.Button,
            style: ButtonStyle.Secondary,
            label: "Quay lại bảng quản trị",
            custom_id: "cfs_adm:home",
          },
        ],
      },
    ];
  }

  if (customId.startsWith("cfs_adm:")) {
    return [
      {
        type: ComponentType.ActionRow,
        components: [
          {
            type: ComponentType.Button,
            style: ButtonStyle.Secondary,
            label: "Quay lại bảng quản trị",
            custom_id: "cfs_adm:home",
          },
        ],
      },
    ];
  }

  if (customId.startsWith("cfs_list:")) {
    return [
      {
        type: ComponentType.ActionRow,
        components: [
          {
            type: ComponentType.Button,
            style: ButtonStyle.Secondary,
            label: "Quay lại danh sách",
            custom_id: "cfs_list:all:1:page",
          },
        ],
      },
    ];
  }

  if (customId.startsWith("cfs_rev:")) {
    const parts = customId.slice("cfs_rev:".length).split(":");
    const confessionId = parts[1];
    if (confessionId && /^\d+$/.test(confessionId)) {
      return [
        {
          type: ComponentType.ActionRow,
          components: [
            {
              type: ComponentType.Button,
              style: ButtonStyle.Secondary,
              label: "Khôi phục thẻ duyệt",
              custom_id: `cfs_rev:refresh:${confessionId}`,
            },
          ],
        },
      ];
    }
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
      const isConfessionContext =
        context.commandName?.startsWith("cfs") || context.customId?.startsWith("cfs_");
      return errorCard(
        "Thiếu quyền thao tác",
        isConfessionContext
          ? "Bot không đủ quyền thao tác trong kênh Confession hoặc kênh duyệt. Hãy kiểm tra Bot có đủ quyền **Xem kênh, Gửi tin nhắn, Tạo bài viết công khai, Quản lý chủ đề (Manage Threads)** và **Đính kèm tệp**."
          : "Bot không đủ quyền thao tác vai trò này do vai trò của Bot đang nằm thấp hơn `@Server Booster` hoặc thấp hơn vai trò cần sửa. Hãy nhờ Quản trị viên kéo vai trò của Bot lên cao hơn trong **Cài đặt máy chủ → Vai trò**.",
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
