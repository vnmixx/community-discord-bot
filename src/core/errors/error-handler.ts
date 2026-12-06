import { errorCard, type InteractionReplyPayload } from "../discord/responses.ts";
import { DiscordApiError } from "../discord/rest.ts";
import { createLogger } from "../logger/logger.ts";
import { AppError } from "./app-error.ts";
import { notifyCriticalError } from "./error-notifier.ts";

const log = createLogger("error-handler");

export interface ErrorContext {
  commandName?: string;
  customId?: string;
  guildId?: string;
  userId?: string;
}

/**
 * Maps any thrown error during command or component execution to a Components V2 error card,
 * logging and alerting unexpected or upstream failures via ERROR_WEBHOOK_URL.
 */
export async function mapErrorToUserReply(
  error: unknown,
  context: ErrorContext = {},
): Promise<InteractionReplyPayload> {
  if (error instanceof AppError) {
    return errorCard("Không thể thực hiện", error.userMessage);
  }

  if (error instanceof DiscordApiError) {
    if (error.isMissingPermissions()) {
      return errorCard(
        "Thiếu quyền thao tác",
        "Bot không đủ quyền thao tác vai trò này (vai trò của Bot đang nằm thấp hơn `@Server Booster` hoặc thấp hơn vai trò cần sửa). Hãy nhờ Quản trị viên kéo vai trò của Bot lên cao hơn trong **Cài đặt máy chủ → Vai trò**.",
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
  );
}
