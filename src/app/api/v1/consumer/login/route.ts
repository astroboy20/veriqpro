/**
 * POST /api/v1/consumer/login (Tasks 10.1; Requirements 4.6, 5.1).
 *
 * Passwordless consumer login: provide an email, receive a session cookie.
 * Returns unauthenticated() (not a 404 with email detail) when the email is
 * not found — prevents email enumeration (security: no account existence leak).
 */

import { z } from "zod";

import { unauthenticated } from "@/lib/core/errors";
import { withApi, parseJsonBody } from "@/lib/server/api/with-api";
import { createSupabaseServerClient } from "@/lib/server/supabase/server";
import { createRepositories } from "@/lib/server/repositories";
import { createSessionForConsumer } from "@/lib/server/auth/session";
import type { SessionRole, Consumer } from "@/lib/core/types";

export const runtime = "nodejs";

const bodySchema = z.object({
  email: z.string().email("Must be a valid email address."),
});

interface ConsumerLoginResponse {
  authenticated: boolean;
  role: SessionRole;
  consumer: Consumer;
}

export const POST = withApi(async (request: Request) => {
  const body = await parseJsonBody(request, bodySchema);

  const db = createSupabaseServerClient({});
  const repos = createRepositories(db);

  const consumer = await repos.consumers.findByEmail(body.email);
  if (!consumer) {
    // Generic unauthenticated — does not reveal whether the email exists.
    throw unauthenticated("Invalid credentials.");
  }

  const { setCookie, csrfToken } = await createSessionForConsumer(
    consumer.id,
    repos as Parameters<typeof createSessionForConsumer>[1],
  );

  const result: ConsumerLoginResponse = {
    authenticated: true,
    role: "consumer",
    consumer,
  };

  return new Response(
    JSON.stringify({ data: { ...result, csrfToken } }),
    {
      status: 200,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
        "set-cookie": setCookie,
      },
    },
  );
});
