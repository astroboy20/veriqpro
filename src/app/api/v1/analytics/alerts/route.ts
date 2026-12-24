/**
 * GET /api/v1/analytics/alerts — open counterfeit alerts for the manufacturer
 * (Task 12.1; Requirements 6.5, 6.6).
 *
 * Returns all open (unresolved) and recently resolved alerts for the
 * authenticated manufacturer's product lines, newest first.
 */

import { createGetAlertsRoute } from "@/lib/server/api/analytics-routes";

export const runtime = "nodejs";

export const GET = createGetAlertsRoute();
