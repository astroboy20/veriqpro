/**
 * Consumers + points ledger repository (Task 3.4; Requirements 5.1–5.4).
 *
 * The ledger is append-only: this repository exposes append + derived reads
 * only; totals are computed by the ledger_total_for_consumer SQL function or
 * the award_points RPC (which appends a row and refreshes the cached consumer
 * total atomically). No update/delete path exists for ledger rows.
 */

import type { Consumer, LeaderboardEntry, PointsLedgerEntry, PointsLedgerReason } from "@/lib/core/types";
import { notFound, validationError } from "@/lib/core/errors";
import {
  type DbClient,
  type DbRow,
  firstRow,
  newRecordId,
  numberOrThrow,
  textOrNull,
  toIso,
  translatePostgresError,
} from "@/lib/server/repositories/shared";

export interface NewConsumerInput {
  email?: string | null;
  displayName?: string | null;
  /** bcrypt password hash (cost 12), server-only; never mapped onto `Consumer`. */
  passwordHash?: string | null;
}

export interface NewLedgerEntryInput {
  consumerId: string;
  codeSerial?: string | null;
  reason: PointsLedgerReason;
  points: number;
}

function rowToConsumer(row: DbRow): Consumer {
  return {
    id: String(row.id),
    email: textOrNull(row.email),
    displayName: textOrNull(row.display_name),
    pointsTotal: numberOrThrow(row.points_total, "points_total"),
    reachedAt: toIso(row.reached_at),
    createdAt: toIso(row.created_at),
  };
}

function rowToLedger(row: DbRow): PointsLedgerEntry {
  return {
    id: String(row.id),
    consumerId: String(row.consumer_id),
    codeSerial: textOrNull(row.code_serial),
    reason: String(row.reason) as PointsLedgerReason,
    points: numberOrThrow(row.points, "points"),
    createdAt: toIso(row.created_at),
  };
}

export class ConsumerRepository {
  constructor(private readonly db: DbClient) {}

  async create(input: NewConsumerInput = {}): Promise<Consumer> {
    const { data, error } = await this.db
      .from("consumers")
      .insert({
        id: newRecordId(),
        email: input.email ?? null,
        display_name: input.displayName ?? null,
        password_hash: input.passwordHash ?? null,
      })
      .select()
      .single();
    if (error) throw translatePostgresError(error);
    return rowToConsumer(firstRow(data) as DbRow);
  }

  async findById(id: string): Promise<Consumer | null> {
    const { data, error } = await this.db
      .from("consumers")
      .select()
      .eq("id", id)
      .maybeSingle();
    if (error) throw translatePostgresError(error);
    const row = firstRow(data) as DbRow | null;
    return row ? rowToConsumer(row) : null;
  }

  async findByEmail(email: string): Promise<Consumer | null> {
    const { data, error } = await this.db
      .from("consumers")
      .select()
      .eq("email", email)
      .maybeSingle();
    if (error) throw translatePostgresError(error);
    const row = firstRow(data) as DbRow | null;
    return row ? rowToConsumer(row) : null;
  }

  /**
   * Credential lookup for the password login path: returns only the id and
   * password hash (the hash is deliberately excluded from `Consumer` rows so
   * it can never leak into a client response). Null when no such consumer.
   */
  async findCredentialsByEmail(
    email: string,
  ): Promise<{ id: string; passwordHash: string | null } | null> {
    const { data, error } = await this.db
      .from("consumers")
      .select("id, password_hash")
      .eq("email", email)
      .maybeSingle();
    if (error) throw translatePostgresError(error);
    const row = firstRow(data) as DbRow | null;
    if (!row) return null;
    return { id: String(row.id), passwordHash: textOrNull(row.password_hash) };
  }

  async updateProfile(
    id: string,
    input: { email?: string | null; displayName?: string | null },
  ): Promise<Consumer> {
    const row: DbRow = {};
    if (input.email !== undefined) row.email = input.email ?? null;
    if (input.displayName !== undefined) row.display_name = input.displayName ?? null;
    if (Object.keys(row).length === 0) {
      const existing = await this.findById(id);
      if (!existing) throw notFound("Consumer not found.");
      return existing;
    }
    const { data, error } = await this.db
      .from("consumers")
      .update(row)
      .eq("id", id)
      .select()
      .single();
    if (error) throw translatePostgresError(error);
    return rowToConsumer(firstRow(data) as DbRow);
  }

