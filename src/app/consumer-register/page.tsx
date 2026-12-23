/**
 * `/consumer-register` — consumer registration page (Tasks 10.1, 10.2).
 *
 * Server component shell: delegates rendering to the ConsumerRegisterContainer
 * client component. Consumers register with just an email (and optional display
 * name) to start earning rewards — no password needed.
 *
 * Requirements: 4.6, 5.1
 */

import ConsumerRegisterContainer from "./container/consumer-register";

export const metadata = {
  title: "Sign Up & Earn Rewards | VeriQPro",
  description: "Create a free account to earn points and track your tier.",
};

export default function ConsumerRegisterPage() {
  return (
    <main className="flex min-h-[100dvh] flex-col bg-background text-foreground">
      {/* Branding header */}
      <header className="border-b border-border/40 bg-white/60 px-4 py-3 backdrop-blur dark:bg-slate-900/60">
        <div className="mx-auto flex max-w-sm items-center gap-2">
          <span className="text-xl font-bold tracking-tight text-primary">VeriQPro</span>
          <span className="ml-auto rounded-full bg-accent px-3 py-1 text-sm font-medium text-accent-foreground">
            Sign Up
          </span>
        </div>
      </header>

      <section className="flex flex-1 flex-col px-4 py-6">
        <div className="mx-auto w-full max-w-sm space-y-5">
          <div>
            <h1 className="text-xl font-bold text-foreground">Earn rewards for every scan</h1>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              Sign up free to earn points, climb tiers, and appear on the leaderboard.
            </p>
          </div>

          <ConsumerRegisterContainer />
        </div>
      </section>
    </main>
  );
}
