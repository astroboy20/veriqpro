/**
 * Edge middleware (Task 5.4; Requirements 1.8, 8.2).
 *
 * Runs on the Edge runtime only: no node:crypto, no Supabase clients, no
 * repositories. Responsibilities:
 * - fast pre-filter for `/dashboard/**`: a structurally valid session cookie
 *   must be present or the request redirects to `/login?next=…` (full expiry
 *   remains a server-side check in the route handlers);
 * - security headers on every response (CSP with the Next.js nonce +
 *   strict-dynamic pattern, HSTS, X-Frame-Options DENY, nosniff,
 *   strict-origin-when-cross-origin Referrer-Policy);
 * - production plain-HTTP rejection via `x-forwarded-proto`.
 */

import { NextResponse, type NextRequest } from "next/server";

/** Session cookie name shared with src/lib/server/auth/session.ts. */
const SESSION_COOKIE_NAME = "vq_session";

/** Structurally plausible session id (256-bit base64url, 43 chars). */
function hasValidSessionCookieShape(value: string | undefined): boolean {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

/** Random CSP nonce: 32 hex chars (Edge Web Crypto, no Node APIs). */
function newNonce(): string {
  return crypto.randomUUID().replace(/-/g, "");
}

/**
 * Security headers applied to every response leaving the app.
 *
 * CSP follows the Next.js documented nonce pattern: a per-request nonce
 * header (`x-nonce`) forwarded via `NextResponse.next({ request })` plus the
 * nonce-tagged inline bootstrap script and `strict-dynamic`, which lets the
 * app load its hashed chunk scripts without `unsafe-inline`. Chunks must stay
 * same-origin (`script-src https:` would allow ANY https origin).
 */
function applySecurityHeaders(response: NextResponse, nonce: string): NextResponse {
  const isProduction = process.env.NODE_ENV === "production";
  response.headers.set(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      // Tailwind ships stylesheet files; styling needs no 'unsafe-inline'.
      "style-src 'self'",
      // Next.js bootstrap: nonce-tagged inline script + strict-dynamic so
      // lazily loaded chunks inherit the allowance. Development additionally
      // needs eval for HMR/React Refresh and localhost WS for hot reload.
      `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${
        isProduction ? "" : " 'unsafe-eval'"
      }`,
      // Product images are served from Supabase Storage signed URLs.
      "img-src 'self' data: blob: https://*.supabase.co https://mizareridanusfoodandbeverages.com",
      "font-src 'self' data:",
      `connect-src 'self'${isProduction ? "" : " ws: http://localhost:*"}`,
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; "),
  );
  response.headers.set(
    "Strict-Transport-Security",
    "max-age=63072000; includeSubDomains",
  );
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  return response;
}

export async function middleware(
  request: NextRequest,
): Promise<NextResponse> {
  // Production TLS enforcement: reject proxied plain-HTTP requests (Req 8.2).
  const forwardedProto = request.headers.get("x-forwarded-proto");
  if (
    process.env.NODE_ENV === "production" &&
    forwardedProto !== null &&
    forwardedProto.split(",")[0]!.trim().toLowerCase() !== "https"
  ) {
    const rejected = new NextResponse(
      "Insecure transport rejected. Use HTTPS.",
      { status: 426 },
    );
    return applySecurityHeaders(rejected, newNonce());
  }

  const { pathname, search } = request.nextUrl;

  // Dashboard guard (fast pre-filter; expiry re-checked server-side).
  if (pathname.startsWith("/dashboard")) {
    const cookie = request.cookies.get(SESSION_COOKIE_NAME)?.value;
    if (!hasValidSessionCookieShape(cookie)) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = "/login";
      loginUrl.search = "";
      loginUrl.searchParams.set("next", pathname + search);
      return applySecurityHeaders(NextResponse.redirect(loginUrl), newNonce());
    }
  }

  const nonce = newNonce();
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  return applySecurityHeaders(
    NextResponse.next({ request: { headers: requestHeaders } }),
    nonce,
  );
}

/**
 * Matcher: everything except Next internals and static assets — API route
 * handlers therefore also receive security headers (their JSON envelopes add
 * `cache-control: no-store` themselves), as do consumer routes such as
 * `/verify/[token]`, `/scan`, `/leaderboard`.
 */
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
