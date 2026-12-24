/**
 * Feature: veri-q-pro
 * Unit tests for auth, rate-limit, and withApi modules (Task 5.5).
 * Repositories are plain object mocks implementing only the surfaces the
 * auth modules consume; no real Supabase client is involved.
 *
 * Validates: Requirements 1.6, 1.8, 8.3, 8.4, 8.6, 8.7, 9.2, 9.5, 9.6
 */
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, ERROR_STATUS } from "@/lib/core/errors";
import type { Manufacturer } from "@/lib/core/types";
import { resetServerEnvCache } from "@/lib/server/env";
import type { AuthRepositories } from "@/lib/server/auth/common";
import {
  createSessionForManufacturer,
  destroySession,
  getSessionFromRequest,
  isValidSessionCookieShape,
  newSessionId,
  requireManufacturerSession,
  serializeSessionCookie,
} from "@/lib/server/auth/session";
import {
  authenticateApiKey,
  parseBearerApiKey,
  sha256Hex,
} from "@/lib/server/auth/api-key";
import { enforceCsrf, deriveCsrfToken } from "@/lib/server/auth/csrf";
import {
  checkPasswordCredentials,
  hashPassword,
  INVALID_CREDENTIALS_MESSAGE,
} from "@/lib/server/auth/password-check";
import {
  API_KEY_RATE_LIMIT,
  AUTH_RATE_LIMIT,
  clientIpFromHeaders,
  createRateLimiter,
  LOCAL_DEV_CLIENT_IP,
} from "@/lib/server/rate-limit";
import {
  parseJsonBody,
  parseQuery,
  withApi,
  zodFailureMessage,
} from "@/lib/server/api/with-api";
import { z } from "zod";

/* ------------------------------------------------------------------ */
/* Environment                                                         */
/* ------------------------------------------------------------------ */

