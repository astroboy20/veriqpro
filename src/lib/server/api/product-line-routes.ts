/**
 * Product-line route factories (Task 7.1; Requirements 2.1, 2.3, 2.4, 3.3,
 * 6.7, 7.6, 8.1, 8.5).
 *
 * Route files under `src/app/api/v1/product-lines/**` are thin adapters that
 * delegate here; the factories therefore stay unit-testable with injected
 * request-auth resolvers and repository/storage seams.
 *
 * Behaviour:
 * - `GET`    list / `POST` create / detail read / `PATCH` update /
 *   `DELETE` soft-delete, all under per-manufacturer RBAC (session or API
 *   key; the repositories apply explicit ownership filters alongside RLS).
 * - Duplicate (manufacturer_id, name) attempts surface Postgres 23505 which
 *   the repository translates to `PRODUCT_LINE_DUPLICATE_NAME` (409).
 * - `PATCH` carries counterfeit-threshold updates (min 2; a violating value
 *   is rejected at the Zod boundary, and a database 23514 surfaces as
 *   VALIDATION_ERROR), recycling-toggle updates (isolated per line because
 *   updates target exactly one row), and `rotateKey: true` key rotation,
 *   which runs the atomic `rotate_product_line_key` RPC so the active key and
 *   its versioned history commit in one transaction (session auth only —
 *   third-party API keys cannot rotate signing keys).
 * - Creation generates a fresh 32-byte signing key server-side (Requirement
 *   3.3); no response ever contains key material (Requirement 8.1).
 */

import { notFound, validationError } from "@/lib/core/errors";
import {
  createProductLineRequestSchema,
  productLineParamsSchema,
  updateProductLineRequestSchema,
  updateThresholdRequestSchema,
} from "@/lib/server/api/schemas";
import {
  parseJsonBody,
  parseParams,
  withApi,
} from "@/lib/server/api/with-api";
import { toProductLineDetail, toProductLineDetails } from "@/lib/server/api/product-line-dto";
import type { ManufacturerRequestContext } from "@/lib/server/api/request-auth";
import { requireManufacturerRequest } from "@/lib/server/api/request-auth";
import { generateEncryptionKey } from "@/lib/server/crypto/keys";

/** Resolved auth context (repositories + storage) carried by factories. */
export type ProductLineRouteContext = ManufacturerRequestContext;

/* ------------------------------------------------------------------ */
/* Dependency seams (mockable in unit tests)                           */
/* ------------------------------------------------------------------ */

export interface ProductLineRouteDeps {
  /** Default: session-or-API-key resolution over Supabase repositories. */
  authenticate?: (request: Request) => Promise<ManufacturerRequestContext>;
  /** Route-level signing-key generator override (deterministic tests). */
  generateKey?: () => string;
}

/** Extract `:id` params from the App Router context (Promise-shaped). */
export async function productLineIdFrom(

  context: { params?: Promise<Record<string, string | string[] | undefined>> },
): Promise<string> {
  const parsed = await parseParams(
    { params: context.params },
    productLineParamsSchema,
  );
  return parsed.id;
}

/* ------------------------------------------------------------------ */
/* List / create                                                       */
/* ------------------------------------------------------------------ */

/** `GET /api/v1/product-lines` — the caller's own lines only (Req 2.2/8.5). */
export function createListProductLinesRoute(deps: ProductLineRouteDeps = {}) {
  return withApi(async (request: Request) => {
    const auth = await (deps.authenticate ?? requireManufacturerRequest)(request);
    const lines = await auth.repositories.productLines.listForManufacturer(
      auth.manufacturerId,
    );
    // Exact code counts are ownership-filtered through the codes repository
    // (Req 2.5/8.5): the count query itself carries the manufacturer scope.
    return toProductLineDetails(lines, auth.storage, (lineId) =>
      auth.repositories.codes.countForProductLine(lineId, auth.manufacturerId),
    );
  });
}

/** `POST /api/v1/product-lines` — create with fresh signing key (Req 2.3/3.3). */
export function createCreateProductLineRoute(deps: ProductLineRouteDeps = {}) {
  return withApi(
    async (request: Request) => {
      const auth = await (deps.authenticate ?? requireManufacturerRequest)(request);
      const body = await parseJsonBody(
        request,
        createProductLineRequestSchema,
      );
      const generateKey = deps.generateKey ?? generateEncryptionKey;
      const created = await auth.repositories.productLines.create({
        manufacturerId: auth.manufacturerId,
        name: body.name,
        unitSize: body.unitSize,
        imageUrl: body.imageUrl,
        encryptionKey: generateKey(),
      });
      const detail = await toProductLineDetail(
        created,
        auth.storage,
        await auth.repositories.codes.countForProductLine(
          created.id,
          auth.manufacturerId,
        ),
      );
      return new Response(JSON.stringify({ data: detail }), {
        status: 201,
        headers: { "content-type": "application/json", "cache-control": "no-store" },
      });
    },
  );
}

