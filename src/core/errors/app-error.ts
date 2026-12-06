export type ErrorCode =
  | "VALIDATION_ERROR"
  | "PERMISSION_DENIED"
  | "FEATURE_UNAVAILABLE"
  | "CONFLICT"
  | "NOT_FOUND"
  | "INTERNAL_ERROR";

/**
 * Base application error carrying a safe user-facing message and HTTP status.
 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly httpStatus: number;
  readonly userMessage: string;

  constructor(code: ErrorCode, userMessage: string, httpStatus = 400) {
    super(userMessage);
    this.name = "AppError";
    this.code = code;
    this.httpStatus = httpStatus;
    this.userMessage = userMessage;
  }
}

/**
 * Thrown when user input or command options fail validation.
 */
export class ValidationError extends AppError {
  constructor(userMessage: string) {
    super("VALIDATION_ERROR", userMessage, 400);
    this.name = "ValidationError";
  }
}

/**
 * Thrown when the bot or invoking user lacks required Discord permissions or entitlement.
 */
export class PermissionError extends AppError {
  constructor(userMessage: string) {
    super("PERMISSION_DENIED", userMessage, 403);
    this.name = "PermissionError";
  }
}

/**
 * Thrown when a server has not unlocked a required Discord Boost feature.
 */
export class FeatureUnavailableError extends AppError {
  constructor(userMessage: string) {
    super("FEATURE_UNAVAILABLE", userMessage, 403);
    this.name = "FeatureUnavailableError";
  }
}

/**
 * Thrown when a resource is invalid for linking or already owned by another member.
 */
export class ConflictError extends AppError {
  constructor(userMessage: string) {
    super("CONFLICT", userMessage, 409);
    this.name = "ConflictError";
  }
}

/**
 * Thrown when a requested member, role, or attachment cannot be found.
 */
export class NotFoundError extends AppError {
  constructor(userMessage: string) {
    super("NOT_FOUND", userMessage, 404);
    this.name = "NotFoundError";
  }
}
