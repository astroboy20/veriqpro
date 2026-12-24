/**
 * Integration tests (Task 16.3 subset): manufacturer auth route factories
 * exercised end-to-end (real bcrypt, real session/CSRF derivation) against
 * an in-memory repository seam with the same surfaces the Supabase
 * repositories implement. Covers register → session → wrong-password login
 * → login → logout round trip and duplicate-email rejection.
 */
import { describe, expect, it } from "vitest";
import { ulid } from "ulid";

process.env.SESSION_SECRET ??= "integration-test-session-secret";
process.env.SUPABASE_URL ??= "https://integration-test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "integration-test-service-key";
process.env.SUPABASE_ANON_KEY ??= "integration-test-anon-key";

import { validationError } from "@/lib/core/errors";
import type { Manufacturer } from "@/lib/core/types";
import {
  createLoginRoute,
  createLogoutRoute,
  createRegisterRoute,
  createSessionRoute,
  type AuthRouteDeps,
} from "@/lib/server/api/auth-routes";
import { newSessionId } from "@/lib/server/auth/session";
import type { PersistedSession } from "@/lib/server/repositories/manufacturers";

/* ------------------------------------------------------------------ */
/* In-memory repository seam                                           */
/* ------------------------------------------------------------------ */

type ManufacturerRecord = Manufacturer;

