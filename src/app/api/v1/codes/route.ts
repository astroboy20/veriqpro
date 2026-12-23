/**
 * `GET/POST /api/v1/codes` (Task 8.1).
 *
 * POST generates a single signed QR code for an owned product line
 * (ownership check, payload build, HMAC signature under the line's active
 * key, insert_code_unique persistence with collision retry). GET lists the
 * codes generated for one of the caller's own product lines
 * (`?productLineId=`). No response ever carries key material. See
 * src/lib/server/api/codes-routes.ts for the validated logic.
 */

import {
  createGenerateCodeRoute,
  createListCodesRoute,
} from "@/lib/server/api/codes-routes";

export const runtime = "nodejs";

export const GET = createListCodesRoute();
export const POST = createGenerateCodeRoute();
