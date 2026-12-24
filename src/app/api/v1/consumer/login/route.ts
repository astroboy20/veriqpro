/**
 * POST /api/v1/consumer/login (Tasks 10.1; Requirements 4.6, 5.1).
 *
 * Email + password login verified against the bcrypt hash stored at
 * registration. Every failure (unknown email, legacy account without a
 * password hash, wrong password) returns the same generic
 * unauthenticated() error, and a dummy bcrypt compare keeps timing constant
 * for unknown accounts — no account-existence leak.
 */

import { compare as bcryptCompare } from "bcryptjs";
import { z } from "zod";

import { unauthenticated } from "@/lib/core/errors";
import { withApi, parseJsonBody } from "@/lib/server/api/with-api";
import { createSupabaseServerClient } from "@/lib/server/supabase/server";
import { createRepositories } from "@/lib/server/repositories";
import { createSessionForConsumer } from "@/lib/server/auth/session";
import { enforceAuthRateLimit } from "@/lib/server/rate-limit";
import type { SessionRole, Consumer } from "@/lib/core/types";

export const runtime = "nodejs";

/** bcrypt-shaped dummy digest for constant-time compares on missing accounts. */
const DUMMY_BCRYPT_HASH =
  "$2b$12$C6UzMDM.9n7cS4RcGcWkCeF0eJqjZQx0RxQk8uKqGqY5cQ0jZQ0Xy";

const bodySchema = z.object({
  email: z.string().email("Must be a valid email address."),
  password: z.string().min(1).max(128),
});

interface ConsumerLoginResponse {
  authenticated: boolean;
  role: SessionRole;
  consumer: Consumer;
}

export const POST = withApi(async (request: Request) => {
  enforceAuthRateLimit(request.headers);
  const body = await parseJsonBody(request, bodySchema);

  const db = createSupabaseServerClient({});
  const repos = createRepositories(db);

  const credentials = await repos.consumers.findCredentialsByEmail(body.email);
  const matches = await bcryptCompare(
    body.password,
    credentials?.passwordHash ?? DUMMY_BCRYPT_HASH,
  ).catch(() => false);
  if (!credentials || !credentials.passwordHash || !matches) {
    throw unauthenticated("Invalid credentials.");
  }

  const consumer = await repos.consumers.findById(credentials.id);
  if (!consumer) {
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
