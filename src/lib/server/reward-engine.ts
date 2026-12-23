/**
 * Server-side reward engine (Task 9.1; Requirements 4.5, 5.1, 5.3, 5.5).
 *
 * Orchestrates the duplicate-window check, points ledger append, tier-change
 * detection, and consumer totals refresh for a valid authenticated scan.
 * Anonymous scans (no consumerId) are a no-op returning zeroed award data.
 */

import { computeAward } from "@/lib/core/rewards";
import { tierForPoints, tierProgress, tierChanged } from "@/lib/core/tiers";
import type { Tier, TierProgress } from "@/lib/core/types";
import type { Repositories } from "@/lib/server/repositories";

/** 24-hour duplicate-window in milliseconds (Requirement 5.3). */
export const DUPLICATE_WINDOW_MS = 24 * 60 * 60 * 1000;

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
