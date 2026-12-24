/**
 * `DELETE /api/v1/api-keys/:id` — revoke an owned API key.
 *
 * Session auth only. Returns `{ data: ApiKeyDto }` with `revokedAt` set.
 * See src/lib/server/api/api-key-routes.ts for validated logic.
 */

import { createRevokeApiKeyRoute } from "@/lib/server/api/api-key-routes";

export const runtime = "nodejs";

export const DELETE = createRevokeApiKeyRoute();
