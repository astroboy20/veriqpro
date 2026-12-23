/**
 * `POST /api/v1/uploads/product-image` (Task 7.1).
 *
 * Authenticated multipart upload validating type/size, writing to the private
 * `product-images` bucket through the server-side Supabase client, and
 * returning the persistable storage value plus a short-lived signed URL.
 */

import { createUploadProductImageRoute } from "@/lib/server/api/product-image-upload-routes";

export const runtime = "nodejs";

export const POST = createUploadProductImageRoute();
