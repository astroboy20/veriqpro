/**
 * API-key authentication (Task 5.2; Requirement 9.2).
 *
 * `Authorization: Bearer vqk_...` only. The plaintext is SHA-256 hashed
 * (consistent with core/tokens.generateApiKey), looked up by hash equality
 * against `api_keys.key_hash`, additionally compared timing-safely, rejected
 * when revoked, and marked used (`last_used_at`) on success. Missing or
 * malformed bearers fail with generic UNAUTHENTICATED copy that never reveals
 * whether the key exists.
 */

import { createHash } from "node:crypto";

import { unauthenticated } from "@/lib/core/errors";
import { enforceApiKeyRateLimit } from "@/lib/server/rate-limit";
import { timingSafeHexEqual } from "@/lib/server/auth/common";
import type { AuthRepositories } from "@/lib/server/auth/common";

/** Display/identification prefix length shared with core/tokens (Req 9.2). */
export const KEY_PREFIX_LENGTH = 8;

/** API-key auth context surfaced to third-party endpoints. */
export interface ApiKeyAuthContext {
  manufacturerId: string;
  apiKeyId: string;
}

/** SHA-256 hex digest of an API-key plaintext (mirrors core/tokens). */
export function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

/** Extract and structurally validate a `Bearer vqk_...` credential. */
export function parseBearerApiKey(
  authorizationHeader: string | null | undefined,
): string | null {
  if (!authorizationHeader) return null;
  const trimmed = authorizationHeader.trim();
  if (!trimmed.toLowerCase().startsWith("bearer ")) return null;
  const token = trimmed.slice(7).trim();
  // Plaintext shape: `vqk_` prefix plus base64url payload.
  if (!/^vqk_[A-Za-z0-9_-]+$/.test(token)) return null;
  return token;
}

/** Owner lookup helper for endpoints that echo manufacturer identity. */

/**
 * Authenticate a request by API key. Throws `unauthenticated()` on missing,
 * malformed, unknown, or revoked credentials with identical generic copy.
 *
 * Enforces the 500 requests/minute third-party limit (Req 9.6) keyed by the
 * presented credential itself (hash string, so unknown keys still burn their
 * own bucket). Lookup applies the documented prefix pre-filter (first 8
 * plaintext chars) before the SHA-256 hash equality probe, then re-asserts
 * the hash with a timing-safe comparison so neither the prefix nor the digest
 * path leaks key existence.
 */
export async function authenticateApiKey(
  authorizationHeader: string | null | undefined,
  repos: Pick<AuthRepositories, "apiKeys">,
): Promise<ApiKeyAuthContext> {
  const token = parseBearerApiKey(authorizationHeader);
  if (!token) throw unauthenticated("Authentication is required to access this resource.");

  const keyHash = sha256Hex(token);
  const prefix = token.slice(0, KEY_PREFIX_LENGTH);
  enforceApiKeyRateLimit(keyHash);
  const record = await repos.apiKeys.findByHashAndPrefix(keyHash, prefix);
  if (!record) throw unauthenticated("Authentication is required to access this resource.");
  if (
    !timingSafeHexEqual(keyHash, record.keyHash) ||
    record.prefix.slice(0, KEY_PREFIX_LENGTH) !== prefix
  ) {
    throw unauthenticated("Authentication is required to access this resource.");
  }
  if (record.revokedAt) {
    throw unauthenticated("Authentication is required to access this resource.");
  }
  await repos.apiKeys.markUsed(record.id);
  return { manufacturerId: record.manufacturerId, apiKeyId: record.id };
}
