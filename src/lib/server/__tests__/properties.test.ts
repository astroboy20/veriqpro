/**
 * Feature: veri-q-pro — property-based tests over server orchestration
 * modules with in-memory seams (Task 15 subset): rate limiter bounds
 * (Property 15), session sliding window (Property 10), counterfeit alert
 * predicate (Property 12).
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  API_KEY_RATE_LIMIT,
  AUTH_RATE_LIMIT,
  createRateLimiter,
  type RateLimitConfig,
} from "@/lib/server/rate-limit";
import { getSessionFromRequest } from "@/lib/server/auth/session";
import { runAlertEngine } from "@/lib/server/alert-engine";
import type { Repositories } from "@/lib/server/repositories";

function assertWindowBound(config: RateLimitConfig, increments: number[]) {
  let nowMs = 0;
  const limiter = createRateLimiter(config, { now: () => nowMs });
  const admittedAt: number[] = [];

  for (const stepMs of increments) {
    nowMs += stepMs;
    const outcome = limiter.tryConsume("client-key");
    if (outcome.allowed) {
      admittedAt.push(nowMs);
    } else {
      // Every rejection signals a retry delay of at least one second.
      expect(outcome.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    }
  }

  // Token-bucket bound: within any 60s window, admissions cannot exceed the
  // burst capacity plus what refills during that window (2 × capacity here,
  // since both presets refill exactly their capacity per minute).
  const bound = config.capacity + config.refillPerSecond * 60;
  for (const t of admittedAt) {
    const inWindow = admittedAt.filter((ts) => ts > t - 60_000 && ts <= t).length;
    expect(inWindow).toBeLessThanOrEqual(bound);
  }
}

describe("Property 15: rate-limiter window bounds with retry signalling", () => {
  it("auth limiter (10/min) never exceeds its window bound and always signals Retry-After", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 5_000 }), { minLength: 10, maxLength: 300 }),
        (increments) => assertWindowBound(AUTH_RATE_LIMIT, increments),
      ),
      { numRuns: 100 },
    );
  });

  it("API-key limiter (500/min) never exceeds its window bound and always signals Retry-After", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 5_000 }), { minLength: 10, maxLength: 300 }),
        (increments) => assertWindowBound(API_KEY_RATE_LIMIT, increments),
      ),
      { numRuns: 100 },
    );
  });
});

describe("Property 10: session validity is exactly the 24h sliding window", () => {
  it("accepts sessions before expiry (sliding it) and rejects + deletes expired ones", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: -3_600_000, max: 48 * 3_600_000 }),
        async (offsetFromExpiryMs) => {
          const expiryMs = Date.parse("2026-06-01T12:00:00.000Z");
          const now = new Date(expiryMs + offsetFromExpiryMs);
          let storedExpiry = expiryMs;
          let deleted = false;
          let touchedExpiry: string | null = null;

          const repos = {
            manufacturers: {
              findSession: async () => ({
                id: "session-id",
                manufacturerId: "01JMFR",
                consumerId: null,
                role: "manufacturer" as const,
                expiresAt: new Date(storedExpiry).toISOString(),
                createdAt: "2026-05-31T12:00:00.000Z",
              }),
              touchSession: async (_id: string, expiresAt: string) => {
                touchedExpiry = expiresAt;
                storedExpiry = Date.parse(expiresAt);
                return true;
              },
              deleteSession: async () => {
                deleted = true;
              },
            },
          } as unknown as Parameters<typeof getSessionFromRequest>[1];

          const lookup = await getSessionFromRequest("vq_session=abc", repos, now);
          if (offsetFromExpiryMs < 0) {
            expect(lookup).not.toBeNull();
            expect(deleted).toBe(false);
            expect(touchedExpiry).toBe(
              new Date(now.getTime() + 24 * 3_600_000).toISOString(),
            );
          } else {
            expect(lookup).toBeNull();
            expect(deleted).toBe(true);
            expect(touchedExpiry).toBeNull();
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe("Property 12: counterfeit alert threshold window predicate", () => {
  it("raises (and records) an alert exactly when the trailing-24h count exceeds the threshold", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 30 }),
        fc.integer({ min: 2, max: 10 }),
        async (scanCount, threshold) => {
          const recorded: unknown[] = [];
          const repositories = {
            scanEvents: {
              countForSerialSince: async () => scanCount,
            },
            alerts: {
              recordOpenAlertIfAbsent: async (input: unknown) => {
                recorded.push(input);
                return {
                  id: "alert-1",
                  codeSerial: "SERIAL1",
                  productLineId: "line-1",
                  scanCount,
                  windowStart: "2026-06-01T00:00:00.000Z",
                  resolvedAt: null,
                  createdAt: "2026-06-01T00:00:00.000Z",
                };
              },
            },
          } as unknown as Repositories;

          const result = await runAlertEngine({
            codeSerial: "SERIAL1",
            productLineId: "line-1",
            counterfeitThreshold: threshold,
            repositories,
            now: new Date("2026-06-02T00:00:00.000Z"),
          });

          const shouldAlert = scanCount > threshold;
          expect(result.scanCount).toBe(scanCount);
          expect(result.alertRaised).toBe(shouldAlert);
          expect(recorded).toHaveLength(shouldAlert ? 1 : 0);
        },
      ),
      { numRuns: 200 },
    );
  });
});
