"use client";

/**
 * LeaderboardContainer — consumer leaderboard client island.
 *
 * Uses `useLeaderboardQuery()` which applies the Req 5.7 ≤60 s polling cadence
 * plus `refetchOnFocus`. All async states are routed through `<QueryState>`
 * with the `list` skeleton variant (Req 10.6).
 *
 * Renders top 20 entries with:
 * - Rank number (medals 🥇🥈🥉 for ranks 1–3)
 * - Display name (falls back to "Anonymous")
 * - Points total
 * - Tier badge
 *
 * Requirements: 5.4, 5.7, 10.6
 */

import { useLeaderboardQuery } from "@/store/api/rewards";
import { QueryState } from "@/components/ui/query-state";
import { tierForPoints } from "@/lib/core/tiers";
import type { LeaderboardEntry, Tier } from "@/lib/core/types";

/* ------------------------------------------------------------------ */
/* Tier helpers                                                        */
/* ------------------------------------------------------------------ */

const TIER_COLOURS: Record<Tier, string> = {
  Bronze: "bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-400/40",
  Silver: "bg-slate-500/20 text-slate-700 dark:text-slate-300 border-slate-400/40",
  Gold: "bg-yellow-400/20 text-yellow-700 dark:text-yellow-300 border-yellow-400/40",
  Platinum: "bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border-cyan-400/40",
};

function TierBadge({ tier }: { tier: Tier }) {
  return (
    <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${TIER_COLOURS[tier]}`}>
      {tier}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Medal / rank display                                                */
/* ------------------------------------------------------------------ */

const MEDAL: Record<number, string> = {
  1: "🥇",
  2: "🥈",
  3: "🥉",
};

const RANK_BG: Record<number, string> = {
  1: "bg-yellow-400/10 border-yellow-400/30",
  2: "bg-slate-400/10 border-slate-400/30",
  3: "bg-amber-500/10 border-amber-500/30",
};

/* ------------------------------------------------------------------ */
/* Entry row                                                          */
/* ------------------------------------------------------------------ */

interface LeaderboardEntryWithRank extends LeaderboardEntry {
  rank: number;
}

function EntryRow({ entry }: { entry: LeaderboardEntryWithRank }) {
  const { rank, displayName, pointsTotal } = entry;
  const tier = tierForPoints(pointsTotal);
  const medal = MEDAL[rank];
  const rowBg = RANK_BG[rank] ?? "bg-white/70 dark:bg-slate-900/70 border-border/40";

  return (
    <div
      className={`flex items-center gap-3 rounded-2xl border px-4 py-3 shadow-sm backdrop-blur ${rowBg}`}
    >
      {/* Rank */}
      <div className="flex w-8 shrink-0 items-center justify-center">
        {medal ? (
          <span aria-label={`Rank ${rank}`} className="text-xl leading-none">
            {medal}
          </span>
        ) : (
          <span className="text-sm font-bold tabular-nums text-muted-foreground">
            {rank}
          </span>
        )}
      </div>

      {/* Name + tier */}
      <div className="flex flex-1 flex-col gap-0.5 overflow-hidden">
        <span className="truncate text-sm font-semibold text-foreground">
          {displayName ?? "Anonymous"}
        </span>
        <TierBadge tier={tier} />
      </div>

      {/* Points */}
      <div className="shrink-0 text-right">
        <span className="text-base font-bold tabular-nums text-primary">
          {pointsTotal.toLocaleString()}
        </span>
        <span className="ml-1 text-xs text-muted-foreground">pts</span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Leaderboard list                                                   */
/* ------------------------------------------------------------------ */

function LeaderboardList({ entries }: { entries: LeaderboardEntry[] }) {
  return (
    <div className="flex flex-col gap-2">
      {entries.map((entry, index) => (
        <EntryRow
          key={entry.consumerId}
          entry={{ ...entry, rank: index + 1 }}
        />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Container                                                          */
/* ------------------------------------------------------------------ */

export function LeaderboardContainer() {
  const { data, isLoading, isError, error, refetch } = useLeaderboardQuery();

  const isEmpty = !isLoading && !isError && Array.isArray(data) && data.length === 0;

  return (
    <QueryState
      isLoading={isLoading}
      isError={isError}
      error={error}
      isEmpty={isEmpty}
      onRetry={refetch}
      skeletonVariant="list"
      emptyTitle="No entries yet"
      emptyDescription="Be the first to earn points by scanning authentic products."
      data={data}
    >
      {(entries: LeaderboardEntry[]) => <LeaderboardList entries={entries.slice(0, 20)} />}
    </QueryState>
  );
}

export default LeaderboardContainer;
