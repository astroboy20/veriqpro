"use client";

/**
 * VerifyResultIsland — RTK Query fetch + result rendering for the verify page.
 *
 * Uses `useVerifyScan` (forced fresh fetch on every mount so a Scan_Event is
 * always recorded — Req 4.4).  All async states are routed through
 * `<QueryState>` to remain consistent with the rest of the app (Req 10.6).
 *
 * Requirements: 4.1, 4.2, 4.3, 4.6, 7.1, 10.4, 10.5, 10.6
 */

import Link from "next/link";
import { useEffect, useState } from "react";
import { useVerifyScan } from "@/store/api/verify";
import { QueryState } from "@/components/ui/query-state";
import type { VerifyResult, Tier } from "@/lib/core/types";

/* ------------------------------------------------------------------ */
/* Tier colour helpers                                                  */
/* ------------------------------------------------------------------ */

const TIER_COLOURS: Record<Tier, string> = {
  Bronze: "bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-400/40",
  Silver: "bg-slate-500/20 text-slate-700 dark:text-slate-300 border-slate-400/40",
  Gold: "bg-yellow-400/20 text-yellow-700 dark:text-yellow-300 border-yellow-400/40",
  Platinum: "bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border-cyan-400/40",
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
/* Counterfeit warning card                                            */
/* ------------------------------------------------------------------ */

function CounterfeitWarningCard() {
  return (
    <div
      role="alert"
      className="rounded-2xl border border-destructive/40 bg-gradient-to-br from-orange-500/20 to-red-500/20 p-6 shadow-md"
    >
      <div className="mb-4 flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-red-500/20 text-2xl"
        >
          🛡️
        </span>
        <h1 className="text-xl font-bold text-destructive">
          Counterfeit Warning
        </h1>
      </div>
      <p className="text-base leading-relaxed text-foreground">
        This product could not be verified. It may be counterfeit.{" "}
        <strong>Do not use it.</strong>
      </p>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
        If you purchased this product, contact the retailer and report the
        issue to the brand owner.
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Valid product card                                                  */
/* ------------------------------------------------------------------ */

function ValidProductCard({ result, token }: { result: VerifyResult; token: string }) {
  const { product, award, registrationPrompt } = result;

  if (!product) return null;

  const formattedMfg = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
  }).format(new Date(product.manufacturedOn));

  const formattedExp = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
  }).format(new Date(product.expiresOn));

  return (
    <div className="flex flex-col gap-4">
      {/* Authenticity badge */}
      <div className="flex items-center justify-center">
        <span className="rounded-full bg-gradient-to-br from-emerald-400/30 to-green-500/30 border border-emerald-400/40 px-4 py-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
          ✓ Authentic Product
        </span>
      </div>

      {/* Product card */}
      <div className="rounded-2xl bg-white/70 p-5 shadow-md backdrop-blur dark:bg-slate-900/70">
        {/* Product image */}
        {product.imageUrl && (
          <div className="mb-4 flex justify-center">
            <img
              src={product.imageUrl}
              alt={product.name}
              className="h-36 w-36 rounded-xl object-cover"
            />
          </div>
        )}

        {/* Name */}
        <h2 className="mb-1 text-2xl font-bold text-foreground">
          {product.name}
        </h2>
        <p className="mb-4 text-sm text-muted-foreground">{product.unitSize}</p>

        {/* Product details */}
        <dl className="space-y-2 text-sm">
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Batch</dt>
            <dd className="font-medium">{product.batch}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Manufactured</dt>
            <dd className="font-medium">{formattedMfg}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Expires</dt>
            <dd className="font-medium">{formattedExp}</dd>
          </div>
        </dl>
      </div>

      {/* Award section */}
      {award && (
        <div className="rounded-2xl bg-white/70 p-5 shadow-md backdrop-blur dark:bg-slate-900/70">
          {award.tierChanged && (
            <div className="mb-4 rounded-xl bg-gradient-to-br from-primary/20 to-accent/20 p-3 text-center">
              <p className="text-base font-semibold">
                🎉 You reached <TierBadge tier={award.tier} />
              </p>
            </div>
          )}

          {award.duplicateWindow ? (
            <p className="text-sm text-muted-foreground">
              You&apos;ve already earned points for this scan today.
            </p>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Points earned</span>
                <span className="text-base font-bold text-primary">
                  +{award.pointsAwarded} pts
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Your balance</span>
                <span className="text-base font-semibold">
                  {award.balance} pts total
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Tier</span>
                <TierBadge tier={award.tier} />
              </div>
              {award.progress.next && award.progress.pointsToNext !== null && (
                <p className="text-sm text-muted-foreground">
                  {award.progress.pointsToNext} pts to{" "}
                  <strong>{award.progress.next}</strong>
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Recycle CTA — Req 7.1 */}
      {product.recyclingEnabled && (
        <Link
          href={`/recycle?token=${encodeURIComponent(token ?? "")}`}
          className="flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-br from-emerald-500/20 to-green-500/20 border border-emerald-400/40 px-4 py-4 text-base font-semibold text-emerald-700 shadow-md transition-colors hover:from-emerald-500/30 hover:to-green-500/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-emerald-300"
        >
          <span aria-hidden="true">♻️</span>
          Recycle &amp; Earn
        </Link>
      )}

      {/* Registration prompt */}
      {registrationPrompt && (
        <div className="rounded-2xl border border-primary/20 bg-primary/5 p-5 text-center shadow-md">
          <p className="mb-3 text-base font-semibold">Earn rewards for every scan</p>
          <p className="mb-4 text-sm leading-relaxed text-muted-foreground">
            Create a free account to earn points and track your tier.
          </p>
          <Link
            href="/consumer-register"
            className="inline-block rounded-full bg-gradient-to-br from-primary to-primary/80 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:from-primary/90 hover:to-primary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Sign up free
          </Link>
          <p className="mt-3 text-sm text-muted-foreground">
            Already have an account?{" "}
            <Link
              href="/consumer-login"
              className="font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Log in
            </Link>
          </p>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Island — ties everything together                                   */
/* ------------------------------------------------------------------ */

export function VerifyResultIsland({ token }: { token: string }) {
  // Best-effort browser geo/country labels fall back to CDN headers; capture
  // coordinates (capped wait) so the analytics geo list has data even without
  // a CDN. Denied/unavailable proceeds straight to verification.
  const [geo, setGeo] = useState<{ lat: number; lng: number } | null>(null);
  const [geoReady, setGeoReady] = useState(false);

  useEffect(() => {
    let settled = false;
    const settle = (coords: { lat: number; lng: number } | null) => {
      if (settled) return;
      settled = true;
      if (coords) setGeo(coords);
      setGeoReady(true);
    };

    if (!("geolocation" in navigator)) {
      settle(null);
      return;
    }
    const fallback = window.setTimeout(() => settle(null), 1800);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        window.clearTimeout(fallback);
        settle({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      () => {
        window.clearTimeout(fallback);
        settle(null);
      },
      { timeout: 1500, maximumAge: 60_000 },
    );
    return () => {
      settled = true;
      window.clearTimeout(fallback);
    };
  }, []);

  const { data, isLoading, isError, error, refetch } = useVerifyScan(
    token,
    geo ?? undefined,
    !geoReady,
  );

  return (
    <QueryState
      isLoading={isLoading || !geoReady}
      isError={isError}
      error={error}
      onRetry={refetch}
      skeletonVariant="card"
      data={data}
    >
      {(result: VerifyResult) =>
        result.valid ? (
          <ValidProductCard result={result} token={token} />
        ) : (
          <CounterfeitWarningCard />
        )
      }
    </QueryState>
  );
}

export default VerifyResultIsland;
