/**
 * GET /api/v1/verify/[token] — public consumer verification endpoint
 * (Task 9.1; Requirements 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 8.8).
 *
 * Decodes the QR token, resolves the signing key by the code's key_version
 * (active key preferred, history fallback), performs timing-safe HMAC
 * verification plus serial existence check, records exactly one Scan_Event
 * per attempt (valid or invalid) with truncated geo and city/country labels,
 * integrates the reward engine for authenticated consumers, integrates the
 * alert engine for counterfeit-threshold evaluation, and returns either full
 * product details or a counterfeit-warning result.
 *
 * Invalid signatures and unknown serials are RENDERED RESULTS (200 with
 * `valid: false`), not ApiErrors — the scan event is still recorded.
 * Key material NEVER appears in any response field.
 */

import { z } from "zod";

import { decodeToken, canonicalize } from "@/lib/core/qr-payload";
import { verifySignature } from "@/lib/core/crypto-sign";
import { truncateGeo } from "@/lib/core/geo";
import type { VerifyResult } from "@/lib/core/types";
import { withApi, parseParams, parseQuery } from "@/lib/server/api/with-api";
import { createRepositories } from "@/lib/server/repositories";
import { createSupabaseServerClient } from "@/lib/server/supabase/server";
import { readSessionCookie } from "@/lib/server/auth/session";
import { runRewardEngine } from "@/lib/server/reward-engine";
import { runAlertEngine } from "@/lib/server/alert-engine";
import { createRepositories as _createRepositories } from "@/lib/server/repositories";

/** Path params schema: the token segment. */
const paramsSchema = z.object({ token: z.string().min(1) });

/** Optional query params: consumer lat/lng for recycling eligibility. */
const querySchema = z.object({
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
});

/** Counterfeit-warning result shape (valid = false). */
function counterfeigWarningResult(
  reason: "INVALID_PAYLOAD" | "UNKNOWN_SERIAL" | "INVALID_SIGNATURE",
): VerifyResult {
  return { valid: false, registrationPrompt: true } as VerifyResult & { reason: string };
  // Note: reason is added separately below to keep type compatibility.
}

export const GET = withApi(async (request: Request, context) => {
  const { token: rawToken } = await parseParams(context, paramsSchema);
  const { lat, lng } = parseQuery(request, querySchema);

  // Decode the QR token — returns null for any malformed input.
  const decoded = decodeToken(rawToken);
  if (!decoded) {
    // Record scan event without a known serial (use the raw token truncated as the serial).
    const serial = rawToken.slice(0, 64);
    await recordScanEvent({
      serial,
      codeId: null,
      valid: false,
      consumerId: null,
      lat,
      lng,
      request,
    });
    return invalidResult("INVALID_PAYLOAD");
  }

  const { payload, sig } = decoded;
  const { serial } = payload;

  // Resolve the anonymous consumer session (optional).
  const cookieHeader = request.headers.get("cookie");
  const consumerId = await resolveConsumerId(cookieHeader);

  // Create a service-role repository set (public endpoint, no ownership scope needed).
  const db = createSupabaseServerClient({});
  const repositories = createRepositories(db);

  // Look up the code by serial (global lookup — not manufacturer-scoped).
  const code = await repositories.codes.findBySerial(serial);
  if (!code) {
    await recordScanEvent({ serial, codeId: null, valid: false, consumerId, lat, lng, request });
    return invalidResult("UNKNOWN_SERIAL");
  }

  // Resolve signing key: active key preferred, history fallback (Req 8.1).
  const productLine = await resolveProductLine(repositories, code.productLineId);
  if (!productLine) {
    // Product line deleted or unavailable — treat as counterfeit.
    await recordScanEvent({ serial, codeId: code.id, valid: false, consumerId, lat, lng, request });
    return invalidResult("UNKNOWN_SERIAL");
  }

  const signingKey = await resolveSigningKey(
    repositories,
    productLine,
    code.keyVersion,
  );
  if (!signingKey) {
    await recordScanEvent({ serial, codeId: code.id, valid: false, consumerId, lat, lng, request });
    return invalidResult("INVALID_SIGNATURE");
  }

  // Timing-safe HMAC verification (Req 4.2, 8.1).
  const canonical = canonicalize(payload);
  const signatureValid = verifySignature(canonical, sig, signingKey);

  if (!signatureValid) {
    await recordScanEvent({ serial, codeId: code.id, valid: false, consumerId, lat, lng, request });
    return invalidResult("INVALID_SIGNATURE");
  }

  // Record valid scan event.
  await recordScanEvent({ serial, codeId: code.id, valid: true, consumerId, lat, lng, request });

  // Run alert engine (threshold check for this serial in trailing 24h).
  await runAlertEngine({
    codeSerial: serial,
    productLineId: code.productLineId,
    counterfeitThreshold: productLine.counterfeitThreshold,
    repositories,
  });

  // Run reward engine (award points when consumer session present).
  const rewardResult = await runRewardEngine({
    consumerId: consumerId ?? null,
    codeSerial: serial,
    valid: true,
    recyclingEligible: false, // recycling eligibility evaluated by the recycling check-in endpoint
    repositories,
  });

  // Build the client-safe product response (no key material).
  const result: VerifyResult = {
    valid: true,
    product: {
      productLineId: code.productLineId,
      name: productLine.name,
      unitSize: productLine.unitSize,
      imageUrl: productLine.imageUrl,
      batch: code.batch,
      manufacturedOn: code.manufacturedOn,
      expiresOn: code.expiresOn,
      recyclingEnabled: productLine.recyclingEnabled,
    },
    registrationPrompt: !consumerId,
  };

  // Attach award data only when points were resolved.
  if (consumerId) {
    result.award = {
      pointsAwarded: rewardResult.pointsAwarded,
      balance: rewardResult.totalPoints,
      tier: rewardResult.tier,
      progress: rewardResult.tierProgress,
      tierChanged: rewardResult.tierChanged,
      duplicateWindow: rewardResult.duplicateWindow,
    };
  }

  return result;
});

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/** Build the invalid/counterfeit warning result (200, not an error). */
function invalidResult(
  reason: "INVALID_PAYLOAD" | "UNKNOWN_SERIAL" | "INVALID_SIGNATURE",
): VerifyResult & { reason: string } {
  return { valid: false, reason, registrationPrompt: true } as VerifyResult & { reason: string };
}

