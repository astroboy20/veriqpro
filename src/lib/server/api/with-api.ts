/**
 * `withApi` wrapper + Zod boundary validation (Task 5.1; Requirements 8.6,
 * 9.5).
 *
 * Every `/api/v1` route handler wraps its logic in `withApi`:
 * - thrown `ApiError` values serialize as `{ error: { code, message } }`
 *   with the documented HTTP status; `retryAfterSeconds` becomes the
 *   `Retry-After` response header (rate limits, OTP cooldowns);
 * - Supabase/PostgREST-shaped errors and other thrown values translate
 *   through the shared Postgres translation (`23505` -> domain conflicts,
 *   `23514` -> VALIDATION_ERROR, the rest -> generic 500 copy with
 *   server-side structured logging that never logs secrets);
 * - handler success values wrap as `{ data: ... }` JSON responses.
 * Input validation happens exclusively through `parseJsonBody` /
 * `parseQuery` so repositories are never reached with unvalidated data.
 */

import { z } from "zod";

import {
  ApiError,
  ERROR_STATUS,
  validationError,
} from "@/lib/core/errors";
import {
  pgCodeFrom,
  translatePostgresError,
} from "@/lib/server/repositories/shared";

/** Mutable retry-after carrier shared with factories that set it post-hoc. */
export interface RetryAfterCarrier {
  retryAfterSeconds?: number;
}

/** Shared success envelope body. */
export interface ApiSuccessEnvelope<T> {
  data: T;
}

/** Route-handler result: a payload (wrapped as `{ data }`) or a raw Response. */
export type ApiHandlerResult<T> = T | Response;

/**
 * Route-handler context: Next.js 15 App Router shape.
 * `params` is always a non-optional `Promise` — the optional form
 * (`Promise | undefined`) is rejected by the Next.js type checker on
 * every exported route handler, including those that never use params.
 */
export interface ApiHandlerContext {
  params: Promise<Record<string, string | string[] | undefined>>;
}

export type ApiHandler<T, C extends ApiHandlerContext = ApiHandlerContext> = (
  request: Request,
  context: C,
) => Promise<ApiHandlerResult<T>> | ApiHandlerResult<T>;

/** Authenticated manufacturer context consumed by protected handlers. */
export interface AuthenticatedContext {
  manufacturerId: string;
}

/** Authenticated API-key context consumed by third-party handlers. */
export interface ApiKeyContext {
  manufacturerId: string;
  apiKeyId: string;
}

const JSON_HEADERS: Record<string, string> = {
  "content-type": "application/json",
  "cache-control": "no-store",
};

function jsonResponse(body: unknown, status: number, headers?: HeadersInit): Response {
  const merged = new Headers(JSON_HEADERS);
  if (headers) {
    for (const [key, value] of new Headers(headers).entries()) merged.set(key, value);
  }
  return new Response(JSON.stringify(body), { status, headers: merged });
}

/**
 * Structured server-side logging; never logs secrets, tokens, or raw
 * request/response payloads — only the error's name and its (already
 * sanitized) message, which never includes key material because hashing
 * happens before any persistence or logging.
 */
function logServerError(error: unknown): void {
  const detail =
    error instanceof Error
      ? { name: error.name, message: error.message }
      : { name: "NonError", message: String(error) };
  console.error("[api] unhandled error", detail);
}

/**
 * Translate any thrown value into an `ApiError` for serialization.
 * PostgREST-shaped errors flow through the shared Postgres translation;
 * unmatched errors become generic INTERNAL_ERROR 500 copy (internals logged
 * server-side only).
 */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  const pgCode = pgCodeFrom(error);
  if (pgCode && pgCode.startsWith("23")) {
    // Reuse the central translation so domain mapping stays in one place.
    return translatePostgresError(error);
  }
  logServerError(error);
  return new ApiError(
    "INTERNAL_ERROR",
    "Something went wrong on our side. Please try again.",
  );
}

/**
 * Wrap a `/api/v1` handler with envelope serialization and error taxonomy.
 * Handlers return a plain payload (wrapped as `{ data }`, status 200 by
 * default) or a full `Response` for custom statuses (201 etc.). Zod errors
 * thrown by `.parse()` map to VALIDATION_ERROR (422) like every other
 * boundary failure.
 */
export function withApi<T, C extends ApiHandlerContext = ApiHandlerContext>(
  handler: ApiHandler<T, C>,
  options: { successStatus?: number } = {},
): (request: Request, context: C) => Promise<Response> {
  return async (request: Request, context: C): Promise<Response> => {
    try {
      const result = await handler(request, context);
      if (result instanceof Response) return result;
      return jsonResponse({ data: result }, options.successStatus ?? 200);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return jsonResponse(
          validationError(zodFailureMessage(error)).toJson(),
          ERROR_STATUS.VALIDATION_ERROR,
        );
      }
      const apiError = toApiError(error);
      const headers = new Headers();
      const retryAfter = (apiError as RetryAfterCarrier).retryAfterSeconds;
      if (typeof retryAfter === "number" && retryAfter > 0) {
        headers.set("retry-after", String(Math.max(1, Math.round(retryAfter))));
      }
      return jsonResponse(apiError.toJson(), apiError.status, headers);
    }
  };
}

/* ------------------------------------------------------------------ */
/* Zod boundary validation                                             */
/* ------------------------------------------------------------------ */

/** Safe, aggregated human-readable Zod failure message (no internals). */
export function zodFailureMessage(error: z.ZodError): string {
  const parts = error.issues.map((issue) => {
    const path = issue.path.join(".");
    return path ? `${path}: ${issue.message}` : issue.message;
  });
  return parts.length > 0
    ? `Invalid request payload: ${parts.join("; ")}`
    : "Invalid request payload.";
}

/** Coerce a Zod schema result into a thrown VALIDATION_ERROR on failure. */
export function assertZod<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw validationError(zodFailureMessage(result.error));
  return result.data;
}

/** Parse and validate a JSON request body against a Zod schema (Req 8.6). */
export async function parseJsonBody<T>(
  request: Request,
  schema: z.ZodType<T>,
): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw validationError("Request body must be valid JSON.");
  }
  return assertZod(schema, raw);
}

/**
 * Parse and validate the request's query string against a Zod schema.
 * Repeated keys collapse to their first value; keys are trimmed.
 */
export function parseQuery<T>(request: Request, schema: z.ZodType<T>): T {
  const url = new URL(request.url);
  const raw: Record<string, string> = {};
  for (const key of new Set(url.searchParams.keys())) {
    raw[key] = (url.searchParams.get(key) ?? "").trim();
  }
  return assertZod(schema, raw);
}

/** Parse path/route params (App Router supplies them as a non-optional Promise). */
export async function parseParams<T>(
  context: { params: Promise<Record<string, string | string[] | undefined>> },
  schema: z.ZodType<T>,
): Promise<T> {
  const raw = await context.params;
  const flat: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    flat[key] = Array.isArray(value) ? value[0] : value;
  }
  return assertZod(schema, flat);
}
