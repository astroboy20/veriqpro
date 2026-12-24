/**
 * Feature: veri-q-pro
 * Unit tests for product-line endpoints and the product-image upload route
 * (Task 7.3). Route factories accept injected auth/repo/storage seams, so the
 * tests exercise the real handler pipelines (`withApi` envelope + Zod
 * boundary) against in-memory repository mocks.
 *
 * Validates: Requirements 2.1, 2.3, 2.4, 2.5, 3.3, 6.7, 7.6, 8.1, 8.5
 */
import { describe, expect, it } from "vitest";

import { ERROR_STATUS, notFound, productLineDuplicateName } from "@/lib/core/errors";
import type {
  ProductLine,
  ProductLineKeyHistory,
} from "@/lib/core/types";
import {
  createCreateProductLineRoute,
  createDeleteProductLineRoute,
  createGetProductLineRoute,
  createListProductLinesRoute,
  createUpdateProductLineRoute,
} from "@/lib/server/api/product-line-routes";
import { createUploadProductImageRoute } from "@/lib/server/api/product-image-upload-routes";
import type { ManufacturerRequestContext } from "@/lib/server/api/request-auth";
import {
  MAX_PRODUCT_IMAGE_BYTES,
  storagePathFor,
  type ProductImageStorage,
} from "@/lib/server/storage/product-images";

/* ------------------------------------------------------------------ */
/* In-memory repository + storage seams                                */
/* ------------------------------------------------------------------ */

const NOW = "2026-01-01T00:00:00.000Z";

/** App Router context for handlers that take no path params. */
const NO_PARAMS = { params: Promise.resolve({}) };

function makeLine(overrides: Partial<ProductLine> = {}): ProductLine {
  return {
    id: "01JLINE0000000000000000000",
    manufacturerId: "01JMFR",
    name: "Malt Drink",
    unitSize: "50cl",
    imageUrl: "product-images:01JMFR/products/abc.png",
    encryptionKey: "server-only-key-material-base64==",
    keyVersion: 1,
    counterfeitThreshold: 5,
    recyclingEnabled: false,
    createdAt: NOW,
    ...overrides,
  };
}