function makeRepositories() {
  const manufacturers = new Map<string, ManufacturerRecord>();
  const sessions = new Map<string, PersistedSession>();

  const byEmail = (email: string) =>
    [...manufacturers.values()].find((m) => m.holderEmail === email) ?? null;

  const manufacturerRepo = {
    async create(input: {
      holderName: string;
      holderEmail: string;
      passwordHash: string;
      companyName: string;
      companyEmail: string;
      address: string;
      city: string;
      country: string;
      industryType: string;
      companySize: string;
      yearEstablished: number;
      website?: string | null;
      description?: string | null;
      logoUrl?: string | null;
    }): Promise<ManufacturerRecord> {
      if (byEmail(input.holderEmail)) {
        throw validationError("An account with this email already exists.");
      }
      const record: ManufacturerRecord = {
        id: ulid(),
        holderName: input.holderName,
        holderEmail: input.holderEmail,
        passwordHash: input.passwordHash,
        companyName: input.companyName,
        companyEmail: input.companyEmail,
        address: input.address,
        city: input.city,
        country: input.country,
        industryType: input.industryType,
        companySize: input.companySize,
        yearEstablished: input.yearEstablished,
        website: input.website ?? null,
        description: input.description ?? null,
        logoUrl: input.logoUrl ?? null,
        status: "ACTIVE",
        createdAt: new Date().toISOString(),
      };
      manufacturers.set(record.id, record);
      return record;
    },
    async findById(id: string) {
      return manufacturers.get(id) ?? null;
    },
    async findByHolderEmail(email: string) {
      return byEmail(email);
    },
    async activate(id: string) {
      const record = manufacturers.get(id);
      if (!record) throw validationError("Manufacturer not found.");
      record.status = "ACTIVE";
      return record;
    },
    async update(id: string, input: Partial<ManufacturerRecord>) {
      const record = manufacturers.get(id);
      if (!record) throw validationError("Manufacturer not found.");
      Object.assign(record, input);
      return record;
    },
    async createSession(input: {
      manufacturerId?: string | null;
      consumerId?: string | null;
      role: "manufacturer" | "consumer";
      expiresAt: string;
    }): Promise<PersistedSession> {
      const session: PersistedSession = {
        id: newSessionId(),
        manufacturerId: input.manufacturerId ?? null,
        consumerId: input.consumerId ?? null,
        role: input.role,
        expiresAt: input.expiresAt,
        createdAt: new Date().toISOString(),
      };
      sessions.set(session.id, session);
      return session;
    },
    async findSession(id: string) {
      return sessions.get(id) ?? null;
    },
    async touchSession(id: string, expiresAt: string) {
      const session = sessions.get(id);
      if (!session) return false;
      session.expiresAt = expiresAt;
      return true;
    },
    async deleteSession(id: string) {
      sessions.delete(id);
    },
  };

  const apiKeysStub = {
    issue: async () => {
      throw new Error("not used in auth-flow integration");
    },
    findByHash: async () => null,
    findByHashAndPrefix: async () => null,
    markUsed: async () => {},
    revokeOwned: async () => {
      throw new Error("not used in auth-flow integration");
    },
    listForManufacturer: async () => [],
  };

  const repositories = { manufacturers: manufacturerRepo, apiKeys: apiKeysStub };
  return {
    repositories: repositories as unknown as NonNullable<AuthRouteDeps["repositories"]>,
    manufacturers,
    sessions,
  };
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const CTX = { params: Promise.resolve({}) };

function jsonRequest(url: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function cookieOf(response: Response): string {
  const setCookie = response.headers.get("set-cookie") ?? "";
  return setCookie.split(";")[0] ?? "";
}

const registerBody = {
  holderName: "Ada Lovelace",
  holderEmail: "ada@example.com",
  password: "Str0ng!Pass",
  companyName: "Analytical Engines Ltd",
  companyEmail: "hello@example.com",
  address: "12 St James Square",
  city: "London",
  country: "United Kingdom",
  industryType: "FMCG",
  companySize: "11-50",
  yearEstablished: 2015,
};

describe("manufacturer auth flow (integration)", () => {
  it("register → session → failed login → login → logout round trip", async () => {
    const { repositories } = makeRepositories();
    const deps: AuthRouteDeps = { repositories };
    const register = createRegisterRoute(deps);
    const login = createLoginRoute(deps);
    const session = createSessionRoute(deps);
    const logout = createLogoutRoute(deps);

    // Register: 201 + session cookie, account ACTIVE, no password hash leaked.
    const registerRes = await register(
      jsonRequest("https://app.example/api/v1/auth/register", registerBody),
      CTX,
    );
    expect(registerRes.status).toBe(201);
    const registerCookie = cookieOf(registerRes);
    expect(registerCookie).toMatch(/^vq_session=[A-Za-z0-9_-]{43}$/);
    const registerJson = (await registerRes.json()) as {
      data: { manufacturerId: string; manufacturer: Record<string, unknown> };
    };
    expect(registerJson.data.manufacturer.holderEmail).toBe("ada@example.com");
    expect(registerJson.data.manufacturer.passwordHash).toBeUndefined();
    const manufacturerId = registerJson.data.manufacturerId;

    // Session read with the register cookie authenticates the same manufacturer.
    const sessionRes = await session(
      new Request("https://app.example/api/v1/auth/session", {
        headers: { cookie: registerCookie },
      }),
      CTX,
    );
    expect(sessionRes.status).toBe(200);
    const sessionJson = (await sessionRes.json()) as {
      data: { authenticated: boolean; manufacturer: { id: string } };
    };
    expect(sessionJson.data.authenticated).toBe(true);
    expect(sessionJson.data.manufacturer.id).toBe(manufacturerId);

    // Wrong password: generic 401, same copy as an unknown account would get.
    const badLoginRes = await login(
      jsonRequest("https://app.example/api/v1/auth/login", {
        holderEmail: "ada@example.com",
        password: "Wr0ng!Pass",
      }),
      CTX,
    );
    expect(badLoginRes.status).toBe(401);
    const badLoginJson = (await badLoginRes.json()) as {
      error: { code: string; message: string };
    };
    expect(badLoginJson.error.code).toBe("UNAUTHENTICATED");
    expect(badLoginJson.error.message).toContain("Invalid email or password");

    // Correct login: fresh session cookie for the same manufacturer.
    const loginRes = await login(
      jsonRequest("https://app.example/api/v1/auth/login", {
        holderEmail: "ada@example.com",
        password: "Str0ng!Pass",
      }),
      CTX,
    );
    expect(loginRes.status).toBe(200);
    const loginCookie = cookieOf(loginRes);
    expect(loginCookie).toMatch(/^vq_session=[A-Za-z0-9_-]{43}$/);
    expect(loginCookie).not.toBe(registerCookie);

    // Logout with the login cookie destroys that session.
    const logoutRes = await logout(
      jsonRequest(
        "https://app.example/api/v1/auth/logout",
        undefined,
        { cookie: loginCookie, "x-requested-with": "XMLHttpRequest" },
      ),
      CTX,
    );
    expect(logoutRes.status).toBe(200);

    const afterLogoutRes = await session(
      new Request("https://app.example/api/v1/auth/session", {
        headers: { cookie: loginCookie },
      }),
      CTX,
    );
    const afterLogoutJson = (await afterLogoutRes.json()) as {
      data: { authenticated: boolean };
    };
    expect(afterLogoutJson.data.authenticated).toBe(false);
  });

  it("rejects duplicate registration email with a validation error", async () => {
    const { repositories } = makeRepositories();
    const register = createRegisterRoute({ repositories });

    const first = await register(
      jsonRequest("https://app.example/api/v1/auth/register", registerBody),
      CTX,
    );
    expect(first.status).toBe(201);

    const second = await register(
      jsonRequest("https://app.example/api/v1/auth/register", registerBody),
      CTX,
    );
    expect(second.status).toBe(422);
    const secondJson = (await second.json()) as { error: { code: string } };
    expect(secondJson.error.code).toBe("VALIDATION_ERROR");
  });
});
