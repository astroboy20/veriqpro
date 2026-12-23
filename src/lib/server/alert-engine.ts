/**
 * Server-side alert engine (Task 9.1; Requirements 6.5, 6.6, 6.7).
 *
 * Counts scan events for a serial within the trailing 24 h window and
 * compares the result against the product line's configurable counterfeit
 * threshold.  When the threshold is exceeded an Alert row is created
 * idempotently — at most one OPEN alert per serial per window (enforced by
 * the partial unique index on `alerts(code_serial) where resolved_at is null`).
 */

import type { Repositories } from "@/lib/server/repositories";

/** 24-hour rolling alert window in milliseconds (Requirement 6.5). */
export const ALERT_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface AlertEngineInput {
  codeSerial: string;
  productLineId: string;
  /** The product line's configured threshold (minimum 2, default 5). */
  counterfeitThreshold: number;
  repositories: Repositories;
  /** Override for testing; defaults to `new Date()`. */
  now?: Date;
}

export interface AlertEngineResult {
  alertRaised: boolean;
  scanCount: number;
}

/**
 * Evaluate the counterfeit-alert predicate for a serial:
 * 1. Count scan events for the serial in the trailing 24 h.
 * 2. If the count exceeds the threshold, create an open Alert row
 *    idempotently (duplicate inserts are swallowed via `recordOpenAlertIfAbsent`).
 * 3. Return whether a new alert was raised and the current scan count.
 */
export async function runAlertEngine(input: AlertEngineInput): Promise<AlertEngineResult> {
  const { codeSerial, productLineId, counterfeitThreshold, repositories } = input;
  const now = input.now ?? new Date();
  const windowStart = new Date(now.getTime() - ALERT_WINDOW_MS).toISOString();

  // Count all scan attempts (valid and invalid) in the rolling window.
  const scanCount = await repositories.scanEvents.countForSerialSince(codeSerial, windowStart);

  if (scanCount <= counterfeitThreshold) {
    return { alertRaised: false, scanCount };
  }

  // Threshold exceeded — create an open alert idempotently (Req 6.5).
  const created = await repositories.alerts.recordOpenAlertIfAbsent({
    codeSerial,
    productLineId,
    scanCount,
    windowStart,
  });

  return { alertRaised: created !== null, scanCount };
}
