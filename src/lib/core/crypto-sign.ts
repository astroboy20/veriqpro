/**
 * HMAC-SHA256 signing and timing-safe verification (Requirements 3.3, 8.1).
 *
 * Signing keys live only on the server (`product_lines.encryption_key` and its
 * versioned history); this module never loads or persists them itself. Key
 * rotation is transparent here: callers resolve the key for `codes.key_version`
 * (active key preferred, history fallback) and pass it in.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

/** Compute the HMAC-SHA256 hex digest of a canonical payload under `key`. */
export function signPayload(canonical: string, key: string): string {
  return createHmac("sha256", key).update(canonical, "utf8").digest("hex");
}

const HEX_PATTERN = /^[0-9a-fA-F]+$/;

/**
 * Recompute the HMAC over `canonical` and compare against `sig` using
 * `crypto.timingSafeEqual`. Length mismatches and malformed signatures are
 * rejected without throwing; the function never leaks key material.
 */
export function verifySignature(
  canonical: string,
  sig: string,
  key: string,
): boolean {
  if (typeof sig !== "string" || sig.length === 0) {
    return false;
  }
  try {
    const expected = signPayload(canonical, key);
    // Only hex digests of identical length are comparable via timingSafeEqual.
    if (sig.length !== expected.length || !HEX_PATTERN.test(sig)) {
      return false;
    }
    return timingSafeEqual(Buffer.from(expected, "utf8"), Buffer.from(sig, "utf8"));
  } catch {
    return false;
  }
}
