/**
 * `PATCH /api/v1/auth/profile` — update the signed-in manufacturer's profile
 * (logo URL), used after a post-registration logo upload.
 */
import { createUpdateProfileRoute } from "@/lib/server/api/auth-routes";

export const runtime = "nodejs";

export const PATCH = createUpdateProfileRoute();
