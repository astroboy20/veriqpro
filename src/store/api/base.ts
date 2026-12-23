/**
 * Shared RTK Query foundation for every VeriQPro API slice.
 *
 * - Base URL is anchored at the versioned API root `/api/v1` (Req 9.4).
 * - Cookie sessions ride along via `credentials: "include"`.
 * - Success envelopes `{ "data": ... }` are unwrapped so slices cache the
 *   payload directly.
 * - Error envelopes `{ "error": { code, message } }` are normalized into the
 *   typed `ApiClientError` shape so every screen can branch on `error.code`
 *   uniformly (Req 9.5).
 */
import {
  createApi,
  fetchBaseQuery,
  type BaseQueryFn,
  type FetchArgs,
} from "@reduxjs/toolkit/query/react";

import { ERROR_STATUS } from "@/lib/core/errors";

/** Typed client-side error carried in RTK Query `error` fields. */
export interface ApiClientError {
  status: number;
  /** Documented taxonomy code, or `NETWORK_ERROR` / `UNKNOWN_ERROR`. */
  code: string;
  message: string;
}

const rawBaseQuery = fetchBaseQuery({
  baseUrl: "/api/v1",
  credentials: "include",
  prepareHeaders: (headers, api) => {
    // Cookie-authenticated mutations must pass the same-origin scripted-request
    // convention so the server CSRF guard (session-bound token OR
    // `X-Requested-With`) admits them; Bearer/API-key calls are exempt.
    if (api.type === "mutation") {
      headers.set("x-requested-with", "XMLHttpRequest");
    }
    return headers;
  },
});

/** Documented taxonomy codes, validated against the shared `errors.ts` map. */
const KNOWN_CODES: ReadonlySet<string> = new Set(Object.keys(ERROR_STATUS));

/** True when `code` is one of the documented server taxonomy codes. */
export function isKnownApiErrorCode(code: string): boolean {
  return KNOWN_CODES.has(code);
}

/** Normalize any failure payload into `ApiClientError`. */
function normalizeError(status: number | string, data: unknown): ApiClientError {
  // fetchBaseQuery reports transport/parser failures as string statuses.
  const numericStatus = typeof status === "number" ? status : 0;
  const envelope =
    typeof data === "object" && data !== null
      ? (data as { error?: unknown }).error
      : undefined;
  if (typeof envelope === "object" && envelope !== null) {
    const fields = envelope as { code?: unknown; message?: unknown };
    const rawCode = typeof fields.code === "string" ? fields.code : "";
    // Documented taxonomy codes pass through untouched; undocumented codes
    // are preserved for forward compatibility, and missing codes fall back
    // to UNKNOWN_ERROR.
    const code = rawCode.length > 0 ? rawCode : "UNKNOWN_ERROR";
    const message =
      typeof fields.message === "string" && fields.message.length > 0
        ? fields.message
        : "The request could not be completed.";
    return { status: numericStatus, code, message };
  }
  if (numericStatus === 0) {
    return {
      status: 0,
      code: "NETWORK_ERROR",
      message: "Network error. Check your connection and try again.",
    };
  }
  return {
    status: numericStatus,
    code: numericStatus >= 500 ? "UNKNOWN_ERROR" : "VALIDATION_ERROR",
    message:
      numericStatus >= 500
        ? "Something went wrong on our side. Please try again."
        : "The request was rejected.",
  };
}

interface SuccessEnvelopeShape {
  data?: unknown;
}

/**
 * Shared base query: unwraps `{ data }` success envelopes and normalizes
 * `{ error: { code, message } }` failures into typed errors.
 */
export const baseQuery: BaseQueryFn<
  string | FetchArgs,
  unknown,
  ApiClientError
> = async (args, api, extraOptions) => {
  const result = await rawBaseQuery(args, api, extraOptions);

  if (result.error) {
    return {
      error: normalizeError(
        result.error.status,
        result.error.data,
      ),
    };
  }

  const body = result.data;
  if (
    typeof body === "object" &&
    body !== null &&
    "data" in (body as Record<string, unknown>)
  ) {
    // Success envelope `{ "data": ... }` -> cache the inner payload.
    return { data: (body as SuccessEnvelopeShape).data };
  }
  return { data: body };
};

/**
 * Slice factory: every endpoint group gets its own reducer/middleware pair
 * (one cache per slice) while sharing the envelope-aware base query.
 * `tagTypes` feeds RTK Query cache invalidation for the slice.
 */
export function createAppApi(reducerPath: string, tagTypes: string[] = []) {
  return createApi({
    reducerPath,
    baseQuery,
    tagTypes,
    endpoints: () => ({}),
  });
}
