import { cn } from "@/lib/utils";

/**
 * Pulsing placeholder blocks (`animate-pulse`, rounded) used while RTK Query
 * is pending. Variants mirror the layout they stand in for:
 * - `card` — a dashboard summary card (icon strip + big metric + caption)
 * - `list` — stacked rows for lists/leaderboards/alert panels
 * - `chart` — a tall chart placeholder with axis rails
 *
 * Reduced-motion users get a static block (no pulse) via
 * `motion-reduce:animate-none`.
 */
export type SkeletonVariant = "card" | "list" | "chart";

export function Skeleton({
  variant = "list",
  className,
}: {
  variant?: SkeletonVariant;
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "animate-pulse space-y-3 rounded-2xl bg-muted/70 motion-reduce:animate-none",
        className,
      )}
    >
      {variant === "card" && (
        <div className="flex flex-col gap-3 p-4">
          <div className="h-3 w-1/3 rounded-full bg-muted" />
          <div className="h-8 w-1/2 rounded-lg bg-muted" />
          <div className="h-3 w-2/3 rounded-full bg-muted" />
        </div>
      )}
      {variant === "list" && (
        <div className="flex flex-col gap-3 p-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="flex items-center gap-4">
              <div className="h-10 w-10 shrink-0 rounded-xl bg-muted" />
              <div className="flex-1 space-y-2">
                <div className="h-3 w-3/4 rounded-full bg-muted" />
                <div className="h-3 w-1/2 rounded-full bg-muted" />
              </div>
            </div>
          ))}
        </div>
      )}
      {variant === "chart" && (
        <div className="flex h-full min-h-[240px] flex-col justify-end gap-2 p-4">
          <div className="mb-4 h-3 w-1/3 self-start rounded-full bg-muted" />
          <div className="flex flex-1 items-end justify-between gap-3">
            {/* Static Tailwind fraction heights keep the placeholder
                inline-style-free (chart-container-sizing exception aside). */}
            {(
              [
                "h-2/5",
                "h-3/5",
                "h-1/2",
                "h-4/5",
                "h-1/3",
                "h-3/4",
              ] as const
            ).map((height) => (
              <div key={height} className={`w-full rounded-t-lg bg-muted ${height}`} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default Skeleton;
