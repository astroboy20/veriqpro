/**
 * `GET/PATCH/DELETE /api/v1/product-lines/:id` (Task 7.1).
 *
 * Detail read, update (name/unit size/image URL, counterfeit threshold with
 * minimum 2, per-line recycling toggle, and `rotateKey` rotation), and soft
 * delete — all ownership-checked against the authenticated manufacturer.
 */

import {
  createDeleteProductLineRoute,
  createGetProductLineRoute,
  createUpdateProductLineRoute,
} from "@/lib/server/api/product-line-routes";

export const runtime = "nodejs";

export const GET = createGetProductLineRoute();
export const PATCH = createUpdateProductLineRoute();
export const DELETE = createDeleteProductLineRoute();
