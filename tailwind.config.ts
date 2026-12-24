import type { Config } from "tailwindcss";

/**
 * VeriQPro Tailwind theme (Requirements 10.6 / 11.1).
 *
 * The palette anchors on the Mizar Amazing Foods brand greens (deep
 * `#071a0f`, primary `#0b7337`, bright `#1daf5b`) defined once here and
 * mirrored by the CSS custom properties
 * in `src/app/globals.css`. Screens compose Tailwind utilities only:
 * `rounded-2xl` cards, `bg-gradient-to-br` accents, transition/hover states,
 * and glassmorphism dashboard cards (`bg-white/70 dark:bg-slate-900/70
 * backdrop-blur`).
 */
const config: Config = {
  darkMode: ["class"],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/lib/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      backgroundImage: {
        "gradient-radial": "radial-gradient(var(--tw-gradient-stops))",
        "gradient-conic":
          "conic-gradient(from 180deg at 50% 50%, var(--tw-gradient-stops))",
        // Dark-accent hero/CTA gradients used across screens.
        "gradient-brand":
          "linear-gradient(to bottom right, var(--gradient-brand-from), var(--gradient-brand-to))",
        "gradient-brand-soft":
          "linear-gradient(to bottom right, var(--gradient-brand-soft-from), var(--gradient-brand-soft-to))",
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      boxShadow: {
        card: "0 1px 2px 0 rgb(15 23 42 / 0.06), 0 8px 24px -8px rgb(15 23 42 / 0.18)",
        "card-lg":
          "0 2px 4px 0 rgb(15 23 42 / 0.08), 0 16px 40px -12px rgb(15 23 42 / 0.28)",
      },
      fontFamily: {
        sans: ["var(--font-manrope)", "system-ui", "sans-serif"],
      },
      colors: {
        /* Mizar Amazing Foods brand greens (demo tenant branding). */
        brand: {
          DEFAULT: "#0b7337",
          foreground: "#FFFFFF",
          deep: "#071a0f",
          bright: "#1daf5b",
          soft: "#d1e5da",
        },
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        chart: {
          "1": "hsl(var(--chart-1))",
          "2": "hsl(var(--chart-2))",
          "3": "hsl(var(--chart-3))",
          "4": "hsl(var(--chart-4))",
          "5": "hsl(var(--chart-5))",
        },
      },
      transitionTimingFunction: {
        // Smooth dashboard hover/focus transitions.
        smooth: "cubic-bezier(0.4, 0, 0.2, 1)",
      },
      keyframes: {
        // Keyframes backing Tailwind animation utilities (globals.css holds
        // no bespoke component CSS).
        "fade-in": {
          from: { opacity: "0" },
          to: { opacity: "1" },
        },
        "slide-up": {
          from: { opacity: "0", transform: "translateY(8px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        float: {
          "0%, 100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-10px)" },
        },
      },
      animation: {
        "fade-in": "fade-in 200ms cubic-bezier(0.4, 0, 0.2, 1) both",
        "slide-up": "slide-up 240ms cubic-bezier(0.4, 0, 0.2, 1) both",
        float: "float 6s ease-in-out infinite",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};
export default config;
