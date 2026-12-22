"use client";

import { ApiClientError } from "@/store/api/base";

import { cn } from "@/lib/utils";

/**
 * Friendly copy per documented taxonomy code. Unknown codes fall back to the
 * raw message (Requirement 1.6: login failures never reveal which field was
 * wrong — the generic INVALID_CREDENTIALS copy covers it).
 */
const CODE_COPY: Record<string, string> = {
  VALIDATION_ERROR: "Please check the highlighted fields and try again.",
  UNAUTHENTICATED: "Your session has expired. Please sign in again.",
  INVALID_CREDENTIALS:
    "Invalid email or password. Please check your details and try again.",
  FORBIDDEN: "You do not have access to this resource.",
  CSRF_REJECTED: "Your request could not be verified. Please retry.",
  NOT_FOUND: "We could not find what you were looking for.",
  PRODUCT_LINE_DUPLICATE_NAME:
    "A product line with this name already exists. Please choose another name.",
  SERIAL_COLLISION:
    "We could not generate a unique code. Please try again shortly.",
  OTP_INVALID: "The OTP entered is invalid or expired. Request a new code to continue.",
  OTP_LOCKED_OUT: "Too many attempts. Please request a new OTP to unlock.",
  OTP_RESEND_COOLDOWN: "Please wait a moment before requesting a new OTP.",
  PASSWORD_POLICY:
    "Password must be at least 8 characters and include uppercase, lowercase, digit, and special characters.",
  RATE_LIMITED: "Too many requests. Please wait a moment and try again.",
  BULK_LIMIT_EXCEEDED: "Bulk generation is limited to 1,000 codes per request.",
  UPLOAD_REJECTED: "That file could not be uploaded. Check type and size.",
  NETWORK_ERROR: "Network error. Check your connection and try again.",
  UNKNOWN_ERROR: "Something went wrong on our side. Please try again.",
};

/** Shared error surface mapped from `error.code` to friendly copy. */
export function ErrorBanner({
  error,
  message,
  onRetry,
  className,
}: {
  /** Typed RTK Query error (normalized by the shared base query). */
  error?: Pick<ApiClientError, "code" | "message"> | null;
  /** Direct message override (e.g. mutation `.error.data.message`). */
  message?: string;
  onRetry?: () => void;
  className?: string;
}) {
  const code = error?.code;
  const copy =
    message ??
    (code && CODE_COPY[code]) ??
    error?.message ??
    "Something went wrong. Please try again.";

  return (
    <div
      role="alert"
      data-error-code={code ?? "UNKNOWN"}
      className={cn(
        "flex flex-col items-start justify-between gap-3 rounded-2xl border border-destructive/30 bg-destructive/10 p-4 text-foreground sm:flex-row sm:items-center",
        className,
      )}
    >
      <p className="text-sm leading-relaxed">{copy}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors hover:bg-destructive/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-50"
        >
          Try again
        </button>
      )}
    </div>
  );
}

export default ErrorBanner;
