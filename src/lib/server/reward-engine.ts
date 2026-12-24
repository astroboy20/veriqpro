/**
 * Server-side reward engine (Task 9.1, 10.1; Requirements 4.5, 5.1, 5.3, 5.5).
 *
 * Orchestrates the duplicate-window check, points ledger append, tier-change
 * detection, and consumer totals refresh for a valid authenticated scan.
 * Anonymous scans (no consumerId) are a no-op returning zeroed award data.
 *
 * Exports:
 * - `isDuplicateWindow` — indexed ledger check: AUTH_SCAN for consumer+serial within 24h.
 * - `awardPoints` — transactional ledger append + cached-total refresh + tier-change detection.
 * - `runRewardEngine` — higher-level orchestrator used by the verify route.
 * - `AwardResult` — the shape returned by `awardPoints`.
 */

import { computeAward } from "@/lib/core/rewards";
import { tierForPoints, tierProgress } from "@/lib/core/tiers";
import type { Tier, TierProgress } from "@/lib/core/types";
import type { Repositories } from "@/lib/server/repositories";
import type { DbClient } from "@/lib/server/repositories/shared";
import { ConsumerRepository } from "@/lib/server/repositories/consumers";

/** 24-hour duplicate-window in milliseconds (Requirement 5.3). */
export const DUPLICATE_WINDOW_MS = 24 * 60 * 60 * 1000;

/* ------------------------------------------------------------------ */
/* AwardResult — returned by `awardPoints`                            */
/* ------------------------------------------------------------------ */

export interface AwardResult {
  pointsAwarded: number;
  totalPoints: number;
  tier: Tier;
  tierProgress: TierProgress;
  tierChanged: boolean;
  oldTier: Tier;
  /** True when the award was suppressed by the 24h duplicate window. */
  duplicateWindow: boolean;
}

/* ------------------------------------------------------------------ */
/* isDuplicateWindow                                                   */
/* ------------------------------------------------------------------ */

/**
 * Duplicate-window predicate (Requirement 5.3):
 * Returns true when an AUTH_SCAN award for this consumer+serial already
 * exists in the indexed points_ledger within the trailing 24 hours.
 */
export async function isDuplicateWindow(
  supabase: DbClient,
  consumerId: string,
  serial: string,
  now: Date = new Date(),
): Promise<boolean> {
  const windowStart = new Date(now.getTime() - DUPLICATE_WINDOW_MS).toISOString();
  const repo = new ConsumerRepository(supabase);
  return repo.hasAuthScanWithinWindow(consumerId, serial, windowStart);
}

/* ------------------------------------------------------------------ */
/* awardPoints                                                         */
/* ------------------------------------------------------------------ */

/**
 * Transactional ledger append + cached-total refresh with tier-change
 * detection (Requirements 5.1, 5.3, 5.5).
 *
 * Steps:
 * 1. Check duplicate window — if duplicate, return zeroed award with
 *    the consumer's current balance/tier.
 * 2. Compute award via `computeAward` from `src/lib/core/rewards.ts`.
 * 3. Append AUTH_SCAN ledger row (and optionally a RECYCLING_BONUS row).
 * 4. Refresh cached total on the consumers table.
 * 5. Detect tier change by comparing old tier vs new tier.
 * 6. Return `{ pointsAwarded, totalPoints, tier, tierProgress, tierChanged, oldTier }`.
 */
