/**
 * Feature: veri-q-pro — repository-level property tests (Task 15 subset)
 * against the in-memory FakeDb seam (no third-party database): code
 * persistence round trip + collision retry (P2/Task 3.5), duplicate-window
 * predicate (P6), ledger totals (P7), leaderboard ranking (P8), scan-event
 * recording (P11 repository half), geo truncation on insert (P18), and
 * recycling-centre CRUD round trip (Task 11.2).
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { canonicalize, type QrPayload } from "@/lib/core/qr-payload";
import { signPayload, verifySignature } from "@/lib/core/crypto-sign";
import { truncateGeo } from "@/lib/core/geo";
import { CodeRepository, type NewCodeInput } from "@/lib/server/repositories/codes";
import { ConsumerRepository } from "@/lib/server/repositories/consumers";
import { ScanEventRepository } from "@/lib/server/repositories/scan-events";
import { RecyclingCentreRepository } from "@/lib/server/repositories/recycling-centres";
import { FakeDb } from "./fake-db";

const KEY = "repo-property-signing-key";
const SERIAL_CHARS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ".split("");
const serialArb = fc
  .array(fc.constantFrom(...SERIAL_CHARS), { minLength: 26, maxLength: 26 })
  .map((chars) => chars.join(""));

function codeInput(serial: string, overrides: Partial<NewCodeInput> = {}): NewCodeInput {
  const payload: QrPayload = {
    productId: "line-1",
    batch: "BATCH-1",
    manufacturedOn: "2026-01-01T00:00:00.000Z",
    expiresOn: "2027-01-01T00:00:00.000Z",
    serial,
  };
  return {
    manufacturerId: "mfr-1",
    productLineId: "line-1",
    batch: "BATCH-1",
    manufacturedOn: payload.manufacturedOn,
    expiresOn: payload.expiresOn,
    payloadCanonical: canonicalize(payload),
    signature: signPayload(canonicalize(payload), KEY),
    keyVersion: 1,
    serial,
    signingKey: KEY,
    ...overrides,
  };
}

describe("Property 2 (persistence half): code insert/read round trip through the unique serial index", () => {
  it("persists every generated code with field equality and owning manufacturer", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(serialArb, { maxLength: 20 }), async (serialsInput) => {
        const db = new FakeDb();
        const repo = new CodeRepository(db.asClient());
        const serials = [...new Set(serialsInput)];

        for (const serial of serials) {
          await repo.insert(codeInput(serial));
        }

        expect(db.tables.codes).toHaveLength(serials.length);
        for (const serial of serials) {
          const code = await repo.findBySerial(serial);
          expect(code?.serial).toBe(serial);
          expect(code?.batch).toBe("BATCH-1");
          expect(code?.productLineId).toBe("line-1");
          expect(code?.manufacturedOn).toBe("2026-01-01T00:00:00.000Z");
          // Owning manufacturer persisted alongside (denormalized column).
          const stored = db.tables.codes!.find((row) => row.serial === serial);
          expect(stored?.manufacturer_id).toBe("mfr-1");
        }
        expect(await repo.findBySerial("UNKNOWN-SERIAL-0000000000")).toBeNull();
      }),
      { numRuns: 50 },
    );
  });

  it("retries with a regenerated, re-signed serial after a 23505 collision (Task 3.5)", async () => {
    const db = new FakeDb();
    const repo = new CodeRepository(db.asClient());
    const taken = "TAKEN23456789ABCDEFGHJKLMN";
    await repo.insert(codeInput(taken));

    const fresh = "FRESH23456789ABCDEFGHJKLM";
    const retrying = new CodeRepository(db.asClient(), {
      serialFactory: () => fresh,
    });
    const inserted = await retrying.insert(codeInput(taken));

    expect(inserted.serial).toBe(fresh);
    expect(inserted.payloadCanonical).toContain(fresh);
    expect(verifySignature(inserted.payloadCanonical, inserted.signature, KEY)).toBe(true);
    expect(db.tables.codes).toHaveLength(2);
  });
});

describe("Property 6 (predicate half): duplicate-window lookup over the ledger", () => {
  it("is true exactly when a matching AUTH_SCAN row exists inside the trailing window", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            consumerId: fc.constantFrom("c1", "c2"),
            serial: fc.constantFrom("S1", "S2"),
            reason: fc.constantFrom("AUTH_SCAN", "RECYCLING_BONUS"),
            ageHours: fc.integer({ min: 0, max: 72 }),
          }),
          { maxLength: 20 },
        ),
        fc.constantFrom("c1", "c2"),
        fc.constantFrom("S1", "S2"),
        async (entries, consumerId, serial) => {
          const db = new FakeDb();
          const now = Date.now();
          const rows = entries.map((entry, i) => ({
            id: `ledger-${i}`,
            consumer_id: entry.consumerId,
            code_serial: entry.serial,
            reason: entry.reason,
            points: 10,
            created_at: new Date(now - entry.ageHours * 3_600_000).toISOString(),
          }));
          db.tables.points_ledger!.push(...rows);

          const since = new Date(now - 24 * 3_600_000).toISOString();
          const repo = new ConsumerRepository(db.asClient());
          const actual = await repo.hasAuthScanWithinWindow(consumerId, serial, since);
          const expected = rows.some(
            (row) =>
              row.consumer_id === consumerId &&
              row.code_serial === serial &&
              row.reason === "AUTH_SCAN" &&
              row.created_at >= since,
          );
          expect(actual).toBe(expected);
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("Property 7 (ledger half): balance equals the ledger sum via RPC and cached total", () => {
  it("totalPoints and cachedTotal track the ledger after every award", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.integer({ min: -50, max: 100 }), { maxLength: 30 }),
        async (deltas) => {
          const db = new FakeDb();
          db.tables.consumers!.push({
            id: "c1",
            email: "c1@example.com",
            display_name: "C One",
            points_total: 0,
            reached_at: new Date().toISOString(),
            created_at: new Date().toISOString(),
          });
          const repo = new ConsumerRepository(db.asClient());

          let expected = 0;
          let step = 0;
          for (const delta of deltas) {
            step += 1;
            await repo.award({
              consumerId: "c1",
              codeSerial: `S${step}`,
              reason: "AUTH_SCAN",
              points: delta,
            });
            expected += delta;
            expect(await repo.totalPoints("c1")).toBe(expected);
            expect(await repo.cachedTotal("c1")).toBe(expected);
          }
        },
      ),
      { numRuns: 50 },
    );
  });
});

describe("Property 8: leaderboard ranking invariant over random populations", () => {
  it("returns at most 20, points-desc then reached_at-asc, always containing the top scorer", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            points: fc.integer({ min: 0, max: 5 }),
            reachedMinutesAgo: fc.integer({ min: 0, max: 10_000 }),
          }),
          { maxLength: 35 },
        ),
        async (population) => {
          const db = new FakeDb();
          const now = Date.now();
          const rows = population.map((person, i) => ({
            id: `c${i}`,
            display_name: `User ${i}`,
            points_total: person.points,
            reached_at: new Date(now - person.reachedMinutesAgo * 60_000).toISOString(),
            email: null,
            created_at: new Date(now).toISOString(),
          }));
          db.tables.consumers!.push(...rows);

          const repo = new ConsumerRepository(db.asClient());
          const board = await repo.leaderboard(20);

          const oracle = [...rows]
            .sort(
              (a, b) =>
                Number(b.points_total) - Number(a.points_total) ||
                String(a.reached_at).localeCompare(String(b.reached_at)),
            )
            .slice(0, 20);

          expect(board).toHaveLength(Math.min(20, rows.length));
          expect(board.map((e) => e.consumerId)).toEqual(oracle.map((r) => r.id));
          if (oracle.length > 0) {
            expect(board[0]?.consumerId).toBe(oracle[0]!.id);
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("Property 11 (repository half): exactly one scan event per recorded attempt", () => {
  it("persists attempts in order with their serials and validity flags", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            serial: fc.string({ minLength: 1, maxLength: 12 }),
            valid: fc.boolean(),
          }),
          { maxLength: 25 },
        ),
        async (attempts) => {
          const db = new FakeDb();
          const repo = new ScanEventRepository(db.asClient());
          for (const attempt of attempts) {
            await repo.record({
              codeSerial: attempt.serial,
              codeId: null,
              valid: attempt.valid,
              consumerId: null,
              city: null,
              country: null,
              geoLatTrunc: null,
              geoLngTrunc: null,
            });
          }
          expect(db.tables.scan_events).toHaveLength(attempts.length);
          attempts.forEach((attempt, i) => {
            expect(db.tables.scan_events![i]?.code_serial).toBe(attempt.serial);
            expect(db.tables.scan_events![i]?.valid).toBe(attempt.valid);
          });
        },
      ),
      { numRuns: 50 },
    );
  });
});

describe("Property 18 (persistence half): stored scan events carry truncated geo only", () => {
  it("persists the truncated coordinates the caller computed, never raw precision", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.double({ min: -90, max: 90, noNaN: true }),
        fc.double({ min: -180, max: 180, noNaN: true }),
        async (lat, lng) => {
          const db = new FakeDb();
          const repo = new ScanEventRepository(db.asClient());
          const truncated = truncateGeo({ lat, lng });
          await repo.record({
            codeSerial: "S1",
            codeId: null,
            valid: true,
            consumerId: null,
            city: null,
            country: null,
            geoLatTrunc: truncated.lat,
            geoLngTrunc: truncated.lng,
          });
          const stored = db.tables.scan_events![0]!;
          expect(stored.geo_lat_trunc).toBe(truncated.lat);
          expect(stored.geo_lng_trunc).toBe(truncated.lng);
          expect(Math.abs(Number(stored.geo_lat_trunc) - lat)).toBeLessThanOrEqual(0.0051);
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("Recycling centres CRUD round trip (Task 11.2)", () => {
  it("creates, reads, updates, lists, and deletes a centre", async () => {
    const db = new FakeDb();
    const repo = new RecyclingCentreRepository(db.asClient());

    const created = await repo.create({
      name: "Central Depot",
      address: "1 Depot Road",
      lat: 6.45,
      lng: 3.39,
    });
    expect(created.id).toBeTruthy();
    expect(created.name).toBe("Central Depot");

    const found = await repo.findById(created.id);
    expect(found?.address).toBe("1 Depot Road");

    const updated = await repo.update(created.id, { name: "Central Depot West" });
    expect(updated.name).toBe("Central Depot West");

    const listed = await repo.list();
    expect(listed.map((c) => c.id)).toEqual([created.id]);

    await repo.delete(created.id);
    expect(await repo.findById(created.id)).toBeNull();
    expect(await repo.list()).toEqual([]);
  });
});