  /**
   * Cached balance from the consumer row. Callers that need the authoritative
   * value use totalPoints (ledger sum) or the award RPC's return.
   */
  async cachedTotal(consumerId: string): Promise<number> {
    const consumer = await this.findById(consumerId);
    return consumer?.pointsTotal ?? 0;
  }

  /**
   * Authoritative balance: sum over the append-only ledger via the Postgres
   * totals function (Req 5.2 — cache must always reconstruct from ledger).
   */
  async totalPoints(consumerId: string): Promise<number> {
    const { data, error } = await this.db.rpc("ledger_total_for_consumer", {
      p_consumer_id: consumerId,
    });
    if (error) throw translatePostgresError(error);
    const value = data as unknown;
    const parsed =
      value === null || value === undefined ? 0 : typeof value === "number" ? value : Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  /**
   * Duplicate-window predicate (Req 5.3): an AUTH_SCAN award for this consumer
   * and serial exists within the trailing window (indexed lookup).
   */
  async hasAuthScanWithinWindow(
    consumerId: string,
    codeSerial: string,
    sinceIso: string,
  ): Promise<boolean> {
    const { count, error } = await this.db
      .from("points_ledger")
      .select("id", { count: "exact", head: true })
      .eq("consumer_id", consumerId)
      .eq("code_serial", codeSerial)
      .eq("reason", "AUTH_SCAN")
      .gte("created_at", sinceIso);
    if (error) throw translatePostgresError(error);
    return (count ?? 0) > 0;
  }

  /**
   * Transactional award (Req 5.1/5.3): appends one ledger row and refreshes
   * the cached total in a single award_points RPC; returns the new balance.
   */
  async award(input: NewLedgerEntryInput): Promise<number> {
    const { data, error } = await this.db.rpc("award_points", {
      p_consumer_id: input.consumerId,
      p_code_serial: input.codeSerial ?? null,
      p_reason: input.reason,
      p_points: input.points,
      p_ledger_id: newRecordId(),
    });
    if (error) throw translatePostgresError(error);
    const value = data as unknown;
    const parsed =
      value === null || value === undefined ? 0 : typeof value === "number" ? value : Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  /** Append-only ledger write without the cache refresh (audit imports). */
  async appendLedger(input: NewLedgerEntryInput): Promise<PointsLedgerEntry> {
    const { data, error } = await this.db
      .from("points_ledger")
      .insert({
        id: newRecordId(),
        consumer_id: input.consumerId,
        code_serial: input.codeSerial ?? null,
        reason: input.reason,
        points: input.points,
      })
      .select()
      .single();
    if (error) throw translatePostgresError(error);
    return rowToLedger(firstRow(data) as DbRow);
  }

  async listLedger(consumerId: string): Promise<PointsLedgerEntry[]> {
    const { data, error } = await this.db
      .from("points_ledger")
      .select()
      .eq("consumer_id", consumerId)
      .order("created_at", { ascending: true });
    if (error) throw translatePostgresError(error);
    const rows = (Array.isArray(data) ? data : []) as DbRow[];
    return rows.map(rowToLedger);
  }

  /**
   * Leaderboard read model (Req 5.4): top 20 by cached total desc, ties
   * broken by earlier reached_at. Ranking runs in Postgres over the cached
   * totals so the endpoint stays O(limit).
   */
  async leaderboard(limit = 20): Promise<LeaderboardEntry[]> {
    const { data, error } = await this.db
      .from("consumers")
      .select("id, display_name, points_total, reached_at")
      .order("points_total", { ascending: false })
      .order("reached_at", { ascending: true })
      .limit(Math.min(20, Math.max(1, Math.floor(limit))));
    if (error) throw translatePostgresError(error);
    const rows = (Array.isArray(data) ? data : []) as DbRow[];
    return rows.map((row) => ({
      consumerId: String(row.id),
      displayName: textOrNull(row.display_name),
      pointsTotal: numberOrThrow(row.points_total, "points_total"),
      reachedAt: toIso(row.reached_at),
    }));
  }
}
