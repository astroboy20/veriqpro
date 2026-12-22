/**
 * Gamification tiers (Requirements 5.1 default points live in rewards.ts;
 * tier bounds/progress here cover Requirements 5.5 and tier-change detection).
 *
 * Bounds are fixed: Bronze 0–499, Silver 500–1,999, Gold 2,000–4,999,
 * Platinum 5,000+.
 */
import type { Tier, TierProgress } from "./types";

export type { Tier, TierProgress } from "./types";

/** Fixed tier entry thresholds (inclusive lower bounds, points ≥ 0). */
export const TIER_BOUNDS = {
  Bronze: 0,
  Silver: 500,
  Gold: 2000,
  Platinum: 5000,
} as const;

const TIER_ORDER: readonly Tier[] = ["Bronze", "Silver", "Gold", "Platinum"];

/** Resolve the tier for a points total (negative totals clamp to Bronze). */
export function tierForPoints(points: number): Tier {
  const p = Math.max(0, Number.isFinite(points) ? points : 0);
  let tier: Tier = "Bronze";
  for (const candidate of TIER_ORDER) {
    if (p >= TIER_BOUNDS[candidate]) {
      tier = candidate;
    }
  }
  return tier;
}

/**
 * Tier plus progress toward the next milestone:
 * `{ tier, next, pointsToNext }` with `next`/`pointsToNext` null at Platinum.
 */
export function tierProgress(points: number): TierProgress {
  const tier = tierForPoints(points);
  const index = TIER_ORDER.indexOf(tier);
  if (index === TIER_ORDER.length - 1) {
    return { tier, next: null, pointsToNext: null };
  }
  const next = TIER_ORDER[index + 1];
  const target = TIER_BOUNDS[next];
  const p = Math.max(0, Number.isFinite(points) ? points : 0);
  return { tier, next, pointsToNext: Math.max(0, target - p) };
}

/**
 * Tier-change detection: true when the two point totals fall into different
 * tiers (Requirement 5.6 congratulatory-notification trigger). Any upward or
 * downward crossing counts; equality of tiers implies false.
 */
export function tierChanged(before: number, after: number): boolean {
  return tierForPoints(before) !== tierForPoints(after);
}
