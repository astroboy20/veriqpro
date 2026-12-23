/**
 * POST /api/v1/consumer/register (Tasks 10.1; Requirements 4.6, 5.1).
 *
 * Lightweight consumer registration: email + optional display name.
 * Creates a consumer record and a session cookie so the consumer can
 * immediately earn rewards. No password required — consumers are identified
 * by email only.
 *
 * Returns 409 CONSUMER_EMAIL_CONFLICT when the email is already registered.
 */

import { z } from "zod";

import { consumerEmailConflict } from "@/lib/core/errors";
import { withApi, parseJsonBody } from "@/lib/server/api/with-api";
import { createSupabaseServerClient } from "@/lib/server/supabase/server";
import { createRepositories } from "@/lib/server/repositories";
import { createSessionForConsumer } from "@/lib/server/auth/session";

export const runtime = "nodejs";

const bodySchema = z.object({
  email: z.string().email("Must be a valid email address."),
  displayName: z.string().trim().min(1).max(80).optional(),
});

export const POST = withApi(async (request: Request) => {
  const body = await parseJsonBody(request, bodySchema);

  const db = createSupabaseServerClient({});
  const repos = createRepositories(db);

  // Check for duplicate email before attempting the insert.
  const existing = await repos.consumers.findByEmail(body.email);
  if (existing) {
    throw consumerEmailConflict();
  }

  // Create the consumer record.
  const consumer = await repos.consumers.create({
    email: body.email,
    displayName: body.displayName ?? null,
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
