/**
 * Structured API error taxonomy for VeriQPro.
 *
 * Every non-2xx `/api/v1` response carries the JSON envelope
 * `{ error: { code, message } }` (Requirement 9.5). Handlers throw `ApiError`
 * (or use the factories below) and the shared `withApi` wrapper serializes it
 * via `errorToJson`.
 *
 * Note: an invalid QR signature or unknown serial token is NOT an ApiError.
 * It is a rendered consumer verification result (counterfeit warning, Req 4.3)
 * and the scan event is still recorded with `valid = false`.
 */

export type ApiErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "CSRF_REJECTED"
  | "NOT_FOUND"
  | "PRODUCT_LINE_DUPLICATE_NAME"
  | "CONSUMER_EMAIL_CONFLICT"
  | "SERIAL_COLLISION"
  | "OTP_INVALID"
  | "OTP_LOCKED_OUT"
  | "OTP_RESEND_COOLDOWN"
  | "PASSWORD_POLICY"
  | "RATE_LIMITED"
  | "BULK_LIMIT_EXCEEDED"
  | "UPLOAD_REJECTED"
  | "INTERNAL_ERROR";

/** Documented error code -> HTTP status mapping. */
export const ERROR_STATUS: Readonly<Record<ApiErrorCode, number>> = {
  VALIDATION_ERROR: 422, // malformed body / Zod failure / Postgres 23514 translation
  UNAUTHENTICATED: 401, // missing or expired session, or bad API key
  FORBIDDEN: 403, // resource belongs to another manufacturer
  CSRF_REJECTED: 403, // cross-origin cookie-authenticated mutation
  NOT_FOUND: 404,
  PRODUCT_LINE_DUPLICATE_NAME: 409, // Postgres 23505 on product_lines (manufacturer_id, name)
  CONSUMER_EMAIL_CONFLICT: 409, // duplicate email on consumer registration
  SERIAL_COLLISION: 500, // serial regeneration retries exhausted
  OTP_INVALID: 400, // expired or incorrect OTP
  OTP_LOCKED_OUT: 429, // attempts exhausted after 5 failures
  OTP_RESEND_COOLDOWN: 429,
  PASSWORD_POLICY: 422,
  RATE_LIMITED: 429, // carries Retry-After signalling
  BULK_LIMIT_EXCEEDED: 422, // bulk generation above 1,000 codes
  UPLOAD_REJECTED: 422, // storage upload rejected (type/size)
  INTERNAL_ERROR: 500, // unhandled server failure; generic copy, no internals
};

/** Serialized error envelope body. */
export interface ApiErrorEnvelope {
  error: {
    code: ApiErrorCode;
    message: string;
  };
}

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  /** Seconds until the client may retry; serialized as the Retry-After header. */
  readonly retryAfterSeconds?: number;

  constructor(
    code: ApiErrorCode,
    message: string,
    options?: { retryAfterSeconds?: number; cause?: unknown },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "ApiError";
    this.code = code;
    this.status = ERROR_STATUS[code];
    this.retryAfterSeconds = options?.retryAfterSeconds;
  }

  /** JSON envelope body for this error. */
  toJson(): ApiErrorEnvelope {
    return { error: { code: this.code, message: this.message } };
  }
}

/** Serialize any thrown value into the standard error envelope. */
export function errorToJson(error: unknown): ApiErrorEnvelope {
  if (error instanceof ApiError) {
    return error.toJson();
  }
  return {
    error: {
      // Unknown failures are never surfaced as client-visible internals;
      // `withApi` logs the detail server-side and responds with generic copy.
      code: "INTERNAL_ERROR",
      message: error instanceof Error ? error.message : "Unexpected error",
    },
  };
}

/* ------------------------------------------------------------------ */
/* Factory helpers                                                     */
/* ------------------------------------------------------------------ */

export function validationError(message = "Invalid request payload."): ApiError {
  return new ApiError("VALIDATION_ERROR", message);
}

export function unauthenticated(
  message = "Authentication is required to access this resource.",
): ApiError {
  return new ApiError("UNAUTHENTICATED", message);
}

export function forbidden(
  message = "You do not have access to this resource.",
): ApiError {
  return new ApiError("FORBIDDEN", message);
}

export function csrfRejected(
  message = "Cross-site request rejected.",
): ApiError {
  return new ApiError("CSRF_REJECTED", message);
}

export function notFound(message = "Resource not found."): ApiError {
  return new ApiError("NOT_FOUND", message);
}

export function productLineDuplicateName(
  message = "A product line with this name already exists.",
): ApiError {
  return new ApiError("PRODUCT_LINE_DUPLICATE_NAME", message);
}

export function serialCollision(
  message = "Could not generate a unique serial token. Please retry.",
): ApiError {
  return new ApiError("SERIAL_COLLISION", message);
}

export function otpInvalid(message = "The OTP entered is invalid or expired."): ApiError {
  return new ApiError("OTP_INVALID", message);
}

export function otpLockedOut(
  message = "Too many attempts. The OTP challenge is locked.",
): ApiError {
  return new ApiError("OTP_LOCKED_OUT", message);
}

export function otpResendCooldown(message = "Please wait before requesting a new OTP."): ApiError {
  return new ApiError("OTP_RESEND_COOLDOWN", message);
}

export function passwordPolicy(
  message = "Password must be at least 8 characters and include uppercase, lowercase, digit, and special characters.",
): ApiError {
  return new ApiError("PASSWORD_POLICY", message);
}

export function rateLimited(retryAfterSeconds?: number): ApiError {
  return new ApiError(
    "RATE_LIMITED",
    "Too many requests. Please retry shortly.",
    { retryAfterSeconds },
  );
}

export function bulkLimitExceeded(
  message = "Bulk generation is limited to 1,000 codes per request.",
): ApiError {
  return new ApiError("BULK_LIMIT_EXCEEDED", message);
}

export function uploadRejected(message = "Upload rejected."): ApiError {
  return new ApiError("UPLOAD_REJECTED", message);
}

export function internalError(
  message = "Something went wrong on our side. Please try again.",
): ApiError {
  return new ApiError("INTERNAL_ERROR", message);
}

export function consumerEmailConflict(
  message = "An account with this email already exists.",
): ApiError {
  return new ApiError("CONSUMER_EMAIL_CONFLICT", message);
}
