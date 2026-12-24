/**
 * Public product verification page — `/verify/[token]`
 *
 * Outer Server Component: renders a branded shell and mounts the
 * `<VerifyResultIsland>` client island for the RTK Query fetch + result
 * render.  The server component itself performs no data-fetching so the page
 * reaches first paint quickly (Req 4.7 / 3-second budget).
 *
 * Requirements: 4.1, 4.2, 4.3, 4.6, 10.1, 10.6
 */
import { VerifyResultIsland } from "./verify-result-island";

interface PageProps {
  params: Promise<{ token: string }>;
}

export default async function VerifyPage({ params }: PageProps) {
  const { token } = await params;

  return (
    <main className="flex min-h-[100dvh] flex-col bg-background text-foreground">
      {/* Branding header */}
      <header className="border-b border-border/40 bg-white/60 px-4 py-3 backdrop-blur dark:bg-slate-900/60">
        <div className="mx-auto flex max-w-md items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/mizar/fmcg-logo.png"
            alt="Mizar Amazing Foods"
            className="h-9 w-auto rounded-md bg-brand-deep px-1 py-0.5"
          />
          <span className="leading-tight">
            <span className="block text-base font-bold tracking-tight text-primary">
              Mizar Amazing Foods
            </span>
            <span className="block text-sm text-muted-foreground">
              Secured by VeriQPro
            </span>
          </span>
          <span className="ml-auto rounded-full bg-accent px-3 py-1 text-sm font-medium text-accent-foreground">
            Product verification
          </span>
        </div>
      </header>

      {/* Client island — all data-fetching and result rendering happens here */}
      <section className="flex flex-1 flex-col px-4 py-6">
        <div className="mx-auto w-full max-w-md">
          <VerifyResultIsland token={token} />
        </div>
      </section>
    </main>
  );
}
