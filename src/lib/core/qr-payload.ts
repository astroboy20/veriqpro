/**
 * QR payload codec — pure module (Requirements 3.2, 4.1).
 *
 * A QR token is `base64url(JSON payload) + "." + signature`. The payload is
 * serialized canonically (stable, key-sorted field order) before HMAC signing
 * so that signing and verification agree byte-for-byte regardless of the
 * object construction order elsewhere in the codebase.
 *
 * Canonical field order (alphabetical): batch, expiresOn, manufacturedOn,
 * productId, serial.
 */

/** Fields embedded in every generated QR code (Requirement 3.2). */
export interface QrPayload {
  /** ULID product-line identifier. */
  productId: string;
  batch: string;
  /** ISO date; must not be after expiresOn (validated at the API boundary). */
  manufacturedOn: string;
  /** ISO date. */
  expiresOn: string;
  /** Globally unique serial token (see tokens.ts). */
  serial: string;
}

/** Deterministic field order used by canonicalize (alphabetical/key-sorted). */
const CANONICAL_KEYS = [
  "batch",
  "expiresOn",
  "manufacturedOn",
  "productId",
  "serial",
] as const;

/** Stable key-sorted JSON serialization of a QR payload. */
export function canonicalize(p: QrPayload): string {
  return JSON.stringify({
    batch: p.batch,
    expiresOn: p.expiresOn,
    manufacturedOn: p.manufacturedOn,
    productId: p.productId,
    serial: p.serial,
  });
}

/** Base64url-encode a UTF-8 string without padding. */
function toBase64Url(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url");
}

/**
 * Build the QR-facing token: base64url(payload JSON) + "." + signature.
 * The embedded JSON uses the same stable field order as `canonicalize` so the
 * decoded object is deterministic; verification always re-canonicalizes before
 * checking the HMAC.
 */
export function encodePayload(p: QrPayload, sig: string): string {
  return `${toBase64Url(canonicalize(p))}.${sig}`;
}

function isPlainString(value: unknown): value is string {
  return typeof value === "string";
}

/** Structural payload validation: exactly the five expected string fields. */
function isQrPayload(value: unknown): value is QrPayload {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  if (keys.length !== CANONICAL_KEYS.length) {
    return false;
  }
  for (let i = 0; i < CANONICAL_KEYS.length; i += 1) {
    if (keys[i] !== CANONICAL_KEYS[i]) {
      return false;
    }
  }
  return CANONICAL_KEYS.every((key) => isPlainString(record[key]));
}

/**
 * Decode a QR token back into its payload and signature.
 * Returns null for any malformed input (bad base64url, non-JSON, wrong shape,
 * missing signature segment) instead of throwing.
 */
export function decodeToken(
  token: string,
): { payload: QrPayload; sig: string } | null {
  if (typeof token !== "string" || token.length === 0) {
    return null;
  }
  const dot = token.lastIndexOf(".");
  if (dot <= 0 || dot === token.length - 1) {
    return null;
  }
  const encoded = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (encoded.includes(".") || sig.includes(".")) {
    return null;
  }
  try {
    const decoded = Buffer.from(encoded, "base64url").toString("utf8");
    // Round-trip guard: reject inputs with invalid/ignored base64url bytes.
    if (toBase64Url(decoded) !== encoded) {
      return null;
    }
    const parsed: unknown = JSON.parse(decoded);
    if (!isQrPayload(parsed)) {
      return null;
    }
    return { payload: parsed, sig };
  } catch {
    return null;
  }
}
