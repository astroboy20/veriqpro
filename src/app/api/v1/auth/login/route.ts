/**
 * `POST /api/v1/auth/login` — constant-time password login; establishes the
 * session cookie on success.
 */
import { createLoginRoute } from "@/lib/server/api/auth-routes";

export const runtime = "nodejs";

export const POST = createLoginRoute();
