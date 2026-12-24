/**
 * In-memory Supabase client fake for property/integration tests.
 *
 * Implements the slice of the supabase-js surface the repositories under
 * test actually use: chainable `from()` query builder (select/insert/
 * update/delete, eq/gte/is/order/limit/range, single/maybeSingle, count)
 * and the RPCs `insert_code_unique`, `award_points`,
 * `ledger_total_for_consumer`. No network, no third-party project —
 * tables are plain arrays, unique-index and ledger-total semantics mirror
 * the SQL migrations.
 */
import type { DbClient } from "@/lib/server/repositories/shared";

type Row = Record<string, unknown>;

interface FakeResult {
  data: unknown;
  error: { code: string; message: string } | null;
  count?: number | null;
}

const nowIso = () => new Date().toISOString();

function compareValues(a: unknown, b: unknown): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  const sa = String(a ?? "");
  const sb = String(b ?? "");
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

class FakeQuery implements PromiseLike<FakeResult> {
  private filters: Array<(row: Row) => boolean> = [];
  private orders: Array<{ col: string; ascending: boolean }> = [];
  private limitN: number | null = null;
  private rangePair: [number, number] | null = null;
  private mode: "select" | "insert" | "update" | "delete" = "select";
  private payload: Row | Row[] | null = null;
  private countExact = false;
  private head = false;
  private writeSelected = false;

  constructor(
    private readonly db: FakeDb,
    private readonly table: string,
  ) {}

  select(_cols?: string, opts?: { count?: string; head?: boolean }) {
    if (opts?.count === "exact") this.countExact = true;
    if (opts?.head) this.head = true;
    if (this.mode !== "select") this.writeSelected = true;
    return this;
  }

  eq(col: string, value: unknown) {
    this.filters.push((row) => row[col] === value || String(row[col]) === String(value));
    return this;
  }

  gte(col: string, value: unknown) {
    this.filters.push((row) => compareValues(row[col], value) >= 0);
    return this;
  }

  lt(col: string, value: unknown) {
    this.filters.push((row) => compareValues(row[col], value) < 0);
    return this;
  }

  is(col: string, value: unknown) {
    this.filters.push((row) => (value === null ? row[col] == null : row[col] === value));
    return this;
  }

  order(col: string, opts?: { ascending?: boolean }) {
    this.orders.push({ col, ascending: opts?.ascending ?? true });
    return this;
  }

  limit(n: number) {
    this.limitN = n;
    return this;
  }

  range(from: number, to: number) {
    this.rangePair = [from, to];
    return this;
  }

  insert(row: Row | Row[]) {
    this.mode = "insert";
    this.payload = row;
    return this;
  }

  update(row: Row) {
    this.mode = "update";
    this.payload = row;
    return this;
  }

  delete() {
    this.mode = "delete";
    return this;
  }

  private tableRows(): Row[] {
    return this.db.tables[this.table] ?? (this.db.tables[this.table] = []);
  }

  private filteredRows(): Row[] {
    const rows = this.tableRows().filter((row) => this.filters.every((f) => f(row)));
    if (this.orders.length === 0) return rows;
    // Single comparator honoring key priority (first order = primary key),
    // like SQL ORDER BY col1, col2.
    return [...rows].sort((a, b) => {
      for (const { col, ascending } of this.orders) {
        const cmp = compareValues(a[col], b[col]);
        if (cmp !== 0) return ascending ? cmp : -cmp;
      }
      return 0;
    });
  }

