/**
 * Session-or-API-key request authentication for `/api/v1` resource routes
 * (Task 7.1; Requirements 8.5, 9.1, 9.2).
 *
 * Resolution order mirrors the design's API surface: requests presenting a
 * Bearer credential are authenticated as API-key clients (500/min limit,
 * CSRF-exempt — no cookie involved), otherwise a manufacturer session cookie
 * is required (401 otherwise; cookie-authenticated mutations additionally
 * enforce CSRF through `requireManufacturerSession`).
 *
 * The resolved context carries the owning manufacturer id, the
 * manufacturer-scoped repository set, whether the request is session-backed
 * (key rotation is session-only per the design), and the storage-boundary
 * implementation used for image uploads / signed-URL serialization.
 */

import { authenticateApiKey } from "@/lib/server/auth/api-key";
import type { AuthRepositories } from "@/lib/server/auth/common";
import { requireManufacturerSession } from "@/lib/server/auth/session";
import { createRepositories, type Repositories } from "@/lib/server/repositories";
import { createRequestScopedClient } from "@/lib/server/supabase/server";
import {
  SupabaseProductImageStorage,
  type ProductImageStorage,
} from "@/lib/server/storage/product-images";

/** Authentication kind backing a protected resource request. */
export type RequestAuthKind = "session" | "apiKey";

/** Authenticated manufacturer context for resource route handlers. */
export interface ManufacturerRequestContext {
  manufacturerId: string;
  authKind: RequestAuthKind;
  repositories: Repositories;
  storage: ProductImageStorage;
}

/**
 * Auth repositories used for credential lookups. Route handlers pass
 * Supabase-backed repositories by default; tests inject object mocks instead
 * (the session path also tolerates plain repository mocks whose session rows
 * carry manufacturer ids).
 */
export type RequestAuthSource =
  | AuthRepositories
  | Repositories
  | {
      manufacturers: Pick<
        AuthRepositories["manufacturers"],
        "createSession" | "findSession" | "touchSession" | "deleteSession"
      >;
      apiKeys: AuthRepositories["apiKeys"];
    };

/** Supabase-backed auth repositories for credential/session lookups. */
export function createAuthRepositories(): AuthRepositories {
  const db = createRequestScopedClient({});
  return createRepositories(db) as unknown as AuthRepositories;
}

/** Adapter presenting mock-style repositories to the auth modules. */
function authRepositoriesFrom(source: RequestAuthSource): AuthRepositories {
  return source as unknown as AuthRepositories;
}

/** Bearer-present check so cookie-less requests run the API-key path. */
function hasBearerCredential(headers: Headers): boolean {
  const authorization = headers.get("authorization");
  return Boolean(authorization && /^\s*bearer\s+/i.test(authorization));
}

/** Request-scoped repository set bound to the owning manufacturer claim. */
function repositoriesForManufacturer(manufacturerId: string): Repositories {
  return createRepositories(
    createRequestScopedClient({ manufacturerId }),
  );
}

/**
 * Authenticate a protected manufacturer request through EITHER an API key or
 * a manufacturer session cookie.
 *
 * - Bearer credential present: API-key path (generic 401 on failure, rate
 *   limited at 500/min, no CSRF semantics) — repositories resolve for the
 *   key's owning manufacturer.
 * - Otherwise: manufacturer session path — 401 when missing/expired and CSRF
 *   enforcement for cookie-authenticated mutations; repositories resolve for
 *   the session's manufacturer.
 */
export async function requireManufacturerRequest(
  request: Request,
  source: RequestAuthSource = createAuthRepositories(),
): Promise<ManufacturerRequestContext> {
  const headers = request.headers;
  const method = request.method;

  if (hasBearerCredential(headers)) {
    const apiKeyContext = await authenticateApiKey(
      headers.get("authorization"),
      authRepositoriesFrom(source),
    );
    return {
      manufacturerId: apiKeyContext.manufacturerId,
      authKind: "apiKey",
      repositories: repositoriesForManufacturer(apiKeyContext.manufacturerId),
      storage: new SupabaseProductImageStorage(
        createRequestScopedClient({ manufacturerId: apiKeyContext.manufacturerId }),
      ),
    };
  }

  const sessionContext = await requireManufacturerSession(
    headers.get("cookie"),
    authRepositoriesFrom(source),
    { method, headers },
  );
  return {
    manufacturerId: sessionContext.manufacturerId,
    authKind: "session",
    repositories: sessionContext.repositories,
    storage: new SupabaseProductImageStorage(
      createRequestScopedClient({ manufacturerId: sessionContext.manufacturerId }),
    ),
  };
}
