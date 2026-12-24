/**
 * Auth route factories (Task 6.1; Requirements 1.1, 1.5, 1.6, 1.7, 1.8).
 *
 * Registration activates the account immediately and establishes a session
 * in one step; login uses the constant-time credential check; logout destroys
 * the session row and clears the cookie. Register/login sit behind the auth
 * rate limit (10 req/IP/min, Req 8.7).
 *
 * Route files under `src/app/api/v1/auth/**` are thin adapters that delegate
 * here; the factories stay unit-testable through injected seams.
 */

import { z } from "zod";

import {
  createSessionForManufacturer,
  destroySession,
  getSessionFromRequest,
  requireManufacturerSession,
  SESSION_COOKIE_NAME,
} from "@/lib/server/auth/session";
import { enforceAuthRateLimit } from "@/lib/server/rate-limit";
import { checkPasswordCredentials, hashPassword } from "@/lib/server/auth/password-check";
import { createAuthRepositories } from "@/lib/server/api/request-auth";
import { loginRequestSchema, registerRequestSchema } from "@/lib/server/api/schemas";
import { parseJsonBody, withApi } from "@/lib/server/api/with-api";
import type {
  AuthSuccess,
  ManufacturerDto,
  RegisterRequest,
  RegisterResponse,
} from "@/lib/core/types";
import type { AuthRepositories } from "@/lib/server/auth/common";
import type { ManufacturerRepository } from "@/lib/server/repositories/manufacturers";

/* ------------------------------------------------------------------ */
/* Dependency seams (mockable)                                         */
/* ------------------------------------------------------------------ */

export interface AuthRouteDeps {
  /** bcrypt compare override for the login credential check (tests). */
  compare?: typeof import("bcryptjs").compare;
  /** Repository composition; defaults to request-scoped Supabase. */
  repositories?: AuthRepositories & {
    manufacturers: AuthRepositories["manufacturers"] & {
      create: ManufacturerRepository["create"];
      findById: ManufacturerRepository["findById"];
      update: ManufacturerRepository["update"];
    };
  };
}

function defaultRepositories(): NonNullable<AuthRouteDeps["repositories"]> {
  return createAuthRepositories() as NonNullable<
    AuthRouteDeps["repositories"]
  >;
}

/** Strip the password hash for client-safe payloads. */
function toDto(manufacturer: {
  id: string;
  holderName: string;
  holderEmail: string;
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
  status: string;
  createdAt: string;
}): ManufacturerDto {
  const {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    passwordHash: _passwordHash,
    ...dto
  } = manufacturer as ManufacturerDto & { passwordHash?: string };
  return dto;
}

/** Session-establishing success body shared by register and login. */
function successPayload(
  manufacturerId: string,
  manufacturer: Parameters<typeof toDto>[0],
): AuthSuccess {
  return {
    authenticated: true,
    role: "manufacturer",
    manufacturer: toDto(manufacturer),
  };
}

/** Response helper carrying the session Set-Cookie header. */
function sessionResponse(
  payload: RegisterResponse | AuthSuccess,
  setCookie: string,
  status: number,
): Response {
  return new Response(JSON.stringify({ data: payload }), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
      "set-cookie": setCookie,
    },
  });
}

/* ------------------------------------------------------------------ */
/* POST /api/v1/auth/register                                          */
/* ------------------------------------------------------------------ */

/**
 * Register a manufacturer: validate, hash (bcrypt cost 12), persist with
 * ACTIVE status, create the session, and return the Set-Cookie.
 */
export function createRegisterRoute(deps: AuthRouteDeps = {}) {
  return withApi(async (request: Request): Promise<Response> => {
    enforceAuthRateLimit(request.headers);
    const repositories = deps.repositories ?? defaultRepositories();
    const body = await parseJsonBody(request, registerRequestSchema);

    const passwordHash = await hashPassword(body.password);
    const created = await repositories.manufacturers.create({
      holderName: body.holderName,
      holderEmail: body.holderEmail,
      passwordHash,
      companyName: body.companyName,
      companyEmail: body.companyEmail,
      address: body.address,
      city: body.city,
      country: body.country,
      industryType: body.industryType,
      companySize: body.companySize,
      yearEstablished: body.yearEstablished,
      website: body.website ?? null,
      description: body.description ?? null,
      logoUrl: body.logoUrl ?? null,
    });

    const session = await createSessionForManufacturer(created.id, repositories);

    const payload: RegisterResponse = {
      ...successPayload(created.id, created),
      manufacturerId: created.id,
    };
    return sessionResponse(payload, session.setCookie, 201);
  });
}

