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
});

interface ErrorEnvelopeShape {
  error?: { code?: unknown; message?: unknown };
}

/** Normalize any failure payload into `ApiClientError`. */
function normalizeError(status: number, data: unknown): ApiClientError {
  if (
    typeof data === "object" &&
    data !== null &&
    "error" in data &&
    typeof (data as ErrorEnvelopeShape).error === "object" &&
    (data as ErrorEnvelopeShape).error !== null
  ) {
    const envelope = (data as ErrorEnvelopeShape).error;
    const code = typeof envelope.code === "string" && envelope.code.length > 0
      ? envelope.code
      : "UNKNOWN_ERROR";
    const message =
      typeof envelope.message === "string" && envelope.message.length > 0
        ? envelope.message
        : "The request could not be completed.";
    return { status, code, message };
  }
  if (status === 0 || status === undefined) {
    return {
      status: 0,
      code: "NETWORK_ERROR",
      message: "Network error. Check your connection and try again.",
    };
  }
  return {
    status,
    code: status >= 500 ? "UNKNOWN_ERROR" : "VALIDATION_ERROR",
    message:
      status >= 500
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
      error: normalizeError(result.error.status, result.error.data),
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
