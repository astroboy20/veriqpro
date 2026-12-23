/**
 * Per-product-line encryption-key management (Task 7.1; Requirements 3.3,
 * 8.1).
 *
 * Keys are 32-byte high-entropy secrets generated server-side and persisted
 * ONLY on `product_lines.encryption_key` (and, once retired, in
 * `product_line_key_history`). Key material is never returned by any API
 * response, never logged, and never serialized into page payloads — it is
 * consumed exclusively by the signing/verification paths.
 */

import { randomBytes } from "node:crypto";

/** Signing-key entropy (bytes). HMAC-SHA256 needs >= 32 bytes. */
export const ENCRYPTION_KEY_BYTES = 32;

/**
 * Generate fresh key material: 32 random bytes, base64-encoded (44 chars).
 * Route layers call this for creation and for `rotateKey` rotations; the
 * repository/RPC layer owns persistence and versioned history.
 */
export function generateEncryptionKey(): string {
  return randomBytes(ENCRYPTION_KEY_BYTES).toString("base64");
}

/**
 * Structural check for persisted key material (defensive read path). Accepts
 * exactly the base64 encoding of 32 bytes.
 */
export function isValidEncryptionKeyMaterial(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0) return false;
  const decoded = Buffer.from(value, "base64");
  return decoded.length === ENCRYPTION_KEY_BYTES;
}
