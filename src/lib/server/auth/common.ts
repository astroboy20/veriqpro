/**
 * Shared auth plumbing (Task 5.2).
 *
 * Timing-safe hex comparison helper reused by the OTP and API-key paths, and
 * the repository *interfaces* consumed by the auth modules. Modules accept an
 * already-composed repository set (route handlers compose repositories over
 * a request-scoped Supabase client) so tests can inject plain object mocks
 * implementing just the surfaces below.
 */

import { timingSafeEqual } from "node:crypto";

import type {
  ApiKeyDto,
  ApiKeyIssuance,
  Manufacturer,
  SessionRole,
} from "@/lib/core/types";
import type {
  NewSessionInput,
  OtpChallengeInput,
  OtpChallengeUpdate,
  PersistedOtpChallenge,
  PersistedSession,
} from "@/lib/server/repositories/manufacturers";
import type { PersistedApiKey } from "@/lib/server/repositories/api-keys";

/**
 * Timing-safe equality over hexadecimal digest strings (both operands must be
 * same-length hex). Malformed inputs are rejected without throwing.
 */
export function timingSafeHexEqual(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length || a.length === 0) return false;
  if (!/^[0-9a-fA-F]+$/.test(a) || !/^[0-9a-fA-F]+$/.test(b)) return false;
  try {
    return timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Auth-facing repository surfaces                                     */
/* ------------------------------------------------------------------ */

/** Manufacturer/session/OTP persistence surface used by the auth modules. */
export interface AuthManufacturerRepository {
  findByHolderEmail(email: string): Promise<Manufacturer | null>;
  activate(id: string): Promise<Manufacturer>;
  createSession(input: NewSessionInput): Promise<PersistedSession>;
  findSession(id: string): Promise<PersistedSession | null>;
  touchSession(id: string, expiresAt: string): Promise<boolean>;
  deleteSession(id: string): Promise<void>;
  upsertOtpChallenge(input: OtpChallengeInput): Promise<PersistedOtpChallenge>;
  findOtpChallenge(manufacturerId: string): Promise<PersistedOtpChallenge | null>;
  updateOtpChallenge(id: string, input: OtpChallengeUpdate): Promise<void>;
  deleteOtpChallenge(manufacturerId: string): Promise<void>;
}

/** API-key persistence surface used by the API-key auth path. */
export interface AuthApiKeyRepository {
  issue(manufacturerId: string): Promise<ApiKeyIssuance>;
  findByHash(keyHash: string): Promise<PersistedApiKey | null>;
  /** Combined prefix pre-filter + exact-hash lookup (authentication path). */
  findByHashAndPrefix(
    keyHash: string,
    prefix: string,
  ): Promise<PersistedApiKey | null>;
  markUsed(id: string): Promise<void>;
  revokeOwned(id: string, manufacturerId: string): Promise<ApiKeyDto>;
  listForManufacturer(manufacturerId: string): Promise<ApiKeyDto[]>;
}

/** Full auth repository set: manufacturers plus API keys. */
export interface AuthRepositories {
  manufacturers: AuthManufacturerRepository;
  apiKeys: AuthApiKeyRepository;
}

/** Session role re-export for convenience at auth call sites. */
export type { SessionRole };
