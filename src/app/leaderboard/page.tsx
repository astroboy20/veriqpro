/**
 * `/leaderboard` — consumer leaderboard page (Task 10.2; Requirements 5.4, 5.7).
 *
 * Server component shell: delegates rendering to the LeaderboardContainer
 * client component which polls RTK Query every ≤60 s.
 */

import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import LeaderboardContainer from "./container/leaderboard";

export const metadata = {
  title: "Leaderboard | VeriQPro",
  description: "Top consumers ranked by reward points.",
};

export default function LeaderboardPage() {
  return (
    <main className="flex min-h-[100dvh] flex-col bg-background text-foreground">
      {/* Branding header */}
      <header className="border-b border-border/40 bg-white/60 px-4 py-3 backdrop-blur dark:bg-slate-900/60">
        <div className="mx-auto flex max-w-sm items-center gap-2">
          <span className="text-xl font-bold tracking-tight text-primary">VeriQPro</span>
          <span className="ml-auto rounded-full bg-accent px-3 py-1 text-sm font-medium text-accent-foreground">
            Leaderboard
          </span>
        </div>
      </header>

      <section className="flex flex-1 flex-col px-4 py-6">
        <div className="mx-auto w-full max-w-sm space-y-5">
          <div>
            <h1 className="text-xl font-bold text-foreground">Top Consumers</h1>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              The top 20 consumers ranked by total points. Updated every 60 seconds.
            </p>
          </div>

          <Suspense fallback={<Skeleton variant="list" />}>
            <LeaderboardContainer />
          </Suspense>
        </div>
      </section>
    </main>
  );
}
