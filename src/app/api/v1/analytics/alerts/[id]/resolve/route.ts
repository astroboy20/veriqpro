/**
 * POST /api/v1/analytics/alerts/:id/resolve — resolve an owned alert
 * (Task 12.1; Requirements 6.5, 6.6).
 *
 * Marks the alert as resolved (sets `resolved_at = now()`). The alert must
 * belong to the authenticated manufacturer; foreign alerts appear as NOT_FOUND
 * (Req 8.5).
 */

import { createResolveAlertRoute } from "@/lib/server/api/analytics-routes";

export const runtime = "nodejs";

export const POST = createResolveAlertRoute();
