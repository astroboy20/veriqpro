/**
 * Integration (Task 16.3): the auth-endpoint limiter admits 10 requests/IP/
 * minute then rejects with 429 RATE_LIMITED + Retry-After. Isolated in its
 * own file because the limiter is module-global state.
 */
import { describe, expect, it } from "vitest";

process.env.SESSION_SECRET ??= "rate-limit-test-secret";
process.env.SUPABASE_URL ??= "https://rate-limit-test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "rate-limit-test-service-key";
process.env.SUPABASE_ANON_KEY ??= "rate-limit-test-anon-key";

import { createLoginRoute, type AuthRouteDeps } from "@/lib/server/api/auth-routes";

describe("auth rate limiting (integration)", () => {
  it("rejects the 11th login attempt within a minute with 429 + Retry-After", async () => {
    const repositories = {
      manufacturers: {
        findByHolderEmail: async () => null,
        findById: async () => null,
        create: async () => {
          throw new Error("unused");
        },
        update: async () => {
          throw new Error("unused");
        },
        activate: async () => {
          throw new Error("unused");
        },
        createSession: async () => {
          throw new Error("must not reach session creation");
        },
        findSession: async () => null,
        touchSession: async () => false,
        deleteSession: async () => {},
      },
      apiKeys: {
        issue: async () => {
          throw new Error("unused");
        },
        findByHash: async () => null,
        findByHashAndPrefix: async () => null,
        markUsed: async () => {},
        revokeOwned: async () => {
          throw new Error("unused");
        },
        listForManufacturer: async () => [],
      },
    } as unknown as NonNullable<AuthRouteDeps["repositories"]>;

    // Fast compare seam: 11 real bcrypt compares take seconds, during which
    // the token bucket refills enough to admit the 11th request. The seam
    // keeps all 11 attempts inside the same instant for a deterministic 429.
    const login = createLoginRoute({
      repositories,
      compare: async () => false,
    });
    const ctx = { params: Promise.resolve({}) };
    const attempt = () =>
      login(
        new Request("https://app.example/api/v1/auth/login", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": "203.0.113.7",
          },
          body: JSON.stringify({ holderEmail: "nobody@example.com", password: "Str0ng!Pass" }),
        }),
        ctx,
      );

    for (let i = 0; i < 10; i += 1) {
      const res = await attempt();
      expect(res.status).toBe(401);
    }

    const eleventh = await attempt();
    expect(eleventh.status).toBe(429);
    const body = (await eleventh.json()) as { error: { code: string } };
    expect(body.error.code).toBe("RATE_LIMITED");
    const retryAfter = Number(eleventh.headers.get("retry-after"));
    expect(retryAfter).toBeGreaterThanOrEqual(1);
  }, 120_000);
});
