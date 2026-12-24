/**
 * `GET /api/v1/scan-events` — scan event listing for third-party API clients
 * (Task 13.1; Requirements 9.1, 9.6).
 *
 * Accepts both session auth and API-key auth (Bearer token). Ownership is
 * scoped to the authenticated manufacturer via the codes join in
 * `ScanEventRepository.listForManufacturer`. Query params:
 *   - `page`     (default 1)
 *   - `pageSize` (default 100, max 1000)
 */

import { z } from "zod";

import { parseQuery, withApi } from "@/lib/server/api/with-api";
import { requireManufacturerRequest } from "@/lib/server/api/request-auth";

export const runtime = "nodejs";

const scanEventsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).optional(),
  pageSize: z.coerce.number().int().min(1).max(1_000).optional(),
});

export const GET = withApi(async (request: Request) => {
  const auth = await requireManufacturerRequest(request);
  const query = parseQuery(request, scanEventsQuerySchema);
  const events = await auth.repositories.scanEvents.listForManufacturer(
    auth.manufacturerId,
    {
      page: query.page ?? 1,
      pageSize: query.pageSize ?? 100,
    },
  );
  return events;
});
