/**
 * Token-bucket rate limiting (Task 5.3; Requirements 8.7, 9.6).
 *
 * In-memory buckets keyed by client IP (auth endpoints) or manufacturer/API-key
 * id (third-party endpoints) with periodic cleanup; no external dependency.
 * Rejections throw `rateLimited(retryAfterSeconds)` so the `withApi` wrapper
 * emits 429 plus a `Retry-After` header (seconds, always >= 1).
 */

import { rateLimited } from "@/lib/core/errors";

/** Fallback identity for local development (no proxy headers present). */
export const LOCAL_DEV_CLIENT_IP = "127.0.0.1";

export interface RateLimitConfig {
  /** Bucket capacity: maximum burst admitted at once. */
  capacity: number;
  /** Steady-state refill rate in tokens per second. */
  refillPerSecond: number;
}

/** Auth endpoints: 10 requests per minute per client IP (Req 8.7). */
export const AUTH_RATE_LIMIT: RateLimitConfig = {
  capacity: 10,
  refillPerSecond: 10 / 60,
};

/** API-key endpoints: 500 requests per minute per key/manufacturer (Req 9.6). */
export const API_KEY_RATE_LIMIT: RateLimitConfig = {
  capacity: 500,
  refillPerSecond: 500 / 60,
};

/** Single bucket state. */
interface Bucket {
  tokens: number;
  lastRefillMs: number;
}

/** Injectable clock so tests can advance time deterministically. */
export type RateLimitClock = () => number;

interface LimiterOptions {
  now?: RateLimitClock;
}

/**
 * Token-bucket limiter factory. `tryConsume(key)` admits (true) or rejects
 * (false, with retryAfterSeconds >= 1 computed from refill state).
 */
export interface RateLimiter {
  tryConsume(key: string): { allowed: boolean; retryAfterSeconds: number };
  /** Drop idle buckets (memory hygiene); keeps live buckets intact. */
  cleanup(): void;
  /** Clear every bucket (deterministic test isolation). */
  reset(): void;
}

export function createRateLimiter(
  config: RateLimitConfig,
  options: LimiterOptions = {},
): RateLimiter {
  const now = options.now ?? Date.now;
  const buckets = new Map<string, Bucket>();
  let lastCleanupMs = now();

  const maxIdleMs = Math.ceil((config.capacity / config.refillPerSecond) * 1000);

  function cleanup(currentMs: number): void {
    if (currentMs - lastCleanupMs < 60_000) return;
    lastCleanupMs = currentMs;
    for (const [key, bucket] of buckets) {
      if (currentMs - bucket.lastRefillMs > maxIdleMs) buckets.delete(key);
    }
  }

  return {
    tryConsume(key) {
      const currentMs = now();
      cleanup(currentMs);
      const existing = buckets.get(key);
      const bucket: Bucket = existing ?? {
        tokens: config.capacity,
        lastRefillMs: currentMs,
      };
      const elapsedSeconds = Math.max(0, (currentMs - bucket.lastRefillMs) / 1000);
      const refilled = Math.min(
        config.capacity,
        bucket.tokens + elapsedSeconds * config.refillPerSecond,
      );
      if (refilled >= 1) {
        buckets.set(key, { tokens: refilled - 1, lastRefillMs: currentMs });
        return { allowed: true, retryAfterSeconds: 0 };
      }
      // Full-token refill time; always signal at least one second.
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((1 - refilled) / config.refillPerSecond),
      );
      buckets.set(key, { tokens: refilled, lastRefillMs: currentMs });
      return { allowed: false, retryAfterSeconds };
    },
    cleanup() {
      const currentMs = now();
      for (const [key, bucket] of buckets) {
        if (currentMs - bucket.lastRefillMs > maxIdleMs) buckets.delete(key);
      }
    },
    reset() {
      buckets.clear();
    },
  };
}

/* ------------------------------------------------------------------ */
/* Request-bound enforcement helpers                                   */
/* ------------------------------------------------------------------ */

/**
 * Client IP from proxy headers: first hop of `x-forwarded-for`, then
 * `x-real-ip`, falling back to the local-dev constant.
 */
export function clientIpFromHeaders(headers: Headers): string {
  const forwardedFor = headers.get("x-forwarded-for");
  if (forwardedFor) {
    const first = forwardedFor.split(",")[0]!.trim();
    if (first) return first;
  }
  const realIp = headers.get("x-real-ip");
  if (realIp) return realIp.trim();
  return LOCAL_DEV_CLIENT_IP;
}

const authLimiter: RateLimiter = createRateLimiter(AUTH_RATE_LIMIT);
const apiKeyLimiter: RateLimiter = createRateLimiter(API_KEY_RATE_LIMIT);

/**
 * Reset internal limiters (test isolation). Buckets are cleared outright so
 * sequential suites never inherit partially drained tokens.
 */
export function resetRateLimiters(): void {
  authLimiter.reset();
  apiKeyLimiter.reset();
}

function enforce(
  limiter: RateLimiter,
  key: string,
): void {
  const outcome = limiter.tryConsume(key);
  if (!outcome.allowed) throw rateLimited(outcome.retryAfterSeconds);
}

/**
 * Enforce the per-IP auth limit for a request; throws the documented 429
 * ApiError (with retryAfterSeconds) on breach. Call at the very start of
 * auth-route handlers so credential work never runs for rejected requests.
 */
export function enforceAuthRateLimit(headers: Headers): void {
  enforce(authLimiter, clientIpFromHeaders(headers));
}

/** Enforce the per-key third-party limit; throws 429 ApiError on breach. */
export function enforceApiKeyRateLimit(key: string): void {
  enforce(apiKeyLimiter, key);
}
