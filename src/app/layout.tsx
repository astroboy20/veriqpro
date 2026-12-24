import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import Wrapper from "@/components/wrapper";
import { StoreProvider } from "@/store/provider";
import { cn } from "@/lib/utils";

/**
 * Inter: a neutral, highly legible UI sans with tabular figures — it carries
 * dense dashboard analytics, form-heavy onboarding, and the mobile-first
 * consumer screens, and it satisfies the >= 14px readability requirement
 * (Requirement 10.6) without the display-serif quirks of the previous font.
 * The exposed CSS variable feeds the `font-sans` token in tailwind.config.ts.
 */
const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

export const metadata: Metadata = {
  title: "VeriQPro · Product Authentication",
  description:
    "VeriQPro protects brands against counterfeits with secure QR codes, instant consumer verification, rewards, and scan analytics.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={cn(inter.variable, "font-sans")}>
        <StoreProvider>
          <Wrapper>{children}</Wrapper>
        </StoreProvider>
      </body>
    </html>
  );
}
