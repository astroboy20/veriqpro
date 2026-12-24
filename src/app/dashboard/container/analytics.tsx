"use client";

/**
 * Analytics container (Task 12.2; Requirements 6.1, 6.2, 6.3, 6.4, 6.6, 6.8,
 * 11.1, 11.2, 11.3, 11.4).
 *
 * Replaces the static mock with live RTK Query-driven data:
 * - Summary cards from `useAnalyticsQuery` (30 s polling via the slice hook).
 * - Recharts bar chart for the previous-6-month generation trend.
 * - Per-product-line scan breakdown with inline progress bars.
 * - Geographic top-10 scan origins.
 * - Alerts panel with resolve action.
 * - Per-product-line threshold configuration form.
 *
 * Responsive layout: multi-column at ≥1280 px, single column at 375/768 px
 * (Req 11.1–11.4).  All async states route through `QueryState`.
 */

import { ArrowLeft, Menu, ShieldAlert, CheckCircle2, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import React, { useState } from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

import {
  useAnalyticsQuery,
  useGetAlertsQuery,
  useResolveAlertMutation,
  useUpdateThresholdMutation,
} from "@/store/api/analytics";
import { useGetProductLinesQuery } from "@/store/api/product-lines";
import { QueryState } from "@/components/ui/query-state";
import { Spinner } from "@/components/ui/spinner";
import { ErrorBanner } from "@/components/ui/error-banner";
import { chartTokens } from "@/lib/ui/tokens";
import type { AlertDto, ProductLineDetail } from "@/lib/core/types";

/* ------------------------------------------------------------------ */
/* Summary cards                                                       */
/* ------------------------------------------------------------------ */

function SummaryCards({
  totalCodes,
  activeProductLines,
  codesThisMonth,
  verifiedScans,
}: {
  totalCodes: number;
  activeProductLines: number;
  codesThisMonth: number;
  verifiedScans: number;
}) {
  const cards = [
    { label: "Total Codes Generated", value: totalCodes.toLocaleString() },
    { label: "Active Product Lines", value: activeProductLines.toLocaleString() },
    { label: "Codes This Month", value: codesThisMonth.toLocaleString() },
    { label: "Verified Scans", value: verifiedScans.toLocaleString() },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {cards.map((card) => (
        <div
          key={card.label}
          className="flex flex-col gap-1 rounded-2xl border border-border/40 bg-white/70 p-4 shadow-md backdrop-blur dark:bg-slate-900/70"
        >
          <p className="text-[11px] font-normal text-muted-foreground leading-snug">
            {card.label}
          </p>
          <p className="text-[22px] font-semibold leading-tight">{card.value}</p>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Monthly bar chart                                                   */
/* ------------------------------------------------------------------ */

function MonthlyChart({
  data,
}: {
  data: Array<{ month: string; label: string; count: number }>;
}) {
  return (
    <div className="rounded-2xl border border-border/40 bg-white/70 p-4 shadow-md backdrop-blur dark:bg-slate-900/70">
      <h2 className="mb-3 text-base font-semibold">Codes Generated (Last 6 Months)</h2>
      <div className="h-[220px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={data.map((d) => ({ name: d.label, codes: d.count }))}
            margin={{ top: 4, right: 4, left: -20, bottom: 0 }}
          >
            <CartesianGrid
              strokeDasharray={chartTokens.gridStrokeDasharray}
              stroke={chartTokens.gridStroke}
            />
            <XAxis
              dataKey="name"
              tick={{ fontSize: chartTokens.axis.fontSize, fill: chartTokens.axis.fill }}
            />
            <YAxis
              tick={{ fontSize: chartTokens.axis.fontSize, fill: chartTokens.axis.fill }}
            />
            <Tooltip
              contentStyle={{
                background: chartTokens.tooltipFill,
                borderRadius: chartTokens.tooltipBorderRadius,
              }}
              labelStyle={{ color: chartTokens.tooltipLabelFill }}
            />
            <Bar
              dataKey="codes"
              fill={chartTokens.bar}
              radius={[chartTokens.barRadius, chartTokens.barRadius, 0, 0]}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Per-product scan breakdown                                          */
/* ------------------------------------------------------------------ */

function ProductBreakdown({
  data,
}: {
  data: Array<{ productLineId: string; name: string; scanCount: number; percentage: number }>;
}) {
  if (data.length === 0) {
    return (
      <div className="rounded-2xl border border-border/40 bg-white/70 p-4 shadow-md backdrop-blur dark:bg-slate-900/70">
        <h2 className="mb-3 text-base font-semibold">By Product</h2>
        <p className="text-sm text-muted-foreground">No scan data yet.</p>
      </div>
    );
  }
  return (
    <div className="rounded-2xl border border-border/40 bg-white/70 p-4 shadow-md backdrop-blur dark:bg-slate-900/70">
      <h2 className="mb-3 text-base font-semibold">By Product</h2>
      <div className="flex flex-col gap-3">
        {data.map((p) => (
          <div key={p.productLineId} className="flex flex-col gap-1">
            <div className="flex justify-between text-sm">
              <span className="truncate pr-2">{p.name}</span>
              <span className="shrink-0 font-medium">
                {p.scanCount.toLocaleString()}{" "}
                <span className="text-muted-foreground">({p.percentage}%)</span>
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-muted/50">
              <div
                className="h-2 rounded-full bg-gradient-to-r from-primary to-accent transition-all duration-500"
                style={{ width: `${Math.max(p.percentage, 1)}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Geographic top-10                                                   */
/* ------------------------------------------------------------------ */

function GeoLocations({
  data,
}: {
  data: Array<{ label: string; scanCount: number }>;
}) {
  if (data.length === 0) {
    return (
      <div className="rounded-2xl border border-border/40 bg-white/70 p-4 shadow-md backdrop-blur dark:bg-slate-900/70">
        <h2 className="mb-3 text-base font-semibold">Top Scan Locations</h2>
        <p className="text-sm text-muted-foreground">No geographic data yet.</p>
      </div>
    );
  }
  const max = Math.max(...data.map((d) => d.scanCount), 1);
  return (
    <div className="rounded-2xl border border-border/40 bg-white/70 p-4 shadow-md backdrop-blur dark:bg-slate-900/70">
      <h2 className="mb-3 text-base font-semibold">Top Scan Locations</h2>
      <ol className="flex flex-col gap-2">
        {data.map((loc, i) => (
          <li key={`${loc.label}-${i}`} className="flex items-center gap-3 text-sm">
            <span className="w-5 shrink-0 text-right text-xs text-muted-foreground">
              {i + 1}
            </span>
            <div className="flex flex-1 flex-col gap-0.5">
              <span className="font-medium leading-tight">{loc.label}</span>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted/50">
                <div
                  className="h-1.5 rounded-full bg-gradient-to-r from-primary to-accent"
                  style={{ width: `${(loc.scanCount / max) * 100}%` }}
                />
              </div>
            </div>
            <span className="shrink-0 text-xs text-muted-foreground">
              {loc.scanCount.toLocaleString()}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Threshold configuration                                             */
/* ------------------------------------------------------------------ */

function ThresholdForm({
  productLineId,
  currentThreshold,
}: {
  productLineId: string;
  currentThreshold: number;
}) {
  const [value, setValue] = useState(String(currentThreshold));
  const [updateThreshold, { isLoading, isError, error }] =
    useUpdateThresholdMutation();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(value, 10);
    if (!Number.isFinite(parsed) || parsed < 2) return;
    await updateThreshold({ productLineId, counterfeitThreshold: parsed });
  };

  return (
    <form onSubmit={handleSubmit} className="flex items-center gap-2">
      <label htmlFor={`threshold-${productLineId}`} className="sr-only">
        Threshold
      </label>
      <input
        id={`threshold-${productLineId}`}
        type="number"
        min={2}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        className="w-16 rounded-lg border border-border bg-background px-2 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        disabled={isLoading}
        aria-label="Counterfeit threshold"
      />
      <button
        type="submit"
        disabled={isLoading}
        className="rounded-lg bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50"
      >
        {isLoading ? <Spinner size="sm" /> : "Save"}
      </button>
      {isError && error && (
        <span className="text-xs text-destructive">
          {(error as { message?: string }).message ?? "Failed"}
        </span>
      )}
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Alerts panel                                                        */
/* ------------------------------------------------------------------ */

function AlertItem({
  alert,
  productLineName,
}: {
  alert: AlertDto;
  productLineName: string | undefined;
}) {
  const [resolveAlert, { isLoading }] = useResolveAlertMutation();
  const resolved = !!alert.resolvedAt;

  return (
    <div
      className={`flex flex-col gap-2 rounded-xl border p-3 transition-colors sm:flex-row sm:items-start sm:justify-between ${
        resolved
          ? "border-border/30 bg-muted/30"
          : "border-destructive/30 bg-destructive/5"
      }`}
    >
      <div className="flex gap-2">
        {resolved ? (
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
        ) : (
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
        )}
        <div className="flex flex-col gap-0.5 text-sm">
          <span className="font-medium">
            {productLineName ?? "Unknown product"}
          </span>
          <span className="text-muted-foreground">
            Serial: <code className="font-mono text-xs">{alert.codeSerial}</code>
          </span>
          <span className="text-muted-foreground">
            {alert.scanCount} scans in window
          </span>
        </div>
      </div>
      {!resolved && (
        <button
          type="button"
          onClick={() => resolveAlert(alert.id)}
          disabled={isLoading}
          className="shrink-0 self-start rounded-lg border border-border px-3 py-1 text-xs font-semibold transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50 sm:self-center"
        >
          {isLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : "Resolve"}
        </button>
      )}
    </div>
  );
}

function AlertsPanel() {
  const { data: alerts, isLoading, isError, error, refetch } = useGetAlertsQuery();

  return (
    <div className="rounded-2xl border border-border/40 bg-white/70 p-4 shadow-md backdrop-blur dark:bg-slate-900/70">
      <h2 className="mb-3 text-base font-semibold">Counterfeit Alerts</h2>
      <QueryState
        isLoading={isLoading}
        isError={isError}
        error={error ?? null}
        isEmpty={!isLoading && !isError && (!alerts || alerts.length === 0)}
        onRetry={refetch}
        skeletonVariant="list"
        emptyTitle="No alerts"
        emptyDescription="No counterfeit threshold breaches detected."
        data={alerts}
      >
        {(alertList) => (
          <AlertsWithThresholds alertList={alertList} />
        )}
      </QueryState>
    </div>
  );
}

function AlertsWithThresholds({ alertList }: { alertList: AlertDto[] }) {
  const { data: productLinesData } = useGetProductLinesQuery();
  const lineMap = new Map(
    (productLinesData ?? []).map((pl) => [pl.id, pl.name]),
  );

  return (
    <div className="flex flex-col gap-2">
      {alertList.map((alert) => (
        <AlertItem
          key={alert.id}
          alert={alert}
          productLineName={lineMap.get(alert.productLineId)}
        />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Threshold configuration panel                                       */
/* ------------------------------------------------------------------ */

function ThresholdPanel() {
  const { data: productLines, isLoading, isError, error, refetch } =
    useGetProductLinesQuery();

  return (
    <div className="rounded-2xl border border-border/40 bg-white/70 p-4 shadow-md backdrop-blur dark:bg-slate-900/70">
      <h2 className="mb-1 text-base font-semibold">Counterfeit Thresholds</h2>
      <p className="mb-3 text-xs text-muted-foreground">
        Alert is raised when a serial exceeds this scan count in 24 h (min 2).
      </p>
      <QueryState
        isLoading={isLoading}
        isError={isError}
        error={error ?? null}
        isEmpty={!isLoading && !isError && (!productLines || productLines.length === 0)}
        onRetry={refetch}
        skeletonVariant="list"
        emptyTitle="No product lines"
        emptyDescription="Create a product line to configure thresholds."
        data={productLines}
      >
        {(lines) => (
          <div className="flex flex-col gap-3">
            {(lines as ProductLineDetail[]).map((line) => (
              <div
                key={line.id}
                className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <span className="truncate text-sm font-medium">{line.name}</span>
                <ThresholdForm
                  productLineId={line.id}
                  currentThreshold={line.counterfeitThreshold}
                />
              </div>
            ))}
          </div>
        )}
      </QueryState>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Root Analytics component                                           */
/* ------------------------------------------------------------------ */

export function Analytics() {
  const router = useRouter();

  // Live analytics data with 30 s polling (Req 6.8).
  const {
    data: analytics,
    isLoading,
    isError,
    error,
    refetch,
  } = useAnalyticsQuery();

  return (
    <main className="px-4 py-5 sm:px-6">
      {/* Header */}
      <header className="mb-6 flex items-center justify-between">
        <button
          type="button"
          aria-label="Back to dashboard"
          onClick={() => router.push("/dashboard")}
          className="rounded-lg p-1 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="h-5 w-5 text-foreground" />
        </button>
        <h1 className="text-2xl font-semibold">Analytics</h1>
        <Menu className="h-5 w-5 text-foreground" />
      </header>

      {/* Main analytics grid */}
      <section className="flex flex-col gap-6">
        {/* Summary cards + chart + breakdown row */}
        <QueryState
          isLoading={isLoading}
          isError={isError}
          error={error ?? null}
          isEmpty={false}
          onRetry={refetch}
          skeletonVariant="card"
          data={analytics}
        >
          {(data) => (
            <>
              {/* Summary cards — 2 col on mobile, 4 col on xl */}
              <SummaryCards
                totalCodes={data.summary.totalCodes}
                activeProductLines={data.summary.activeProductLines}
                codesThisMonth={data.summary.codesThisMonth}
                verifiedScans={data.summary.verifiedScans}
              />

              {/* Two-column layout at xl: chart left, geo right */}
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                <MonthlyChart data={data.monthly} />
                <GeoLocations data={data.topLocations} />
              </div>

              {/* Product breakdown — full width */}
              <ProductBreakdown data={data.perProductLine} />
            </>
          )}
        </QueryState>

        {/* Alerts and threshold panels — always rendered independently */}
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          <AlertsPanel />
          <ThresholdPanel />
        </div>
      </section>
    </main>
  );
}
