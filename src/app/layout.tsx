import type { Metadata } from "next";
import { Manrope } from "next/font/google";
import "./globals.css";
import Wrapper from "@/components/wrapper";
import { StoreProvider } from "@/store/provider";
import { cn } from "@/lib/utils";

/**
 * Manrope: a geometric sans with warm, rounded terminals — friendly enough
 * for consumer food-brand screens and crisp enough for dense dashboard
 * analytics. Variable weights (400–800) cover body copy through display
 * headlines from a single font file, and it satisfies the >= 14px
 * readability requirement (Requirement 10.6). The exposed CSS variable
 * feeds the `font-sans` token in tailwind.config.ts.
 */
const manrope = Manrope({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-manrope",
  weight: ["400", "500", "600", "700", "800"],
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
      <body className={cn(manrope.variable, "font-sans")}>
        <StoreProvider>
          <Wrapper>{children}</Wrapper>
        </StoreProvider>
      </body>
    </html>
  );
}
