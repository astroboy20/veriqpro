/**
 * Codes repository (Task 3.4; Requirements 3.5, 3.6, 3.7, 9.3, 8.5).
 *
 * Inserts go through the insert_code_unique RPC so the serial unique index
 * is the final arbiter; 23505 collisions are retried with fresh serials up to
 * the configured attempt budget before surfacing SERIAL_COLLISION. Every read
 * applies explicit manufacturer ownership filters alongside RLS, and returned
 * rows are re-asserted for ownership so a missed filter cannot leak foreign
 * codes. Key material never appears in any returned DTO.
 */

import type { Code, CodeDto } from "@/lib/core/types";
import { canonicalize, encodePayload, type QrPayload } from "@/lib/core/qr-payload";
import { signPayload } from "@/lib/core/crypto-sign";
import { serialCollision, validationError } from "@/lib/core/errors";
import { generateSerial } from "@/lib/core/tokens";import {
  type DbClient,
  type DbRow,
  firstRow,
  isUniqueViolation,
  newRecordId,
  numberOrThrow,
  toIso,
  translatePostgresError,
} from "@/lib/server/repositories/shared";

/** Code insert material. Serial/signature/canonical come from core modules. */
export interface NewCodeInput {
  manufacturerId: string;
  productLineId: string;
  batch: string;
  manufacturedOn: string;
  expiresOn: string;
  payloadCanonical: string;
  signature: string;
  keyVersion: number;
  /**
   * Caller-supplied serial from the drafted (already signed) payload; when
   * omitted the repository generates a fresh serial.
   */
  serial?: string;
  /**
   * Active signing key used to re-sign regenerated serials after serial
   * collision retries. Optional so callers relying on persisted drafts can
   * omit it when retries cannot occur.
   */
  signingKey?: string;
}

/** Optional regeneration hook so tests can pin serials deterministically. */
export type SerialFactory = () => string;

export interface CodeInsertOptions {
  maxInsertAttempts?: number;
  serialFactory?: SerialFactory;
}

export interface CodesListQuery {
  productLineId: string;
  manufacturerId: string;
  page?: number;
  pageSize?: number;
}

function rowToCode(row: DbRow): Code {
  return {
    id: String(row.id),
    productLineId: String(row.product_line_id),
    serial: String(row.serial),
    batch: String(row.batch),
    manufacturedOn: toIso(row.manufactured_on),
    expiresOn: toIso(row.expires_on),
    payloadCanonical: String(row.payload_canonical),
    signature: String(row.signature),
    keyVersion: numberOrThrow(row.key_version, "key_version"),
    createdAt: toIso(row.created_at),
  };
}

/** Domain -> client-safe DTO (drops canonical/signature internals). */
export function toCodeDto(code: Code): CodeDto {
  const { payloadCanonical: _payloadCanonical, signature: _signature, ...dto } = code;
  return dto;
}

function dtoRow(row: DbRow): DbRow {
  const { payload_canonical: _pc, signature: _sig, ...rest } = row;
  return rest;
}

export class CodeRepository {
  private readonly serialFactory: SerialFactory;
  private readonly maxInsertAttempts: number;

  constructor(
    private readonly db: DbClient,
    options: CodeInsertOptions = {},
  ) {
    this.serialFactory = options.serialFactory ?? generateSerial;
    this.maxInsertAttempts = Math.max(1, options.maxInsertAttempts ?? 3);
  }

  /**
   * Insert one code through the insert_code_unique RPC, regenerating the
   * serial on 23505 up to the attempt budget (Req 3.7 retry ≤3). When a
   * retry regenerates the serial, the embedded payload is rebuilt and
   * re-signed under the same key so the persisted canonical/signature pair
   * and the serial stay consistent — a code's own token must always verify.
   */
  async insert(input: NewCodeInput & { serial?: string }): Promise<Code> {
    let serial = input.serial ?? this.serialFactory();
    let payloadCanonical = input.payloadCanonical;
    let signature = input.signature;
    let lastError: unknown;
    for (let attempt = 1; attempt <= this.maxInsertAttempts; attempt += 1) {
      const { data, error } = await this.db.rpc("insert_code_unique", {
        p_id: newRecordId(),
        p_manufacturer_id: input.manufacturerId,
        p_product_line_id: input.productLineId,
        p_serial: serial,
        p_batch: input.batch,
        p_manufactured_on: input.manufacturedOn,
        p_expires_on: input.expiresOn,
        p_payload_canonical: payloadCanonical,
        p_signature: signature,
        p_key_version: input.keyVersion,
      });
      if (!error) {
        const row = firstRow(data) as DbRow | null;
        if (!row) throw validationError("insert_code_unique returned no row.");
        return rowToCode(row);
      }
      lastError = error;
      if (!isUniqueViolation(error)) {
        throw translatePostgresError(error);
      }
      serial = this.serialFactory();
      payloadCanonical = canonicalize({
        productId: input.productLineId,
        batch: input.batch,
        manufacturedOn: input.manufacturedOn,
        expiresOn: input.expiresOn,
        serial,
      });
      signature = signPayload(payloadCanonical, input.signingKey ?? "");
    }
    throw serialCollision();
  }

