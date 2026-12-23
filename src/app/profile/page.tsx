/**
 * `/profile` — consumer profile page (Task 10.2; Requirements 5.2, 5.5, 5.6).
 *
 * Server component shell: delegates rendering to the ProfileContainer client
 * component which uses RTK Query to fetch the consumer's rewards data.
 */

import { Suspense } from "react";
import ProfileContainer from "./container/profile";

export const metadata = {
  title: "My Profile | VeriQPro",
  description: "Your rewards points, tier, and progress.",
};

interface ProfilePageProps {
  searchParams?: Promise<{ tierChanged?: string }>;
}

export default async function ProfilePage({ searchParams }: ProfilePageProps) {
  const params = await searchParams;
  const tierChanged = params?.tierChanged === "true";

  return (
    <main className="flex min-h-[100dvh] flex-col bg-background text-foreground">
      {/* Branding header */}
      <header className="border-b border-border/40 bg-white/60 px-4 py-3 backdrop-blur dark:bg-slate-900/60">
        <div className="mx-auto flex max-w-sm items-center gap-2">
          <span className="text-xl font-bold tracking-tight text-primary">VeriQPro</span>
          <span className="ml-auto rounded-full bg-accent px-3 py-1 text-sm font-medium text-accent-foreground">
            My Profile
          </span>
        </div>
      </header>

      <section className="flex flex-1 flex-col px-4 py-6">
        <div className="mx-auto w-full max-w-sm space-y-5">
          <Suspense fallback={null}>
            <ProfileContainer tierChanged={tierChanged} />
          </Suspense>
        </div>
      </section>
    </main>
  );
}
