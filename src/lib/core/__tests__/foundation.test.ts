/**
 * Feature: veri-q-pro
 * Foundation sanity test: verifies the Vitest alias resolution (@/ -> src/),
 * fast-check property execution, and the shared error taxonomy invariants.
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";

import { ApiError, ERROR_STATUS, errorToJson } from "@/lib/core/errors";
import type { ApiErrorEnvelope } from "@/lib/core/errors";
import type { ManufacturerDto, ProductLineDto, TierProgress } from "@/lib/core/types";
import { getServerEnv, MissingEnvError, resetServerEnvCache } from "@/lib/server/env";

const ERROR_CODES = Object.keys(ERROR_STATUS) as Array<keyof typeof ERROR_STATUS>;

describe("foundation: alias resolution and core modules", () => {
  it("imports shared core modules through the @/ alias", () => {
    expect(ERROR_CODES.length).toBe(15);
    expect(typeof ApiError).toBe("function");
  });

  it("compiles shared DTO types (client-safe shapes carry no secret fields)", () => {
    const manufacturer: ManufacturerDto = {
      id: "01JTESTMANUFACTURER0",
      holderName: "Ada",
      holderEmail: "ada@example.com",
      companyName: "Acme",
      companyEmail: "info@acme.example",
      address: "1 Main St",
      city: "Lagos",
      country: "Nigeria",
      industryType: "FMCG",
      companySize: "50-200",
      yearEstablished: 2020,
      website: null,
      description: null,
      logoUrl: null,
      status: "PENDING",
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    const productLine: ProductLineDto = {
      id: "01JTESTPRODUCTLINE0",
      manufacturerId: manufacturer.id,
      name: "Malt Drink 50cl",
      unitSize: "50cl",
      imageUrl: "https://cdn.example.com/malt.png",
      keyVersion: 1,
      counterfeitThreshold: 5,
      recyclingEnabled: false,
      createdAt: manufacturer.createdAt,
    };
    const progress: TierProgress = {
      tier: "Silver",
      next: "Gold",
      pointsToNext: 1500,
    };
    expect(manufacturer.holderName).toBe("Ada");
    // @ts-expect-error passwordHash must not exist on the client-safe DTO
    manufacturer.passwordHash;
    // @ts-expect-error encryptionKey must not exist on the client-safe DTO
    productLine.encryptionKey;
    expect(progress.next).toBe("Gold");
  });

  it("ApiError exposes code, status, and the JSON error envelope", () => {
    const err = new ApiError("OTP_LOCKED_OUT", "Too many attempts.");
    expect(err.code).toBe("OTP_LOCKED_OUT");
    expect(err.status).toBe(429);
    expect(err.message).toBe("Too many attempts.");
    const envelope: ApiErrorEnvelope = err.toJson();
    expect(envelope.error.code).toBe("OTP_LOCKED_OUT");
    expect(envelope.error.message).toBe("Too many attempts.");
  });

  it("errorToJson serializes unknown values into envelope-shaped output", () => {
    const envelope = errorToJson(new Error("boom"));
    expect(typeof envelope.error.code).toBe("string");
    expect(envelope.error.code.length).toBeGreaterThan(0);
    expect(envelope.error.message).toBe("boom");
  });

  it("env guard throws MissingEnvError listing all missing variable names", () => {
    resetServerEnvCache();
    for (const key of [
      "SESSION_SECRET",
      "OTP_SECRET",
      "SUPABASE_URL",
      "SUPABASE_SERVICE_ROLE_KEY",
      "SUPABASE_ANON_KEY",
    ] as const) {
      delete process.env[key];
    }
    try {
      getServerEnv();
      throw new Error("expected getServerEnv to throw");
    } catch (error) {
      const missingError = error as MissingEnvError;
      expect(missingError.name).toBe("MissingEnvError");
      // Every REQUIRED server secret is named; RESEND_API_KEY is optional and
      // therefore deliberately absent from the fail-fast list.
      for (const key of [
        "SESSION_SECRET",
        "OTP_SECRET",
        "SUPABASE_URL",
        "SUPABASE_SERVICE_ROLE_KEY",
        "SUPABASE_ANON_KEY",
      ]) {
        expect(missingError.message).toContain(key);
      }
      expect(missingError.missing).not.toContain("RESEND_API_KEY");
    }
    process.env.SESSION_SECRET = "test-session-secret";
    process.env.OTP_SECRET = "test-otp-secret";
    process.env.SUPABASE_URL = "https://test.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
    process.env.SUPABASE_ANON_KEY = "test-anon-key";
    process.env.RESEND_API_KEY = "test-resend-key";
    resetServerEnvCache();
    expect(getServerEnv().SESSION_SECRET).toBe("test-session-secret");
    resetServerEnvCache();
  });
});

describe("foundation: fast-check property over the error taxonomy", () => {
  // Feature: veri-q-pro — sanity property: every documented error code maps
  // to a valid HTTP status and round-trips through the JSON envelope.
  it(
    "every ApiError code maps to a plausible HTTP status and envelope-round-trips",
    () =>
      fc.assert(
        fc.property(fc.integer({ min: 0, max: ERROR_CODES.length - 1 }), fc.string({ minLength: 1, maxLength: 64 }), (index, message) => {
          const code = ERROR_CODES[index];
          const status = ERROR_STATUS[code];
          expect(status).toBeGreaterThanOrEqual(400);
          expect(status).toBeLessThanOrEqual(599);
          const err = new ApiError(code, message);
          expect(err.status).toBe(status);
          expect(err.code).toBe(code);
          expect(err.toJson()).toEqual({ error: { code, message } });
        }),
        { numRuns: 100 },
      ),
  );
});