/* ------------------------------------------------------------------ */
/* Detail / update / delete                                            */
/* ------------------------------------------------------------------ */

/** `GET /api/v1/product-lines/:id` — owned detail incl. exact code count. */
export function createGetProductLineRoute(deps: ProductLineRouteDeps = {}) {
  return withApi(
    async (
      request: Request,
      context: { params?: Promise<Record<string, string | string[] | undefined>> },
    ) => {
      const auth = await (deps.authenticate ?? requireManufacturerRequest)(request);
      const id = await productLineIdFrom(context);
      const line = await auth.repositories.productLines.findOwned(
        id,
        auth.manufacturerId,
      );
      if (!line) throw notFound("Product line not found.");
      return toProductLineDetail(
        line,
        auth.storage,
        await auth.repositories.codes.countForProductLine(
          line.id,
          auth.manufacturerId,
        ),
      );
    },
  );
}

/**
 * `PATCH /api/v1/product-lines/:id` — update name/unit size/image URL,
 * counterfeit threshold (min 2, Req 6.7), recycling toggle (isolated per
 * line, Req 7.6), and `rotateKey: true` signing-key rotation (session auth
 * only; atomic RPC keeps old codes verifiable, Req 3.3/8.1).
 */
export function createUpdateProductLineRoute(deps: ProductLineRouteDeps = {}) {
  return withApi(
    async (
      request: Request,
      context: { params?: Promise<Record<string, string | string[] | undefined>> },
    ) => {
      const auth = await (deps.authenticate ?? requireManufacturerRequest)(request);
      const id = await productLineIdFrom(context);
      const body = await parseJsonBody(
        request,
        updateProductLineRequestSchema,
      );

      if (body.rotateKey === true) {
        if (auth.authKind !== "session") {
          throw validationError(
            "Signing-key rotation is only available to signed-in sessions.",
          );
        }
        const generateKey = deps.generateKey ?? generateEncryptionKey;
        const rotated = await auth.repositories.productLines.rotateKeyOwned(id, auth.manufacturerId, {
          newKey: generateKey(),
        });
        const { rotateKey: _rotateKey, ...patch } = body;
        const hasOtherUpdates =
          patch.name !== undefined ||
          patch.unitSize !== undefined ||
          patch.imageUrl !== undefined ||
          patch.counterfeitThreshold !== undefined ||
          patch.recyclingEnabled !== undefined;
        const updated = hasOtherUpdates
          ? await auth.repositories.productLines.updateOwned(
              id,
              auth.manufacturerId,
              patch,
            )
          : rotated;
        const detail = await toProductLineDetail(
          updated,
          auth.storage,
          await auth.repositories.codes.countForProductLine(
            id,
            auth.manufacturerId,
          ),
        );
        // Rotation confirms through keyVersion alone (no key material).
        return { ...detail, keyVersion: updated.keyVersion };
      }

      const { rotateKey: _rotateKey, ...patch } = body;
      const keys = Object.keys(patch);
      const updated =
        keys.filter((key) => (patch as Record<string, unknown>)[key] !== undefined)
          .length > 0
          ? await auth.repositories.productLines.updateOwned(
              id,
              auth.manufacturerId,
              patch,
            )
          : await auth.repositories.productLines.findOwned(id, auth.manufacturerId).then(
              (line) => {
                if (!line) throw notFound("Product line not found.");
                return line;
              },
            );
      const detail = await toProductLineDetail(
        updated,
        auth.storage,
        await auth.repositories.codes.countForProductLine(
          id,
          auth.manufacturerId,
        ),
      );
      return detail;
    },
  );
}

/** `DELETE /api/v1/product-lines/:id` — soft delete an owned line. */
export function createDeleteProductLineRoute(deps: ProductLineRouteDeps = {}) {
  return withApi(
    async (
      request: Request,
      context: { params?: Promise<Record<string, string | string[] | undefined>> },
    ) => {
      const auth = await (deps.authenticate ?? requireManufacturerRequest)(request);
      const id = await productLineIdFrom(context);
      await auth.repositories.productLines.softDeleteOwned(
        id,
        auth.manufacturerId,
      );
      return { deleted: true };
    },
  );
}

/** Zod re-export consumed by threshold-composed tests. */
export const thresholdSchema = updateThresholdRequestSchema;
