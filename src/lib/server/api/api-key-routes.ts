/**
 * API key route factories (Task 13.1; Requirements 9.1, 9.2, 9.4, 9.5, 9.6).
 *
 * Route files under `src/app/api/v1/api-keys/**` are thin adapters that
 * delegate here; the factories stay unit-testable with injected auth seams.
 *
 * Session auth only for key management (list / issue / revoke): the design
 * explicitly prohibits API keys from issuing or revoking other API keys.
 * The request-scoped Supabase repositories are obtained via
 * `requireManufacturerSession` exactly as the product-line routes do for
 * session-only paths.
 */

import { z } from "zod";

import { ulidSchema } from "@/lib/server/api/schemas";
import { parseParams, withApi } from "@/lib/server/api/with-api";
import { requireManufacturerSession } from "@/lib/server/auth/session";
import { createAuthRepositories } from "@/lib/server/api/request-auth";
import { repositoriesForManufacturer } from "@/lib/server/auth/session";
import type { Repositories } from "@/lib/server/repositories";

/* ------------------------------------------------------------------ */
/* Dependency seam                                                     */
/* ------------------------------------------------------------------ */

export interface ApiKeyRouteDeps {
  /** Default: session-only auth over Supabase repositories. */
  authenticate?: (request: Request) => Promise<{
    manufacturerId: string;
    repositories: Repositories;
  }>;
}

/** Resolve a session-only manufacturer auth context from the request. */
async function defaultAuthenticate(request: Request): Promise<{
  manufacturerId: string;
  repositories: Repositories;
}> {
  const authRepos = createAuthRepositories();
  const ctx = await requireManufacturerSession(
    request.headers.get("cookie"),
    authRepos,
    { method: request.method, headers: request.headers },
  );
  return {
    manufacturerId: ctx.manufacturerId,
    repositories: repositoriesForManufacturer(ctx.manufacturerId),
  };
}

/* ------------------------------------------------------------------ */
/* Params schema                                                       */
/* ------------------------------------------------------------------ */

const apiKeyParamsSchema = z.object({ id: ulidSchema });

/* ------------------------------------------------------------------ */
/* List                                                                */
/* ------------------------------------------------------------------ */

/**
 * `GET /api/v1/api-keys` — list API keys for the authenticated manufacturer
 * (session auth only; Req 9.4).
 */
export function createListApiKeysRoute(deps: ApiKeyRouteDeps = {}) {
  return withApi(async (request: Request) => {
    const auth = await (deps.authenticate ?? defaultAuthenticate)(request);
    const keys = await auth.repositories.apiKeys.listForManufacturer(
      auth.manufacturerId,
    );
    return keys;
  });
}

/* ------------------------------------------------------------------ */
/* Issue                                                               */
/* ------------------------------------------------------------------ */

/**
 * `POST /api/v1/api-keys` — issue a new API key (session auth only; Req 9.2).
 * Returns `{ data: ApiKeyIssuance }` with status 201; plaintext shown once.
 */
export function createIssueApiKeyRoute(deps: ApiKeyRouteDeps = {}) {
  return withApi(
    async (request: Request) => {
      const auth = await (deps.authenticate ?? defaultAuthenticate)(request);
      const issuance = await auth.repositories.apiKeys.issue(auth.manufacturerId);
      return new Response(JSON.stringify({ data: issuance }), {
        status: 201,
        headers: {
          "content-type": "application/json",
          "cache-control": "no-store",
        },
      });
    },
  );
}

/* ------------------------------------------------------------------ */
/* Revoke                                                              */
/* ------------------------------------------------------------------ */

/**
 * `DELETE /api/v1/api-keys/:id` — revoke an owned key (session auth only;
 * Req 9.5). Returns the DTO with `revokedAt` set.
 */
export function createRevokeApiKeyRoute(deps: ApiKeyRouteDeps = {}) {
  return withApi(
    async (
      request: Request,
      context: { params?: Promise<Record<string, string | string[] | undefined>> },
    ) => {
      const auth = await (deps.authenticate ?? defaultAuthenticate)(request);
      const { id } = await parseParams({ params: context.params }, apiKeyParamsSchema);
      const revoked = await auth.repositories.apiKeys.revokeOwned(
        id,
        auth.manufacturerId,
      );
      return revoked;
    },
  );
}
