"use client";

/**
 * RecycleContainer — consumer recycling check-in screen.
 *
 * Receives the QR `token` from the page (query param). Uses
 * `navigator.geolocation.getCurrentPosition` to get the user's location then
 * fires the `recyclingCheckIn` mutation. All async states are handled inline
 * with the same visual language as the rest of the app.
 *
 * Requirements: 7.1, 7.2, 7.3, 7.5, 7.6
 */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRecyclingCheckInMutation } from "@/store/api/rewards";
import { Spinner } from "@/components/ui/spinner";
import { ErrorBanner } from "@/components/ui/error-banner";
import type { RecyclingCheckInResponse } from "@/lib/core/types";
import type { Tier } from "@/lib/core/types";

/* ------------------------------------------------------------------ */
/* Tier helpers (shared with leaderboard / verify-result-island)      */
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
/* Geo state machine                                                   */
/* ------------------------------------------------------------------ */

type GeoState =
  | { status: "idle" }
  | { status: "requesting" }
  | { status: "denied"; message: string }
  | { status: "unavailable"; message: string }
  | { status: "ready"; lat: number; lng: number };

/* ------------------------------------------------------------------ */
/* Result card                                                         */
/* ------------------------------------------------------------------ */

function ResultCard({ result }: { result: RecyclingCheckInResponse }) {
  return (
    <div className="rounded-2xl bg-white/70 p-5 shadow-md backdrop-blur dark:bg-slate-900/70">
      {/* Success icon */}
      <div className="mb-4 flex justify-center">
        <span
          aria-hidden="true"
          className="flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-emerald-400/30 to-green-500/30 text-3xl"
        >
          ♻️
        </span>
      </div>

      <h2 className="mb-4 text-center text-xl font-bold text-foreground">
        Check-in Complete!
      </h2>

      {/* Recycling bonus callout */}
      {result.recyclingBonus && (
        <div className="mb-4 rounded-xl bg-gradient-to-br from-emerald-500/20 to-green-500/20 border border-emerald-400/40 p-3 text-center">
          <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">
            🎉 Recycling bonus earned — you were within 500 m of a recycling centre!
          </p>
        </div>
      )}

      {!result.recyclingBonus && result.nearestCentreKm !== null && (
        <div className="mb-4 rounded-xl bg-amber-500/10 border border-amber-400/30 p-3 text-center">
          <p className="text-sm text-amber-700 dark:text-amber-300">
            Nearest recycling centre: {result.nearestCentreKm.toFixed(2)} km away.
            Visit a centre to earn the recycling bonus.
          </p>
        </div>
      )}

      {/* Tier change */}
      {result.tierChanged && (
        <div className="mb-4 rounded-xl bg-gradient-to-br from-primary/20 to-accent/20 p-3 text-center">
          <p className="text-base font-semibold">
            🎉 You reached <TierBadge tier={result.tier} />
          </p>
        </div>
      )}

      {/* Points breakdown */}
      <dl className="space-y-3">
        <div className="flex items-center justify-between">
          <dt className="text-sm text-muted-foreground">Points earned</dt>
          <dd className="text-base font-bold text-primary">
            +{result.pointsAwarded} pts
          </dd>
        </div>
        <div className="flex items-center justify-between">
          <dt className="text-sm text-muted-foreground">Your balance</dt>
          <dd className="text-base font-semibold">{result.balance} pts total</dd>
        </div>
        <div className="flex items-center justify-between">
          <dt className="text-sm text-muted-foreground">Tier</dt>
          <dd>
            <TierBadge tier={result.tier} />
          </dd>
        </div>
        {result.progress.next && result.progress.pointsToNext !== null && (
          <div className="flex items-center justify-between">
            <dt className="text-sm text-muted-foreground">Next tier</dt>
            <dd className="text-sm font-medium">
              {result.progress.pointsToNext} pts to <strong>{result.progress.next}</strong>
            </dd>
          </div>
        )}
      </dl>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Container                                                           */
/* ------------------------------------------------------------------ */

export function RecycleContainer({ token }: { token: string | null }) {
  const [geoState, setGeoState] = useState<GeoState>({ status: "idle" });
  const [checkIn, { isLoading: isMutating, error: mutationError, data: result, reset }] =
    useRecyclingCheckInMutation();
  const hasFired = useRef(false);

  // Request geolocation on mount.
  useEffect(() => {
    if (!token) return;
    if (!("geolocation" in navigator)) {
      setGeoState({
        status: "unavailable",
        message:
          "Geolocation is not available on this device. Please use a device with GPS to check in at a recycling centre.",
      });
      return;
    }
    setGeoState({ status: "requesting" });
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setGeoState({
          status: "ready",
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        });
      },
      (err) => {
        if (err.code === 1 /* PERMISSION_DENIED */) {
          setGeoState({
            status: "denied",
            message:
              "Location access was denied. Please allow location access in your browser settings and try again.",
          });
        } else {
          setGeoState({
            status: "unavailable",
            message: "Could not determine your location. Please try again.",
          });
        }
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }, [token]);

  // Fire the check-in mutation once location is ready.
  useEffect(() => {
    if (geoState.status === "ready" && token && !hasFired.current) {
      hasFired.current = true;
      checkIn({ token, lat: geoState.lat, lng: geoState.lng });
    }
  }, [geoState, token, checkIn]);

  // Missing token guard.
  if (!token) {
    return (
      <div
        role="alert"
        className="rounded-2xl border border-destructive/30 bg-destructive/10 p-5 text-center"
      >
        <p className="text-sm leading-relaxed">
          No QR token provided. Please scan a product QR code first.
        </p>
      </div>
    );
  }

  // Geolocation loading.
  if (geoState.status === "idle" || geoState.status === "requesting") {
    return (
      <div className="flex flex-col items-center justify-center gap-4 py-12">
        <Spinner size="lg" label="Getting your location" />
        <p className="text-sm text-muted-foreground">Getting your location…</p>
      </div>
    );
  }

  // Geolocation denied / unavailable.
  if (geoState.status === "denied" || geoState.status === "unavailable") {
    return (
      <div
        role="alert"
        className="flex flex-col gap-4 rounded-2xl border border-amber-400/40 bg-amber-500/10 p-5"
      >
        <div className="flex items-start gap-3">
          <span aria-hidden="true" className="mt-0.5 text-xl">
            📍
          </span>
          <div>
            <p className="text-sm font-semibold text-amber-700 dark:text-amber-300">
              Location required
            </p>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              {geoState.message}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            hasFired.current = false;
            reset();
            setGeoState({ status: "idle" });
            // Re-trigger the geolocation effect by toggling back to idle then immediately requesting.
            setTimeout(() => {
              if (!("geolocation" in navigator)) return;
              setGeoState({ status: "requesting" });
              navigator.geolocation.getCurrentPosition(
                (position) => {
                  setGeoState({
                    status: "ready",
                    lat: position.coords.latitude,
                    lng: position.coords.longitude,
                  });
                },
                (err) => {
                  if (err.code === 1) {
                    setGeoState({
                      status: "denied",
                      message:
                        "Location access was denied. Please allow location access in your browser settings and try again.",
                    });
                  } else {
                    setGeoState({
                      status: "unavailable",
                      message: "Could not determine your location. Please try again.",
                    });
                  }
                },
                { enableHighAccuracy: true, timeout: 10_000 },
              );
            }, 0);
          }}
          className="rounded-xl bg-amber-500/20 px-4 py-2 text-sm font-semibold text-amber-700 transition-colors hover:bg-amber-500/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-amber-300"
        >
          Try again
        </button>
      </div>
    );
  }

  // Check-in pending.
  if (isMutating) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 py-12">
        <Spinner size="lg" label="Checking in" />
        <p className="text-sm text-muted-foreground">Verifying location and awarding points…</p>
      </div>
    );
  }

  // Mutation error.
  if (mutationError) {
    return (
      <div className="flex flex-col gap-4">
        <ErrorBanner
          error={mutationError}
          onRetry={() => {
            hasFired.current = false;
            reset();
            if (geoState.status === "ready") {
              hasFired.current = true;
              checkIn({ token, lat: geoState.lat, lng: geoState.lng });
            }
          }}
        />
        <Link
          href="/"
          className="rounded-xl bg-secondary px-4 py-2 text-center text-sm font-semibold text-secondary-foreground transition-colors hover:bg-secondary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Back to home
        </Link>
      </div>
    );
  }

  // Success.
  if (result) {
    return (
      <div className="flex flex-col gap-4">
        <ResultCard result={result} />
        <Link
          href="/leaderboard"
          className="rounded-xl bg-secondary px-4 py-2 text-center text-sm font-semibold text-secondary-foreground transition-colors hover:bg-secondary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          View leaderboard
        </Link>
      </div>
    );
  }

  // Fallback: location ready but mutation not yet triggered (edge case).
  return (
    <div className="flex flex-col items-center justify-center gap-4 py-12">
      <Spinner size="lg" label="Checking in" />
      <p className="text-sm text-muted-foreground">Verifying location…</p>
    </div>
  );
}

export default RecycleContainer;
