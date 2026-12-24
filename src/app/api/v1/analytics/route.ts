/**
 * GET /api/v1/analytics — manufacturer analytics summary (Task 12.1).
 *
 * Returns summary metrics, previous-6-month code-generation chart,
 * per-product-line scan breakdown, and geographic top-10 locations.
 * Requires manufacturer session or API-key auth.  Near-real-time refresh
 * cadence is enforced by the RTK Query polling interval on the client (≤30 s;
 * Req 6.8); this route carries `cache-control: no-store` via `withApi`.
 */

import { createGetAnalyticsRoute } from "@/lib/server/api/analytics-routes";

export const runtime = "nodejs";

export const GET = createGetAnalyticsRoute();