  private execute(): FakeResult {
    const rows = this.tableRows();

    if (this.mode === "insert") {
      const incoming = Array.isArray(this.payload) ? this.payload : [this.payload ?? {}];
      const inserted = incoming.map((row) => ({
        ...row,
        created_at: row.created_at ?? nowIso(),
      }));
      rows.push(...inserted);
      return {
        data: this.writeSelected ? inserted : null,
        count: this.countExact ? inserted.length : null,
        error: null,
      };
    }

    if (this.mode === "update") {
      const updated = this.filteredRows().map((row) => {
        Object.assign(row, this.payload ?? {});
        return { ...row };
      });
      return {
        data: this.writeSelected ? updated : null,
        count: this.countExact ? updated.length : null,
        error: null,
      };
    }

    if (this.mode === "delete") {
      const removed = this.filteredRows();
      this.db.tables[this.table] = rows.filter(
        (row) => !removed.includes(row),
      );
      return {
        data: this.writeSelected ? removed : null,
        count: this.countExact ? removed.length : null,
        error: null,
      };
    }

    const filtered = this.filteredRows();
    const count = this.countExact ? filtered.length : null;
    let sliced = filtered;
    if (this.rangePair) {
      sliced = sliced.slice(this.rangePair[0], this.rangePair[1] + 1);
    } else if (this.limitN !== null) {
      sliced = sliced.slice(0, this.limitN);
    }
    return {
      data: this.head ? null : sliced.map((row) => ({ ...row })),
      count,
      error: null,
    };
  }

  async single(): Promise<FakeResult> {
    const result = this.execute();
    const data = Array.isArray(result.data) ? (result.data[0] ?? null) : result.data;
    if (data === null) {
      return {
        data: null,
        count: result.count ?? null,
        error: { code: "PGRST116", message: "JSON object requested, no rows returned" },
      };
    }
    return { ...result, data };
  }

  async maybeSingle(): Promise<FakeResult> {
    const result = this.execute();
    const data = Array.isArray(result.data) ? (result.data[0] ?? null) : result.data;
    return { ...result, data };
  }

  then<TResult1 = FakeResult, TResult2 = never>(
    onfulfilled?: ((value: FakeResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve()
      .then(() => this.execute())
      .then(onfulfilled, onrejected);
  }
}

export class FakeDb {
  tables: Record<string, Row[]> = {
    codes: [],
    consumers: [],
    points_ledger: [],
    scan_events: [],
    recycling_centres: [],
  };

  from(table: string): FakeQuery {
    return new FakeQuery(this, table);
  }

  async rpc(
    name: string,
    params: Record<string, unknown>,
  ): Promise<FakeResult> {
    if (name === "insert_code_unique") {
      const codes = this.tables.codes!;
      if (codes.some((row) => row.serial === params.p_serial)) {
        return {
          data: null,
          error: {
            code: "23505",
            message:
              'duplicate key value violates unique constraint "codes_serial_key"',
          },
        };
      }
      const row: Row = {
        id: params.p_id,
        manufacturer_id: params.p_manufacturer_id,
        product_line_id: params.p_product_line_id,
        serial: params.p_serial,
        batch: params.p_batch,
        manufactured_on: params.p_manufactured_on,
        expires_on: params.p_expires_on,
        payload_canonical: params.p_payload_canonical,
        signature: params.p_signature,
        key_version: params.p_key_version,
        created_at: nowIso(),
      };
      codes.push(row);
      return { data: { ...row }, error: null };
    }

    if (name === "ledger_total_for_consumer") {
      const total = this.tables.points_ledger!
        .filter((row) => row.consumer_id === params.p_consumer_id)
        .reduce((sum, row) => sum + Number(row.points ?? 0), 0);
      return { data: total, error: null };
    }

    if (name === "award_points") {
      this.tables.points_ledger!.push({
        id: params.p_ledger_id,
        consumer_id: params.p_consumer_id,
        code_serial: params.p_code_serial,
        reason: params.p_reason,
        points: params.p_points,
        created_at: nowIso(),
      });
      const consumer = this.tables.consumers!.find(
        (row) => row.id === params.p_consumer_id,
      );
      const total = this.tables.points_ledger!
        .filter((row) => row.consumer_id === params.p_consumer_id)
        .reduce((sum, row) => sum + Number(row.points ?? 0), 0);
      if (consumer) {
        consumer.points_total = total;
        consumer.reached_at = nowIso();
      }
      return { data: total, error: null };
    }

    throw new Error(`FakeDb: unimplemented rpc ${name}`);
  }

  asClient(): DbClient {
    return this as unknown as DbClient;
  }
}
