/**
 * Shared Zod boundary schemas for `/api/v1` request bodies and queries
 * (Task 5.1; Requirements 8.6, 9.5).
 *
 * These schemas mirror the request DTOs in `src/lib/core/types.ts` so every
 * route handler validates through `parseJsonBody`/`parseQuery` with one
 * authoritative definition instead of hand-rolled checks. The client-side
 * register form mirrors `passwordSchema` for inline field errors. Handlers
 * derive narrower schemas (e.g. bulk quantity caps) by extending these.
 *
 * SERVER-ONLY MODULE: import exclusively from `src/app/api/**` and modules
 * under `src/lib/server/**`.
 */

import { z } from "zod";

import { passwordPolicy } from "@/lib/core/errors";
import { validatePassword } from "@/lib/core/password";

/* ------------------------------------------------------------------ */
/* Primitives                                                          */
/* ------------------------------------------------------------------ */

export const ulidSchema = z.string().trim().min(1).max(64);

/** ISO date string (creation paths accept full timestamps). */
export const isoDateSchema = z.string().trim().min(4).max(64);

/** Password policy mirror of `core/password.validatePassword` (Req 1.7). */
export const passwordSchema = z
  .string()
  .min(8)
  .max(128)
  .refine((value) => validatePassword(value).ok, {
    message: passwordPolicy().message,
  });

/* ------------------------------------------------------------------ */
/* Auth (Requirement 1.1 field set)                                     */
/* ------------------------------------------------------------------ */

export const registerRequestSchema = z.object({
  holderName: z.string().trim().min(1).max(120),
  holderEmail: z.string().trim().toLowerCase().email().max(320),
  password: passwordSchema,
  companyName: z.string().trim().min(1).max(200),
  companyEmail: z.string().trim().toLowerCase().email().max(320),
  address: z.string().trim().min(1).max(400),
  city: z.string().trim().min(1).max(120),
  country: z.string().trim().min(1).max(120),
  industryType: z.string().trim().min(1).max(120),
  companySize: z.string().trim().min(1).max(60),
  yearEstablished: z.number().int().min(1600).max(3000),
  website: z.string().trim().url().max(500).nullable().optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  logoUrl: z.string().trim().max(1000).nullable().optional(),
});

export const verifyOtpRequestSchema = z.object({
  holderEmail: z.string().trim().toLowerCase().email().max(320),
  otp: z.string().trim().regex(/^\d{6}$/),
});

export const resendOtpRequestSchema = z.object({
  holderEmail: z.string().trim().toLowerCase().email().max(320),
});

export const loginRequestSchema = z.object({
  holderEmail: z.string().trim().toLowerCase().email().max(320),
  password: z.string().min(1).max(128),
});

/* ------------------------------------------------------------------ */
/* Product lines (Requirements 2.1, 6.7)                               */
/* ------------------------------------------------------------------ */

export const createProductLineRequestSchema = z.object({
  name: z.string().trim().min(1).max(200),
  unitSize: z.string().trim().min(1).max(60),
  imageUrl: z.string().trim().min(1).max(1000),
});

export const updateProductLineRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    unitSize: z.string().trim().min(1).max(60).optional(),
    imageUrl: z.string().trim().min(1).max(1000).optional(),
    counterfeitThreshold: z.number().int().min(2).max(10_000).optional(),
    recyclingEnabled: z.boolean().optional(),
    rotateKey: z.boolean().optional(),
  })
  .refine(
    (value) =>
      Object.keys(value).some(
        (key) => (value as Record<string, unknown>)[key] !== undefined,
      ),
    { message: "At least one updatable field must be provided." },
  );

export const productLineParamsSchema = z.object({ id: ulidSchema });

export const updateThresholdRequestSchema = z.object({
  counterfeitThreshold: z.number().int().min(2).max(10_000),
});

/* ------------------------------------------------------------------ */
/* Codes (Requirements 3.1, 9.3)                                       */
/* ------------------------------------------------------------------ */

/** Dates with ordering validation: expiresOn must follow manufacturedOn. */
export const generateCodeRequestSchema = z
  .object({
    productLineId: ulidSchema,
    batch: z.string().trim().min(1).max(120),
    manufacturedOn: isoDateSchema,
    expiresOn: isoDateSchema,
  })
  .refine(
    (value) =>
      new Date(value.expiresOn).getTime() > new Date(value.manufacturedOn).getTime(),
    { message: "Expiration date must be after the manufacturing date." },
  );

/**
 * Bulk bodies are validated for structure/ordering first; the route layer
 * then enforces the documented 1,000-code cap with BULK_LIMIT_EXCEEDED (422)
 * so over-cap requests fail before any persistence (Req 9.3). The quantity
 * bound here is a defensive ceiling mirroring the same cap.
 */
export const generateBulkCodesRequestSchema = generateCodeRequestSchema.and(
  z.object({
    quantity: z.number().int().min(1).max(1_000_000),
  }),
);

export const listCodesQuerySchema = z.object({
  productLineId: ulidSchema,
  page: z.coerce.number().int().min(1).max(10_000).optional(),
  pageSize: z.coerce.number().int().min(1).max(1_000).optional(),
});

/* ------------------------------------------------------------------ */
/* Recycling / verification (Requirements 7.2, 4.x)                    */
/* ------------------------------------------------------------------ */

export const recyclingCheckInRequestSchema = z.object({
  codeSerial: z.string().trim().min(1).max(64),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
