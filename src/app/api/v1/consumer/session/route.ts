/**
 * GET /api/v1/consumer/session (Tasks 10.1; Requirements 4.6, 5.1).
 *
 * Reads the existing consumer session cookie and returns auth status.
 * Returns { authenticated: false } (not 401) when no session is present —
 * this is a graceful status check, not a guarded endpoint.
 */

import { withApi } from "@/lib/server/api/with-api";
import { createSupabaseServerClient } from "@/lib/server/supabase/server";
import { createRepositories } from "@/lib/server/repositories";
import { readSessionCookie } from "@/lib/server/auth/session";
import type { Consumer, SessionRole } from "@/lib/core/types";

export const runtime = "nodejs";

interface ConsumerSessionResponse {
  authenticated: boolean;
  role?: SessionRole;
  consumer?: Consumer;
}

export const GET = withApi(async (request: Request): Promise<ConsumerSessionResponse> => {
  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) {
    return { authenticated: false };
  }

  const sessionId = readSessionCookie(cookieHeader);
  if (!sessionId) {
    return { authenticated: false };
  }

  const db = createSupabaseServerClient({});
  const repos = createRepositories(db);

  const session = await repos.manufacturers.findSession(sessionId);
  if (!session || !session.consumerId) {
    return { authenticated: false };
  }

  // Check expiry.
  if (new Date(session.expiresAt).getTime() <= Date.now()) {
    return { authenticated: false };
  }

  // Load the consumer record for the session.
  const consumer = await repos.consumers.findById(session.consumerId);
  if (!consumer) {
    return { authenticated: false };
  }

  return {
    authenticated: true,
    role: "consumer",
    consumer,
  };
});
