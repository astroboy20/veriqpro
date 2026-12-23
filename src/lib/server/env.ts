/**
 * Server-only environment guard for VeriQPro.
 *
 * SERVER-ONLY MODULE: import exclusively from route handlers and other modules
 * under `src/lib/server/**` or `src/app/api/**`. Nothing under `src/store/**`
 * or any client component may import this file (enforced later by a lint
 * guard; deliberately NOT importing the `server-only` package here because it
 * is not currently installed and would break the build).
 *
 * Reads the required server secrets from `process.env` and fails fast when
 * any are missing. Tests and dev may inject values through environment
 * variables; secret values are never logged, only variable NAMES.
 */

export const SERVER_ENV_KEYS = [
  "SESSION_SECRET",
  "OTP_SECRET",
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_ANON_KEY",
  "RESEND_API_KEY",
] as const;

export type ServerEnvKey = (typeof SERVER_ENV_KEYS)[number];

/**
 * Keys that MUST be present (fail-fast server secrets; Requirement 8.1).
 * `RESEND_API_KEY` is deliberately absent: OTP delivery degrades to a
 * delivery-pending marker instead of crashing dev/test runs that have not
 * configured a mailer key. Production deployment checklists should still set
 * it (see .env.example); the mailer boundary surfaces a loud warning when it
 * is missing in production.
 */
export const REQUIRED_SERVER_ENV_KEYS: readonly ServerEnvKey[] = [
  "SESSION_SECRET",
  "OTP_SECRET",
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_ANON_KEY",
];

/** Validated server environment surface. */
export interface ServerEnv {
  SESSION_SECRET: string;
  OTP_SECRET: string;
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  SUPABASE_ANON_KEY: string;
  RESEND_API_KEY: string;
}

/** Thrown when one or more required server variables are missing. */
export class MissingEnvError extends Error {
  readonly missing: readonly ServerEnvKey[];

  constructor(missing: readonly ServerEnvKey[]) {
    super(
      `Missing required server environment variable(s): ${missing.join(", ")}. ` +
        "Set them in .env.local (see .env.example); refusing to start with incomplete secrets.",
    );
    this.name = "MissingEnvError";
    this.missing = missing;
  }
}

let cached: ServerEnv | undefined;

/**
 * Validate and return the server environment. Throws a descriptive error
 * listing ALL missing REQUIRED variable names at once (fail-fast on server
 * secrets). The result is cached per process; the cache is skipped when every
 * required variable is absent so that partially-configured environments still
 * fail with the full list. `RESEND_API_KEY` falls back to an empty string so
 * its absence never crashes dev/test runs (Task 6 wires real delivery).
 */
export function getServerEnv(): ServerEnv {
  const values = readValues();
  const missing = REQUIRED_SERVER_ENV_KEYS.filter((key) => !values[key]);
  if (missing.length > 0) {
    if (cached) return cached;
    throw new MissingEnvError(missing);
  }
  cached = {
    SESSION_SECRET: values.SESSION_SECRET!,
    OTP_SECRET: values.OTP_SECRET!,
    SUPABASE_URL: values.SUPABASE_URL!,
    SUPABASE_SERVICE_ROLE_KEY: values.SUPABASE_SERVICE_ROLE_KEY!,
    SUPABASE_ANON_KEY: values.SUPABASE_ANON_KEY!,
    RESEND_API_KEY: values.RESEND_API_KEY ?? "",
  };
  return cached;
}

/** Alias of `getServerEnv` signalling fail-fast intent at call sites. */
export const requireServerEnv = getServerEnv;

/** Test helper: drop the cached env so subsequent reads re-validate. */
export function resetServerEnvCache(): void {
  cached = undefined;
}

function readValues(): Record<ServerEnvKey, string | undefined> {
  return {
    SESSION_SECRET: process.env.SESSION_SECRET,
    OTP_SECRET: process.env.OTP_SECRET,
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
  };
}
