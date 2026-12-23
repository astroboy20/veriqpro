/**
 * QR-code route factories (Task 8.1; Requirements 3.1, 3.2, 3.3, 3.5, 3.6,
 * 3.7, 9.3, 8.1).
 *
 * Route files under `src/app/api/v1/codes/**` are thin adapters delegating
 * here; factories stay unit-testable with injected auth/serial seams,
 * mirroring `product-line-routes.ts`.
 *
 * Behaviour:
 * - Single generation (`POST /api/v1/codes`): ownership check on the product
 *   line (foreign lines surface NOT_FOUND and nothing is persisted), Zod
 *   validation incl. manufacturedOn <= expiresOn ordering, payload build
 *   (productId, batch, dates, fresh serial), HMAC-SHA256 signature under the
 *   line's active signing key, persistence through the insert_code_unique
 *   RPC with serial-collision retry (<=3).
 * - Bulk generation (`POST /api/v1/codes/bulk`): same validation, capped at
 *   MAX_BULK_CODES (1,000); requests above the cap fail with
 *   BULK_LIMIT_EXCEEDED before any persistence so partial batches cannot
 *   occur. All generated payloads are returned (Req 9.3).
 * - Listing (`GET /api/v1/codes?productLineId=`): ownership-checked read of
 *   the caller's own codes for one of their product lines.
 * - Key material NEVER appears in any response: DTOs are built structurally
 *   from allow-listed fields and tokens carry only payload+signature
 *   (Req 8.1/3.3).
 */

import { canonicalize, encodePayload, type QrPayload } from "@/lib/core/qr-payload";
import { signPayload } from "@/lib/core/crypto-sign";
import { generateSerial } from "@/lib/core/tokens";
import type {
  Code,
  CodeDto,
  GenerateCodeRequest,
  ULID,
} from "@/lib/core/types";
import { bulkLimitExceeded, notFound } from "@/lib/core/errors";
import {
  generateBulkCodesRequestSchema,
  generateCodeRequestSchema,
  listCodesQuerySchema,
} from "@/lib/server/api/schemas";
import { parseJsonBody, parseQuery, withApi } from "@/lib/server/api/with-api";
import type { ManufacturerRequestContext } from "@/lib/server/api/request-auth";
import { requireManufacturerRequest } from "@/lib/server/api/request-auth";
import type { NewCodeInput } from "@/lib/server/repositories/codes";

/** Bulk generation cap (Requirement 9.3). */
export const MAX_BULK_CODES = 1_000;

/** Auth context carried by the codes route factories. */
export type CodesRouteContext = ManufacturerRequestContext;

/* ------------------------------------------------------------------ */
/* Dependency seams (mockable in unit tests)                           */
/* ------------------------------------------------------------------ */

export interface CodesRouteDeps {
  /** Default: session-or-API-key resolution over Supabase repositories. */
  authenticate?: (request: Request) => Promise<ManufacturerRequestContext>;
  /** Serial generator override (deterministic tests). */
  generateSerial?: () => string;
}

/** Serial factory honouring the deps override. */
function nextSerial(deps: CodesRouteDeps): string {
  return (deps.generateSerial ?? generateSerial)();
}

/** One generated code's signing material (canonical, signature, token). */
export interface CodeGenerationDraft {
  productLineId: ULID;
  batch: string;
  manufacturedOn: string;
  expiresOn: string;
  serial: string;
  payloadCanonical: string;
  signature: string;
  /** QR-facing token (base64url payload JSON + "." + signature). */
  token: string;
}

/** Draft -> repository insert material (serial/signature stay paired). */
function toInsertInput(
  manufacturerId: string,
  draft: CodeGenerationDraft,
  keyVersion: number,
  signingKey: string,
): NewCodeInput {
  return {
    manufacturerId,
    productLineId: draft.productLineId,
    batch: draft.batch,
    manufacturedOn: draft.manufacturedOn,
    expiresOn: draft.expiresOn,
    payloadCanonical: draft.payloadCanonical,
    signature: draft.signature,
    keyVersion,
    serial: draft.serial,
    signingKey,
  };
}

/**
 * Build one signed draft: payload (productId = product line id), canonical
 * serialization, HMAC signature under the line's active key, and the
 * QR-facing token. Pure apart from serial generation (Req 3.2/3.3).
 */
export function buildCodeDraft(
  input: GenerateCodeRequest,
  serial: string,
  activeKey: string,
): CodeGenerationDraft {
  const payload: QrPayload = {
    productId: input.productLineId,
    batch: input.batch,
    manufacturedOn: input.manufacturedOn,
    expiresOn: input.expiresOn,
    serial,
  };
  const payloadCanonical = canonicalize(payload);
  const signature = signPayload(payloadCanonical, activeKey);
  return {
    productLineId: input.productLineId,
    batch: input.batch,
    manufacturedOn: input.manufacturedOn,
    expiresOn: input.expiresOn,
    serial,
    payloadCanonical,
    signature,
    token: encodePayload(payload, signature),
  };
}

/**
 * Structurally build the client-safe DTO from allow-listed identification
 * fields plus the QR token. Canonical/signature internals stay server-side
 * (verification path only); no signing-key material is ever exposed.
 */
