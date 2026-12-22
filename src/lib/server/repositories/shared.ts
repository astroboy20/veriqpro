/**
 * Shared repository plumbing: Supabase client typing, snake_case <-> camelCase
 * row mapping, and Postgres error-code translation into the ApiError taxonomy
 * (Task 3.4; Requirements 2.3, 2.4, 3.5, 3.6, 3.7, 8.5).
 *
 * Every repository accepts an injected Supabase client so unit tests can pass
 * mocks, and every manufacturer-scoped query applies an explicit
 * `manufacturer_id` filter alongside RLS (defence-in-depth runs both ways).
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { ulid } from "ulid";

import { ApiError, serialCollision, validationError } from "@/lib/core/errors";

/** Minimal client surface repositories depend on (satisfied by supabase-js). */
export type DbClient = SupabaseClient;

/**
 * Postgres error shape as surfaced by supabase-js (`PostgrestError`-style):
 * `code` carries the five-character Postgres SQLSTATE when available.
 */
export interface PgLikeError {
  code?: string | null;
  message?: string | null;
  details?: string | null;
  hint?: string | null;
}

/** supabase-js result shape used by repositories. */
export interface DbResult<T> {
  data: T | null;
  error: PgLikeError | null;
}

/** Per-repository options shared by every constructor. */
export interface RepositoryOptions {
  /**
   * Maximum insert attempts against unique indexes before surfacing a
   * conflict error. Codes use 3 (serial collision retry); others default to 1.
   */
  maxInsertAttempts?: number;
}

/** Translate a Postgres error code into the ApiError taxonomy. */
export function translatePostgresError(error: unknown): ApiError {
  const pgLike = error as PgLikeError | null;
  const code = pgLike && typeof pgLike.code === "string" ? pgLike.code : undefined;
  const message =
    pgLike && typeof pgLike.message === "string" && pgLike.message.length > 0
      ? pgLike.message
      : "Unexpected database error.";
  switch (code) {
    case "23505":
      // Unique violation: the caller decides which domain conflict code fits
      // (PRODUCT_LINE_DUPLICATE_NAME vs SERIAL_COLLISION); default to the
      // serial conflict because serials are the dominant unique index.
      return serialCollision();
    case "23514":
      // Check violation (e.g. counterfeit_threshold < 2).
      return validationError(`Database constraint rejected the value: ${message}`);
    case "23503":
      return new ApiError("VALIDATION_ERROR", `Referenced record does not exist: ${message}`);
    case "22P02":
    case "22001":
      return validationError(`Invalid value provided: ${message}`);
    default:
      if (code && code.startsWith("23")) {
        return new ApiError("VALIDATION_ERROR", `Integrity constraint rejected the request: ${message}`);
      }
      return new ApiError("VALIDATION_ERROR", message);
  }
}

/** True when the error carries the Postgres unique-violation SQLSTATE. */
export function isUniqueViolation(error: unknown): boolean {
  const pgLike = error as PgLikeError | null;
  return !!pgLike && typeof pgLike.code === "string" && pgLike.code === "23505";
}

/** True when the error carries the Postgres check-violation SQLSTATE. */
export function isCheckViolation(error: unknown): boolean {
  const pgLike = error as PgLikeError | null;
  return !!pgLike && typeof pgLike.code === "string" && pgLike.code === "23514";
}

/** Throw `ApiError` when a Supabase error object is present. */
export function throwOnError(error: PgLikeError | null): void {
  if (error) {
    throw translatePostgresError(error);
  }
}

/**
 * Detect the Postgres error code on an arbitrary thrown value. supabase-js
 * surfaces SQLSTATE via `error.code` on Postgrest errors; some paths instead
 * embed it in the message ("duplicate key value ... violates unique
 * constraint") — both shapes are recognized so tests can simulate either.
 */
export function pgCodeFrom(error: unknown): string | undefined {
  if (!error) return undefined;
  const pgLike = error as PgLikeError;
  if (typeof pgLike.code === "string" && pgLike.code.length >= 5) {
    return pgLike.code;
  }
  const message = typeof pgLike.message === "string" ? pgLike.message : "";
  if (/duplicate key value/i.test(message) && /unique constraint/i.test(message)) {
    return "23505";
  }
  if (/violates check constraint/i.test(message)) {
    return "23514";
  }
  return undefined;
}

/** Map a Postgres timestamp-ish value to an ISO string (or null). */
export function toIsoOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

/** Map a Postgres timestamp-ish value to an ISO string (never null). */
export function toIso(value: unknown): string {
  const iso = toIsoOrNull(value);
  if (iso === null) {
    throw validationError("Expected a non-null timestamp column.");
  }
  return iso;
}

/** Coerce an unknown column value to a nullable string. */
export function textOrNull(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

/** Coerce an unknown column value to a number (null-safe). */
export function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Coerce an unknown column value to a number, throwing when absent. */
export function numberOrThrow(value: unknown, field: string): number {
  const parsed = numberOrNull(value);
  if (parsed === null) {
    throw validationError(`Expected numeric column ${field} to be present.`);
  }
  return parsed;
}

/** Coerce an unknown column value to a boolean (null-safe). */
export function booleanOrNull(value: unknown): boolean | null {
  if (value === null || value === undefined) return null;
  return Boolean(value);
}

/** Clamp a page/pageSize pair to sane repository limits. */
export function clampPage(page: number, pageSize: number): { from: number; to: number } {
  const safePage = Math.max(1, Math.floor(page));
  const safeSize = Math.min(1000, Math.max(1, Math.floor(pageSize)));
  const from = (safePage - 1) * safeSize;
  return { from, to: from + safeSize - 1 };
}

/* ------------------------------------------------------------------ */
/* Row helpers                                                         */
/* ------------------------------------------------------------------ */

/** New ULID primary key; repositories generate ids server-side (design). */
export function newRecordId(): string {
  return ulid();
}

/** Loose row shape produced by supabase-js for untyped clients. */
export type DbRow = Record<string, unknown>;

/** First row of a select-array result, or null when the result is empty. */
export function firstRow<T = DbRow>(data: unknown): T | null {
  if (Array.isArray(data)) {
    return (data[0] as T | undefined) ?? null;
  }
  return (data as T | null) ?? null;
}

/**
 * True when a Postgres unique-violation mentions the given column/constraint
 * fragment (e.g. "holder_email", "product_lines_name_key"). supabase-js puts
 * the constraint detail into `error.details`/`error.message`; both are checked
 * so mocks can simulate either shape.
 */
export function uniqueViolationOn(error: unknown, fragment: string): boolean {
  if (!isUniqueViolation(error)) return false;
  const pgLike = error as PgLikeError;
  const haystack = `${pgLike.details ?? ""} ${pgLike.message ?? ""}`;
  return haystack.includes(fragment);
}
