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
import { getSessionFromRequest } from "@/lib/server/auth/session";
import { SupabaseProductImageStorage } from "@/lib/server/storage/product-images";
import { runRewardEngine } from "@/lib/server/reward-engine";
import { runAlertEngine } from "@/lib/server/alert-engine";

/** Path params schema: the token segment. */
const paramsSchema = z.object({ token: z.string().min(1) });

/** Optional query params: consumer lat/lng for geo truncation. */
const querySchema = z.object({
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
});

export const GET = withApi(async (request: Request, context) => {
  const { token: rawToken } = await parseParams(context, paramsSchema);
  const { lat, lng } = parseQuery(request, querySchema);

  // Resolve the optional consumer session up front (never blocks, Req 4.6)
  // so every recorded scan — malformed tokens included — is attributed.
  const consumerId = await resolveConsumerId(request.headers.get("cookie"));

  // Decode the QR token — returns null for any malformed input.
  const decoded = decodeToken(rawToken);
  if (!decoded) {
    // Record scan event without a known serial (use the raw token truncated as the serial).
    const serial = rawToken.slice(0, 64);
    await recordScanEvent({
      serial,
      codeId: null,
      valid: false,
      consumerId,
      lat,
      lng,
      request,
    });
    return invalidResult("COUNTERFEIT_WARNING");
  }

  const { payload, sig } = decoded;
  const { serial } = payload;

  // Create a service-role repository set (public endpoint, no ownership scope needed).
  const db = createSupabaseServerClient({});
  const repositories = createRepositories(db);

  // Look up the code by serial (global lookup — not manufacturer-scoped).
  const code = await repositories.codes.findBySerial(serial);
  if (!code) {
    await recordScanEvent({
      serial,
      codeId: null,
      valid: false,
      consumerId,
      lat,
      lng,
      request,
    });
    return invalidResult("UNKNOWN_SERIAL");
  }

  // Resolve signing key: active key preferred, history fallback (Req 8.1).
  const productLine = await resolveProductLine(db, code.productLineId);
  if (!productLine) {
    // Product line deleted or unavailable — treat as counterfeit.
    await recordScanEvent({
      serial,
      codeId: code.id,
      valid: false,
      consumerId,
      lat,
      lng,
      request,
    });
    return invalidResult("UNKNOWN_SERIAL");
  }

  const signingKey = await resolveSigningKey(db, productLine, code.keyVersion);
  if (!signingKey) {
    await recordScanEvent({
      serial,
      codeId: code.id,
      valid: false,
      consumerId,
      lat,
      lng,
      request,
    });
    await evaluateAlert(repositories, serial, code.productLineId, productLine.counterfeitThreshold);
    return invalidResult("INVALID_SIGNATURE");
  }

  // Timing-safe HMAC verification (Req 4.1, 4.2).
  const canonical = canonicalize(payload);
  const signatureValid = verifySignature(canonical, sig, signingKey);

  if (!signatureValid) {
    await recordScanEvent({
      serial,
      codeId: code.id,
      valid: false,
      consumerId,
      lat,
      lng,
      request,
    });
    // Counterfeit bursts are exactly the invalid-signature scans — evaluate
    // the alert threshold here too, not only on the valid path (Req 6.5).
    await evaluateAlert(repositories, serial, code.productLineId, productLine.counterfeitThreshold);
    return invalidResult("INVALID_SIGNATURE");
  }

  // Record valid scan event (Req 4.4).
  await recordScanEvent({
    serial,
    codeId: code.id,
    valid: true,
    consumerId,
    lat,
    lng,
    request,
  });

  // Run alert engine (threshold check for this serial in trailing 24 h).
  await evaluateAlert(repositories, serial, code.productLineId, productLine.counterfeitThreshold);

  // Run reward engine (award points when consumer session is present).
  // Errors must not block the verification result.
  let rewardResult;
  try {
    rewardResult = await runRewardEngine({
      consumerId: consumerId ?? null,
      codeSerial: serial,
      valid: true,
      recyclingEligible: false, // recycling eligibility evaluated by the recycling check-in endpoint
      repositories,
    });
  } catch (err) {
    console.error("[verify] Reward engine failed for serial:", serial, err);
    rewardResult = null;
  }

  // Build the client-safe product response (no key material). Storage-backed
  // images are rewritten to signed URLs; external URLs pass through.
  const imageUrl = await signedProductImage(db, productLine.imageUrl);
  const result: VerifyResult = {
    valid: true,
    product: {
      productLineId: code.productLineId,
      name: productLine.name,
      unitSize: productLine.unitSize,
      imageUrl,
      batch: code.batch,
      manufacturedOn: code.manufacturedOn,
      expiresOn: code.expiresOn,
      recyclingEnabled: productLine.recyclingEnabled,
    },
    // Anonymous consumers see the prompt; authenticated consumers do not (Req 4.6).
    registrationPrompt: !consumerId,
  };

  // Attach award data only when points were resolved for an authenticated consumer (Req 4.5).
  if (consumerId && rewardResult) {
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

/** Build the invalid/counterfeit warning result (HTTP 200, not an ApiError, Req 4.3). */
function invalidResult(
  reason: "COUNTERFEIT_WARNING" | "UNKNOWN_SERIAL" | "INVALID_SIGNATURE",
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

  if (
    input.lat !== undefined &&
    input.lng !== undefined &&
    Number.isFinite(input.lat) &&
    Number.isFinite(input.lng)
  ) {
    const truncated = truncateGeo({ lat: input.lat, lng: input.lng });
    geoLatTrunc = truncated.lat;
    geoLngTrunc = truncated.lng;
  }

  // Best-effort city/country resolution from request headers (Req 8.8).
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
  } catch (err) {
    // Scan-event recording failures must not surface to the consumer —
    // the verification result is still returned (non-fatal).
    console.error("[verify] Failed to record scan event for serial:", input.serial, err);
  }
}

/**
 * Extract best-effort city/country labels from request headers.
 * Uses Cloudflare/Vercel geo headers when available, falls back to null.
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
 * Resolve the optional consumer id from the session cookie, if present.
 * Returns null for unauthenticated/anonymous requests (not an error, Req 4.6).
 * Goes through `getSessionFromRequest` so expiry is enforced and the 24h
 * sliding window is refreshed, exactly like the guarded endpoints.
 */
async function resolveConsumerId(
  cookieHeader: string | null | undefined,
): Promise<string | null> {
  if (!cookieHeader) return null;
  try {
    const db = createSupabaseServerClient({});
    const repositories = createRepositories(db);
    const lookup = await getSessionFromRequest(
      cookieHeader,
      repositories as unknown as Parameters<typeof getSessionFromRequest>[1],
    );
    return lookup?.session.consumerId ?? null;
  } catch {
    return null;
  }
}

/** Evaluate the counterfeit-alert threshold; failures never block the result. */
async function evaluateAlert(
  repositories: ReturnType<typeof createRepositories>,
  serial: string,
  productLineId: string,
  counterfeitThreshold: number,
): Promise<void> {
  try {
    await runAlertEngine({
      codeSerial: serial,
      productLineId,
      counterfeitThreshold,
      repositories,
    });
  } catch (err) {
    console.error("[verify] Alert engine failed for serial:", serial, err);
  }
}

/** Rewrite a storage-backed image path to a signed URL (best-effort). */
async function signedProductImage(
  db: ReturnType<typeof createSupabaseServerClient>,
  imageUrl: string,
): Promise<string> {
  try {
    return await new SupabaseProductImageStorage(db).signedUrl(imageUrl);
  } catch {
    return imageUrl;
  }
}

/**
 * Load the product line for a code without manufacturer ownership filter
 * (verify is a public endpoint — no manufacturer auth required).
 */
async function resolveProductLine(
  db: ReturnType<typeof createSupabaseServerClient>,
  productLineId: string,
): Promise<{
  id: string;
  name: string;
  unitSize: string;
  imageUrl: string;
  encryptionKey: string;
  keyVersion: number;
  counterfeitThreshold: number;
  recyclingEnabled: boolean;
} | null> {
  try {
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
 * - Use the product line's active key when versions match (most common path).
 * - Otherwise look up `product_line_key_history` for the versioned key (Req 8.1).
 * Returns null when the key cannot be resolved.
 */
async function resolveSigningKey(
  db: ReturnType<typeof createSupabaseServerClient>,
  productLine: { id: string; encryptionKey: string; keyVersion: number },
  codeKeyVersion: number,
): Promise<string | null> {
  // Active key matches — use it directly (most common path).
  if (productLine.keyVersion === codeKeyVersion) {
    return productLine.encryptionKey;
  }

  // Fall back to the key history (rotation keeps old codes verifiable, Req 8.1).
  try {
    const { data, error } = await db
      .from("product_line_key_history")
      .select("encryption_key, key_version")
      .eq("product_line_id", productLine.id)
      .eq("key_version", codeKeyVersion)
      .maybeSingle();
    if (error || !data) return null;
    const row = data as Record<string, unknown>;
    return String(row.encryption_key);
  } catch {
    return null;
  }
}
