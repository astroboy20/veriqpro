/**
 * Server-only Supabase client factory (Task 3.3, Requirement 8.1).
 *
 * SERVER-ONLY MODULE: import exclusively from route handlers and other modules
 * under `src/lib/server/**` or `src/app/api/**`. Nothing under `src/store/**`
 * or any client component may import this file — enforced by the
 * `no-restricted-imports` zones in `.eslintrc.json` (eslint-plugin-import
 * `no-restricted-paths` equivalent without the extra plugin dependency).
 *
 * The browser never talks to Supabase directly; every read/write flows through
 * `/api/v1` route handlers that own auth, RBAC, validation, and audit rules.
 * The service-role key exists only in server environment variables and is
 * never bundled into client code.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { getServerEnv } from "@/lib/server/env";

/**
 * Supabase client type used by every repository. Repositories accept an
 * injected client of this type so unit tests can pass mocks
 * (src/lib/server/__tests__/supabase-mock.ts).
 */
export type SupabaseServerClient = SupabaseClient;

/** Per-request identity claims threaded to Postgres RLS policies. */
export interface SupabaseRequestClaims {
  /** Owning manufacturer for manufacturer-scoped requests. */
  manufacturerId?: string | null;
  /** Signed-in consumer for rewards/ledger-scoped requests. */
  consumerId?: string | null;
}

/** Client options mirroring the documented factory shape. */
export interface SupabaseServerClientOptions {
  auth?: {
    /** Session persistence is always disabled for server clients. */
    persistSession?: false;
  };
}

/**
 * Per-request claim headers. RLS policies read the `app.manufacturer_id` /
 * `app.consumer_id` session claims; because the service-role key bypasses RLS,
 * these headers additionally carry the claims on every PostgREST call so that
 * audit logging and non-bypass roles observe the same identity, and the
 * `set_request_claims` RPC can pin them onto the current connection when a
 * claimed (non-bypass) session is used.
 */
function claimHeaders(claims: SupabaseRequestClaims): Record<string, string> {
  const headers: Record<string, string> = {};
  if (claims.manufacturerId) {
    headers["x-app-manufacturer-id"] = claims.manufacturerId;
  }
  if (claims.consumerId) {
    headers["x-app-consumer-id"] = claims.consumerId;
  }
  return headers;
}

/**
 * Create a service-role Supabase client with session persistence disabled.
 *
 * The client is cheap to construct per request; claims supplied here are
 * attached to every request the client issues (the Supabase claim-refresh
 * mechanism: each PostgREST call re-carries the current claims, so a request
 * never inherits a stale identity from a pooled client).
 */
export function createSupabaseServerClient(
  claims: SupabaseRequestClaims = {},
): SupabaseServerClient {
  const env = getServerEnv();
  const client = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: claimHeaders(claims) },
  });
  return client;
}

/**
 * Pin the request claims onto the connection used by `client` via the
 * `set_request_claims` RPC (`set_config(..., true)`). Useful for claimed
 * sessions where RLS evaluates `current_setting('app.manufacturer_id')`.
 *
 * The service-role client bypasses RLS regardless, so repositories ALWAYS
 * apply explicit `manufacturer_id` filters in addition to these claims
 * (defence-in-depth runs both ways).
 */
export async function setRequestClaims(
  client: SupabaseServerClient,
  claims: SupabaseRequestClaims,
): Promise<void> {
  const { error } = await client.rpc("set_request_claims", {
    p_manufacturer_id: claims.manufacturerId ?? null,
    p_consumer_id: claims.consumerId ?? null,
  });
  if (error) {
    // Claim pinning is best-effort: RLS is defence-in-depth behind the
    // repositories' explicit ownership filters.
    console.warn("[supabase] set_request_claims failed", error.code);
  }
}

/**
 * Convenience constructor returning a client whose requests carry the given
 * manufacturer/consumer claims (session-authenticated request scope).
 */
export function createRequestScopedClient(
  claims: SupabaseRequestClaims,
): SupabaseServerClient {
  return createSupabaseServerClient(claims);
}
