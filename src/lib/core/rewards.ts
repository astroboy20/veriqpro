/**
 * Reward award computation (Requirements 5.1, 5.3/5.5 tie-ins, 7.2, 7.5).
 *
 * Pure decision function: duplicate-window detection (consumer + serial +
 * AUTH_SCAN within the trailing 24 h) and ledger persistence happen in the
 * server reward engine; this module only computes the point delta.
 */

export interface ComputeAwardInput {
  /** Signature verified and serial known. */
  valid: boolean;
  /** Same consumer already earned AUTH_SCAN points for this serial within 24 h. */
  duplicateWindow: boolean;
  /** Scan location is within 500 m of a registered recycling centre and the
   *  product line has recycling enabled (Requirement 7.3). */
  recyclingEligible: boolean;
  /** Configurable standard points per authentic scan (default 10, Req 5.1). */
  pointsPerScan?: number;
  /** Configurable recycling bonus (default 20, Req 7.2). */
  recyclingBonus?: number;
}

/**
 * Points awarded for a scan attempt:
 * - 0 when the attempt is invalid or falls inside the duplicate window;
 * - standard points when valid and non-duplicate;
 * - standard points plus the recycling bonus when additionally recycling
 *   eligible (Requirements 7.2/7.5).
 */
export function computeAward({
  valid,
  duplicateWindow,
  recyclingEligible,
  pointsPerScan = 10,
  recyclingBonus = 20,
}: ComputeAwardInput): number {
  if (!valid || duplicateWindow) {
    return 0;
  }
  if (recyclingEligible) {
    return pointsPerScan + recyclingBonus;
  }
  return pointsPerScan;
}
