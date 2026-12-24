"use client";

/**
 * Dashboard home container (Task 12.2; Requirements 6.1, 6.8, 11.1-11.4).
 *
 * Displays the main navigation grid with live summary metric cards
 * populated from `analyticsApi.getAnalytics` (30 s polling).
 */

import { ChartLine, Code, Eye, Key, ListFilter, LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import React from "react";

import { useAnalyticsQuery } from "@/store/api/analytics";
import { useLogoutMutation } from "@/store/api/auth";
import { QueryState } from "@/components/ui/query-state";
import { Spinner } from "@/components/ui/spinner";
import { analyticsApi } from "@/store/api/analytics";
import { apiKeysApi } from "@/store/api/api-keys";
import { authApi } from "@/store/api/auth";
import { codesApi } from "@/store/api/codes";
import { consumerAuthApi } from "@/store/api/consumer-auth";
import { productLinesApi } from "@/store/api/product-lines";
import { rewardsApi } from "@/store/api/rewards";
import { verifyApi } from "@/store/api/verify";
import { useAppDispatch } from "@/store/index";

const dashboardItems = [
  {
    item_id: 1,
    icon: <Code className="h-5 w-5 text-foreground" />,
    name: "Generate new code",
    url: "dashboard/generate-code",
  },
  {
    item_id: 2,
    icon: <Eye className="h-5 w-5 text-foreground" />,
    name: "View generated codes",
    url: "dashboard/view-code",
  },
  {
    item_id: 3,
    icon: <ListFilter className="h-5 w-5 text-foreground" />,
    name: "Product Lines",
    url: "dashboard/product-line",
  },
  {
    item_id: 4,
    icon: <ChartLine className="h-5 w-5 text-foreground" />,
    name: "Analytics",
    url: "dashboard/analytics",
  },
  {
    item_id: 5,
    icon: <Key className="h-5 w-5 text-foreground" />,
    name: "API Keys",
    url: "dashboard/api-keys",
  },
];

function SummaryStrip() {
  const { data, isLoading, isError, error, refetch } = useAnalyticsQuery();
  return (
    <QueryState
      isLoading={isLoading}
      isError={isError}
      error={error ?? null}
      isEmpty={false}
      onRetry={refetch}
      skeletonVariant="card"
      skeletonClassName="rounded-2xl"
      data={data}
    >
      {(analytics) => (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            {
              label: "Total Codes",
              value: analytics.summary.totalCodes.toLocaleString(),
            },
            {
              label: "Active Lines",
              value: analytics.summary.activeProductLines.toLocaleString(),
            },
            {
              label: "Codes This Month",
              value: analytics.summary.codesThisMonth.toLocaleString(),
            },
            {
              label: "Verified Scans",
              value: analytics.summary.verifiedScans.toLocaleString(),
            },
          ].map((card) => (
            <div
              key={card.label}
              className="flex flex-col gap-1 rounded-2xl border border-border/40 bg-white/70 p-3 shadow-md backdrop-blur dark:bg-slate-900/70"
            >
              <p className="text-[11px] font-normal leading-snug text-muted-foreground">
                {card.label}
              </p>
              <p className="text-xl font-semibold leading-tight">{card.value}</p>
            </div>
          ))}
        </div>
      )}
    </QueryState>
  );
}

function LogoutButton() {
  const router = useRouter();
  const dispatch = useAppDispatch();
  const [logout, { isLoading }] = useLogoutMutation();

  const handleLogout = async () => {
    try {
      await logout().unwrap();
    } catch {
      // ignore logout errors — navigate away regardless
    }
    // Clear every slice cache so no manufacturer/consumer data survives
    // logout on a shared browser.
    for (const api of [
      analyticsApi,
      apiKeysApi,
      authApi,
      codesApi,
      consumerAuthApi,
      productLinesApi,
      rewardsApi,
      verifyApi,
    ]) {
      dispatch(api.util.resetApiState());
    }
    router.push("/login");
  };

  return (
    <button
      type="button"
      aria-label="Sign out"
      onClick={handleLogout}
      disabled={isLoading}
      className="rounded-lg p-1 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
    >
      {isLoading ? (
        <Spinner size="sm" label="Signing out" className="text-foreground" />
      ) : (
        <LogOut className="h-5 w-5 text-foreground" />
      )}
    </button>
  );
}

export function DashboardHome() {
  const router = useRouter();

  return (
    <main className="px-4 py-5 sm:px-6">
      {/* Header */}
      <header className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            VeriQPro · Mizar Amazing Foods workspace
          </p>
        </div>
        <LogoutButton />
      </header>

      {/* Live summary metrics */}
      <section className="mb-6">
        <SummaryStrip />
      </section>

      {/* Navigation grid — 2 col on mobile, 4 col on larger screens */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {dashboardItems.map((item) => (
          <button
            key={item.item_id}
            type="button"
            onClick={() => router.push(`/${item.url}`)}
            className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-border/40 bg-white/70 py-6 shadow-md backdrop-blur transition-transform hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-slate-900/70"
          >
            {item.icon}
            <span className="text-sm font-medium">{item.name}</span>
          </button>
        ))}
      </section>
    </main>
  );
}