export function toCodeDtoWithToken(code: Code, token: string): CodeDto {
  return {
    id: code.id,
    productLineId: code.productLineId,
    serial: code.serial,
    batch: code.batch,
    manufacturedOn: code.manufacturedOn,
    expiresOn: code.expiresOn,
    keyVersion: code.keyVersion,
    createdAt: code.createdAt,
    token,
  };
}

/**
 * Response DTO for a persisted code. Uses the drafted token when the stored
 * serial survived the unique-index insert; when the repository regenerated
 * the serial during collision retry, rebuilds the token from the persisted
 * signature/canonical so the emitted QR payload always verifies.
 */
function dtoFor(
  code: Code,
  draft: CodeGenerationDraft | undefined,
  activeKey: string,
): CodeDto {
  if (draft && draft.serial === code.serial) {
    return toCodeDtoWithToken(code, draft.token);
  }
  const payload: QrPayload = {
    productId: code.productLineId,
    batch: code.batch,
    manufacturedOn: code.manufacturedOn,
    expiresOn: code.expiresOn,
    serial: code.serial,
  };
  const canonical = canonicalize(payload);
  const signature =
    code.signature && code.signature.length > 0
      ? code.signature
      : signPayload(canonical, activeKey);
  return toCodeDtoWithToken(code, encodePayload(payload, signature));
}

/** JSON response helper with the shared no-store headers. */
function created(payload: unknown): Response {
  return new Response(JSON.stringify({ data: payload }), {
    status: 201,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

/* ------------------------------------------------------------------ */
/* Single generation                                                   */
/* ------------------------------------------------------------------ */

/** `POST /api/v1/codes` — generate exactly one signed code (Req 3.1–3.3). */
export function createGenerateCodeRoute(deps: CodesRouteDeps = {}) {
  return withApi(async (request: Request) => {
    const auth = await (deps.authenticate ?? requireManufacturerRequest)(request);
    const body = await parseJsonBody(request, generateCodeRequestSchema);

    // Ownership check on the product line (Req 3.6): foreign/missing lines
    // surface NOT_FOUND and nothing is persisted.
    const line = await auth.repositories.productLines.findOwned(
      body.productLineId,
      auth.manufacturerId,
    );
    if (!line) throw notFound("Product line not found.");

    const draft = buildCodeDraft(body, nextSerial(deps), line.encryptionKey);
    const inserted = await auth.repositories.codes.insert(
      toInsertInput(auth.manufacturerId, draft, line.keyVersion, line.encryptionKey),
    );
    return created(dtoFor(inserted, draft, line.encryptionKey));
  });
}

/* ------------------------------------------------------------------ */
/* Bulk generation                                                     */
/* ------------------------------------------------------------------ */

/** `POST /api/v1/codes/bulk` — up to 1,000 codes; all payloads returned (Req 9.3). */
export function createGenerateBulkCodesRoute(deps: CodesRouteDeps = {}) {
  return withApi(async (request: Request) => {
    const auth = await (deps.authenticate ?? requireManufacturerRequest)(request);
    const body = await parseJsonBody(request, generateBulkCodesRequestSchema);

    // Quantity above 1,000 fails with BULK_LIMIT_EXCEEDED before ANY
    // persistence (Req 9.3).
    if (body.quantity > MAX_BULK_CODES) {
      throw bulkLimitExceeded();
    }

    const line = await auth.repositories.productLines.findOwned(
      body.productLineId,
      auth.manufacturerId,
    );
    if (!line) throw notFound("Product line not found.");

    const drafts: CodeGenerationDraft[] = [];
    const usedSerials = new Set<string>();
    for (let index = 0; index < body.quantity; index += 1) {
      let serial = nextSerial(deps);
      while (usedSerials.has(serial)) {
        serial = nextSerial(deps);
      }
      usedSerials.add(serial);
      drafts.push(buildCodeDraft(body, serial, line.encryptionKey));
    }

    const inserted = await auth.repositories.codes.insertMany(
      drafts.map((draft) =>
        toInsertInput(
          auth.manufacturerId,
          draft,
          line.keyVersion,
          line.encryptionKey,
        ),
      ),
    );

    const draftBySerial = new Map(drafts.map((draft) => [draft.serial, draft]));
    const dtos = inserted.map((code) =>
      dtoFor(code, draftBySerial.get(code.serial), line.encryptionKey),
    );
    return created(dtos);
  });
}

/* ------------------------------------------------------------------ */
/* Listing                                                             */
/* ------------------------------------------------------------------ */

/** `GET /api/v1/codes?productLineId=` — the caller's own codes only (Req 3.5/8.5). */
export function createListCodesRoute(deps: CodesRouteDeps = {}) {
  return withApi(async (request: Request) => {
    const auth = await (deps.authenticate ?? requireManufacturerRequest)(request);
    const query = parseQuery(request, listCodesQuerySchema);

    // Ownership check: foreign/missing product lines appear as NOT_FOUND, and
    // the list query itself carries the manufacturer scope (Req 3.6/8.5).
    const line = await auth.repositories.productLines.findOwned(
      query.productLineId,
      auth.manufacturerId,
    );
    if (!line) throw notFound("Product line not found.");

    const { codes } = await auth.repositories.codes.listForProductLine({
      productLineId: query.productLineId,
      manufacturerId: auth.manufacturerId,
      page: query.page,
      pageSize: query.pageSize,
    });
    return { codes };
  });
}
