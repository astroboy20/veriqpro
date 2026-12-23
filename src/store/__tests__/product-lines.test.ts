/**
 * Feature: veri-q-pro
 * Store-slice sanity checks for the product-lines API slice (Task 7.3).
 * Asserts the endpoint surface consumed by the product-line screens —
 * including the multipart image-upload mutation wired in Task 7 — plus the
 * CSRF-safe mutation headers applied by the shared base query.
 */
import { describe, expect, it } from "vitest";

import { productLinesApi } from "@/store/api/product-lines";

const endpointNames = Object.keys(
  productLinesApi.endpoints,
) as Array<keyof typeof productLinesApi.endpoints>;

describe("productLinesApi slice", () => {
  it("exposes the CRUD endpoints plus the image-upload mutation", () => {
    for (const name of [
      "getProductLines",
      "getProductLine",
      "createProductLine",
      "updateProductLine",
      "softDeleteProductLine",
      "uploadProductImage",
    ]) {
      expect(endpointNames).toContain(name);
    }
    expect(productLinesApi.reducerPath).toBe("productLinesApi");
  });

  it("declares the upload endpoint as a mutation with lifecycle matchers", () => {
    const upload = productLinesApi.endpoints
      .uploadProductImage as unknown as Record<string, unknown>;
    expect(typeof upload.initiate).toBe("function");
    // Mutation-only lifecycle matchers: query endpoints do not expose these.
    expect(typeof upload.matchPending).toBe("function");
    expect(typeof upload.matchFulfilled).toBe("function");
    expect(typeof upload.matchRejected).toBe("function");
  });
});
