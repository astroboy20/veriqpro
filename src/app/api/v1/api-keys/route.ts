/**
 * `GET /api/v1/api-keys` — list API keys for the authenticated manufacturer.
 * `POST /api/v1/api-keys` — issue a new API key (plaintext returned once).
 *
 * Session auth only: API keys cannot issue or revoke other API keys.
 * See src/lib/server/api/api-key-routes.ts for validated logic.
 */

import {
  createIssueApiKeyRoute,
  createListApiKeysRoute,
} from "@/lib/server/api/api-key-routes";

export const runtime = "nodejs";

export const GET = createListApiKeysRoute();
export const POST = createIssueApiKeyRoute();
