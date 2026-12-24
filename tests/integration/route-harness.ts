/**
 * Shared in-memory harness for route-factory property/integration tests.
 * Mirrors the repository surfaces the product-line routes consume, with
 * per-manufacturer ownership semantics identical to the real repositories
 * (foreign rows behave as missing; duplicate (manufacturer, name) throws
 * the translated conflict). No network or third-party services.
 */
import { notFound, productLineDuplicateName } from "@/lib/core/errors";
import type { ProductLine, ProductLineKeyHistory } from "@/lib/core/types";
import type { ManufacturerRequestContext } from "@/lib/server/api/request-auth";
import type { ProductImageStorage } from "@/lib/server/storage/product-images";

const NOW = "2026-01-01T00:00:00.000Z";

export function makeLine(overrides: Partial<ProductLine> = {}): ProductLine {
  return {
    id: "line-1",
    manufacturerId: "mfr-a",
    name: "Malt Drink",
    unitSize: "50cl",
    imageUrl: "product-images:mfr-a/products/abc.png",
    encryptionKey: "server-only-key-material",
    keyVersion: 1,
    counterfeitThreshold: 5,
    recyclingEnabled: false,
    createdAt: NOW,
    ...overrides,
  };
}

export function makeFakeContext(manufacturerId = "mfr-a") {
  const lines = new Map<string, ProductLine>();
  const counts = new Map<string, number>();
  const history: ProductLineKeyHistory[] = [];

  const productLines = {
    async listForManufacturer(mfr: string) {
      return [...lines.values()].filter((line) => line.manufacturerId === mfr);
    },
    async create(input: {
      manufacturerId: string;
      name: string;
      unitSize: string;
      imageUrl: string;
      encryptionKey: string;
    }) {
      const duplicate = [...lines.values()].some(
        (line) => line.manufacturerId === input.manufacturerId && line.name === input.name,
      );
      if (duplicate) throw productLineDuplicateName();
      const line = makeLine({
        id: `line-${lines.size + 1}`,
        manufacturerId: input.manufacturerId,
        name: input.name,
        unitSize: input.unitSize,
        imageUrl: input.imageUrl,
        encryptionKey: input.encryptionKey,
      });
      lines.set(line.id, line);
      return line;
    },
    async findOwned(id: string, mfr: string) {
      const line = lines.get(id);
      return line && line.manufacturerId === mfr ? line : null;
    },
    async updateOwned(id: string, mfr: string, patch: Partial<ProductLine>) {
      const line = lines.get(id);
      if (!line || line.manufacturerId !== mfr) throw notFound("Product line not found.");
      if (
        patch.name !== undefined &&
        [...lines.values()].some(
          (other) =>
            other.id !== id && other.manufacturerId === mfr && other.name === patch.name,
        )
      ) {
        throw productLineDuplicateName();
      }
      const updated = { ...line, ...patch, id: line.id, manufacturerId: line.manufacturerId };
      lines.set(id, updated);
      return updated;
    },
    async softDeleteOwned(id: string, mfr: string) {
      const line = lines.get(id);
      if (!line || line.manufacturerId !== mfr) throw notFound("Product line not found.");
      lines.delete(id);
    },
    async rotateKeyOwned(id: string, mfr: string, rotation: { newKey: string }) {
      const line = lines.get(id);
      if (!line || line.manufacturerId !== mfr) throw notFound("Product line not found.");
      history.push({
        id: `hist-${history.length + 1}`,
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
      return updated;
    },
  };

  const codes = {
    async countForProductLine(lineId: string, mfr: string) {
      const line = lines.get(lineId);
      if (!line || line.manufacturerId !== mfr) return 0;
      return counts.get(lineId) ?? 0;
    },
  };

  const storage: ProductImageStorage = {
    async upload(input) {
      return {
        storagePath: `product-images:${input.manufacturerId}/products/obj.png`,
        bucketPath: `${input.manufacturerId}/products/obj.png`,
      };
    },
    async signedUrl(storagePath: string) {
      return storagePath.startsWith("product-images:")
        ? `https://signed.example/${encodeURIComponent(storagePath)}`
        : storagePath;
    },
  };

  const context: ManufacturerRequestContext = {
    manufacturerId,
    authKind: "session",
    repositories: { productLines, codes } as unknown as ManufacturerRequestContext["repositories"],
    storage,
  };

  return {
    context,
    lines,
    counts,
    history,
    seedLine(line: ProductLine) {
      lines.set(line.id, line);
    },
  };
}

export type FakeContext = ReturnType<typeof makeFakeContext>;

export function jsonRequest(
  url: string,
  body: unknown,
  method = "POST",
  headers: Record<string, string> = {},
): Request {
  const hasBody = method !== "GET" && method !== "DELETE" && method !== "HEAD";
  return new Request(url, {
    method,
    headers: { ...(hasBody ? { "content-type": "application/json" } : {}), ...headers },
    body: hasBody && body !== undefined ? JSON.stringify(body) : undefined,
  });
}

export const paramsCtx = (params: Record<string, string> = {}) => ({
  params: Promise.resolve(params),
});
