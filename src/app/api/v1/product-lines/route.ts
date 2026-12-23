/**
 * `GET/POST /api/v1/product-lines` (Task 7.1).
 *
 * GET lists the caller's own product lines (session or API key); POST
 * creates a line with a freshly generated server-side signing key. See
 * src/lib/server/api/product-line-routes.ts for the validated logic.
 */

import {
  createCreateProductLineRoute,
  createListProductLinesRoute,
} from "@/lib/server/api/product-line-routes";

export const runtime = "nodejs";

export const GET = createListProductLinesRoute();
export const POST = createCreateProductLineRoute();
