/**
 * Scan events repository (Task 3.4; Requirements 4.4, 8.8, 8.5, 9.1).
 *
 * One row is persisted per verification attempt, valid or invalid; geo columns
 * receive only truncated coordinates plus city/country labels (PII reduction,
 * Req 8.8). The serial-window index serves counterfeit-alert evaluation; the
 * created_at index serves near-real-time analytics (Req 6.5/6.8). Listings for
 * third-party API clients apply explicit manufacturer ownership filters via
 * the code join, alongside RLS.
 */

import type { ScanEvent } from "@/lib/core/types";
import {
  type DbClient,
  type DbRow,
  firstRow,
  newRecordId,
  numberOrNull,
  textOrNull,
  toIso,
  translatePostgresError,
} from "@/lib/server/repositories/shared";

export interface NewScanEventInput {
  codeSerial: string;
  /** Null when the attempted serial is unknown or the signature invalid. */
  codeId?: string | null;
  valid: boolean;
  consumerId?: string | null;
  city?: string | null;
  country?: string | null;
  /** Truncated to ~2 decimal places by the caller (core/geo). */
  geoLatTrunc?: number | null;
  geoLngTrunc?: number | null;
}

function rowToScanEvent(row: DbRow): ScanEvent {
  return {
    id: String(row.id),
    codeSerial: String(row.code_serial),
    codeId: textOrNull(row.code_id),
    valid: Boolean(row.valid),
    consumerId: textOrNull(row.consumer_id),
    city: textOrNull(row.city),
    country: textOrNull(row.country),
    geoLatTrunc: numberOrNull(row.geo_lat_trunc),
    geoLngTrunc: numberOrNull(row.geo_lng_trunc),
    createdAt: toIso(row.created_at),
  };
}

export class ScanEventRepository {
  constructor(private readonly db: DbClient) {}

  /** Persist exactly one scan event per verification attempt (Req 4.4). */
  async record(input: NewScanEventInput): Promise<ScanEvent> {
    const { data, error } = await this.db
      .from("scan_events")
      .insert({
        id: newRecordId(),
        code_serial: input.codeSerial,
        code_id: input.codeId ?? null,
        valid: input.valid,
        consumer_id: input.consumerId ?? null,
        city: input.city ?? null,
        country: input.country ?? null,
        geo_lat_trunc: input.geoLatTrunc ?? null,
        geo_lng_trunc: input.geoLngTrunc ?? null,
      })
      .select()
      .single();
    if (error) throw translatePostgresError(error);
    return rowToScanEvent(firstRow(data) as DbRow);
  }

  /** Serial lookup by id (ownership asserted by the caller). */
  async findById(id: string): Promise<ScanEvent | null> {
    const { data, error } = await this.db
      .from("scan_events")
      .select()
      .eq("id", id)
      .maybeSingle();
    if (error) throw translatePostgresError(error);
    const row = firstRow(data) as DbRow | null;
    return row ? rowToScanEvent(row) : null;
  }

  /**
   * Count scan events for a serial within a trailing time window — the
   * counterfeit-alert predicate (count > threshold raises; Req 6.5). Invalid
   * attempts count toward suspicious bursts.
   */
  async countForSerialSince(serial: string, sinceIso: string): Promise<number> {
    const { count, error } = await this.db
      .from("scan_events")
      .select("id", { count: "exact", head: true })
      .eq("code_serial", serial)
      .gte("created_at", sinceIso);
    if (error) throw translatePostgresError(error);
    return count ?? 0;
  }

  /**
   * Verified-scan totals + per-line breakdown for a manufacturer between ISO
   * bounds: rows of { product_line_id, name, scan_count } computed in Postgres
   * (Req 6.1/6.3). Percentages are derived by the analytics endpoint.
   */
  async verifiedBreakdown(
    manufacturerId: string,
    window: { from: string; to: string },
  ): Promise<Array<{ productLineId: string; name: string; scanCount: number }>> {
    const { data, error } = await this.db.rpc("verified_scan_breakdown", {
      p_manufacturer_id: manufacturerId,
      p_from: window.from,
      p_to: window.to,
    });
    if (error) throw translatePostgresError(error);
    const rows = (Array.isArray(data) ? data : []) as DbRow[];
    return rows.map((row) => ({
      productLineId: String(row.product_line_id),
      name: String(row.name),
      scanCount: numberOrThrowSafe(row.scan_count),
    }));
  }

  /**
   * Geographic top-N scan locations for a manufacturer between ISO bounds:
   * rows of { city, country, scan_count } (Req 6.4). Deterministic ordering:
   * count desc, then city/country ascending.
   */
  async geoTopLocations(
    manufacturerId: string,
    window: { from: string; to: string },
    limit = 10,
  ): Promise<Array<{ city: string | null; country: string | null; scanCount: number }>> {
    const { data, error } = await this.db.rpc("geo_top_locations", {
      p_manufacturer_id: manufacturerId,
      p_from: window.from,
      p_to: window.to,
      p_limit: limit,
    });
    if (error) throw translatePostgresError(error);
    const rows = (Array.isArray(data) ? data : []) as DbRow[];
    return rows.map((row) => ({
      city: textOrNull(row.city),
      country: textOrNull(row.country),
      scanCount: numberOrThrowSafe(row.scan_count),
    }));
  }

  /**
   * Total verified (valid = true) scan events for a manufacturer across all
   * time (analytics summary metric; Req 6.1). Ownership is scoped via the
   * codes join, applied explicitly alongside RLS.
   */
  async countVerifiedForManufacturer(manufacturerId: string): Promise<number> {
    const { count, error } = await this.db
      .from("scan_events")
      .select("id, codes!inner(manufacturer_id)", { count: "exact", head: true })
      .eq("codes.manufacturer_id", manufacturerId)
      .eq("valid", true);
    if (error) throw translatePostgresError(error);
    return count ?? 0;
  }

  /**
   * Third-party scan-event listing (Req 9.1): ownership-scoped via the codes
   * join, newest first, paginated. Only truncated geo ever leaves storage.
   */
  async listForManufacturer(
    manufacturerId: string,
    query: { page?: number; pageSize?: number } = {},
  ): Promise<ScanEvent[]> {
    const safePage = Math.max(1, Math.floor(query.page ?? 1));
    const safeSize = Math.min(1000, Math.max(1, Math.floor(query.pageSize ?? 100)));
    const from = (safePage - 1) * safeSize;
    const to = from + safeSize - 1;

    const { data, error } = await this.db
      .from("scan_events")
      .select(
        "*, codes!inner(manufacturer_id)",
      )
      .eq("codes.manufacturer_id", manufacturerId)
      .order("created_at", { ascending: false })
      .range(from, to);
    if (error) throw translatePostgresError(error);
    const rows = (Array.isArray(data) ? data : []) as DbRow[];
    return rows.map(rowToScanEvent);
  }
}

function numberOrThrowSafe(value: unknown): number {
  const parsed =
    value === null || value === undefined
      ? NaN
      : typeof value === "number"
        ? value
        : Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return parsed;
}
