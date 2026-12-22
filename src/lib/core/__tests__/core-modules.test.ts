/**
 * Feature: veri-q-pro
 * Unit tests for the pure domain core modules (Task 2).
 * Pins tier boundaries, award defaults, password boundary lengths, and the
 * payload codec round trip with tamper examples.
 */
import { describe, expect, it } from "vitest";

import {
  canonicalize,
  decodeToken,
  encodePayload,
  type QrPayload,
} from "@/lib/core/qr-payload";
import { signPayload, verifySignature } from "@/lib/core/crypto-sign";
import { generateApiKey, generateSerial } from "@/lib/core/tokens";
import { tierChanged, tierForPoints, tierProgress, TIER_BOUNDS } from "@/lib/core/tiers";
import { computeAward } from "@/lib/core/rewards";
import { haversineKm, isWithinRadius, truncateGeo } from "@/lib/core/geo";
import { validatePassword } from "@/lib/core/password";

const payload: QrPayload = {
  productId: "01JTESTPRODUCTLINE0",
  batch: "BATCH-2026-01",
  manufacturedOn: "2026-01-01T00:00:00.000Z",
  expiresOn: "2027-01-01T00:00:00.000Z",
  serial: "ABC234DEF567",
};

const KEY = "test-signing-key";

describe("qr-payload codec", () => {
  it("canonicalizes with stable key-sorted field order", () => {
    const reordered: QrPayload = {
      serial: payload.serial,
      expiresOn: payload.expiresOn,
      productId: payload.productId,
      manufacturedOn: payload.manufacturedOn,
      batch: payload.batch,
    };
    expect(canonicalize(reordered)).toBe(canonicalize(payload));
    expect(canonicalize(payload)).toBe(
      JSON.stringify({
        batch: payload.batch,
        expiresOn: payload.expiresOn,
        manufacturedOn: payload.manufacturedOn,
        productId: payload.productId,
        serial: payload.serial,
      }),
    );
  });

  it("round-trips encodePayload through decodeToken", () => {
    const sig = signPayload(canonicalize(payload), KEY);
    const token = encodePayload(payload, sig);
    const decoded = decodeToken(token);
    expect(decoded).not.toBeNull();
    expect(decoded?.payload).toEqual(payload);
    expect(decoded?.sig).toBe(sig);
  });

  it("returns null for malformed tokens", () => {
    expect(decodeToken("")).toBeNull();
    expect(decodeToken("no-signature-segment")).toBeNull();
    // Base64url of a non-JSON body.
    expect(decodeToken("bm90IGpzb24.deadbeef")).toBeNull();
    expect(decodeToken(".sig-only")).toBeNull();
    // Valid base64url of a payload missing a field.
    const partial = Buffer.from(
      JSON.stringify({ productId: "x", batch: "b" }),
      "utf8",
    ).toString("base64url");
    expect(decodeToken(`${partial}.deadbeef`)).toBeNull();
    expect(decodeToken("!!!not-base64!!!")).toBeNull();
  });

  it("rejects tampered payloads and verifies originals (timing-safe)", () => {
    const sig = signPayload(canonicalize(payload), KEY);
    expect(verifySignature(canonicalize(payload), sig, KEY)).toBe(true);
    expect(verifySignature(canonicalize(payload), sig, "other-key")).toBe(false);
    for (const mutation of [
      { ...payload, batch: "TAMPERED" },
      { ...payload, serial: "0000000" },
      { ...payload, expiresOn: "2030-01-01T00:00:00.000Z" },
      { ...payload, productId: "01JOTHERPRODUCT00" },
    ]) {
      expect(verifySignature(canonicalize(mutation), sig, KEY)).toBe(false);
    }
    // Length/format mismatched signatures never throw.
    expect(verifySignature(canonicalize(payload), "abc", KEY)).toBe(false);
    expect(verifySignature(canonicalize(payload), "", KEY)).toBe(false);
  });

  it("signs deterministically per key/payload and key-sensitively", () => {
    const a = signPayload(canonicalize(payload), KEY);
    const b = signPayload(canonicalize(payload), KEY);
    expect(a).toBe(b);
    expect(a).not.toBe(signPayload(canonicalize(payload), KEY + "x"));
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("tokens", () => {
  it("generates unambiguous base32 serials", () => {
    const serials = new Set(Array.from({ length: 200 }, () => generateSerial()));
    for (const serial of serials) {
      expect(serial).toMatch(/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{26}$/);
      expect(serial).not.toMatch(/[01OI]/);
    }
    expect(serials.size).toBe(200);
  });

  it("generates API keys with prefix, hash, and id", () => {
    const key = generateApiKey();
    expect(key.plaintext).toMatch(/^vqk_[A-Za-z0-9_-]+$/);
    expect(key.prefix).toBe(key.plaintext.slice(0, 8));
    expect(key.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(key.hash).not.toBe(key.plaintext);
    expect(key.id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    const other = generateApiKey();
    expect(other.plaintext).not.toBe(key.plaintext);
    expect(other.hash).not.toBe(key.hash);
  });
});

describe("tiers", () => {
  it("pins the documented tier bounds", () => {
    expect(TIER_BOUNDS).toEqual({
      Bronze: 0,
      Silver: 500,
      Gold: 2000,
      Platinum: 5000,
    });
  });

  it("assigns tiers at and around every boundary", () => {
    expect(tierForPoints(0)).toBe("Bronze");
    expect(tierForPoints(499)).toBe("Bronze");
    expect(tierForPoints(500)).toBe("Silver");
    expect(tierForPoints(1999)).toBe("Silver");
    expect(tierForPoints(2000)).toBe("Gold");
    expect(tierForPoints(4999)).toBe("Gold");
    expect(tierForPoints(5000)).toBe("Platinum");
    expect(tierForPoints(100000)).toBe("Platinum");
  });

  it("computes progress toward the next tier", () => {
    expect(tierProgress(0)).toEqual({ tier: "Bronze", next: "Silver", pointsToNext: 500 });
    expect(tierProgress(450)).toEqual({ tier: "Bronze", next: "Silver", pointsToNext: 50 });
    expect(tierProgress(1500)).toEqual({ tier: "Silver", next: "Gold", pointsToNext: 500 });
    expect(tierProgress(5000)).toEqual({ tier: "Platinum", next: null, pointsToNext: null });
  });

  it("detects tier changes exactly on boundary crossings", () => {
    expect(tierChanged(450, 499)).toBe(false);
    expect(tierChanged(499, 500)).toBe(true);
    expect(tierChanged(1999, 2000)).toBe(true);
    expect(tierChanged(4999, 5000)).toBe(true);
    expect(tierChanged(6000, 7000)).toBe(false);
  });
});

describe("rewards.computeAward", () => {
  it("awards defaults 10 / 20 per the documented rules", () => {
    expect(computeAward({ valid: true, duplicateWindow: false, recyclingEligible: false })).toBe(10);
    expect(computeAward({ valid: true, duplicateWindow: false, recyclingEligible: true })).toBe(30);
    expect(computeAward({ valid: false, duplicateWindow: false, recyclingEligible: true })).toBe(0);
    expect(computeAward({ valid: true, duplicateWindow: true, recyclingEligible: false })).toBe(0);
    expect(computeAward({ valid: true, duplicateWindow: true, recyclingEligible: true })).toBe(0);
    expect(
      computeAward({
        valid: true,
        duplicateWindow: false,
        recyclingEligible: false,
        pointsPerScan: 7,
        recyclingBonus: 3,
      }),
    ).toBe(7);
    expect(
      computeAward({
        valid: true,
        duplicateWindow: false,
        recyclingEligible: true,
        pointsPerScan: 7,
        recyclingBonus: 3,
      }),
    ).toBe(10);
  });
});

describe("geo", () => {
  const lagos = { lat: 6.4550, lng: 3.3841 };
  const nearby = { lat: 6.4560, lng: 3.3850 };
  const far = { lat: 6.9, lng: 3.4 };

  it("haversine is symmetric, zero only for equal points, and computes distance", () => {
    expect(haversineKm(lagos, lagos)).toBe(0);
    expect(haversineKm(lagos, nearby)).toBeCloseTo(haversineKm(nearby, lagos), 9);
    expect(haversineKm(lagos, nearby)).toBeGreaterThan(0);
    // ~111 km per degree of latitude at the same longitude.
    expect(haversineKm({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeCloseTo(111.2, 0);
  });

  it("applies the 500 m default radius and honours custom radii", () => {
    expect(isWithinRadius(nearby, lagos)).toBe(true);
    expect(isWithinRadius(far, lagos)).toBe(false);
    expect(isWithinRadius(far, lagos, 100_000)).toBe(true);
    expect(isWithinRadius(nearby, lagos, 10)).toBe(false);
  });

  it("truncates coordinates to ~2 decimal places", () => {
    const truncated = truncateGeo({ lat: 6.4550789, lng: 3.3841212 });
    expect(truncated).toEqual({ lat: 6.46, lng: 3.38 });
    const raw = { lat: 6.4550789, lng: 3.3841212 };
    expect(`${raw.lat}`).not.toBe(`${truncated.lat}`);
    expect(truncated.lat * 100).toBeCloseTo(646, 5);
    expect(truncated.lng * 100).toBeCloseTo(338, 5);
  });
});

describe("password policy", () => {
  it("accepts compliant passwords", () => {
    expect(validatePassword("Str0ng!Pass")).toEqual({ ok: true });
    expect(validatePassword("Abcdef1!x")).toEqual({ ok: true });
  });

  it("rejects boundary lengths and single-constraint violations", () => {
    expect(validatePassword("Ab1!xyz").ok).toBe(false); // 7 chars
    expect(validatePassword("Ab1!xyzw").ok).toBe(true); // 8 chars
    expect(validatePassword("abcdef1!g").reason).toBeDefined(); // no uppercase
    expect(validatePassword("ABCDEF1!G").reason).toBeDefined(); // no lowercase
    expect(validatePassword("Abcdefg!h").reason).toBeDefined(); // no digit
    expect(validatePassword("Abcdefg1h").reason).toBeDefined(); // no special
    expect(validatePassword("").ok).toBe(false);
  });
});