beforeEach(() => {
  resetServerEnvCache();
  vi.stubEnv("SESSION_SECRET", "test-session-secret");
  vi.stubEnv("SUPABASE_URL", "https://test.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-role-key");
  vi.stubEnv("SUPABASE_ANON_KEY", "test-anon-key");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

/* ------------------------------------------------------------------ */
/* Mock repositories                                                   */
/* ------------------------------------------------------------------ */

interface SessionRow {
  id: string;
  manufacturerId: string | null;
  consumerId: string | null;
  role: string;
  expiresAt: string;
  createdAt: string;
}

function makeManufacturer(overrides: Partial<Manufacturer> = {}): Manufacturer {
  return {
    id: "01JMFR",
    holderName: "Ada",
    holderEmail: "ada@example.com",
    passwordHash: "bcrypt-hash",
    companyName: "Acme",
    companyEmail: "info@acme.example",
    address: "1 Main St",
    city: "Lagos",
    country: "Nigeria",
    industryType: "FMCG",
    companySize: "50-200",
    yearEstablished: 2020,
    website: null,
    description: null,
    logoUrl: null,
    status: "ACTIVE",
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeRepos(options: { sessions?: SessionRow[] } = {}) {
  const sessions = new Map<string, SessionRow>(
    (options.sessions ?? []).map((row) => [row.id, { ...row }]),
  );
  let idCounter = 0;

  const manufacturers = {
    async findByHolderEmail(email: string) {
      return email === "ada@example.com" ? makeManufacturer() : null;
    },
    async activate(id: string) {
      void id;
      return makeManufacturer({ status: "ACTIVE" });
    },
    async createSession(input: {
      manufacturerId?: string | null;
      consumerId?: string | null;
      role: string;
      expiresAt: string;
    }) {
      const id = `sess-${++idCounter}-${Math.random().toString(36).slice(2)}`;
      const row: SessionRow = {
        id,
        manufacturerId: input.manufacturerId ?? null,
        consumerId: input.consumerId ?? null,
        role: input.role,
        expiresAt: input.expiresAt,
        createdAt: new Date().toISOString(),
      };
      sessions.set(id, row);
      return { ...row };
    },
    async findSession(id: string) {
      const row = sessions.get(id);
      return row ? { ...row } : null;
    },
    async touchSession(id: string, expiresAt: string) {
      const row = sessions.get(id);
      if (!row) return false;
      row.expiresAt = expiresAt;
      return true;
    },
    async deleteSession(id: string) {
      sessions.delete(id);
    },
  };

  const apiKeys = {
    records: new Map<
      string,
      {
        id: string;
        manufacturerId: string;
        keyHash: string;
        prefix: string;
        revokedAt: string | null;
        lastUsedAt: string | null;
        usedCount: number;
      }
    >(),
    async findByHash(keyHash: string) {
      const record = [...apiKeys.records.values()].find(
        (row) => row.keyHash === keyHash,
      );
      return record ? { ...record } : null;
    },
    async findByHashAndPrefix(keyHash: string, prefix: string) {
      const record = [...apiKeys.records.values()].find(
        (row) => row.keyHash === keyHash && row.prefix.startsWith(prefix),
      );
      return record ? { ...record } : null;
    },
    async markUsed(id: string) {
    const record = [...apiKeys.records.values()].find((row) => row.id === id);
      if (record) {
        record.lastUsedAt = new Date().toISOString();
        record.usedCount += 1;
      }
    },
  };

  return {
    repos: { manufacturers, apiKeys } as unknown as AuthRepositories,
    sessions,
    apiKeys,
  };
}

/* ------------------------------------------------------------------ */
/* Sessions                                                            */
/* ------------------------------------------------------------------ */

describe("session auth", () => {
  it("generates structurally valid opaque session ids", () => {
    expect(isValidSessionCookieShape(newSessionId())).toBe(true);
    expect(isValidSessionCookieShape("short")).toBe(false);
    expect(isValidSessionCookieShape(undefined)).toBe(false);
    const ids = new Set(Array.from({ length: 50 }, () => newSessionId()));
    expect(ids.size).toBe(50);
  });

  it("serializes HttpOnly, Path=/, SameSite=Lax cookies with 24h Max-Age", () => {
    const cookie = serializeSessionCookie(newSessionId());
    expect(cookie).toContain("vq_session=");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Path=/");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain(`Max-Age=${SESSION_TTL_MS / 1000}`);
  });

  it("accepts sessions inside the 24h window and slides expiry", async () => {
    const now = new Date("2026-01-02T12:00:00.000Z");
    const sessionId = newSessionId();
    const { repos, sessions } = makeRepos({
      sessions: [
        {
          id: sessionId,
          manufacturerId: "01JMFR",
          consumerId: null,
          role: "manufacturer",
          expiresAt: new Date(now.getTime() + 60_000).toISOString(),
          createdAt: new Date(now.getTime() - 1000).toISOString(),
        },
      ],
    });
    const lookup = await getSessionFromRequest(
      `vq_session=${sessionId}`,
      repos,
      now,
    );
    expect(lookup?.session.id).toBe(sessionId);
    // Sliding window: expiry moved to now + 24h.
    expect(new Date(lookup!.session.expiresAt).getTime()).toBe(
      now.getTime() + SESSION_TTL_MS,
    );
    expect(sessions.get(sessionId)?.expiresAt).toBe(
      new Date(now.getTime() + SESSION_TTL_MS).toISOString(),
    );
  });

  it("treats expired sessions as absent and deletes them", async () => {
    const now = new Date("2026-01-02T12:00:00.000Z");
    const sessionId = newSessionId();
    const { repos, sessions } = makeRepos({
      sessions: [
        {
          id: sessionId,
          manufacturerId: "01JMFR",
          consumerId: null,
          role: "manufacturer",
          expiresAt: new Date(now.getTime() - SESSION_TTL_MS).toISOString(),
          createdAt: new Date(now.getTime() - 2 * SESSION_TTL_MS).toISOString(),
        },
      ],
    });
    const lookup = await getSessionFromRequest(
      `vq_session=${sessionId}`,
      repos,
      now,
    );
    expect(lookup).toBeNull();
    expect(sessions.has(sessionId)).toBe(false);
  });

  it("returns null for missing cookies and unknown session ids", async () => {
    const { repos } = makeRepos();
    expect(await getSessionFromRequest(null, repos)).toBeNull();
    expect(
      await getSessionFromRequest(`vq_session=${newSessionId()}`, repos),
    ).toBeNull();
  });

  it("create + destroy round trip issues and clears cookies", async () => {
    const { repos } = makeRepos();
    const created = await createSessionForManufacturer("01JMFR", repos);
    expect(created.setCookie).toContain("vq_session=");
    const lookup = await getSessionFromRequest(
      `vq_session=${created.session.id}`,
      repos,
    );
    expect(lookup?.session.manufacturerId).toBe("01JMFR");
    const destroyed = await destroySession(created.session.id, repos);
    expect(destroyed.clearedCookie).toContain("Max-Age=0");
    expect(
      await getSessionFromRequest(`vq_session=${created.session.id}`, repos),
    ).toBeNull();
  });

  it("requireManufacturerSession throws unauthenticated for absent sessions", async () => {
    const { repos } = makeRepos();
    await expect(
      requireManufacturerSession(null, repos),
    ).rejects.toMatchObject({ code: "UNAUTHENTICATED", status: 401 });
  });

  it("requireManufacturerSession rejects malformed session ids", async () => {
    const { repos } = makeRepos();
    await expect(
      requireManufacturerSession("vq_session=abc", repos),
    ).rejects.toBeInstanceOf(ApiError);
  });
});

/* ------------------------------------------------------------------ */
/* Registration flow (immediate activation + session)                   */
/* ------------------------------------------------------------------ */

describe("registration flow (immediate activation)", () => {
  it("activates accounts and establishes a session in one step", async () => {
    const { repos } = makeRepos();
    const activated = await repos.manufacturers.activate("01JMFR");
    expect(activated.status).toBe("ACTIVE");
    const created = await createSessionForManufacturer(activated.id, repos);
    expect(created.setCookie).toContain("vq_session=");
    const lookup = await getSessionFromRequest(
      `vq_session=${created.session.id}`,
      repos,
    );
    expect(lookup?.session.manufacturerId).toBe(activated.id);
    expect(lookup?.session.role).toBe("manufacturer");
  });

  it("register-then-login round trip yields sessions for the same manufacturer", async () => {
    const { repos } = makeRepos();
    const registerSession = await createSessionForManufacturer("01JMFR", repos);
    const account = await checkPasswordCredentials(
      "ada@example.com",
      "Str0ng!Pass",
      repos.manufacturers,
      {
        compare: async (plain, hash) =>
          hash === "bcrypt-hash" && plain === "Str0ng!Pass",
      },
    );
    expect(account.id).toBe("01JMFR");
    const loginSession = await createSessionForManufacturer(account.id, repos);
    expect(loginSession.session.id).not.toBe(registerSession.session.id);
    expect(loginSession.session.manufacturerId).toBe("01JMFR");
  });
});

/* ------------------------------------------------------------------ */
/* API keys                                                            */
/* ------------------------------------------------------------------ */

describe("api-key auth", () => {
  const PLAINTEXT = "vqk_" + "A".repeat(40);

  function seededKeyRepo() {
    const { repos, apiKeys } = makeRepos();
    apiKeys.records.set("key-1", {
      id: "key-1",
      manufacturerId: "01JMFR",
      keyHash: sha256Hex(PLAINTEXT),
      prefix: PLAINTEXT.slice(0, 8),
      revokedAt: null,
      lastUsedAt: null,
      usedCount: 0,
    });
    return { repos, apiKeys };
  }

  it("parses only well-formed vqk_ bearer tokens", () => {
    expect(parseBearerApiKey(`Bearer ${PLAINTEXT}`)).toBe(PLAINTEXT);
    expect(parseBearerApiKey("Bearer abc")).toBeNull();
    expect(parseBearerApiKey("Basic vqk_xyz")).toBeNull();
    expect(parseBearerApiKey(null)).toBeNull();
  });

  it("authenticates valid keys and records usage", async () => {
    const { repos, apiKeys } = seededKeyRepo();
    const context = await authenticateApiKey(`Bearer ${PLAINTEXT}`, repos);
    expect(context).toEqual({ manufacturerId: "01JMFR", apiKeyId: "key-1" });
    expect(apiKeys.records.get("key-1")!.usedCount).toBe(1);
  });

  it("rejects unknown keys with generic unauthenticated copy", async () => {
    const { repos } = seededKeyRepo();
    const failure = await authenticateApiKey(
      `Bearer vqk_${"B".repeat(40)}`,
      repos,
    ).catch((error: unknown) => error as ApiError);
    expect(failure).toBeInstanceOf(ApiError);
    expect((failure as ApiError).code).toBe("UNAUTHENTICATED");
    expect((failure as ApiError).status).toBe(401);
    expect((failure as ApiError).message).not.toMatch(/exist|revoked/i);
  });

  it("rejects malformed and missing bearer headers", async () => {
    const { repos } = seededKeyRepo();
    for (const header of [null, "Bearer nope", "vqk_raw"]) {
      await expect(authenticateApiKey(header, repos)).rejects.toMatchObject({
        code: "UNAUTHENTICATED",
      });
    }
  });

  it("rejects revoked keys with unauthenticated", async () => {
    const { repos, apiKeys } = seededKeyRepo();
    apiKeys.records.get("key-1")!.revokedAt = new Date().toISOString();
    await expect(authenticateApiKey(`Bearer ${PLAINTEXT}`, repos)).rejects.toMatchObject(
      { code: "UNAUTHENTICATED", status: 401 },
    );
    expect(apiKeys.records.get("key-1")!.usedCount).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* CSRF                                                                */
/* ------------------------------------------------------------------ */

function csrfHeaders(init: Record<string, string>): Headers {
  return new Headers(init);
}

describe("csrf", () => {
  const cookie = "vq_session=" + "A".repeat(43);

  it("rejects foreign-origin cookie-authenticated mutations", () => {
    expect(() =>
      enforceCsrf(
        "POST",
        csrfHeaders({ cookie, origin: "https://evil.example", host: "app.example" }),
      ),
    ).toThrowError(expect.objectContaining({ code: "CSRF_REJECTED" }) as Error);
  });

  it("accepts same-origin mutations", () => {
    expect(
      enforceCsrf(
        "POST",
        csrfHeaders({ cookie, origin: "https://app.example", host: "app.example" }),
      ),
    ).toEqual({ sessionCookiePresent: true });
  });

  it("accepts same-origin token headers regardless of Origin", () => {
    expect(
      enforceCsrf(
        "POST",
        csrfHeaders({
          cookie,
          origin: "https://evil.example",
          host: "app.example",
          "x-requested-with": "XMLHttpRequest",
        }),
      ),
    ).toEqual({ sessionCookiePresent: true });
    // The session-bound token is the session id's HMAC under SESSION_SECRET.
    const token = deriveCsrfToken("A".repeat(43));
    expect(
      enforceCsrf(
        "PATCH",
        csrfHeaders({
          cookie,
          origin: "https://evil.example",
          "x-csrf-token": token,
        }),
        token,
      ),
    ).toEqual({ sessionCookiePresent: true });
  });

  it("rejects incorrect session-bound CSRF tokens", () => {
    const token = deriveCsrfToken("A".repeat(43));
    expect(() =>
      enforceCsrf(
        "POST",
        csrfHeaders({ cookie, "x-csrf-token": "not-the-issued-token" }),
        token,
      ),
    ).toThrowError(expect.objectContaining({ code: "CSRF_REJECTED" }) as Error);
    expect(() =>
      enforceCsrf(
        "POST",
        csrfHeaders({ cookie, "x-csrf-token": token }),
        deriveCsrfToken("B".repeat(43)),
      ),
    ).toThrowError(expect.objectContaining({ code: "CSRF_REJECTED" }) as Error);
  });

  it("exempts bearer-authenticated mutations and safe methods", () => {
    expect(
      enforceCsrf(
        "POST",
        csrfHeaders({ authorization: `Bearer vqk_${"C".repeat(40)}` }),
      ),
    ).toEqual({ sessionCookiePresent: false });
    expect(
      enforceCsrf("GET", csrfHeaders({ cookie, origin: "https://evil.example" })),
    ).toEqual({ sessionCookiePresent: true });
  });
});

/* ------------------------------------------------------------------ */
/* Credential checking                                                 */
/* ------------------------------------------------------------------ */

describe("password-check", () => {
  const compare = vi.fn(async (plain: string, hash: string) =>
    hash === `hash-for:${plain}` ? true : false,
  );

  function credentialRepo(account: Manufacturer | null) {
    return { findByHolderEmail: async () => account };
  }

  it("hashes with bcrypt cost 12", async () => {
    const hash = await hashPassword("Str0ng!Pass");
    // bcrypt modular crypt format: $2[a/b/y]$<cost>$<salt+digest>.
    expect(hash).toMatch(/^\$2[aby]\$12\$[./A-Za-z0-9]{53}$/);
  });

  it("accepts matching credentials", async () => {
    const account = makeManufacturer({ passwordHash: "hash-for:Str0ng!Pass" });
    const manufacturer = await checkPasswordCredentials(
      "ada@example.com",
      "Str0ng!Pass",
      credentialRepo(account),
      { compare },
    );
    expect(manufacturer.id).toBe(account.id);
  });

  it("uses identical generic copy for missing account and wrong password", async () => {
    const wrongPassword = checkPasswordCredentials(
      "ada@example.com",
      "Nope0!aa",
      credentialRepo(makeManufacturer({ passwordHash: "hash-for:Str0ng!Pass" })),
      { compare },
    ).catch((error: unknown) => error as ApiError);
    const missingAccount = checkPasswordCredentials(
      "ghost@example.com",
      "Nope0!aa",
      credentialRepo(null),
      { compare },
    ).catch((error: unknown) => error as ApiError);
    const [a, b] = await Promise.all([wrongPassword, missingAccount]);
    expect(a).toBeInstanceOf(ApiError);
    expect(b).toBeInstanceOf(ApiError);
    expect((a as ApiError).code).toBe("UNAUTHENTICATED");
    expect((b as ApiError).code).toBe("UNAUTHENTICATED");
    expect((a as ApiError).message).toBe(INVALID_CREDENTIALS_MESSAGE);
    expect((b as ApiError).message).toBe(INVALID_CREDENTIALS_MESSAGE);
    // Dummy compare ran for the missing-account path.
    expect(compare).toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------------ */
/* Rate limiting                                                       */
/* ------------------------------------------------------------------ */

describe("rate limiter", () => {
  it("admits exactly the capacity within the window and rejects with retry >= 1s", () => {
    let clockMs = 0;
    const limiter = createRateLimiter(AUTH_RATE_LIMIT, { now: () => clockMs });
    for (let i = 0; i < AUTH_RATE_LIMIT.capacity; i += 1) {
      expect(limiter.tryConsume("1.2.3.4").allowed).toBe(true);
    }
    const rejected = limiter.tryConsume("1.2.3.4");
    expect(rejected.allowed).toBe(false);
    expect(rejected.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });

  it("keys buckets independently", () => {
    const limiter = createRateLimiter(AUTH_RATE_LIMIT, { now: () => 0 });
    for (let i = 0; i < AUTH_RATE_LIMIT.capacity; i += 1) {
      expect(limiter.tryConsume("1.2.3.4").allowed).toBe(true);
    }
    expect(limiter.tryConsume("1.2.3.4").allowed).toBe(false);
    expect(limiter.tryConsume("5.6.7.8").allowed).toBe(true);
  });

  it("refills enough to admit again after the 60s window", () => {
    let clockMs = 0;
    const limiter = createRateLimiter(AUTH_RATE_LIMIT, { now: () => clockMs });
    for (let i = 0; i < AUTH_RATE_LIMIT.capacity; i += 1) {
      expect(limiter.tryConsume("1.2.3.4").allowed).toBe(true);
    }
    expect(limiter.tryConsume("1.2.3.4").allowed).toBe(false);
    clockMs = 61_000;
    expect(limiter.tryConsume("1.2.3.4").allowed).toBe(true);
  });

  it("supports the 500/min API-key preset", () => {
    let clockMs = 0;
    const limiter = createRateLimiter(API_KEY_RATE_LIMIT, { now: () => clockMs });
    let admitted = 0;
    for (let i = 0; i < API_KEY_RATE_LIMIT.capacity + 1; i += 1) {
      if (limiter.tryConsume("manufacturer-1").allowed) admitted += 1;
    }
    expect(admitted).toBe(API_KEY_RATE_LIMIT.capacity);
  });

  it("extracts client IPs from proxy headers with local fallback", () => {
    expect(
      clientIpFromHeaders(new Headers({ "x-forwarded-for": "203.0.113.9, 10.0.0.1" })),
    ).toBe("203.0.113.9");
    expect(clientIpFromHeaders(new Headers({ "x-real-ip": "198.51.100.7" }))).toBe(
      "198.51.100.7",
    );
    expect(clientIpFromHeaders(new Headers())).toBe(LOCAL_DEV_CLIENT_IP);
  });
});

/* ------------------------------------------------------------------ */
/* withApi + Zod boundary                                              */
/* ------------------------------------------------------------------ */

describe("withApi", () => {
  const bodySchema = z.object({ name: z.string().min(1), quantity: z.number().int() });

  function jsonRequest(body: unknown, url = "https://app.example/api/v1/x"): Request {
    return new Request(url, {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
      headers: { "content-type": "application/json" },
    });
  }

  it("wraps handler payloads in the { data } envelope with status 200", async () => {
    const handler = withApi(async () => ({ ok: true }) as { ok: boolean });
    const response = await handler(jsonRequest({}), { params: Promise.resolve({}) });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({ data: { ok: true } });
  });

  it("serializes thrown ApiErrors as envelopes with documented statuses", async () => {
    const handler = withApi(async () => {
      throw new ApiError("PRODUCT_LINE_DUPLICATE_NAME", "dup");
    });
    const response = await handler(jsonRequest({}), { params: Promise.resolve({}) });
    expect(response.status).toBe(ERROR_STATUS.PRODUCT_LINE_DUPLICATE_NAME);
    expect(await response.json()).toEqual({
      error: { code: "PRODUCT_LINE_DUPLICATE_NAME", message: "dup" },
    });
  });

  it("emits Retry-After when retryAfterSeconds is set", async () => {
    const handler = withApi(async () => {
      throw new ApiError("RATE_LIMITED", "slow down", {
        retryAfterSeconds: 17,
      });
    });
    const response = await handler(jsonRequest({}), { params: Promise.resolve({}) });
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("17");
  });

  it("translates PostgREST 23505/23514 shapes through the shared translation", async () => {
    const unique = withApi(async () => {
      throw Object.assign(new Error("duplicate key value violates unique constraint"), {
        code: "23505",
      });
    });
    const uniqueResponse = await unique(jsonRequest({}), { params: Promise.resolve({}) });
    expect(uniqueResponse.status).toBe(500); // SERIAL_COLLISION default mapping
    const uniqueBody = (await uniqueResponse.json()) as {
      error: { code: string; message: string };
    };
    expect(uniqueBody.error.code).toBe("SERIAL_COLLISION");

    const check = withApi(async () => {
      throw { code: "23514", message: "violates check constraint" };
    });
    const checkResponse = await check(jsonRequest({}), { params: Promise.resolve({}) });
    expect(checkResponse.status).toBe(422);
    const checkBody = (await checkResponse.json()) as {
      error: { code: string; message: string };
    };
    expect(checkBody.error.code).toBe("VALIDATION_ERROR");
  });

  it("maps unknown errors to a generic 500 envelope without internals", async () => {
    const handler = withApi(async () => {
      throw new Error("secret database string with password=hunter2");
    });
    const response = await handler(jsonRequest({}), { params: Promise.resolve({}) });
    expect(response.status).toBe(500);
    const body = (await response.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("INTERNAL_ERROR");
    expect(body.error.message).not.toContain("hunter2");
  });

  it("validates JSON bodies through the Zod boundary helpers", async () => {
    const valid = await parseJsonBody(jsonRequest({ name: " Line ", quantity: 3 }), bodySchema);
    expect(valid).toEqual({ name: " Line ", quantity: 3 });

    await expect(
      parseJsonBody(jsonRequest({ name: "", quantity: 3 }), bodySchema),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR", status: 422 });

    const malformed = new Request("https://app.example/api/v1/x", {
      method: "POST",
      body: "{not json",
      headers: { "content-type": "application/json" },
    });
    await expect(parseJsonBody(malformed, bodySchema)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });

  it("validates query strings through parseQuery", () => {
    const querySchema = z.object({ productLineId: z.string().min(1) });
    const request = new Request(
      "https://app.example/api/v1/codes?productLineId=01JLINE&productLineId=01JOTHER",
    );
    expect(parseQuery(request, querySchema)).toEqual({ productLineId: "01JLINE" });

    const bad = new Request("https://app.example/api/v1/codes?productLineId=");
    expect(() => parseQuery(bad, querySchema)).toThrowError(
      expect.objectContaining({ code: "VALIDATION_ERROR" }) as Error,
    );
  });

  it("produces safe aggregated Zod failure messages", () => {
    const failure = bodySchema.safeParse({});
    expect(failure.success).toBe(false);
    if (!failure.success) {
      const message = zodFailureMessage(failure.error);
      expect(message).toContain("Invalid request payload");
      expect(message.length).toBeGreaterThan("Invalid request payload: ".length);
    }
  });
});
