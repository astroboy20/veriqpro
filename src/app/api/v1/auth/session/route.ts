/**
 * `GET /api/v1/auth/session` — read the manufacturer session state (cookie).
 */
import { createSessionRoute } from "@/lib/server/api/auth-routes";

export const runtime = "nodejs";

export const GET = createSessionRoute();
