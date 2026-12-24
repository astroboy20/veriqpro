/**
 * Feature: veri-q-pro — property-based tests over the pure domain core
 * (Task 15 subset: properties whose oracles live entirely in `src/lib/core`).
 * Each test is tagged with its design property number.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  canonicalize,
  decodeToken,
  encodePayload,
  type QrPayload,
} from "@/lib/core/qr-payload";
import { signPayload, verifySignature } from "@/lib/core/crypto-sign";
import { generateApiKey, generateSerial } from "@/lib/core/tokens";
import { computeAward } from "@/lib/core/rewards";
import { haversineKm, isWithinRadius, truncateGeo } from "@/lib/core/geo";
import { validatePassword } from "@/lib/core/password";
import { TIER_BOUNDS, tierChanged, tierForPoints, tierProgress } from "@/lib/core/tiers";
import type { Tier } from "@/lib/core/types";

const SERIAL_CHARS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ".split("");
const serialArb = fc
  .array(fc.constantFrom(...SERIAL_CHARS), { minLength: 26, maxLength: 26 })
  .map((chars) => chars.join(""));

const payloadArb: fc.Arbitrary<QrPayload> = fc.record({
  productId: fc.string({ minLength: 1, maxLength: 16 }),
  batch: fc.string({ minLength: 1, maxLength: 16 }),
  manufacturedOn: fc.constantFrom("2026-01-01", "2026-01-01T00:00:00.000Z"),
  expiresOn: fc.constantFrom("2027-06-30", "2027-06-30T00:00:00.000Z"),
  serial: serialArb,
});

const keyArb = fc.string({ minLength: 1, maxLength: 32 });

describe("Property 1: QR payload codec round trip with tamper resistance", () => {
  it("round-trips, signs deterministically, is key-sensitive, and rejects any single-field mutation", () => {
    fc.assert(
      fc.property(payloadArb, keyArb, keyArb, (payload, key, otherKey) => {
        const canonical = canonicalize(payload);
        const sig = signPayload(canonical, key);

        // Round trip + determinism.
        const decoded = decodeToken(encodePayload(payload, sig));
        expect(decoded?.payload).toEqual(payload);
        expect(decoded?.sig).toBe(sig);
        expect(signPayload(canonical, key)).toBe(sig);
        expect(verifySignature(canonical, sig, key)).toBe(true);

        // Key sensitivity (for distinct keys, possibly a rotated version).
        if (otherKey !== key) {
          expect(verifySignature(canonical, sig, otherKey)).toBe(false);
        }

        // Tamper resistance: mutating any single field breaks verification.
        const fields = ["productId", "batch", "manufacturedOn", "expiresOn", "serial"] as const;
        for (const field of fields) {
          const mutated = { ...payload, [field]: `${payload[field]}X` };
          expect(verifySignature(canonicalize(mutated), sig, key)).toBe(false);
        }
      }),
      { numRuns: 200 },
    );
  });
});

describe("Property 2 (generation half): serial uniqueness and charset", () => {
  it("generates pairwise-distinct, non-empty, unambiguous-alphabet serials", () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 300 }), (n) => {
        const serials = Array.from({ length: n }, () => generateSerial());
        expect(new Set(serials).size).toBe(n);
        for (const serial of serials) {
          expect(serial).toMatch(/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{26}$/);
        }
      }),
      { numRuns: 100 },
    );
  });
});

describe("Property 6 (pure half): award computation rule", () => {
  it("awards standard points for valid non-duplicate scans, adds the bonus when eligible, zero otherwise", () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 100 }),
        (valid, duplicateWindow, recyclingEligible, pointsPerScan, recyclingBonus) => {
          const expected =
            !valid || duplicateWindow
              ? 0
              : pointsPerScan + (recyclingEligible ? recyclingBonus : 0);
          expect(
            computeAward({ valid, duplicateWindow, recyclingEligible, pointsPerScan, recyclingBonus }),
          ).toBe(expected);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("defaults to 10 authentication points and a 20-point recycling bonus", () => {
    expect(computeAward({ valid: true, duplicateWindow: false, recyclingEligible: false })).toBe(10);
    expect(computeAward({ valid: true, duplicateWindow: false, recyclingEligible: true })).toBe(30);
  });
});

describe("Property 7 (tier half): tier bounds, monotonicity, and progress arithmetic", () => {
  const expectedTier = (points: number): Tier =>
    points >= TIER_BOUNDS.Platinum
      ? "Platinum"
      : points >= TIER_BOUNDS.Gold
        ? "Gold"
        : points >= TIER_BOUNDS.Silver
          ? "Silver"
          : "Bronze";
  const ORDER: Record<Tier, number> = { Bronze: 0, Silver: 1, Gold: 2, Platinum: 3 };

  it("pins the documented boundaries", () => {
    expect(tierForPoints(499)).toBe("Bronze");
    expect(tierForPoints(500)).toBe("Silver");
    expect(tierForPoints(1999)).toBe("Silver");
    expect(tierForPoints(2000)).toBe("Gold");
    expect(tierForPoints(4999)).toBe("Gold");
    expect(tierForPoints(5000)).toBe("Platinum");
  });

  it("matches the bounds oracle, is monotone, and reports correct progress", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 20_000 }),
        fc.integer({ min: 0, max: 20_000 }),
        (points, delta) => {
          expect(tierForPoints(points)).toBe(expectedTier(points));

          const progress = tierProgress(points);
          expect(progress.tier).toBe(expectedTier(points));
          if (progress.tier === "Platinum") {
            expect(progress.next).toBeNull();
            expect(progress.pointsToNext).toBeNull();
          } else {
            expect(progress.next).not.toBeNull();
            expect(points + (progress.pointsToNext ?? -1)).toBe(
              TIER_BOUNDS[progress.next!],
            );
          }

          // Monotonicity + tier-change flagging over an upward delta.
          expect(ORDER[tierForPoints(points + delta)]).toBeGreaterThanOrEqual(
            ORDER[tierForPoints(points)],
          );
          expect(tierChanged(points, points + delta)).toBe(
            tierForPoints(points) !== tierForPoints(points + delta),
          );
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe("Property 9: password policy acceptance/rejection is exact", () => {
  it("accepts exactly strings with length ≥ 8 and all four character classes", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 24 }), (pw) => {
        const oracle =
          pw.length >= 8 &&
          /[A-Z]/.test(pw) &&
          /[a-z]/.test(pw) &&
          /\d/.test(pw) &&
          /[^A-Za-z0-9]/.test(pw);
        expect(validatePassword(pw).ok).toBe(oracle);
      }),
      { numRuns: 300 },
    );
  });
});

describe("Property 14 (pure half): recycling proximity geometry", () => {
  const pointArb = fc.record({
    lat: fc.double({ min: -90, max: 90, noNaN: true }),
    lng: fc.double({ min: -180, max: 180, noNaN: true }),
  });

  it("haversine is symmetric, zero for equal points, and within-radius matches the 500m predicate", () => {
    fc.assert(
      fc.property(pointArb, pointArb, (a, b) => {
        expect(haversineKm(a, b)).toBeCloseTo(haversineKm(b, a), 9);
        expect(haversineKm(a, a)).toBe(0);
        expect(isWithinRadius(a, b)).toBe(haversineKm(a, b) * 1000 <= 500);
      }),
      { numRuns: 200 },
    );
  });
});

describe("Property 18 (pure half): geo truncation precision", () => {
  it("stores only ~2-decimal coordinates within rounding distance of the raw value", () => {
    fc.assert(
      fc.property(
        fc.double({ min: -90, max: 90, noNaN: true }),
        fc.double({ min: -180, max: 180, noNaN: true }),
        (lat, lng) => {
          const truncated = truncateGeo({ lat, lng });
          for (const [raw, value] of [
            [lat, truncated.lat],
            [lng, truncated.lng],
          ] as const) {
            expect(Math.abs(value * 100 - Math.round(value * 100))).toBeLessThan(1e-9);
            expect(Math.abs(value - raw)).toBeLessThanOrEqual(0.0051);
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe("Property 19: API key uniqueness and hash distinctness", () => {
  it("plaintexts and hashes are pairwise distinct and a hash never equals its plaintext", () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 200 }), (n) => {
        const keys = Array.from({ length: n }, () => generateApiKey());
        expect(new Set(keys.map((k) => k.plaintext)).size).toBe(n);
        expect(new Set(keys.map((k) => k.hash)).size).toBe(n);
        for (const key of keys) {
          expect(key.hash).not.toBe(key.plaintext);
          expect(key.plaintext.startsWith("vqk_")).toBe(true);
          expect(key.prefix).toBe(key.plaintext.slice(0, 8));
        }
      }),
      { numRuns: 100 },
    );
  });
});
