"use client";

/**
 * ProfileContainer — consumer profile client island.
 *
 * Fetches the authenticated consumer's rewards data via RTK Query and renders:
 * - Points balance (large number)
 * - Tier badge with gradient colour
 * - Progress bar toward the next tier
 * - Congratulatory banner when `tierChanged` prop is true
 * - Link to the leaderboard
 *
 * All async states are routed through `<QueryState>` (Req 10.6).
 *
 * Requirements: 4.6, 5.2, 5.5, 5.6, 10.6
 */

import Link from "next/link";
import { useGetMyRewardsQuery } from "@/store/api/rewards";
import { QueryState } from "@/components/ui/query-state";
import { TIER_BOUNDS } from "@/lib/core/tiers";
import type { RewardsSummary, Tier } from "@/lib/core/types";

/* ------------------------------------------------------------------ */
/* Tier helpers                                                        */
/* ------------------------------------------------------------------ */

const TIER_COLOURS: Record<Tier, string> = {
  Bronze: "bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-400/40",
  Silver: "bg-slate-500/20 text-slate-700 dark:text-slate-300 border-slate-400/40",
  Gold: "bg-yellow-400/20 text-yellow-700 dark:text-yellow-300 border-yellow-400/40",
  Platinum: "bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border-cyan-400/40",
};

const TIER_BAR_COLOURS: Record<Tier, string> = {
  Bronze: "bg-amber-500",
  Silver: "bg-slate-400",
  Gold: "bg-yellow-400",
  Platinum: "bg-cyan-400",
};

function TierBadge({ tier }: { tier: Tier }) {
  return (
    <span
      className={`rounded-full border px-3 py-1 text-sm font-semibold ${TIER_COLOURS[tier]}`}
    >
      {tier}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Progress bar                                                        */
/* ------------------------------------------------------------------ */

function TierProgressBar({ summary }: { summary: RewardsSummary }) {
  const { tier, progress } = summary;
  const { next, pointsToNext } = progress;

  if (!next || pointsToNext === null) {
    // Platinum — already at max tier
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">Tier progress</span>
          <span className="font-semibold text-cyan-600 dark:text-cyan-400">Max tier reached 🏆</span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
          <div className={`h-full w-full rounded-full ${TIER_BAR_COLOURS[tier]}`} />
        </div>
      </div>
    );
  }

  const tierStart = TIER_BOUNDS[tier];
  const tierEnd = TIER_BOUNDS[next];
  const rangeSize = tierEnd - tierStart;
  const earned = rangeSize - pointsToNext;
  const pct = rangeSize > 0 ? Math.min(100, Math.max(0, Math.round((earned / rangeSize) * 100))) : 0;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">Progress to {next}</span>
        <span className="font-semibold">{pointsToNext} pts to go</span>
      </div>
      <div
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`Progress toward ${next} tier: ${pct}%`}
        className="h-2 w-full overflow-hidden rounded-full bg-muted"
      >
        <div
          className={`h-full rounded-full transition-all duration-500 ${TIER_BAR_COLOURS[tier]}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Profile card                                                        */
/* ------------------------------------------------------------------ */

function ProfileCard({
  summary,
  tierChanged,
}: {
  summary: RewardsSummary;
  tierChanged: boolean;
}) {
  const { balance, tier } = summary;

  return (
    <div className="flex flex-col gap-4">
      {/* Tier-change congratulatory banner (Req 5.6) */}
      {tierChanged && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-2xl bg-gradient-to-br from-primary/20 to-accent/20 p-5 text-center shadow-md"
        >
          <p className="text-lg font-bold">🎉 Congratulations!</p>
          <p className="mt-1 text-base text-muted-foreground">
            You reached <strong>{tier}</strong> tier!
          </p>
          <div className="mt-3 flex justify-center">
            <TierBadge tier={tier} />
          </div>
        </div>
      )}

      {/* Points balance card */}
      <div className="rounded-2xl bg-white/70 p-5 shadow-md backdrop-blur dark:bg-slate-900/70">
        <p className="mb-1 text-sm text-muted-foreground">Your points balance</p>
        <p
          className="text-5xl font-extrabold tabular-nums text-primary"
          aria-label={`${balance} points`}
        >
          {balance.toLocaleString()}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">pts</p>
      </div>

      {/* Tier & progress card */}
      <div className="rounded-2xl bg-white/70 p-5 shadow-md backdrop-blur dark:bg-slate-900/70 space-y-4">
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">Current tier</span>
          <TierBadge tier={tier} />
        </div>
        <TierProgressBar summary={summary} />
      </div>

      {/* Leaderboard link (Req 5.4) */}
      <Link
        href="/leaderboard"
        className="flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-br from-primary/10 to-accent/10 border border-primary/20 px-4 py-4 text-base font-semibold text-primary shadow-md transition-colors hover:from-primary/20 hover:to-accent/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span aria-hidden="true">🏆</span>
        View Leaderboard
      </Link>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Container                                                          */
/* ------------------------------------------------------------------ */

export interface ProfileContainerProps {
  /** True when the consumer just achieved a new tier (from ?tierChanged=true). */
  tierChanged: boolean;
}

export function ProfileContainer({ tierChanged }: ProfileContainerProps) {
  const { data, isLoading, isError, error, refetch } = useGetMyRewardsQuery();

  return (
    <QueryState
      isLoading={isLoading}
      isError={isError}
      error={error}
      onRetry={refetch}
      skeletonVariant="card"
      data={data}
    >
      {(summary: RewardsSummary) => (
        <ProfileCard summary={summary} tierChanged={tierChanged} />
      )}
    </QueryState>
  );
}

export default ProfileContainer;
