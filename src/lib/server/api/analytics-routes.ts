/**
 * Analytics route factories (Task 12.1; Requirements 6.1, 6.2, 6.3, 6.4,
 * 6.5, 6.7, 6.8).
 *
 * Thin factory functions that compose auth, validation, repository calls, and
 * the alert engine — keeping route files in `src/app/api/v1/analytics/**`
 * as tiny adapters while keeping the logic unit-testable via injected deps.
 *
 * Endpoints:
 * - GET /api/v1/analytics        — summary metrics, monthly buckets (prev 6
 *   months), per-line scan breakdown, geographic top-10.
 * - GET /api/v1/analytics/alerts — open (unresolved) alerts for the manufacturer.
 * - POST /api/v1/analytics/alerts/:id/resolve — resolve an owned alert.
 */

import { z } from "zod";

import type { AnalyticsResponse, AlertDto } from "@/lib/core/types";
import type { ManufacturerRequestContext } from "@/lib/server/api/request-auth";
import { requireManufacturerRequest } from "@/lib/server/api/request-auth";
import { parseParams, withApi } from "@/lib/server/api/with-api";

/* ------------------------------------------------------------------ */
/* Dependency seam                                                     */
/* ------------------------------------------------------------------ */

export interface AnalyticsRouteDeps {
  authenticate?: (request: Request) => Promise<ManufacturerRequestContext>;
}

/* ------------------------------------------------------------------ */
/* Calendar helpers (pure — testable)                                  */
/* ------------------------------------------------------------------ */

/**
 * Returns an ISO-string window covering the last `months` calendar months
 * (including the current partial month).  The window opens at the first
 * instant of the month `months` ago and closes at `now`.
 *
 * @example previousMonthsWindow(6, new Date("2026-07-15"))
 *   → { from: "2026-01-01T00:00:00.000Z", to: "2026-07-15T…" }
 */
export function previousMonthsWindow(
  months: number,
  now: Date = new Date(),
): { from: string; to: string } {
  const to = now.toISOString();
  const start = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1), 1),
  );
  return { from: start.toISOString(), to };
}

/**
 * Build the ordered list of calendar-month keys for the previous `count`
 * months (including the current month), newest last.
 *
 * @example buildMonthKeys(3, new Date("2026-07-15"))
 *   → ["2026-05", "2026-06", "2026-07"]
 */
export function buildMonthKeys(count: number, now: Date = new Date()): string[] {
  const keys: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const year = d.getUTCFullYear();
    const month = String(d.getUTCMonth() + 1).padStart(2, "0");
    keys.push(`${year}-${month}`);
  }
  return keys;
}

/** Human-readable axis label from an ISO month key (e.g. "2026-07" → "Jul 26"). */
export function monthKeyToLabel(key: string): string {
  const [yearStr, monthStr] = key.split("-");
  const year = parseInt(yearStr ?? "0", 10);
  const month = parseInt(monthStr ?? "1", 10) - 1;
  const d = new Date(Date.UTC(year, month, 1));
  const mon = d.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  const yr = String(year).slice(-2);
  return `${mon} ${yr}`;
}

/* ------------------------------------------------------------------ */
/* GET /api/v1/analytics                                               */
/* ------------------------------------------------------------------ */

/**
 * Assembles the full analytics response:
 * 1. Count total codes + active product lines + codes this month.
 * 2. Count verified scans (valid=true) across all time.
 * 3. Monthly code-generation buckets for the previous 6 calendar months.
 * 4. Per-line verified-scan breakdown with percentages.
 * 5. Geographic top-10 scan locations.
 */
