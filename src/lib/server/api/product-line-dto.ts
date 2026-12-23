/**
 * Product-line DTO serialization (Task 7.1; Requirements 2.5, 8.1).
 *
 * Strips server-only key material (`encryptionKey`) from every product-line
 * payload BEFORE it can reach a response body (Requirement 8.1), attaches the
 * exact generated-code count required by the detail/list payloads
 * (Requirement 2.5), and rewrites storage-backed `image_url` values into
 * short-lived signed URLs (private bucket; anon has no read privileges).
 */

import type {
  ProductLineDetail,
  ProductLineDto,
} from "@/lib/core/types";
import type { ProductLine } from "@/lib/core/types";
import type { ProductImageStorage } from "@/lib/server/storage/product-images";

/** Core DTO projection (key material dropped structurally). */
export function toProductLineDto(line: ProductLine): ProductLineDto {
  const { encryptionKey: _encryptionKey, ...dto } = line;
  return dto;
}

/** Detail payload: DTO plus the exact code count for the line (Req 2.5). */
export async function toProductLineDetail(
  line: ProductLine,
  storage: ProductImageStorage,
  codeCount: number,
): Promise<ProductLineDetail> {
  const dto = toProductLineDto(line);
  return {
    ...dto,
    codeCount,
    imageUrl: await storage.signedUrl(dto.imageUrl),
  };
}

/** Serialize a list of lines with counts into client-safe detail payloads. */
export async function toProductLineDetails(
  lines: ProductLine[],
  storage: ProductImageStorage,
  countFor: (lineId: string) => Promise<number>,
): Promise<ProductLineDetail[]> {
  return Promise.all(
    lines.map(async (line) =>
      toProductLineDetail(line, storage, await countFor(line.id)),
    ),
  );
}