function makeContext(
  overrides: Partial<ManufacturerRequestContext> = {},
) {
  const lines = new Map<string, ProductLine>();
  const history: ProductLineKeyHistory[] = [];
  const codeCounts = new Map<string, number>();
  let duplicateNames = new Set<string>();
  let rotateCalls: Array<{ id: string; newKey: string }> = [];

  const productLines = {
    async listForManufacturer(manufacturerId: string) {
      return [...lines.values()].filter(
        (line) => line.manufacturerId === manufacturerId,
      );
    },
    async create(input: {
      manufacturerId: string;
      name: string;
      unitSize: string;
      imageUrl: string;
      encryptionKey: string;
    }) {
      if (duplicateNames.has(`${input.manufacturerId}|${input.name}`)) {
        // Mirrors the real repository's 23505 -> PRODUCT_LINE_DUPLICATE_NAME
        // translation (shared.ts unique-violation mapping).
        throw productLineDuplicateName();
      }
      const line = makeLine({
        id: `01JNEW${lines.size}`,
        manufacturerId: input.manufacturerId,
        name: input.name,
        unitSize: input.unitSize,
        imageUrl: input.imageUrl,
        encryptionKey: input.encryptionKey,
      });
      lines.set(line.id, line);
      duplicateNames = new Set([...duplicateNames, `${input.manufacturerId}|${input.name}`]);
      return line;
    },
    async findOwned(id: string, manufacturerId: string) {
      const line = lines.get(id);
      return line && line.manufacturerId === manufacturerId ? line : null;
    },
    async updateOwned(
      id: string,
      manufacturerId: string,
      patch: Partial<ProductLine>,
    ) {
      const line = lines.get(id);
      if (!line || line.manufacturerId !== manufacturerId) {
        throw notFound("Product line not found.");
      }
      const updated = { ...line, ...patch };
      lines.set(id, updated);
      return updated;
    },
    async softDeleteOwned(id: string, manufacturerId: string) {
      const line = lines.get(id);
      if (!line || line.manufacturerId !== manufacturerId) {
        throw notFound("Product line not found.");
      }
      lines.delete(id);
    },
    async rotateKeyOwned(
      id: string,
      manufacturerId: string,
      rotation: { newKey: string },
    ) {
      const line = lines.get(id);
      if (!line || line.manufacturerId !== manufacturerId) {
        throw notFound("Product line not found.");
      }
      history.push({
        id: `01JHIST${history.length}`,
        productLineId: id,
        keyVersion: line.keyVersion,
        encryptionKey: line.encryptionKey,
        retiredAt: NOW,
      });
      const updated = {
        ...line,
        encryptionKey: rotation.newKey,
        keyVersion: line.keyVersion + 1,
      };
      lines.set(id, updated);
      rotateCalls.push({ id, newKey: rotation.newKey });
      return updated;
    },
    async countCodes(id: string) {
      return codeCounts.get(id) ?? 0;
    },
  };

  const codes = {
    async countForProductLine(id: string, manufacturerId: string) {
      const line = lines.get(id);
      if (!line || line.manufacturerId !== manufacturerId) return 0;
      return codeCounts.get(id) ?? 0;
    },
  };

  const storage: ProductImageStorage = {
    async upload(input: {
      manufacturerId: string;
      bytes: Uint8Array;
      contentType: string;
      target?: "image" | "logo";
    }) {
      const scope = input.target === "logo" ? "logos" : "products";
      return {
        storagePath: storagePathFor(input.manufacturerId, `${scope}/obj.png`),
        bucketPath: `${input.manufacturerId}/${scope}/obj.png`,
      };
    },
    async signedUrl(storagePath: string) {
      return `https://signed.example/${encodeURIComponent(storagePath)}`;
    },
  };

  const context: ManufacturerRequestContext = {
    manufacturerId: "01JMFR",
    authKind: "session",
    repositories: {
      productLines,
      codes,
    } as unknown as ManufacturerRequestContext["repositories"],
    storage,
    ...overrides,
  };

  return {
    context,
    productLines,
    history,
    codeCounts,
    lines,
    rotateCalls: () => rotateCalls,
    seedLine: (line: ProductLine) => {
      lines.set(line.id, line);
      // Seeded lines occupy their (manufacturer, name) unique slot so duplicate
      // creates surface the 23505 -> PRODUCT_LINE_DUPLICATE_NAME path.
      duplicateNames = new Set([
        ...duplicateNames,
        `${line.manufacturerId}|${line.name}`,
      ]);
    },
  };
}

function jsonRequest(
  body: unknown,
  method = "POST",
  url = "https://app.example/api/v1/product-lines",
): Request {
  const hasBody = method !== "GET" && method !== "DELETE" && method !== "HEAD";
  return new Request(url, {
    method,
    body: hasBody
      ? typeof body === "string"
        ? body
        : JSON.stringify(body)
      : undefined,
    headers: hasBody ? { "content-type": "application/json" } : undefined,
  });
}

async function bodyOf(response: Response): Promise<Record<string, unknown>> {
  return (await response.json()) as Record<string, unknown>;
}

/* ------------------------------------------------------------------ */
/* List / detail / counts                                              */
/* ------------------------------------------------------------------ */