export async function awardPoints(
  supabase: DbClient,
  consumerId: string,
  serial: string,
  _productLineId: string,
  recyclingEligible: boolean,
  now: Date = new Date(),
): Promise<AwardResult> {
  const repo = new ConsumerRepository(supabase);

  // Load current balance before the award.
  const consumer = await repo.findById(consumerId);
  const totalBefore = consumer?.pointsTotal ?? 0;
  const oldTier = tierForPoints(totalBefore);

  // 1. Duplicate-window check.
  const duplicate = await isDuplicateWindow(supabase, consumerId, serial, now);
  if (duplicate) {
    return {
      pointsAwarded: 0,
      totalPoints: totalBefore,
      tier: oldTier,
      tierProgress: tierProgress(totalBefore),
      tierChanged: false,
      oldTier,
      duplicateWindow: true,
    };
  }

  // 2. Compute award via pure core function.
  const basePoints = computeAward({
    valid: true,
    duplicateWindow: false,
    recyclingEligible,
  });

  // 3 + 4. AUTH_SCAN ledger append + cached-total refresh (atomic via RPC).
  let totalAfter = totalBefore;
  if (basePoints > 0) {
    totalAfter = await repo.award({
      consumerId,
      codeSerial: serial,
      reason: "AUTH_SCAN",
      points: recyclingEligible ? 10 : basePoints, // standard points only
    });

    // 3b. When recycling-eligible, append a separate RECYCLING_BONUS row.
    if (recyclingEligible) {
      const recyclingBonusPoints = 20;
      totalAfter = await repo.award({
        consumerId,
        codeSerial: serial,
        reason: "RECYCLING_BONUS",
        points: recyclingBonusPoints,
      });
    }
  }

  // 5. Detect tier change.
  const newTier = tierForPoints(totalAfter);
  const changed = oldTier !== newTier;

  return {
    pointsAwarded: basePoints,
    totalPoints: totalAfter,
    tier: newTier,
    tierProgress: tierProgress(totalAfter),
    tierChanged: changed,
    oldTier,
    duplicateWindow: false,
  };
}

/* ------------------------------------------------------------------ */
/* Legacy orchestrator (used by verify route — Req 4.5)               */
/* ------------------------------------------------------------------ */

export interface RewardEngineInput {
  /** Null for anonymous scans — no award will be issued. */
  consumerId: string | null | undefined;
  codeSerial: string;
  /** Signature and serial were verified as valid. */
  valid: boolean;
  /** Scan location is within 500 m of a registered recycling centre and the
   *  product line has recycling enabled. */
  recyclingEligible: boolean;
  repositories: Repositories;
  /** Override for testing; defaults to `new Date()`. */
  now?: Date;
}

export interface RewardEngineResult {
  pointsAwarded: number;
  totalPoints: number;
  tier: Tier;
  tierProgress: TierProgress;
  tierChanged: boolean;
  /** True when the same consumer already earned AUTH_SCAN for this serial within 24h. */
  duplicateWindow: boolean;
}

/**
 * Run the full reward pipeline for a scan attempt:
 * 1. Skip immediately for anonymous consumers or invalid scans.
 * 2. Check duplicate window (AUTH_SCAN for this consumer+serial in trailing 24h).
 * 3. Compute award via pure `computeAward`.
 * 4. Append ledger row + refresh cached total transactionally when points > 0.
 * 5. Detect tier change.
 * Returns zeroed award data on no-op paths.
 */
export async function runRewardEngine(input: RewardEngineInput): Promise<RewardEngineResult> {
  const { consumerId, codeSerial, valid, recyclingEligible, repositories } = input;
  const now = input.now ?? new Date();

  // Anonymous consumers: return zeroed result — no points, no tier change.
  if (!consumerId) {
    return zeroed();
  }

  // Load the consumer's current balance before awarding.
  const consumer = await repositories.consumers.findById(consumerId);
  const totalBefore = consumer?.pointsTotal ?? 0;

  // Duplicate-window check (Req 5.3).
  const windowStart = new Date(now.getTime() - DUPLICATE_WINDOW_MS).toISOString();
  const isDuplicate = await repositories.consumers.hasAuthScanWithinWindow(
    consumerId,
    codeSerial,
    windowStart,
  );

  // Compute award points via pure core function.
  const pointsAwarded = computeAward({
    valid,
    duplicateWindow: isDuplicate,
    recyclingEligible,
  });

  let totalAfter = totalBefore;

  if (pointsAwarded > 0) {
    // Transactional append + cached-total refresh (Req 5.1/5.3).
    totalAfter = await repositories.consumers.award({
      consumerId,
      codeSerial,
      reason: "AUTH_SCAN",
      points: pointsAwarded,
    });
  }

  const tierBefore = tierForPoints(totalBefore);
  const tierAfter = tierForPoints(totalAfter);
  const changed = tierBefore !== tierAfter;

  return {
    pointsAwarded,
    totalPoints: totalAfter,
    tier: tierAfter,
    tierProgress: tierProgress(totalAfter),
    tierChanged: changed,
    duplicateWindow: isDuplicate,
  };
}

function zeroed(): RewardEngineResult {
  return {
    pointsAwarded: 0,
    totalPoints: 0,
    tier: "Bronze",
    tierProgress: tierProgress(0),
    tierChanged: false,
    duplicateWindow: false,
  };
}
