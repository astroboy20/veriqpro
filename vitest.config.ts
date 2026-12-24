import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

/**
 * Vitest configuration for VeriQPro.
 *
 * Path aliases mirror tsconfig.json ("@/*" -> "./src/*").
 * The default test environment is "node" (pure core modules, repositories,
 * route handlers); tests that need a DOM can opt in per-file via a
 * `// @vitest-environment jsdom` docblock comment.
 *
 * Test suites follow the design layout:
 *   src/lib/core/__tests__/    property + unit tests for pure domain modules
 *   src/lib/server/__tests__/  orchestration tests with mocked Supabase
 *   src/store/__tests__/       RTK Query slice/hook tests
 *   tests/integration/         route-handler tests
 *   tests/ui/                  rendering/viewport example tests
 *   tests/smoke/               config/headers/tooling checks
 */
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(process.cwd(), "src"),
    },
  },
  test: {
    // bcrypt cost-12 and fast-check suites exceed the 5s default under
    // parallel load; allow generous per-test headroom.
    testTimeout: 30_000,
    environment: "node",
    include: [
      "src/**/__tests__/**/*.test.{ts,tsx}",
      "tests/**/*.test.{ts,tsx}",
    ],
  },
});