interface RecordScanEventInput {
  serial: string;
  codeId: string | null;
  valid: boolean;
  consumerId: string | null | undefined;
  lat: number | undefined;
  lng: number | undefined;
  request: Request;
}

/** Record one scan event per verification attempt (Req 4.4, 8.8). */
async function recordScanEvent(input: RecordScanEventInput): Promise<void> {
  const db = createSupabaseServerClient({});
  const repositories = createRepositories(db);

  let geoLatTrunc: number | null = null;
  let geoLngTrunc: number | null = null;

  if (input.lat !== undefined && input.lng !== undefined &&
      Number.isFinite(input.lat) && Number.isFinite(input.lng)) {
    const truncated = truncateGeo({ lat: input.lat, lng: input.lng });
    geoLatTrunc = truncated.lat;
    geoLngTrunc = truncated.lng;
  }

  // For MVP: city/country resolution is a best-effort placeholder.
  // In production these would be resolved via a geo IP service.
  const { city, country } = extractGeoLabels(input.request);

  try {
    await repositories.scanEvents.record({
      codeSerial: input.serial,
      codeId: input.codeId,
      valid: input.valid,
      consumerId: input.consumerId ?? null,
      city,
      country,
      geoLatTrunc,
      geoLngTrunc,
    });
  } catch {
    // Scan-event recording failures must not surface to the consumer —
    // the verification result is still returned (non-fatal).
    console.error("[verify] Failed to record scan event for serial:", input.serial);
  }
}

/**
 * Extract best-effort city/country labels from request headers.
 * Uses Cloudflare/Vercel geo headers when available, falls back to "Unknown".
 */
function extractGeoLabels(request: Request): { city: string | null; country: string | null } {
  const city =
    request.headers.get("cf-ipcity") ??
    request.headers.get("x-vercel-ip-city") ??
    null;
  const country =
    request.headers.get("cf-ipcountry") ??
    request.headers.get("x-vercel-ip-country") ??
    null;
  return { city, country };
}

/**
 * Resolve the anonymous consumer id from the session cookie, if present.
 * Returns null for unauthenticated/anonymous requests (not an error).
 */
async function resolveConsumerId(
  cookieHeader: string | null | undefined,
): Promise<string | null> {
  if (!cookieHeader) return null;
  try {
    const sessionId = readSessionCookie(cookieHeader);
    if (!sessionId) return null;

    const db = createSupabaseServerClient({});
    const repositories = createRepositories(db);
    // Look up the session to find the consumer id.
    const session = await repositories.manufacturers.findSession(sessionId);
    if (!session || !session.consumerId) return null;

    // Check expiry.
    if (new Date(session.expiresAt).getTime() <= Date.now()) {
      return null;
    }
    return session.consumerId;
  } catch {
    return null;
  }
}

/**
 * Load the product line for a code (no ownership filter — verify is public).
 */
async function resolveProductLine(
  repositories: ReturnType<typeof createRepositories>,
  productLineId: string,
) {
  try {
    // Use a direct DB query without manufacturer ownership filter.
    const db = createSupabaseServerClient({});
    const { data, error } = await db
      .from("product_lines")
      .select()
      .eq("id", productLineId)
      .is("deleted_at", null)
      .maybeSingle();
    if (error || !data) return null;
    const row = data as Record<string, unknown>;
    return {
      id: String(row.id),
      name: String(row.name),
      unitSize: String(row.unit_size),
      imageUrl: String(row.image_url),
      encryptionKey: String(row.encryption_key),
      keyVersion: Number(row.key_version),
      counterfeitThreshold: Number(row.counterfeit_threshold),
      recyclingEnabled: Boolean(row.recycling_enabled),
    };
  } catch {
    return null;
  }
}

/**
 * Resolve the signing key for a code's key_version:
 * - Use the product line's active key when versions match.
 * - Otherwise look up `product_line_key_history` for the versioned key.
 * Returns null when the key cannot be resolved.
 */
async function resolveSigningKey(
  repositories: ReturnType<typeof createRepositories>,
  productLine: { id: string; encryptionKey: string; keyVersion: number },
  codeKeyVersion: number,
): Promise<string | null> {
  // Active key matches — use it directly (most common path).
  if (productLine.keyVersion === codeKeyVersion) {
    return productLine.encryptionKey;
  }

  // Fall back to the key history (Req 8.1 — rotation keeps old codes verifiable).
  try {
    const history = await repositories.productLines.listKeyHistory(productLine.id);
    const historicEntry = history.find((h) => h.keyVersion === codeKeyVersion);
    return historicEntry?.encryptionKey ?? null;
  } catch {
    return null;
  }
}
