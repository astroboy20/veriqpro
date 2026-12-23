/**
 * `/recycle` — consumer recycling check-in page (Task 11.1; Req 7.1–7.6).
 *
 * Receives a `token` query param (the full QR token from the verify result
 * page), acquires the consumer's geolocation, and fires the recycling
 * check-in mutation. The heavy-lifting client island lives in the container.
 */

import { Suspense } from "react";
import type { Metadata } from "next";
import { Skeleton } from "@/components/ui/skeleton";
import RecycleContainerWrapper from "./container/recycle-wrapper";

export const metadata: Metadata = {
  title: "Recycle & Earn | VeriQPro",
  description: "Check in at a recycling centre to earn bonus reward points.",
};

export default function RecyclePage() {
  return (
    <main className="flex min-h-[100dvh] flex-col bg-background text-foreground">
      {/* Branding header */}
      <header className="border-b border-border/40 bg-white/60 px-4 py-3 backdrop-blur dark:bg-slate-900/60">
        <div className="mx-auto flex max-w-sm items-center gap-2">
          <span className="text-xl font-bold tracking-tight text-primary">VeriQPro</span>
          <span className="ml-auto rounded-full bg-emerald-500/20 border border-emerald-400/40 px-3 py-1 text-sm font-medium text-emerald-700 dark:text-emerald-300">
            ♻️ Recycle &amp; Earn
          </span>
        </div>
      </header>

      <section className="flex flex-1 flex-col px-4 py-6">
        <div className="mx-auto w-full max-w-sm space-y-5">
          <div>
            <h1 className="text-xl font-bold text-foreground">Recycle &amp; Earn</h1>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              Visit a registered recycling centre to earn a bonus 20 points on top of your
              standard reward.
            </p>
          </div>

          <Suspense fallback={<Skeleton variant="card" />}>
            <RecycleContainerWrapper />
          </Suspense>
        </div>
      </section>
    </main>
  );
}
