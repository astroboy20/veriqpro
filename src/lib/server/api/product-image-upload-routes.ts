/**
 * Authenticated product-image upload route factory (Task 7.1; Requirements
 * 2.1, 8.1, 8.5).
 *
 * `POST /api/v1/uploads/product-image` accepts a multipart/form-data file,
 * validates type and size BEFORE any write (422 UPLOAD_REJECTED otherwise),
 * writes the bytes to the private `product-images` bucket through the
 * server-side Supabase client (anon holds no bucket privileges), and returns
 * the canonical storage value plus a short-lived signed URL. Manufacturers
 * set the value onto `product_lines.image_url` through the ordinary PATCH
 * endpoint; the stored `image_url`/`logo_url` columns therefore carry the
 * prefixed storage path, never a public URL.
 */

import { uploadRejected } from "@/lib/core/errors";
import { withApi } from "@/lib/server/api/with-api";
import type { ManufacturerRequestContext } from "@/lib/server/api/request-auth";
import { requireManufacturerRequest } from "@/lib/server/api/request-auth";
import {
  isAllowedProductImageType,
  MAX_PRODUCT_IMAGE_BYTES,
  SIGNED_URL_TTL_SECONDS,
} from "@/lib/server/storage/product-images";

/** Upload boundary knob exposed for deterministic tests. */
export interface ProductImageUploadRouteDeps {
  authenticate?: (request: Request) => Promise<ManufacturerRequestContext>;
}

export interface ProductImageUploadResponse {
  /** Persistable value for `image_url` / `logo_url` columns. */
  storagePath: string;
  /** Bucket-internal object path. */
  bucketPath: string;
  /** Short-lived signed read URL served to the caller. */
  signedUrl: string;
  /** Byte size of the stored object. */
  sizeBytes: number;
  contentType: string;
}

/** `POST /api/v1/uploads/product-image`. */
export function createUploadProductImageRoute(
  deps: ProductImageUploadRouteDeps = {},
) {
  return withApi(async (request: Request) => {
    const auth = await (deps.authenticate ?? requireManufacturerRequest)(request);

    const contentTypeHeader = request.headers.get("content-type") ?? "";
    if (!contentTypeHeader.toLowerCase().includes("multipart/form-data")) {
      throw uploadRejected("Uploads must be submitted as multipart form data.");
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw uploadRejected("The uploaded file could not be read.");
    }

    const entry = form.get("file");
    if (!(entry instanceof File)) {
      throw uploadRejected("A file field named 'file' is required.");
    }
    /**
     * Persistability selector: `image` writes onto `product_lines.image_url`,
     * `logo` onto `manufacturers.logo_url`; anything else is rejected.
     */
    const targetValue = form.get("target");
    let target: "image" | "logo";
    if (targetValue === null || targetValue === "image") {
      target = "image";
    } else if (targetValue === "logo") {
      target = "logo";
    } else {
      throw uploadRejected("Unsupported upload target.");
    }

    const contentType =
      entry.type && entry.type.trim().length > 0
        ? entry.type
        : inferContentTypeFromName(entry.name);
    if (!isAllowedProductImageType(contentType)) {
      throw uploadRejected("Unsupported image type.");
    }
    if (entry.size <= 0) {
      throw uploadRejected("The uploaded file is empty.");
    }
    if (entry.size > MAX_PRODUCT_IMAGE_BYTES) {
      throw uploadRejected("The uploaded image exceeds the 5 MB size limit.");
    }

    const bytes = new Uint8Array(await entry.arrayBuffer());
    if (bytes.byteLength > MAX_PRODUCT_IMAGE_BYTES) {
      throw uploadRejected("The uploaded image exceeds the 5 MB size limit.");
    }

    const uploaded = await auth.storage.upload({
      manufacturerId: auth.manufacturerId,
      bytes,
      contentType,
      target,
    });
    const signedUrl = await auth.storage.signedUrl(
      uploaded.storagePath,
      SIGNED_URL_TTL_SECONDS,
    );

    const response: ProductImageUploadResponse = {
      storagePath: uploaded.storagePath,
      bucketPath: uploaded.bucketPath,
      signedUrl,
      sizeBytes: bytes.byteLength,
      contentType,
    };
    return new Response(JSON.stringify({ data: response }), {
      status: 201,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    });
  });
}

/** Filename-extension fallback when the client omitted the file MIME type. */
function inferContentTypeFromName(name: string): string {
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  switch (extension) {
    case "png":
      return "image/png";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "webp":
      return "image/webp";
    case "svg":
      return "image/svg+xml";
    default:
      return "";
  }
}
