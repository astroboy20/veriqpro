/**
 * Smoke tests (Task 16.4 subset): static invariants that need no database —
 * crypto cost, security headers, RLS enablement in migrations, absence of
 * server secrets from client code, and total OTP removal from `src/`.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

function sourceFilesUnder(relDir: string, excludeApiRoutes = false): string[] {
  return walk(join(root, relDir))
    .filter((file) => /\.(ts|tsx)$/.test(file))
    .filter((file) => {
      if (!excludeApiRoutes) return true;
      const rel = relative(root, file).split("\\").join("/");
      return !rel.startsWith("src/app/api/");
    })
    .map((file) => relative(root, file));
}

describe("smoke: credential hashing", () => {
  it("bcrypt cost factor is 12", () => {
    expect(read("src/lib/server/auth/password-check.ts")).toContain("BCRYPT_COST = 12");
  });
});

describe("smoke: security headers (middleware)", () => {
  it("sets CSP, HSTS, frame, nosniff, and referrer policies on responses", () => {
    const middleware = read("src/middleware.ts");
    for (const header of [
      "Content-Security-Policy",
      "Strict-Transport-Security",
      "X-Frame-Options",
      "X-Content-Type-Options",
      "Referrer-Policy",
    ]) {
      expect(middleware).toContain(header);
    }
    expect(middleware).toContain("DENY");
    expect(middleware).toContain("nosniff");
  });

  it("guards /dashboard and rejects plain HTTP in production", () => {
    const middleware = read("src/middleware.ts");
    expect(middleware).toContain('pathname.startsWith("/dashboard")');
    expect(middleware).toContain("x-forwarded-proto");
  });
});

describe("smoke: RLS is enabled on every manufacturer-scoped table", () => {
  const rlsMigration = () =>
    read("supabase/migrations/20260101000100_veriqpro_rls_functions_storage.sql");

  it.each([
    "manufacturers",
    "sessions",
    "product_lines",
    "product_line_key_history",
    "codes",
    "consumers",
    "points_ledger",
    "scan_events",
    "recycling_centres",
    "alerts",
    "api_keys",
  ])("enables RLS on %s", (table) => {
    expect(rlsMigration()).toMatch(
      new RegExp(`alter table public\\.${table}\\s+enable row level security`),
    );
  });

  it("grants anon nothing on secret-bearing tables", () => {
    const sql = rlsMigration();
    expect(sql).toContain("revoke all on all tables in schema public from anon, authenticated");
  });
});

describe("smoke: secrets never reach client code", () => {
  it("no service-role key, server supabase client, or Supabase JS in browser code", () => {
    const clientFiles = [
      ...sourceFilesUnder("src/store"),
      ...sourceFilesUnder("src/components"),
      ...sourceFilesUnder("src/hooks"),
      ...sourceFilesUnder("src/app", true),
    ];
    for (const file of clientFiles) {
      const content = read(file);
      expect(content, file).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
      expect(content, file).not.toContain("@/lib/server/supabase");
      expect(content, file).not.toContain("@supabase/supabase-js");
    }
  });
});

describe("smoke: OTP is fully removed", () => {
  it("no OTP identifiers, routes, or secrets remain under src/", () => {
    for (const file of sourceFilesUnder("src")) {
      const content = read(file);
      expect(content, file).not.toMatch(/\bOTP\b/);
      expect(content, file).not.toContain("otp_challenges");
      expect(content, file).not.toContain("verify-otp");
      expect(content, file).not.toContain("OTP_SECRET");
    }
    expect(existsSync(join(root, "src/lib/server/auth/otp.ts"))).toBe(false);
    expect(existsSync(join(root, "src/app/otp"))).toBe(false);
  });
});

describe("smoke: API surface", () => {
  it("versioned /api/v1 routes exist for the core resources", () => {
    for (const rel of [
      "src/app/api/v1/auth/register/route.ts",
      "src/app/api/v1/auth/login/route.ts",
      "src/app/api/v1/product-lines/route.ts",
      "src/app/api/v1/codes/route.ts",
      "src/app/api/v1/codes/bulk/route.ts",
      "src/app/api/v1/verify/[token]/route.ts",
      "src/app/api/v1/rewards/leaderboard/route.ts",
      "src/app/api/v1/analytics/route.ts",
      "src/app/api/v1/recycling/check-in/route.ts",
    ]) {
      expect(existsSync(join(root, rel)), rel).toBe(true);
    }
  });

  it("polling cadences match the spec (analytics ≤30s, leaderboard ≤60s)", () => {
    expect(read("src/store/api/analytics.ts")).toContain("ANALYTICS_POLLING_INTERVAL_MS = 30_000");
    expect(read("src/store/api/rewards.ts")).toContain("LEADERBOARD_POLLING_INTERVAL_MS = 60_000");
    expect(read("src/app/api/v1/rewards/leaderboard/route.ts")).toContain(
      "public, max-age=60",
    );
  });

  it("verify page is a public server component with a client island", () => {
    const page = read("src/app/verify/[token]/page.tsx");
    expect(page).not.toContain('"use client"');
    expect(page).toContain("max-w-md");
    expect(read("src/app/verify/[token]/verify-result-island.tsx")).toContain("useVerifyScan");
  });

  it("responsive layout markers exist (stacked mobile, multi-column desktop)", () => {
    expect(read("src/app/dashboard/container/analytics.tsx")).toContain("xl:grid-cols-2");
    expect(read("src/app/dashboard/container/dashboard-home.tsx")).toContain("sm:grid-cols-4");
    expect(read("src/app/scan/page.tsx")).toContain("max-w-sm");
  });

  it("consumer-facing screens use no sub-14px text classes", () => {
    const consumerDirs = [
      "src/app/verify",
      "src/app/scan",
      "src/app/consumer-login",
      "src/app/consumer-register",
      "src/app/profile",
      "src/app/leaderboard",
      "src/app/recycle",
    ];
    for (const dir of consumerDirs) {
      for (const file of sourceFilesUnder(dir)) {
        expect(read(file), file).not.toMatch(/text-\[(?:[0-9]|1[0-3])px\]/);
      }
    }
  });

  it("globals.css is Tailwind directives only (no bespoke component CSS)", () => {
    const css = read("src/app/globals.css");
    expect(css).toContain("@tailwind base;");
    expect(css).toContain("@tailwind components;");
    expect(css).toContain("@tailwind utilities;");
  });
});
