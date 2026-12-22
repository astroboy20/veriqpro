/**
 * Session management (Task 5.2; Requirements 1.4, 1.8, 8.4).
 *
 * The cookie carries ONLY an opaque high-entropy session id (never a
 * serialized or signed user payload); server-side rows in `sessions` are the
 * source of truth. Attributes: HttpOnly, Secure (production), SameSite=Lax,
 * Path=/, Max-Age aligned to the 24-hour sliding window. Valid reads slide
 * the expiry forward (24h inactivity window); expired rows are deleted and
 * read as absent. Handlers answer 401 UNAUTHENTICATED on missing/expired
 * sessions.
 */

import { randomBytes } from "node:crypto";

import { unauthenticated } from "@/lib/core/errors";
import type { Manufacturer } from "@/lib/core/types";
import { deriveCsrfToken } from "@/lib/server/auth/csrf";
import { getServerEnv } from "@/lib/server/env";
import type { PersistedSession } from "@/lib/server/repositories/manufacturers";
import type { AuthRepositories } from "@/lib/server/auth/common";
import { enforceCsrf } from "@/lib/server/auth/csrf";
import { createRequestScopedClient } from "@/lib/server/supabase/server";
import { createRepositories, type Repositories } from "@/lib/server/repositories";

/** Session cookie name (opaque id bearer only). */
export const SESSION_COOKIE_NAME = "vq_session";

/** Sliding inactivity window (Requirement 8.4). */
export const SESSION_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Cookie lifetime in seconds, aligned to the sliding window. */
export const SESSION_COOKIE_MAX_AGE_SECONDS = Math.floor(SESSION_WINDOW_MS / 1000);

/** Structurally plausible session id: 32 bytes of entropy, base64url. */
export function isValidSessionCookieShape(value: string | undefined | null): boolean {
  return (
    typeof value === "string" &&
    /^[A-Za-z0-9_-]{43}$/.test(value)
  );
}

/** Fresh opaque session id: 256 bits of entropy, base64url-encoded. */
export function newSessionId(): string {
  return randomBytes(32).toString("base64url");
}

function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

