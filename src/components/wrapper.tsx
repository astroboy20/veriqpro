"use client";

/**
 * App shell wrapper.
 *
 * The mobile-only gate from the static mock UI is intentionally removed: the
 * responsive dashboard must render correctly at 375/768/1280 px (Requirements
 * 11.1–11.4), so all viewports render the app and screens themselves choose
 * responsive Tailwind layouts.
 */
export default function Wrapper({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen w-full flex-col bg-background text-foreground">
      {children}
    </div>
  );
}
