/**
 * Product image storage boundary (Task 7.1; Requirements 2.1, 8.1, 8.5).
 *
 * All uploads flow through the authenticated `/api/v1/uploads/product-image`
 * route: type and size are validated BEFORE any write, the bytes are written
 * to the private `product-images` bucket through the server-side Supabase
 * client (anon has no bucket privileges), and reads are served exclusively
 * through short-lived signed URLs minted by this module.
 *
 * Canonical stored value: `product-images:<manufacturerId>/<objectKey>.<ext>`
 * — a prefixed storage path (NOT a URL). DTO serialization rewrites these
 * prefixed values into fresh signed URLs; any other stored value (e.g. an
 * external URL supplied by a third-party API client) passes through untouched.
 */

import { internalError, uploadRejected } from "@/lib/core/errors";
import type { DbClient } from "@/lib/server/repositories/shared";
import { newRecordId } from "@/lib/server/repositories/shared";

/** Private storage bucket for product images and manufacturer logos. */
export const PRODUCT_IMAGES_BUCKET = "product-images";

/** Marker prefix identifying storage-backed image values in `image_url`/`logo_url`. */
export const STORAGE_PATH_PREFIX = "product-images:";

/** Bucket-level upload ceiling mirroring the migration (5 MB). */
export const MAX_PRODUCT_IMAGE_BYTES = 5 * 1024 * 1024;

/** MIME types accepted by the upload route (mirrors the bucket config). */
export const ALLOWED_PRODUCT_IMAGE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/svg+xml",
] as const;

/** Signed-URL lifetime served to clients (1 hour, short-lived by design). */
export const SIGNED_URL_TTL_SECONDS = 60 * 60;

/** True when the content type (parameters stripped) is an allowed image type. */
export function isAllowedProductImageType(contentType: string): boolean {
  const normalized = contentType.split(";")[0]!.trim().toLowerCase();
  return (ALLOWED_PRODUCT_IMAGE_TYPES as readonly string[]).includes(normalized);
}

/** File extension for an allowed content type; null for anything else. */
export function extensionForContentType(contentType: string): string | null {
  const normalized = contentType.split(";")[0]!.trim().toLowerCase();
  switch (normalized) {
    case "image/png":
      return "png";
    case "image/jpeg":
      return "jpg";
    case "image/webp":
      return "webp";
    case "image/svg+xml":
      return "svg";
    default:
      return null;
  }
}

/** Canonical prefixed storage path for a bucket object. */
export function storagePathFor(manufacturerId: string, objectKey: string): string {
  return `${STORAGE_PATH_PREFIX}${manufacturerId}/${objectKey}`;
}

/**
 * Bucket-internal object path for a canonical storage value; null when the
 * value is not storage-backed (external URLs pass through untouched).
 */
export function bucketPathOf(storagePath: string): string | null {
  if (!storagePath.startsWith(STORAGE_PATH_PREFIX)) return null;
  return storagePath.slice(STORAGE_PATH_PREFIX.length);
}

/** Result of a successful bucket write. */
export interface ProductImageUploadResult {
  /** Canonical prefixed value persisted onto `image_url` / `logo_url`. */
  storagePath: string;
  /** Bucket-internal object path (the actual storage object key). */
  bucketPath: string;
}

/** Storage surface consumed by the upload route (mockable in tests). */
export interface ProductImageStorage {
  upload(input: {
    manufacturerId: string;
    bytes: Uint8Array;
    contentType: string;
    /** Persistable value for `image_url` / `logo_url` columns. */
    target?: "image" | "logo";
  }): Promise<ProductImageUploadResult>;
  /** Mint a short-lived signed URL for a canonical storage path. */
  signedUrl(storagePath: string, ttlSeconds?: number): Promise<string>;
}

/**
 * Supabase-backed implementation over an injected (request-scoped, service
 * role) client. Objects are namespaced under the owning manufacturer id so
 * bucket-level listings stay isolated per account (Req 8.5).
 */
export class SupabaseProductImageStorage implements ProductImageStorage {
  constructor(
    private readonly db: DbClient,
    private readonly newObjectKey: () => string = newRecordId,
  ) {}

  async upload(input: {
    manufacturerId: string;
    bytes: Uint8Array;
    contentType: string;
    target?: "image" | "logo";
  }): Promise<ProductImageUploadResult> {
    const extension = extensionForContentType(input.contentType);
    if (extension === null) {
      throw uploadRejected("Unsupported image type.");
    }
    const scope = input.target === "logo" ? "logos" : "products";
    const objectKey = `${scope}/${this.newObjectKey()}.${extension}`;
    const bucketPath = `${input.manufacturerId}/${objectKey}`;
    const body = new Blob([input.bytes.buffer as ArrayBuffer], { type: input.contentType });
    const { error } = await this.db.storage
      .from(PRODUCT_IMAGES_BUCKET)
      .upload(bucketPath, body, { contentType: input.contentType, upsert: false });
    if (error) {
      throw uploadRejected("The image could not be stored. Please retry.");
    }
    return { storagePath: storagePathFor(input.manufacturerId, objectKey), bucketPath };
  }

  async signedUrl(storagePath: string, ttlSeconds = SIGNED_URL_TTL_SECONDS): Promise<string> {
    const bucketPath = bucketPathOf(storagePath);
    if (bucketPath === null) {
      // Non-storage values (external URLs) are already usable as-is.
      return storagePath;
    }
    const { data, error } = await this.db.storage
      .from(PRODUCT_IMAGES_BUCKET)
      .createSignedUrl(bucketPath, ttlSeconds);
    if (error || !data?.signedUrl) {
      throw internalError("The image link could not be generated. Please retry.");
    }
    return data.signedUrl;
  }
}
