/**
 * `GET /api/v1/rewards/me` (Task 10.1; Requirements 5.2, 5.5).
 *
 * Returns the authenticated consumer's points balance, current tier, and
 * progress toward the next tier. Requires a consumer session cookie.
 */

import { createSupabaseServerClient } from "@/lib/server/supabase/server";
import { createRepositories } from "@/lib/server/repositories";
import { requireConsumerSession } from "@/lib/server/auth/session";
import { tierProgress } from "@/lib/core/tiers";
import { withApi } from "@/lib/server/api/with-api";
import type { RewardsSummary } from "@/lib/core/types";

export const runtime = "nodejs";

export const GET = withApi(async (request: Request): Promise<RewardsSummary> => {
  // Resolve the consumer session using a service-role Supabase client.
  const db = createSupabaseServerClient();
  const repos = createRepositories(db);

  const session = await requireConsumerSession(
    request.headers.get("cookie"),
    // requireConsumerSession expects AuthRepositories; createRepositories
    // returns a superset that satisfies the manufacturers + apiKeys surfaces.
    repos as Parameters<typeof requireConsumerSession>[1],
  );

  const { consumerId, repositories } = session;

  // Load the consumer's current cached balance.
  const consumer = await repositories.consumers.findById(consumerId);
  const balance = consumer?.pointsTotal ?? 0;

  const progress = tierProgress(balance);

  return {
    balance,
    tier: progress.tier,
    progress,
  };
});
