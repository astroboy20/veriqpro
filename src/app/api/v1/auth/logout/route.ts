/**
 * `POST /api/v1/auth/logout` — destroy the session row and clear the cookie.
 */
import { createLogoutRoute } from "@/lib/server/api/auth-routes";

export const runtime = "nodejs";

export const POST = createLogoutRoute();
