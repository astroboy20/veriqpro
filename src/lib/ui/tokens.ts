/**
 * Chart design tokens shared with the Tailwind palette
 * (`tailwind.config.ts` `chart-1..5` custom properties), so Recharts visuals
 * match the card system at 375/768/1280 px (Requirements 11.1/11.2).
 *
 * Values mirror the CSS custom properties in `globals.css`: light values for
 * the default (consumer-facing light) theme and dark values for the
 * dark-accent dashboard (deep slate/indigo base with cyan/emerald highlights).
 */
export const chartTokens = {
  series: [
    "hsl(var(--chart-1))",
    "hsl(var(--chart-2))",
    "hsl(var(--chart-3))",
    "hsl(var(--chart-4))",
    "hsl(var(--chart-5))",
  ],
  /** Primary bar fill (cyan accent on the dark dashboard). */
  bar: "hsl(var(--chart-1))",
  /** Secondary/emerald accent for comparison series. */
  barSecondary: "hsl(var(--chart-2))",
  barRadius: 8,
  /** Axis/tick typography sized for legibility at 375 px. */
  axis: {
    fontSize: 12,
    fill: "hsl(var(--muted-foreground))",
  },
  gridStroke: "hsl(var(--border))",
  gridStrokeDasharray: "3 3",
  tooltipFill: "hsl(var(--popover))",
  tooltipBorderRadius: 8,
  tooltipLabelFill: "hsl(var(--popover-foreground))",
  /** Card-consistent radii/gradient endpoints for chart-adjacent surfaces. */
  surfaceRadius: "1rem",
  gradientFrom: "var(--gradient-brand-from)",
  gradientTo: "var(--gradient-brand-to)",
} as const;

export type ChartTokens = typeof chartTokens;

/** Consumer-facing copy stays at or above 14px (Requirement 10.6). */
export const CONSUMER_MIN_TEXT_SIZE_PX = 14;