export function createGetAnalyticsRoute(deps: AnalyticsRouteDeps = {}) {
  return withApi(async (request: Request): Promise<AnalyticsResponse> => {
    const auth = await (deps.authenticate ?? requireManufacturerRequest)(request);
    const { manufacturerId, repositories } = auth;

    const now = new Date();

    // 1. Summary metrics ------------------------------------------------

    // Active product lines (non-deleted).
    const lines = await repositories.productLines.listForManufacturer(manufacturerId);
    const activeProductLines = lines.length;

    // Total codes generated for this manufacturer.
    const totalCodes = await repositories.codes.countForManufacturer(manufacturerId);

    // Codes generated this calendar month.
    const monthStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
    ).toISOString();
    const monthEnd = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1),
    ).toISOString();
    const codesThisMonth = await repositories.codes.countForManufacturer(manufacturerId, {
      from: monthStart,
      to: monthEnd,
    });

    // Total verified scans (valid = true, all time).
    const verifiedScans = await repositories.scanEvents.countVerifiedForManufacturer(
      manufacturerId,
    );

    // 2. Monthly code-generation buckets ---------------------------------

    const window6 = previousMonthsWindow(6, now);
    const monthlyRaw = await repositories.codes.monthlyCounts(
      manufacturerId,
      window6,
    );
    const monthKeys = buildMonthKeys(6, now);
    // Build a lookup map from the DB result (month key → count).
    const monthCountMap = new Map<string, number>(
      monthlyRaw.map(({ month, count }) => [month, count]),
    );
    const monthly = monthKeys.map((key) => ({
      month: key,
      label: monthKeyToLabel(key),
      count: monthCountMap.get(key) ?? 0,
    }));

    // 3. Per-line scan breakdown -----------------------------------------

    const breakdownRaw = await repositories.scanEvents.verifiedBreakdown(
      manufacturerId,
      window6,
    );
    const totalVerifiedInWindow = breakdownRaw.reduce(
      (sum, row) => sum + row.scanCount,
      0,
    );
    const perProductLine = breakdownRaw.map((row) => ({
      productLineId: row.productLineId,
      name: row.name,
      scanCount: row.scanCount,
      percentage:
        totalVerifiedInWindow > 0
          ? Math.round((row.scanCount / totalVerifiedInWindow) * 100 * 10) / 10
          : 0,
    }));

    // 4. Geographic top-10 -----------------------------------------------

    const geoRaw = await repositories.scanEvents.geoTopLocations(
      manufacturerId,
      window6,
      10,
    );
    const topLocations = geoRaw.map((row) => ({
      label: [row.city, row.country].filter(Boolean).join(", ") || "Unknown",
      scanCount: row.scanCount,
    }));

    return {
      summary: {
        totalCodes,
        activeProductLines,
        codesThisMonth,
        verifiedScans,
      },
      monthly,
      perProductLine,
      topLocations,
    };
  });
}

/* ------------------------------------------------------------------ */
/* GET /api/v1/analytics/alerts                                        */
/* ------------------------------------------------------------------ */

export function createGetAlertsRoute(deps: AnalyticsRouteDeps = {}) {
  return withApi(async (request: Request): Promise<AlertDto[]> => {
    const auth = await (deps.authenticate ?? requireManufacturerRequest)(request);
    return auth.repositories.alerts.listForManufacturer(auth.manufacturerId);
  });
}

/* ------------------------------------------------------------------ */
/* POST /api/v1/analytics/alerts/:id/resolve                           */
/* ------------------------------------------------------------------ */

const alertParamsSchema = z.object({ id: z.string().trim().min(1).max(64) });

export function createResolveAlertRoute(deps: AnalyticsRouteDeps = {}) {
  return withApi(
    async (
      request: Request,
      context: { params?: Promise<Record<string, string | string[] | undefined>> },
    ): Promise<AlertDto> => {
      const auth = await (deps.authenticate ?? requireManufacturerRequest)(request);
      const { id } = await parseParams(context, alertParamsSchema);
      // resolveOwned throws NOT_FOUND when the alert is missing or owned by another manufacturer.
      return auth.repositories.alerts.resolveOwned(id, auth.manufacturerId);
    },
  );
}
