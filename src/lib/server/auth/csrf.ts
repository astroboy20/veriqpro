/**
 * CSRF protection for cookie-authenticated mutations (Task 5.2).
 *
 * Model: SameSite=Lax cookies already block cross-site POSTs; this check is
 * the second leg. For mutating methods carrying a session cookie:
 * - an Origin/Referer header naming a FOREIGN host is rejected (403
 *   CSRF_REJECTED);
 * - a same-origin request token header is accepted: either the generic
 *   scripted-request convention (`X-Requested-With: XMLHttpRequest`) or an
 *   `X-CSRF-Token` value matching the session-bound token issued with the
 *   session cookie (`deriveCsrfToken(sessionId)` — keyed on the opaque id,
 *   derived from SESSION_SECRET, so it is bound to exactly one session and
 *   never stored);
 * - requests with no Origin header (same-origin fetch/server-side tools)
 *   pass.
 * Bearer/API-key-authenticated mutations are exempt: no cookie is involved.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

import { csrfRejected } from "@/lib/core/errors";
import { getServerEnv } from "@/lib/server/env";

/** Headers signalling a same-origin scripted request. */
export const CSRF_EXEMPT_HEADERS = ["x-csrf-token", "x-requested-with"] as const;

export const MUTATING_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"]);

/** CSRF header carrying the session-bound token. */
export const CSRF_TOKEN_HEADER = "x-csrf-token";

/** Token domain: fixed length hex digests, base64url session ids. */
const CSRF_TOKEN_PATTERN = /^[0-9a-f]{64}$/;

/**
 * Session-bound CSRF token: HMAC-SHA256(SESSION_SECRET, "csrf|" + sessionId).
 * Derived on demand (never persisted), so rotating SESSION_SECRET invalidates
 * outstanding tokens alongside session cookies.
 */
export function deriveCsrfToken(sessionId: string): string {
  const secret = getServerEnv().SESSION_SECRET;
  return createHmac("sha256", secret)
    .update(`csrf|${sessionId}`, "utf8")
    .digest("hex");
}

/** Timing-safe comparison of a presented CSRF token against the expected one. */
export function csrfTokenMatches(presented: string, expected: string): boolean {
  if (!CSRF_TOKEN_PATTERN.test(presented) || presented.length !== expected.length) {
    return false;
  }
  try {
    return timingSafeEqual(Buffer.from(presented, "utf8"), Buffer.from(expected, "utf8"));
  } catch {
    return false;
  }
}

/** Headers signalling a same-origin scripted request. */
export const CSRF_EXEMPT_HEADERS = ["x-csrf-token", "x-requested-with"] as const;

export const MUTATING_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"]);

/** Extract the request host from `Host` or `x-forwarded-host` headers. */
export function requestHost(headers: Headers): string | null {
  const forwarded = headers.get("x-forwarded-host");
  if (forwarded) return forwarded.split(",")[0]!.trim().toLowerCase();
  const host = headers.get("host");
  return host ? host.trim().toLowerCase() : null;
}

/** Host portion of an Origin/Referer value, lowercase; null when opaque. */
export function originHost(origin: string | null | undefined): string | null {
  if (!origin) return null;
  try {
    return new URL(origin).host.toLowerCase();
  } catch {
    return null;
  }
}

/** True when the request carries a session cookie (cookie-auth candidate). */
export function hasSessionCookie(headers: Headers): boolean {
  const cookie = headers.get("cookie");
  return Boolean(cookie && /(?:^|;\s*)vq_session=/.test(cookie));
}

/** True when a same-origin request token header is present. */
export function hasSameOriginTokenHeader(headers: Headers): boolean {
  for (const name of CSRF_EXEMPT_HEADERS) {
    const value = headers.get(name);
    if (value !== null && value.trim().length > 0) return true;
  }
  return false;
}

/**
 * Enforce the CSRF policy for a mutating request that carries a session
 * cookie. Throws `csrfRejected()` (403) when a foreign Origin is present, or
 * when an `X-CSRF-Token` header is presented but fails the session-bound
 * comparison (an incorrect token is never silently forgiven). Non-mutating
 * requests and cookie-less (Bearer-auth) requests return a sessionCookie
 * flag so callers know whether cookie-auth semantics apply.
 *
 * `expectedCsrfToken` should be `deriveCsrfToken(sessionId)` when the caller
 * already resolved the session id; omit it when only the header-presence
 * convention is enforced (public endpoints without a resolved session).
 */
export function enforceCsrf(
  method: string,
  headers: Headers,
  expectedCsrfToken?: string,
): { sessionCookiePresent: boolean } {
  if (!MUTATING_METHODS.has(method.toUpperCase())) {
    return { sessionCookiePresent: hasSessionCookie(headers) };
  }
  if (!hasSessionCookie(headers)) {
    // Bearer/API-key mutations carry no cookie: exempt.
    return { sessionCookiePresent: false };
  }
  const presented = headers.get(CSRF_TOKEN_HEADER);
  if (presented !== null && presented.trim().length > 0) {
    if (!expectedCsrfToken || !csrfTokenMatches(presented.trim(), expectedCsrfToken)) {
      throw csrfRejected();
    }
    return { sessionCookiePresent: true };
  }
  if (hasSameOriginTokenHeader(headers)) {
    return { sessionCookiePresent: true };
  }
  const origin = headers.get("origin") ?? headers.get("referer");
  const originHostname = originHost(origin);
  if (originHostname === null) {
    // No Origin (or opaque): same-origin server fetch shape; allowed.
    return { sessionCookiePresent: true };
  }
  const host = requestHost(headers);
  if (host && originHostname === host) {
    return { sessionCookiePresent: true };
  }
  throw csrfRejected();
}
