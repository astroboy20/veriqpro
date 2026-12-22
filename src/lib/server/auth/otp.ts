/**
 * Email OTP challenges (Task 5.2; Requirements 1.2, 1.3, 1.4, 8.3).
 *
 * Codes are 6 digits generated server-side, stored ONLY as an HMAC-SHA256
 * digest under OTP_SECRET (never plaintext). Verification is timing-safe,
 * expires after 10 minutes, permits at most 5 failed attempts before
 * OTP_LOCKED_OUT, and enforces a 60-second resend cooldown. Successful
 * verification deletes the challenge.
 */

import { createHmac, randomInt } from "node:crypto";

import {
  ApiError,
  otpInvalid,
  otpLockedOut,
  otpResendCooldown,
} from "@/lib/core/errors";
import { getServerEnv } from "@/lib/server/env";
import type { PersistedOtpChallenge } from "@/lib/server/repositories/manufacturers";
import type { AuthRepositories } from "@/lib/server/auth/common";
import { timingSafeHexEqual } from "@/lib/server/auth/common";

/** OTP validity window (Requirement 1.2 delivery budget: resend within 60 s). */
export const OTP_TTL_MS = 10 * 60 * 1000;
/** Minimum spacing between consecutive OTP emails. */
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
/** Failed verification attempts tolerated before lockout. */
export const OTP_MAX_ATTEMPTS = 5;

/** Generate a uniformly random 6-digit OTP code. */
export function generateOtpCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

/** HMAC-SHA256 hex digest of the OTP code under OTP_SECRET. */
export function hashOtpCode(code: string, secret: string): string {
  return createHmac("sha256", secret).update(code, "utf8").digest("hex");
}

/** Persisted challenge state used by resend cooldown signalling. */
export interface OtpChallengeState {
  challenge: PersistedOtpChallenge;
}

/**
 * Issue (or re-issue) an OTP challenge for the manufacturer and dispatch the
 * email through the mailer boundary. Returns the persisted challenge.
 * Plaintext code is passed only to the mailer stub, never logged.
 */
export async function issueOtpChallenge(
  manufacturerId: string,
  holderEmail: string,
  repos: Pick<AuthRepositories, "manufacturers">,
  options: { code?: string; now?: Date } = {},
): Promise<PersistedOtpChallenge> {
  const now = options.now ?? new Date();
  const code = options.code ?? generateOtpCode();
  const secret = getServerEnv().OTP_SECRET;
  const challenge = await repos.manufacturers.upsertOtpChallenge({
    manufacturerId,
    codeHash: hashOtpCode(code, secret),
    expiresAt: new Date(now.getTime() + OTP_TTL_MS).toISOString(),
    resendCooldownUntil: new Date(now.getTime() + OTP_RESEND_COOLDOWN_MS).toISOString(),
  });
  await sendOtpEmail({ to: holderEmail, code });
  return challenge;
}

/**
 * Verify a submitted OTP for the manufacturer. Throws:
 * - OTP_LOCKED_OUT (429) once attempts >= 5,
 * - OTP_INVALID (400) for missing/expired/incorrect codes (attempts increment).
 * Success deletes the challenge and returns normally.
 */
export async function verifyOtp(
  manufacturerId: string,
  submittedCode: string,
  repos: Pick<AuthRepositories, "manufacturers">,
  now: Date = new Date(),
): Promise<void> {
  const challenge = await repos.manufacturers.findOtpChallenge(manufacturerId);
  if (!challenge) throw otpInvalid();
  if (challenge.attempts >= OTP_MAX_ATTEMPTS) {
    throw otpLockedOut();
  }
  if (new Date(challenge.expiresAt).getTime() <= now.getTime()) {
    await repos.manufacturers.updateOtpChallenge(challenge.id, {
      attempts: challenge.attempts + 1,
    });
    throw otpInvalid();
  }
  const secret = getServerEnv().OTP_SECRET;
  const matches = timingSafeHexEqual(
    hashOtpCode(submittedCode, secret),
    challenge.codeHash,
  );
  if (!matches) {
    const attempts = challenge.attempts + 1;
    await repos.manufacturers.updateOtpChallenge(challenge.id, { attempts });
    if (attempts >= OTP_MAX_ATTEMPTS) throw otpLockedOut();
    throw otpInvalid();
  }
  await repos.manufacturers.deleteOtpChallenge(manufacturerId);
}

/**
 * Resend path: within the active cooldown window throws OTP_RESEND_COOLDOWN
 * (429) carrying retryAfterSeconds; otherwise issues a fresh challenge with
 * reset attempts.
 */
export async function resendOtp(
  manufacturerId: string,
  holderEmail: string,
  repos: Pick<AuthRepositories, "manufacturers">,
  now: Date = new Date(),
): Promise<void> {
  const existing = await repos.manufacturers.findOtpChallenge(manufacturerId);
  if (existing) {
    const cooldownEnd = existing.resendCooldownUntil
      ? new Date(existing.resendCooldownUntil).getTime()
      : 0;
    if (cooldownEnd > now.getTime()) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((cooldownEnd - now.getTime()) / 1000),
      );
      const err = otpResendCooldown();
      (err as ApiError & { retryAfterSeconds?: number }).retryAfterSeconds =
        retryAfterSeconds;
      throw err;
    }
  }
  await issueOtpChallenge(manufacturerId, holderEmail, repos, { now });
}

/* ------------------------------------------------------------------ */
/* Mailer boundary                                                     */
/* ------------------------------------------------------------------ */

export interface OtpEmailMessage {
  to: string;
  code: string;
}

export interface OtpMailer {
  send(message: OtpEmailMessage): Promise<void>;
}

/**
 * Stub mailer backing `RESEND_API_KEY` detection. When the key is absent the
 * OTP code is logged ONLY outside production (dev convenience); production
 * paths without the key log a delivery-pending marker and never the code.
 * Task 6 replaces this stub with real Resend delivery.
 */
export const consoleOtpMailer: OtpMailer = {
  async send(message) {
    const hasResendKey = Boolean(process.env.RESEND_API_KEY);
    if (hasResendKey) {
      // Real delivery arrives in Task 6; the stub intentionally stays local
      // and silent so the OTP plaintext never reaches production logs.
      console.info("[otp-mailer] delivery pending for %s", message.to);
      return;
    }
    if (process.env.NODE_ENV === "production") {
      console.warn("[otp-mailer] no RESEND_API_KEY configured; OTP not delivered");
      return;
    }
    console.info("[otp-mailer] OTP for %s: %s", message.to, message.code);
  },
};

/** Injectable mailer boundary consumed by `issueOtpChallenge`. */
let mailer: OtpMailer = consoleOtpMailer;

export function setOtpMailer(override: OtpMailer): void {
  mailer = override;
}

export function resetOtpMailer(): void {
  mailer = consoleOtpMailer;
}

async function sendOtpEmail(message: OtpEmailMessage): Promise<void> {
  await mailer.send(message);
}

/** Re-exported for tests asserting taxonomy membership of OTP codes. */
export { ApiError as OtpApiError };
