/**
 * `/consumer-login` — returning-consumer sign-in page (Tasks 10.1, 10.2).
 *
 * Server component shell delegating to the ConsumerLoginContainer client
 * component. Email + password against the hash stored at registration.
 *
 * Requirements: 4.6, 5.1
 */

import ConsumerLoginContainer from "./container/consumer-login";

export const metadata = {
  title: "Sign In | VeriQPro",
  description: "Sign in to earn points and track your tier.",
};

export default function ConsumerLoginPage() {
  return (
    <main className="flex min-h-[100dvh] flex-col bg-background text-foreground">
      <header className="border-b border-border/40 bg-white/60 px-4 py-3 backdrop-blur dark:bg-slate-900/60">
        <div className="mx-auto flex max-w-sm items-center gap-2">
          <span className="text-xl font-bold tracking-tight text-primary">
            VeriQPro
          </span>
          <span className="ml-auto rounded-full bg-accent px-3 py-1 text-sm font-medium text-accent-foreground">
            Sign In
          </span>
        </div>
      </header>

      <section className="flex flex-1 flex-col px-4 py-6">
        <div className="mx-auto w-full max-w-sm space-y-5">
          <div>
            <h1 className="text-xl font-bold text-foreground">Welcome back</h1>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              Sign in to keep earning points for every scan.
            </p>
          </div>

          <ConsumerLoginContainer />
        </div>
      </section>
    </main>
  );
}
