import { cn } from "@/lib/utils";

/**
 * Shared async-state spinner (Requirement 10.6 pending states).
 *
 * Tailwind `animate-spin` on the ring segment; sizes come from Tailwind size
 * tokens so callers stay within the design language.
 */
const SIZES = {
  sm: "h-4 w-4 border-2",
  md: "h-6 w-6 border-2",
  lg: "h-10 w-10 border-[3px]",
} as const;

export type SpinnerSize = keyof typeof SIZES;

export function Spinner({
  size = "md",
  className,
  label = "Loading",
}: {
  size?: SpinnerSize;
  className?: string;
  /** Accessible label announced to screen readers. */
  label?: string;
}) {
  return (
    <span
      role="status"
      aria-label={label}
      className={cn(
        "inline-block animate-spin rounded-full border-current border-t-transparent motion-reduce:animate-[spin_1.5s_linear_infinite]",
        SIZES[size],
        className,
      )}
    />
  );
}

export default Spinner;