/* ------------------------------------------------------------------ */
/* POST /api/v1/auth/login                                             */
/* ------------------------------------------------------------------ */

/** Login with the constant-time credential check and create a session. */
export function createLoginRoute(deps: AuthRouteDeps = {}) {
  return withApi(async (request: Request): Promise<Response> => {
    enforceAuthRateLimit(request.headers);
    const repositories = deps.repositories ?? defaultRepositories();
    const body = await parseJsonBody(request, loginRequestSchema);

    const manufacturer = await checkPasswordCredentials(
      body.holderEmail,
      body.password,
      repositories.manufacturers,
      { compare: deps.compare },
    );

    const session = await createSessionForManufacturer(manufacturer.id, repositories);
    return sessionResponse(
      successPayload(manufacturer.id, manufacturer),
      session.setCookie,
      200,
    );
  });
}

/* ------------------------------------------------------------------ */
/* POST /api/v1/auth/logout                                            */
/* ------------------------------------------------------------------ */

/** Destroy the session row and clear the cookie (idempotent). */
export function createLogoutRoute(deps: AuthRouteDeps = {}) {
  return withApi(async (request: Request): Promise<Response> => {
    const repositories = deps.repositories ?? defaultRepositories();
    const cookieHeader = request.headers.get("cookie");

    const lookup = await getSessionFromRequest(cookieHeader, repositories).catch(
      () => null,
    );
    if (lookup) {
      const cleared = await destroySession(lookup.session.id, repositories);
      return new Response(JSON.stringify({ data: { loggedOut: true } }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          "cache-control": "no-store",
          "set-cookie": cleared.clearedCookie,
        },
      });
    }
    return new Response(JSON.stringify({ data: { loggedOut: true } }), {
      status: 200,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    });
  });
}

/* ------------------------------------------------------------------ */
/* GET /api/v1/auth/session                                            */
/* ------------------------------------------------------------------ */

/** Read the manufacturer session state for client hydration. */
export function createSessionRoute(deps: AuthRouteDeps = {}) {
  return withApi(async (request: Request): Promise<AuthSuccess | { authenticated: false; role: "manufacturer" }> => {
    const repositories = deps.repositories ?? defaultRepositories();
    const cookieHeader = request.headers.get("cookie");
    const lookup = await getSessionFromRequest(cookieHeader, repositories).catch(
      () => null,
    );
    if (!lookup || !lookup.session.manufacturerId) {
      return { authenticated: false, role: "manufacturer" };
    }
    const manufacturer = await repositories.manufacturers
      .findById(lookup.session.manufacturerId)
      .catch(() => null);
    if (!manufacturer) {
      return { authenticated: false, role: "manufacturer" as const };
    }
    return successPayload(lookup.session.manufacturerId, manufacturer);
  });
}

/* ------------------------------------------------------------------ */
/* PATCH /api/v1/auth/profile                                          */
/* ------------------------------------------------------------------ */

const updateProfileSchema = z.object({
  logoUrl: z.string().trim().max(1000).nullable(),
});

/**
 * Update the authenticated manufacturer's own profile fields (currently the
 * logo, uploaded post-registration through `/api/v1/uploads/product-image`
 * with its session cookie). Session auth + CSRF enforced.
 */
export function createUpdateProfileRoute(deps: AuthRouteDeps = {}) {
  return withApi(async (request: Request): Promise<AuthSuccess> => {
    const repositories = deps.repositories ?? defaultRepositories();
    const ctx = await requireManufacturerSession(
      request.headers.get("cookie"),
      repositories,
      { method: request.method, headers: request.headers },
    );
    const body = await parseJsonBody(request, updateProfileSchema);
    const updated = await ctx.repositories.manufacturers.update(
      ctx.manufacturerId,
      { logoUrl: body.logoUrl },
    );
    return successPayload(ctx.manufacturerId, updated);
  });
}

/** Re-exported for middleware/route adapters that need the cookie name. */
export { SESSION_COOKIE_NAME };
