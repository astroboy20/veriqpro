/**
 * `POST /api/v1/codes/bulk` (Task 8.1).
 *
 * Bulk generation for an owned product line: up to 1,000 signed codes per
 * request; quantities above the cap fail with BULK_LIMIT_EXCEEDED before any
 * persistence, and every generated payload is returned (Req 9.3).
 */

import { createGenerateBulkCodesRoute } from "@/lib/server/api/codes-routes";

export const runtime = "nodejs";

export const POST = createGenerateBulkCodesRoute();
