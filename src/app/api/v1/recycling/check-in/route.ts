/**
 * POST /api/v1/recycling/check-in — consumer recycling check-in
 * (Task 11.1; Requirements 7.2, 7.3, 7.5, 7.6).
 *
 * Decodes the QR token to find the product line, checks recycling_enabled,
 * loads all registered centres, evaluates proximity (500 m haversine), awards
 * standard points (10) for every valid check-in and an additional recycling
 * bonus (20) when within radius, records a RECYCLING_SCAN event, and returns
 * the full award outcome.
 *
 * Requires a consumer session cookie. The consumer's location is truncated
 * before storage (Req 8.8).
 */

import { z } from "zod";

import { canonicalize, decodeToken } from "@/lib/core/qr-payload";
import { verifySignature } from "@/lib/core/crypto-sign";
import { haversineKm, isWithinRadius, truncateGeo } from "@/lib/core/geo";
import { validationError, ApiError } from "@/lib/core/errors";
import { withApi, parseJsonBody } from "@/lib/server/api/with-api";
import { createSupabaseServerClient } from "@/lib/server/supabase/server";
import { createRepositories } from "@/lib/server/repositories";
import { requireConsumerSession } from "@/lib/server/auth/session";
import { awardPoints } from "@/lib/server/reward-engine";
import type { RecyclingCheckInResponse, RecyclingCentre } from "@/lib/core/types";
import type { AuthRepositories } from "@/lib/server/auth/common";

export const runtime = "nodejs";

/** 500 m proximity radius for recycling bonus eligibility (Req 7.3). */
const RECYCLING_RADIUS_METRES = 500;

const bodySchema = z.object({
  token: z.string().min(1, "token is required"),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

export const POST = withApi(async (request: Request): Promise<RecyclingCheckInResponse> => {
  // Create a base Supabase client for auth resolution.
  const db = createSupabaseServerClient();
  const repos = createRepositories(db);

  // Build an AuthRepositories-compatible view for session resolution.
  const authRepos: AuthRepositories = {
    manufacturers: repos.manufacturers as unknown as AuthRepositories["manufacturers"],
    apiKeys: repos.apiKeys as unknown as AuthRepositories["apiKeys"],
  };

  // Authenticate the consumer session — returns consumer-scoped repositories.
  const session = await requireConsumerSession(
    request.headers.get("cookie"),
    authRepos,
    { method: request.method, headers: request.headers },
  );
  const { consumerId, repositories } = session;

  // Validate and parse request body.
  const { token, lat, lng } = await parseJsonBody(request, bodySchema);

  // Decode the QR token to extract the product payload.
  const decoded = decodeToken(token);
  if (!decoded) {
    throw validationError("Invalid QR token.");
  }
  const { payload, sig } = decoded;
  const { productId, serial } = payload;

  // Authenticate the token itself (same path as /verify): the serial must
  // exist and the HMAC signature must verify under the line's key for the
  // code's key_version. A structurally valid but unsigned/forged payload
  // earns nothing.
  const code = await repositories.codes.findBySerial(serial);
  if (!code || code.productLineId !== productId) {
    throw validationError("This QR code could not be verified.");
  }
  const signingLine = await loadProductLine(db, code.productLineId);
  const signingKey = signingLine
    ? await resolveSigningKey(db, signingLine, code.keyVersion)
    : null;
  if (
    !signingLine ||
    !signingKey ||
    !verifySignature(canonicalize(payload), sig, signingKey)
  ) {
    throw validationError("This QR code could not be verified.");
  }

  // Load the product line and check recycling_enabled (Req 7.6).
  const productLine = signingLine;
  if (!productLine) {
    throw validationError("Product not found.");
  }
  if (!productLine.recyclingEnabled) {
    throw new ApiError(
      "VALIDATION_ERROR",
      "Recycling is not enabled for this product.",
    );
  }

  // Load all recycling centres and determine proximity (Req 7.3).
  const centres = await repositories.recyclingCentres.list();
  const consumerGeo = { lat, lng };

  let recyclingEligible = false;
  let nearestCentreKm: number | null = null;

  if (centres.length > 0) {
    // Find nearest centre distance.
    let nearestKm = Infinity;
    for (const centre of centres) {
      const distKm = haversineKm(consumerGeo, { lat: centre.lat, lng: centre.lng });
      if (distKm < nearestKm) nearestKm = distKm;
    }
    nearestCentreKm = nearestKm;

    // Check if within 500 m of ANY registered centre (Req 7.3).
    recyclingEligible = centres.some((centre: RecyclingCentre) =>
      isWithinRadius(consumerGeo, { lat: centre.lat, lng: centre.lng }, RECYCLING_RADIUS_METRES),
    );
  }

  // Award points via the reward engine (Req 7.2, 7.5).
  const award = await awardPoints(
    db,
    consumerId,
    serial,
    productId,
    recyclingEligible,
  );

  // Record a scan event for the recycling check-in with truncated geo (Req 8.8).
  const truncated = truncateGeo(consumerGeo);
  try {
    await repositories.scanEvents.record({
      codeSerial: serial,
      codeId: null,
      valid: true,
      consumerId,
      city: null,
      country: null,
      geoLatTrunc: truncated.lat,
      geoLngTrunc: truncated.lng,
    });
  } catch (err) {
    // Non-fatal: scan event recording must not block the check-in response.
    console.error("[recycling/check-in] Failed to record scan event:", err);
  }

  return {
    pointsAwarded: award.pointsAwarded,
    balance: award.totalPoints,
    tier: award.tier,
    progress: award.tierProgress,
    tierChanged: award.tierChanged,
    duplicateWindow: award.duplicateWindow,
    // Bonus is only "earned" when points were actually awarded this check-in.
    recyclingBonus: recyclingEligible && award.pointsAwarded > 0,
    nearestCentreKm: nearestCentreKm === null ? null : Number(nearestCentreKm.toFixed(3)),
  };
});

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/** Load a product line by id without ownership filter (public endpoint). */
async function loadProductLine(
  db: ReturnType<typeof createSupabaseServerClient>,
  productLineId: string,
): Promise<{
  id: string;
  name: string;
  recyclingEnabled: boolean;
  encryptionKey: string;
  keyVersion: number;
} | null> {
  try {
    const { data, error } = await db
      .from("product_lines")
      .select("id, name, recycling_enabled, encryption_key, key_version")
      .eq("id", productLineId)
      .is("deleted_at", null)
      .maybeSingle();
    if (error || !data) return null;
    const row = data as Record<string, unknown>;
    return {
      id: String(row.id),
      name: String(row.name),
      recyclingEnabled: Boolean(row.recycling_enabled),
      encryptionKey: String(row.encryption_key),
      keyVersion: Number(row.key_version),
    };
  } catch {
    return null;
  }
}

/** Resolve the signing key for a code's key_version (active key preferred,
 *  `product_line_key_history` fallback after rotation) — mirrors /verify. */
async function resolveSigningKey(
  db: ReturnType<typeof createSupabaseServerClient>,
  productLine: { id: string; encryptionKey: string; keyVersion: number },
  codeKeyVersion: number,
): Promise<string | null> {
  if (productLine.keyVersion === codeKeyVersion) {
    return productLine.encryptionKey;
  }
  try {
    const { data, error } = await db
      .from("product_line_key_history")
      .select("encryption_key, key_version")
      .eq("product_line_id", productLine.id)
      .eq("key_version", codeKeyVersion)
      .maybeSingle();
    if (error || !data) return null;
    return String((data as Record<string, unknown>).encryption_key);
  } catch {
    return null;
  }
}