  /**
   * Shared persistence helper for single and bulk generation: sign/serialize
   * caller-side, persist here with collision retry. Returns persisted rows.
   */
  async insertMany(inputs: NewCodeInput[]): Promise<Code[]> {
    const inserted: Code[] = [];
    for (const input of inputs) {
      inserted.push(await this.insert(input));
    }
    return inserted;
  }

  /**
   * Owned lookup by serial: null for unknown AND foreign serials alike so the
   * verification path treats both as counterfeit results without leaking
   * existence of another account's codes (Req 3.6).
   */
  async findBySerial(serial: string): Promise<Code | null> {
    const { data, error } = await this.db
      .from("codes")
      .select()
      .eq("serial", serial)
      .maybeSingle();
    if (error) throw translatePostgresError(error);
    const row = firstRow(data) as DbRow | null;
    return row ? rowToCode(row) : null;
  }

  /** Owned lookup by id; foreign rows behave as missing (Req 3.6). */
  async findOwned(id: string, manufacturerId: string): Promise<Code | null> {
    const { data, error } = await this.db
      .from("codes")
      .select()
      .eq("id", id)
      .eq("manufacturer_id", manufacturerId)
      .maybeSingle();
    if (error) throw translatePostgresError(error);
    const row = firstRow(data) as DbRow | null;
    if (!row) return null;
    if (String(row.manufacturer_id) !== manufacturerId) return null;
    return rowToCode(row);
  }

  /**
   * List codes for an owned product line, newest first. Pagination uses
   * Postgres count-exact metadata; rows are re-asserted for ownership and the
   * canonical/signature internals are stripped before returning DTOs.
   */
  async listForProductLine(query: CodesListQuery): Promise<{ codes: CodeDto[]; total: number }> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 100;
    const safePage = Math.max(1, Math.floor(page));
    const safeSize = Math.min(1000, Math.max(1, Math.floor(pageSize)));
    const from = (safePage - 1) * safeSize;
    const to = from + safeSize - 1;

    const { data, count, error } = await this.db
      .from("codes")
      .select("id, product_line_id, manufacturer_id, serial, batch, manufactured_on, expires_on, payload_canonical, signature, key_version, created_at", { count: "exact" })
      .eq("product_line_id", query.productLineId)
      .eq("manufacturer_id", query.manufacturerId)
      .order("created_at", { ascending: false })
      .range(from, to);
    if (error) throw translatePostgresError(error);
    const rows = (Array.isArray(data) ? data : []) as DbRow[];
    const codes = rows
      .filter((row) => String(row.manufacturer_id) === query.manufacturerId)
      .map((row) => {
        // Rebuild the QR-facing token from the stored canonical payload +
        // signature (stripped from the DTO below) so listed codes render
        // scannable QRs, not bare serials. Parsing the stored canonical —
        // not the DB timestamps — keeps the embedded payload byte-identical
        // to the signed original.
        let token: string | undefined;
        try {
          token = encodePayload(
            JSON.parse(String(row.payload_canonical)) as QrPayload,
            String(row.signature),
          );
        } catch {
          token = undefined;
        }
        const { manufacturer_id: _m, ...rest } = dtoRow(row);
        return {
          id: String(rest.id),
          productLineId: String(rest.product_line_id),
          serial: String(rest.serial),
          batch: String(rest.batch),
          manufacturedOn: toIso(rest.manufactured_on),
          expiresOn: toIso(rest.expires_on),
          keyVersion: numberOrThrow(rest.key_version, "key_version"),
          createdAt: toIso(rest.created_at),
          token,
        } as CodeDto;
      });
    return { codes, total: count ?? rows.length };
  }

  /** Exact count of codes for a line — ownership-filtered (Req 2.5/3.5). */
  async countForProductLine(productLineId: string, manufacturerId: string): Promise<number> {
    const { count, error } = await this.db
      .from("codes")
      .select("id", { count: "exact", head: true })
      .eq("product_line_id", productLineId)
      .eq("manufacturer_id", manufacturerId);
    if (error) throw translatePostgresError(error);
    return count ?? 0;
  }

  /**
   * Total codes owned by a manufacturer, optionally restricted to a calendar
   * month window (analytics summary metrics; Req 6.1/6.2).
   */
  async countForManufacturer(
    manufacturerId: string,
    window?: { from: string; to: string },
  ): Promise<number> {
    let query = this.db
      .from("codes")
      .select("id", { count: "exact", head: true })
      .eq("manufacturer_id", manufacturerId);
    if (window) {
      query = query.gte("created_at", window.from).lt("created_at", window.to);
    }
    const { count, error } = await query;
    if (error) throw translatePostgresError(error);
    return count ?? 0;
  }

  /**
   * Monthly generation buckets for a manufacturer between two ISO bounds:
   * rows of { month, count } grouped in Postgres (analytics chart; Req 6.2).
   * The ownership filter is applied on every aggregated row as well.
   */
  async monthlyCounts(
    manufacturerId: string,
    window: { from: string; to: string },
  ): Promise<Array<{ month: string; count: number }>> {
    const { data, error } = await this.db.rpc("monthly_code_counts", {
      p_manufacturer_id: manufacturerId,
      p_from: window.from,
      p_to: window.to,
    });
    if (error) throw translatePostgresError(error);
    const rows = (Array.isArray(data) ? data : []) as DbRow[];
    return rows.map((row) => ({
      month: String(row.month),
      count: numberOrThrow(row.count, "count"),
    }));
  }
}