describe("product-line endpoints", () => {
  it("lists only the caller's lines with exact code counts and no key material", async () => {
    const env = makeContext();
    const mine = makeLine();
    const foreign = makeLine({
      id: "01JFOREIGN0000000000000000",
      manufacturerId: "01JOTHER",
      name: "Competitor Line",
    });
    env.seedLine(mine);
    env.seedLine(foreign);
    env.codeCounts.set(mine.id, 7);

    const handler = createListProductLinesRoute({
      authenticate: async () => env.context,
    });
    const response = await handler(jsonRequest(null, "GET"), NO_PARAMS);
    expect(response.status).toBe(200);
    const payload = (await bodyOf(response)) as {
      data: Array<Record<string, unknown>>;
    };
    expect(payload.data).toHaveLength(1);
    const listed = payload.data[0]!;
    expect(listed.id).toBe(mine.id);
    expect(listed.codeCount).toBe(7);
    expect(listed.imageUrl).toContain("https://signed.example/");
    expect(JSON.stringify(payload)).not.toContain("server-only-key-material");
  });

  it("rejects creates missing required fields with 422 and persists nothing", async () => {
    const env = makeContext();
    const handler = createCreateProductLineRoute({
      authenticate: async () => env.context,
      generateKey: () => "generated-key-material==",
    });
    const response = await handler(
      jsonRequest({ name: "Only Name" }),
      NO_PARAMS,
    );
    expect(response.status).toBe(ERROR_STATUS.VALIDATION_ERROR);
    const payload = (await bodyOf(response)) as {
      error: { code: string; message: string };
    };
    expect(payload.error.code).toBe("VALIDATION_ERROR");
    expect(env.lines.size).toBe(0);
  });

  it("creates with a server-generated key, returning 201 without key material", async () => {
    const env = makeContext();
    const handler = createCreateProductLineRoute({
      authenticate: async () => env.context,
      generateKey: () => "generated-key-material==",
    });
    const response = await handler(
      jsonRequest({
        name: "Malt Drink",
        unitSize: "50cl",
        imageUrl: "product-images:01JMFR/products/abc.png",
      }),
      NO_PARAMS,
    );
    expect(response.status).toBe(201);
    const payload = (await bodyOf(response)) as {
      data: Record<string, unknown>;
    };
    expect(payload.data.name).toBe("Malt Drink");
    expect(payload.data.counterfeitThreshold).toBe(5);
    expect(JSON.stringify(payload)).not.toContain("generated-key-material");
    const stored = [...env.lines.values()][0]!;
    expect(stored.encryptionKey).toBe("generated-key-material==");
    expect(stored.manufacturerId).toBe("01JMFR");
  });

  it("maps duplicate names to 409 PRODUCT_LINE_DUPLICATE_NAME and leaves state unchanged", async () => {
    const env = makeContext();
    env.seedLine(makeLine());
    const handler = createCreateProductLineRoute({
      authenticate: async () => env.context,
      generateKey: () => "generated-key-material==",
    });
    const response = await handler(
      jsonRequest({
        name: "Malt Drink",
        unitSize: "60cl",
        imageUrl: "product-images:01JMFR/products/zzz.png",
      }),
      NO_PARAMS,
    );
    expect(response.status).toBe(ERROR_STATUS.PRODUCT_LINE_DUPLICATE_NAME);
    const payload = (await bodyOf(response)) as {
      error: { code: string; message: string };
    };
    expect(payload.error.code).toBe("PRODUCT_LINE_DUPLICATE_NAME");
    // Unchanged state: still exactly one line with the original unit size.
    expect(env.lines.size).toBe(1);
    expect([...env.lines.values()][0]!.unitSize).toBe("50cl");
  });

  it("returns owned detail with the exact generated-code count", async () => {
    const env = makeContext();
    const line = makeLine();
    env.seedLine(line);
    env.codeCounts.set(line.id, 12);
    const handler = createGetProductLineRoute({
      authenticate: async () => env.context,
    });
    const response = await handler(
      new Request("https://app.example/api/v1/product-lines/01JLINE0000000000000000000", {
        method: "GET",
      }),
      { params: Promise.resolve({ id: line.id }) },
    );
    expect(response.status).toBe(200);
    const payload = (await bodyOf(response)) as {
      data: Record<string, unknown>;
    };
    expect(payload.data.name).toBe(line.name);
    expect(payload.data.unitSize).toBe("50cl");
    expect(payload.data.codeCount).toBe(12);
    expect(payload.data.imageUrl).toContain("https://signed.example/");
  });

  it("treats foreign product lines as not found (per-manufacturer RBAC)", async () => {
    const env = makeContext();
    const foreign = makeLine({
      id: "01JFOREIGN0000000000000000",
      manufacturerId: "01JOTHER",
    });
    env.seedLine(foreign);
    const handler = createGetProductLineRoute({
      authenticate: async () => env.context,
    });
    const response = await handler(
      new Request(`https://app.example/api/v1/product-lines/${foreign.id}`, {
        method: "GET",
      }),
      { params: Promise.resolve({ id: foreign.id }) },
    );
    expect(response.status).toBe(404);
    const payload = (await bodyOf(response)) as {
      error: { code: string };
    };
    expect(payload.error.code).toBe("NOT_FOUND");
  });
});

/* ------------------------------------------------------------------ */
/* PATCH: threshold / recycling / rotation                             */
/* ------------------------------------------------------------------ */

