/**
 * `GET /api/v1/rewards/leaderboard` (Task 10.1; Requirements 5.4, 5.7).
 *
 * Public endpoint (no auth required). Returns the top 20 consumers ordered
 * by points descending with ties broken by earlier `reached_at`. Includes
 * server-side Cache-Control headers for ≤60 s caching.
 */

import { createSupabaseServerClient } from "@/lib/server/supabase/server";
import { createRepositories } from "@/lib/server/repositories";
import { withApi } from "@/lib/server/api/with-api";

export const runtime = "nodejs";

export const GET = withApi(async (): Promise<Response> => {
  const db = createSupabaseServerClient();
  const repos = createRepositories(db);

  const entries = await repos.consumers.leaderboard(20);

  const leaderboard = entries.map((entry) => ({
    consumerId: entry.consumerId,
    displayName: entry.displayName ?? null,
    pointsTotal: entry.pointsTotal,
    reachedAt: entry.reachedAt,
  }));

  return new Response(JSON.stringify({ data: leaderboard }), {
    status: 200,
    headers: {
      "content-type": "application/json",
      "cache-control": "public, max-age=60, stale-while-revalidate=120",
    },
  });
});
