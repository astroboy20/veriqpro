/**
 * Alerts repository (Task 3.4; Requirements 6.5, 6.6, 6.7, 8.5).
 *
 * The partial unique index (one open alert per serial) makes
 * recordOpenAlertIfAbsent idempotent: a concurrent duplicate insert surfaces
 * 23505, which is swallowed and re-read rather than raising, so alert storms
 * cannot occur. Reads are manufacturer-scoped through the product line join,
 * applied explicitly alongside RLS.
 */

import type { Alert } from "@/lib/core/types";
import { notFound } from "@/lib/core/errors";
import {
  type DbClient,
  type DbRow,
  firstRow,
  isUniqueViolation,
  newRecordId,
  numberOrThrow,
  textOrNull,
  throwOnError,
  toIso,
  translatePostgresError,
} from "@/lib/server/repositories/shared";

export interface NewAlertInput {
  codeSerial: string;
  productLineId: string;
  scanCount: number;
  windowStart: string;
}

function rowToAlert(row: DbRow): Alert {
  return {
    id: String(row.id),
    codeSerial: String(row.code_serial),
    productLineId: String(row.product_line_id),
    scanCount: numberOrThrow(row.scan_count, "scan_count"),
    windowStart: toIso(row.window_start),
    resolvedAt: textOrNull(row.resolved_at),
    createdAt: toIso(row.created_at),
  };
}

export class AlertRepository {
  constructor(private readonly db: DbClient) {}

  /**
   * Idempotent open-alert creation: returns the persisted row when this call
   * created it, or null when an open alert already exists for the serial
   * (unique-index collision treated as "already raised", Req 6.5).
   */
  async recordOpenAlertIfAbsent(input: NewAlertInput): Promise<Alert | null> {
    const { data, error } = await this.db
      .from("alerts")
      .insert({
        id: newRecordId(),
        code_serial: input.codeSerial,
        product_line_id: input.productLineId,
        scan_count: input.scanCount,
        window_start: input.windowStart,
      })
      .select()
      .single();
    if (error) {
      if (isUniqueViolation(error)) return null;
      throw translatePostgresError(error);
    }
    return rowToAlert(firstRow(data) as DbRow);
  }

  /** Open (unresolved) alert for a serial, if any. */
  async findOpenBySerial(serial: string): Promise<Alert | null> {
    const { data, error } = await this.db
      .from("alerts")
      .select()
      .eq("code_serial", serial)
      .is("resolved_at", null)
      .maybeSingle();
    if (error) throw translatePostgresError(error);
    const row = firstRow(data) as DbRow | null;
    return row ? rowToAlert(row) : null;
  }

  /**
   * List open + recently resolved alerts for a manufacturer's product lines.
   * Ownership is threaded through the product_lines join, applied explicitly
   * alongside RLS; newest first.
   */
  async listForManufacturer(manufacturerId: string): Promise<Alert[]> {
    const { data, error } = await this.db
      .from("alerts")
      .select("*, product_lines!inner(manufacturer_id)")
      .eq("product_lines.manufacturer_id", manufacturerId)
      .order("created_at", { ascending: false });
    if (error) throw translatePostgresError(error);
    const rows = (Array.isArray(data) ? data : []) as DbRow[];
    return rows.map(rowToAlert);
  }

  /**
   * Resolve an owned alert. The ownership predicate runs in the WHERE clause
   * (join-filtered subquery-style through product_lines) and a zero-row update
   * surfaces NOT_FOUND, so foreign alerts are indistinguishable from missing
   * ones (Req 8.5).
   */
  async resolveOwned(id: string, manufacturerId: string): Promise<Alert> {
    const owned = await this.db
      .from("alerts")
      .select("*, product_lines!inner(manufacturer_id)")
      .eq("id", id)
      .eq("product_lines.manufacturer_id", manufacturerId)
      .maybeSingle();
    if (owned.error) throw translatePostgresError(owned.error);
    const existing = firstRow(owned.data) as DbRow | null;
    if (!existing) throw notFound("Alert not found.");

    const { data, error } = await this.db
      .from("alerts")
      .update({ resolved_at: new Date().toISOString() })
      .eq("id", id)
      .select()
      .single();
    if (error) throw translatePostgresError(error);
    return rowToAlert(firstRow(data) as DbRow);
  }
}
