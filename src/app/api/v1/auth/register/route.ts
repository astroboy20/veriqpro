/**
 * `POST /api/v1/auth/register` — create a manufacturer account, activate it,
 * and establish the session cookie in the same response.
 */
import { createRegisterRoute } from "@/lib/server/api/auth-routes";

export const runtime = "nodejs";

export const POST = createRegisterRoute();