/** Serialize a Set-Cookie value for the given session id. */
export function serializeSessionCookie(sessionId: string): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${sessionId}`,
    "HttpOnly",
    "Path=/",
    `Max-Age=${SESSION_COOKIE_MAX_AGE_SECONDS}`,
    "SameSite=Lax",
  ];
  if (isProduction()) parts.push("Secure");
  return parts.join("; ");
}

/** Serialize the cookie-clearing Set-Cookie value (logout). */
export function serializeSessionCookieClear(): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "HttpOnly",
    "Path=/",
    "Max-Age=0",
    "SameSite=Lax",
  ];
  if (isProduction()) parts.push("Secure");
  return parts.join("; ");
}

/** Extract the session cookie value from a Cookie header string. */
export function readSessionCookie(cookieHeader: string | null | undefined): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim();
    if (!trimmed.startsWith(`${SESSION_COOKIE_NAME}=`)) continue;
    const value = trimmed.slice(SESSION_COOKIE_NAME.length + 1);
    return value.length > 0 ? decodeURIComponent(value) : null;
  }
  return null;
}

/** Manufacturer-scoped context returned to protected handlers (RBAC). */
export interface ManufacturerAuthContext {
  manufacturerId: string;
  session: PersistedSession;
  /** Request-scoped repository set carrying the manufacturer claim. */
  repositories: Repositories;
}

/** Consumer-scoped context for rewards/recycling handlers (Req 4.5, 7.2). */
export interface ConsumerAuthContext {
  consumerId: string;
  session: PersistedSession;
  /** Request-scoped repository set carrying the consumer claim. */
  repositories: Repositories;
}

/** Session read outcome: session row plus owner manufacturer when applicable. */
export interface SessionLookup {
  session: PersistedSession;
  manufacturer?: Manufacturer | null;
}

/**
 * Load, validate, and slide the session referenced by the request's cookie.
 * Returns null when no structurally valid cookie is present, the session row
 * is missing, or the row has expired (expired rows are deleted).
 */
export async function getSessionFromRequest(
  cookieHeader: string | null | undefined,
  repos: Pick<AuthRepositories, "manufacturers">,
  now: Date = new Date(),
): Promise<SessionLookup | null> {
  const cookieValue = readSessionCookie(cookieHeader);
  if (!cookieValue) return null;
  const session = await repos.manufacturers.findSession(cookieValue);
  if (!session) return null;
  if (new Date(session.expiresAt).getTime() <= now.getTime()) {
    await repos.manufacturers.deleteSession(session.id);
    return null;
  }
  // Slide the 24 h window on every valid read (Requirement 1.8).
  const slid = new Date(now.getTime() + SESSION_WINDOW_MS).toISOString();
  await repos.manufacturers.touchSession(session.id, slid);
  return { session: { ...session, expiresAt: slid } };
}

/** Create a manufacturer session and its Set-Cookie header value. */
export async function createSessionForManufacturer(
  manufacturerId: string,
  repos: Pick<AuthRepositories, "manufacturers">,
  now: Date = new Date(),
): Promise<{ session: PersistedSession; setCookie: string; csrfToken: string }> {
  const session = await repos.manufacturers.createSession({
    manufacturerId,
    consumerId: null,
    role: "manufacturer",
    expiresAt: new Date(now.getTime() + SESSION_WINDOW_MS).toISOString(),
  });
  return {
    session,
    setCookie: serializeSessionCookie(session.id),
    csrfToken: deriveCsrfToken(session.id),
  };
}

/** Create a consumer session and its Set-Cookie header value. */
export async function createSessionForConsumer(
  consumerId: string,
  repos: Pick<AuthRepositories, "manufacturers">,
  now: Date = new Date(),
): Promise<{ session: PersistedSession; setCookie: string; csrfToken: string }> {
  const session = await repos.manufacturers.createSession({
    manufacturerId: null,
    consumerId,
    role: "consumer",
    expiresAt: new Date(now.getTime() + SESSION_WINDOW_MS).toISOString(),
  });
  return {
    session,
    setCookie: serializeSessionCookie(session.id),
    csrfToken: deriveCsrfToken(session.id),
  };
}

/** Delete the session row and produce the cookie-clearing header value. */
export async function destroySession(
  sessionId: string,
  repos: Pick<AuthRepositories, "manufacturers">,
): Promise<{ clearedCookie: string }> {
  await repos.manufacturers.deleteSession(sessionId);
  return { clearedCookie: serializeSessionCookieClear() };
}

/**
 * Resolve the request-scoped repository set for a manufacturer session. The
 * Supabase client carries the `app.manufacturer_id` claim so repositories'
 * explicit ownership filters and RLS both observe the same identity.
 */
export function repositoriesForManufacturer(manufacturerId: string): Repositories {
  // Env is validated lazily here; repository composition requires secrets.
  void getServerEnv();
  return createRepositories(
    createRequestScopedClient({ manufacturerId }),
  );
}

/**
 * Resolve the request-scoped repository set for a consumer session. The
 * client carries the `app.consumer_id` claim used by the points-ledger RLS
 * policies (Req 4.5/8.5).
 */
export function repositoriesForConsumer(consumerId: string): Repositories {
  void getServerEnv();
  return createRepositories(
    createRequestScopedClient({ consumerId }),
  );
}

/**
 * Require an active manufacturer session: throws `unauthenticated()` (401)
 * when the session is missing, expired, or not manufacturer-scoped, and
 * otherwise returns the manufacturer-scoped context used for RBAC filtering.
 * CSRF enforcement for cookie-authenticated mutations runs here so no
 * protected handler can forget it.
 */
export async function requireManufacturerSession(
  cookieHeader: string | null | undefined,
  repos: AuthRepositories,
  options: {
    now?: Date;
    method?: string;
    headers?: Headers;
  } = {},
): Promise<ManufacturerAuthContext> {
  const lookup = await getSessionFromRequest(cookieHeader, repos, options.now ?? new Date());
  if (!lookup || !lookup.session.manufacturerId) {
    throw unauthenticated();
  }
  const manufacturerId = lookup.session.manufacturerId;
  if (options.headers && options.method) {
    enforceCsrf(options.method, options.headers, deriveCsrfToken(lookup.session.id));
  }
  return {
    manufacturerId,
    session: lookup.session,
    repositories: repositoriesForManufacturer(manufacturerId),
  };
}

/**
 * Require an active consumer session (rewards profile, recycling check-in):
 * throws `unauthenticated()` (401) when missing/expired or not
 * consumer-scoped, with the same CSRF enforcement as the manufacturer path.
 */
export async function requireConsumerSession(
  cookieHeader: string | null | undefined,
  repos: AuthRepositories,
  options: {
    now?: Date;
    method?: string;
    headers?: Headers;
  } = {},
): Promise<ConsumerAuthContext> {
  const lookup = await getSessionFromRequest(cookieHeader, repos, options.now ?? new Date());
  if (!lookup || !lookup.session.consumerId) {
    throw unauthenticated();
  }
  const consumerId = lookup.session.consumerId;
  if (options.headers && options.method) {
    enforceCsrf(options.method, options.headers, deriveCsrfToken(lookup.session.id));
  }
  return {
    consumerId,
    session: lookup.session,
    repositories: repositoriesForConsumer(consumerId),
  };
}