describe("product-line updates", () => {
  const patchRequest = (body: unknown, id: string) =>
    new Request(`https://app.example/api/v1/product-lines/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    });

  it("rejects counterfeit thresholds below the minimum of 2 (Req 6.7)", async () => {
    const env = makeContext();
    const line = makeLine();
    env.seedLine(line);
    const handler = createUpdateProductLineRoute({
      authenticate: async () => env.context,
    });
    const response = await handler(
      patchRequest({ counterfeitThreshold: 1 }, line.id),
      { params: Promise.resolve({ id: line.id }) },
    );
    expect(response.status).toBe(ERROR_STATUS.VALIDATION_ERROR);
    expect([...env.lines.values()][0]!.counterfeitThreshold).toBe(5);
  });

  it("updates threshold and the per-line recycling toggle in isolation (Req 7.6)", async () => {
    const env = makeContext();
    const target = makeLine();
    const other = makeLine({
      id: "01JOTHERLINE00000000000000",
      name: "Vodka",
    });
    env.seedLine(target);
    env.seedLine(other);
    const handler = createUpdateProductLineRoute({
      authenticate: async () => env.context,
    });
    const response = await handler(
      patchRequest(
        { counterfeitThreshold: 9, recyclingEnabled: true },
        target.id,
      ),
      { params: Promise.resolve({ id: target.id }) },
    );
    expect(response.status).toBe(200);
    const payload = (await bodyOf(response)) as {
      data: Record<string, unknown>;
    };
    expect(payload.data.counterfeitThreshold).toBe(9);
    expect(payload.data.recyclingEnabled).toBe(true);
    // Recycling toggle isolation (Req 7.6): the other line keeps its defaults.
    expect(env.lines.get(other.id)!.recyclingEnabled).toBe(false);
    expect(env.lines.get(other.id)!.counterfeitThreshold).toBe(5);
  });

  it("rotates keys transactionally with versioned history and no key disclosure", async () => {
    const env = makeContext();
    const line = makeLine();
    env.seedLine(line);
    env.codeCounts.set(line.id, 3);
    const handler = createUpdateProductLineRoute({
      authenticate: async () => env.context,
      generateKey: () => "rotated-key-material==",
    });
    const response = await handler(patchRequest({ rotateKey: true }, line.id), {
      params: Promise.resolve({ id: line.id }),
    });
    expect(response.status).toBe(200);
    const payload = (await bodyOf(response)) as {
      data: Record<string, unknown>;
    };
    expect(payload.data.keyVersion).toBe(2);
    expect(JSON.stringify(payload)).not.toContain("rotated-key-material");
    // History archived the retired key so previously issued codes stay verifiable.
    expect(env.history).toHaveLength(1);
    expect(env.history[0]!.keyVersion).toBe(1);
    expect(env.history[0]!.encryptionKey).toBe("server-only-key-material-base64==");
    expect(env.lines.get(line.id)!.encryptionKey).toBe("rotated-key-material==");
    expect(env.lines.get(line.id)!.keyVersion).toBe(2);
  });

  it("refuses key rotation for API-key-authenticated clients (session only)", async () => {
    const env = makeContext();
    const line = makeLine();
    env.seedLine(line);
    const handler = createUpdateProductLineRoute({
      authenticate: async () =>
        ({ ...env.context, authKind: "apiKey" }) as ManufacturerRequestContext,
    });
    const response = await handler(patchRequest({ rotateKey: true }, line.id), {
      params: Promise.resolve({ id: line.id }),
    });
    expect(response.status).toBe(ERROR_STATUS.VALIDATION_ERROR);
    expect(env.history).toHaveLength(0);
    expect(env.lines.get(line.id)!.keyVersion).toBe(1);
  });

  it("soft-deletes owned lines only", async () => {
    const env = makeContext();
    const mine = makeLine();
    const foreign = makeLine({
      id: "01JFOREIGN0000000000000000",
      manufacturerId: "01JOTHER",
    });
    env.seedLine(mine);
    env.seedLine(foreign);
    const handler = createDeleteProductLineRoute({
      authenticate: async () => env.context,
    });
    const deleted = await handler(
      new Request(`https://app.example/api/v1/product-lines/${mine.id}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: mine.id }) },
    );
    expect(deleted.status).toBe(200);
    expect(env.lines.has(mine.id)).toBe(false);

    const foreignDelete = await handler(
      new Request(`https://app.example/api/v1/product-lines/${foreign.id}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: foreign.id }) },
    );
    expect(foreignDelete.status).toBe(404);
    expect(env.lines.has(foreign.id)).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* Product image upload route                                          */
/* ------------------------------------------------------------------ */

describe("product-image upload route", () => {
  const uploadUrl = "https://app.example/api/v1/uploads/product-image";

  function multipartRequest(file: File, target?: string): Request {
    const form = new FormData();
    form.append("file", file);
    if (target) form.append("target", target);
    return new Request(uploadUrl, { method: "POST", body: form });
  }

  function pngFile(bytes: number, type = "image/png", name = "product.png"): File {
    return new File([new Uint8Array(bytes)], name, { type });
  }

  it("requires multipart form data (UPLOAD_REJECTED otherwise)", async () => {
    const env = makeContext();
    const handler = createUploadProductImageRoute({
      authenticate: async () => env.context,
    });
    const response = await handler(
      new Request(uploadUrl, {
        method: "POST",
        body: JSON.stringify({ file: "nope" }),
        headers: { "content-type": "application/json" },
      }),
      NO_PARAMS,
    );
    expect(response.status).toBe(ERROR_STATUS.UPLOAD_REJECTED);
    const payload = (await bodyOf(response)) as {
      error: { code: string; message: string };
    };
    expect(payload.error.code).toBe("UPLOAD_REJECTED");
  });

  it("rejects unsupported image types before any storage write", async () => {
    const env = makeContext();
    const handler = createUploadProductImageRoute({
      authenticate: async () => env.context,
    });
    const response = await handler(
      multipartRequest(pngFile(16, "application/octet-stream")),
      NO_PARAMS,
    );
    expect(response.status).toBe(ERROR_STATUS.UPLOAD_REJECTED);
    expect((await bodyOf(response)) as unknown).toMatchObject({
      error: { code: "UPLOAD_REJECTED" },
    });
  });

  it("rejects files above the 5 MB cap with UPLOAD_REJECTED", async () => {
    const env = makeContext();
    const handler = createUploadProductImageRoute({
      authenticate: async () => env.context,
    });
    const response = await handler(
      multipartRequest(pngFile(MAX_PRODUCT_IMAGE_BYTES + 1)),
      NO_PARAMS,
    );
    expect(response.status).toBe(ERROR_STATUS.UPLOAD_REJECTED);
  });

  it("rejects empty files", async () => {
    const env = makeContext();
    const handler = createUploadProductImageRoute({
      authenticate: async () => env.context,
    });
    const response = await handler(multipartRequest(pngFile(0)), NO_PARAMS);
    expect(response.status).toBe(ERROR_STATUS.UPLOAD_REJECTED);
  });

  it("accepts a valid image, returning the storage value and a signed URL", async () => {
    const env = makeContext();
    const handler = createUploadProductImageRoute({
      authenticate: async () => env.context,
    });
    const response = await handler(
      multipartRequest(pngFile(2048), "image"),
      NO_PARAMS,
    );
    expect(response.status).toBe(201);
    const payload = (await bodyOf(response)) as {
      data: Record<string, unknown>;
    };
    expect(payload.data.storagePath).toBe(
      "product-images:01JMFR/products/obj.png",
    );
    expect(payload.data.bucketPath).toBe("01JMFR/products/obj.png");
    expect(String(payload.data.signedUrl)).toContain("https://signed.example/");
    expect(payload.data.sizeBytes).toBe(2048);
    expect(payload.data.contentType).toBe("image/png");
    expect(JSON.stringify(payload)).not.toContain("encryption");
  });

  it("namespaces logo uploads separately from product images", async () => {
    const env = makeContext();
    const handler = createUploadProductImageRoute({
      authenticate: async () => env.context,
    });
    const response = await handler(multipartRequest(pngFile(32), "logo"), NO_PARAMS);
    expect(response.status).toBe(201);
    const payload = (await bodyOf(response)) as {
      data: Record<string, unknown>;
    };
    expect(payload.data.bucketPath).toBe("01JMFR/logos/obj.png");
  });
});
