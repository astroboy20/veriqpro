/**
 * Random token generation (Requirements 3.7, 9.2).
 *
 * Pure of any persistence: both generators only produce values; persistence,
 * uniqueness enforcement (unique serial index with 23505 retry), and hash
 * storage happen in the repository/route layers.
 */
import { createHash, randomBytes } from "node:crypto";
import { ulid } from "ulid";

/**
 * Base32-style alphabet with the ambiguous glyphs removed: no 0/O and no 1/I.
 * Exactly 32 symbols so each random byte maps uniformly onto one character
 * (256 % 32 === 0, hence no modulo bias).
 */
const UNAMBIGUOUS_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

/**
 * Generate a globally unique serial token: 128+ bits of entropy encoded in the
 * unambiguous base32 alphabet (26 characters, matching ULID serial width).
 * Pairwise-distinct with overwhelming probability; the database unique index
 * is the final arbiter (Requirement 3.7).
 */
export function generateSerial(): string {
  const bytes = randomBytes(26);
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += UNAMBIGUOUS_ALPHABET[bytes[i] & 0x1f];
  }
  return out;
}

export interface GeneratedApiKey {
  /** ULID row identifier for the api_keys record. */
  id: string;
  /** Plaintext key (`vqk_` prefix). Shown once at issuance, never stored. */
  plaintext: string;
  /** SHA-256 hex hash of the plaintext; the only value persisted. */
  hash: string;
  /** First 8 characters of the plaintext, for listing identification. */
  prefix: string;
}

/**
 * Issue a new API key material: `vqk_`-prefixed plaintext plus its SHA-256 hex
 * hash (lookup key) and display prefix (Requirement 9.2).
 */
export function generateApiKey(): GeneratedApiKey {
  const plaintext = `vqk_${randomBytes(32).toString("base64url")}`;
  const hash = createHash("sha256").update(plaintext, "utf8").digest("hex");
  return {
    id: ulid(),
    plaintext,
    hash,
    prefix: plaintext.slice(0, 8),
  };
}
