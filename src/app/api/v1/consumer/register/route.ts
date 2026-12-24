/**
 * POST /api/v1/consumer/register (Tasks 10.1; Requirements 4.6, 5.1).
 *
 * Consumer registration: email + password (same strength policy as
 * manufacturers) + optional display name. The password is stored as a
 * bcrypt hash (cost 12) and never returned; a session cookie is issued so
 * the consumer can immediately earn rewards.
 *
 * Returns 409 CONSUMER_EMAIL_CONFLICT when the email is already registered.
 */

import { z } from "zod";

import { consumerEmailConflict } from "@/lib/core/errors";
import { withApi, parseJsonBody } from "@/lib/server/api/with-api";
import { createSupabaseServerClient } from "@/lib/server/supabase/server";
import { createRepositories } from "@/lib/server/repositories";
import { createSessionForConsumer } from "@/lib/server/auth/session";
import { hashPassword } from "@/lib/server/auth/password-check";
import { enforceAuthRateLimit } from "@/lib/server/rate-limit";
import { passwordSchema } from "@/lib/server/api/schemas";

export const runtime = "nodejs";

const bodySchema = z.object({
  email: z.string().email("Must be a valid email address."),
  password: passwordSchema,
  displayName: z.string().trim().min(1).max(80).optional(),
});

export const POST = withApi(async (request: Request) => {
  enforceAuthRateLimit(request.headers);
  const body = await parseJsonBody(request, bodySchema);

  const db = createSupabaseServerClient({});
  const repos = createRepositories(db);

  // Check for duplicate email before attempting the insert.
  const existing = await repos.consumers.findByEmail(body.email);
  if (existing) {
    throw consumerEmailConflict();
  }

  // Create the consumer record (bcrypt hash persisted, never returned).
  const consumer = await repos.consumers.create({
    email: body.email,
    displayName: body.displayName ?? null,
    passwordHash: await hashPassword(body.password),
  });

  // Create a consumer session.
  const { session, setCookie, csrfToken } = await createSessionForConsumer(
    consumer.id,
    // createRepositories returns a superset; manufacturers surface satisfies the requirement.
    repos as Parameters<typeof createSessionForConsumer>[1],
  );

  const responseBody = JSON.stringify({
    data: {
      consumerId: consumer.id,
      sessionInfo: {
        authenticated: true,
        role: "consumer" as const,
        consumer,
      },
      csrfToken,
    },
  });

  return new Response(responseBody, {
    status: 200,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
      "set-cookie": setCookie,
    },
  });
});
