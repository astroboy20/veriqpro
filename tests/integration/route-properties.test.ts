/**
 * Feature: veri-q-pro — route-factory property tests (Task 15 subset) with
 * in-memory seams only: cross-account isolation (P3), per-account name
 * uniqueness (P4), detail code-count consistency (P5), recycling toggle
 * isolation (P14), encryption-key non-disclosure (P17), analytics
 * aggregation oracle (P13), error-envelope conformance (P16), and the
 * counterfeit-threshold floor (Task 12.3).
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { ApiError, ERROR_STATUS } from "@/lib/core/errors";
import type { ApiErrorCode } from "@/lib/core/errors";
import {
  createCreateProductLineRoute,
  createGetProductLineRoute,
  createListProductLinesRoute,
  createUpdateProductLineRoute,
} from "@/lib/server/api/product-line-routes";
import {
  buildMonthKeys,
  createGetAnalyticsRoute,
  monthKeyToLabel,
  previousMonthsWindow,
} from "@/lib/server/api/analytics-routes";
import { withApi } from "@/lib/server/api/with-api";
import { jsonRequest, makeFakeContext, makeLine, paramsCtx } from "./route-harness";

const alnum = (min = 3, max = 12) =>
  fc.string({ minLength: min, maxLength: max }).filter((s) => /^[A-Za-z0-9]+$/.test(s));

describe("Property 3: cross-account access is denied at the route layer", () => {
  it("lists return exactly the caller's lines and foreign reads are 404", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.boolean(), { minLength: 1, maxLength: 12 }),
        async (ownersB) => {
          const ctx = makeFakeContext("mfr-a");
          const seeded = ownersB.map((isB, i) =>
            makeLine({
              id: `line-${i}`,
              manufacturerId: isB ? "mfr-b" : "mfr-a",
              name: `Line ${i}`,
            }),
          );
          seeded.forEach((line) => ctx.seedLine(line));

          const list = createListProductLinesRoute({
            authenticate: async () => ctx.context,
          });
          const res = await list(
            jsonRequest("https://app.example/api/v1/product-lines", undefined, "GET"),
            paramsCtx(),
          );
          expect(res.status).toBe(200);
          const body = (await res.json()) as { data: Array<{ id: string }> };
          const expectedIds = seeded
            .filter((line) => line.manufacturerId === "mfr-a")
            .map((line) => line.id)
            .sort();
          expect(body.data.map((d) => d.id).sort()).toEqual(expectedIds);

          const foreign = seeded.find((line) => line.manufacturerId === "mfr-b");
          if (foreign) {
            const get = createGetProductLineRoute({
              authenticate: async () => ctx.context,
            });
            const getRes = await get(
              jsonRequest("https://app.example/api/v1/product-lines/x", undefined, "GET"),
              paramsCtx({ id: foreign.id }),
            );
            expect(getRes.status).toBe(404);
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("Property 4: product-line name uniqueness is per account", () => {
  it("duplicate creates for one manufacturer 409; the same name for another succeeds", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.constantFrom("Malt", "Cola", "Juice"), { minLength: 1, maxLength: 12 }),
        async (names) => {
          const ctxA = makeFakeContext("mfr-a");
          const ctxB = makeFakeContext("mfr-b");
          const createA = createCreateProductLineRoute({
            authenticate: async () => ctxA.context,
            generateKey: () => "test-key-material",
          });

          const accepted = new Set<string>();
          for (const name of names) {
            const res = await createA(
              jsonRequest("https://app.example/api/v1/product-lines", {
                name,
                unitSize: "50cl",
                imageUrl: "product-images:mfr-a/products/x.png",
              }),
              paramsCtx(),
            );
            if (accepted.has(name)) {
              expect(res.status).toBe(409);
              const body = (await res.json()) as { error: { code: string } };
              expect(body.error.code).toBe("PRODUCT_LINE_DUPLICATE_NAME");
            } else {
              expect(res.status).toBe(201);
              accepted.add(name);
            }
          }
          expect(ctxA.lines.size).toBe(accepted.size);

          // Cross-account duplicate of an accepted name is permitted.
          const createB = createCreateProductLineRoute({
            authenticate: async () => ctxB.context,
            generateKey: () => "test-key-material",
          });
          const resB = await createB(
            jsonRequest("https://app.example/api/v1/product-lines", {
              name: names[0],
              unitSize: "50cl",
              imageUrl: "product-images:mfr-b/products/x.png",
            }),
            paramsCtx(),
          );
          expect(resB.status).toBe(201);
        },
      ),
      { numRuns: 50 },
    );
  });
});

describe("Property 5: product detail content and exact code-count consistency", () => {
  it("detail payload carries name/unit/image and the exact generated-code count", async () => {
    await fc.assert(
      fc.asyncProperty(alnum(), fc.integer({ min: 0, max: 500 }), async (name, count) => {
        const ctx = makeFakeContext("mfr-a");
        const line = makeLine({ id: "line-9", name, encryptionKey: "hidden-key" });
        ctx.seedLine(line);
        ctx.counts.set(line.id, count);

        const get = createGetProductLineRoute({
          authenticate: async () => ctx.context,
        });
        const res = await get(
          jsonRequest("https://app.example/api/v1/product-lines/line-9", undefined, "GET"),
          paramsCtx({ id: line.id }),
        );
        expect(res.status).toBe(200);
        const body = (await res.json()) as {
          data: { name: string; unitSize: string; imageUrl: string; codeCount: number };
        };
        expect(body.data.name).toBe(name);
        expect(body.data.unitSize).toBe("50cl");
        expect(body.data.imageUrl).toContain("signed.example");
        expect(body.data.codeCount).toBe(count);
      }),
      { numRuns: 100 },
    );
  });
});

describe("Property 14 (isolation half): toggling one line's recycling flag leaves others unchanged", () => {
  it("PATCH recyclingEnabled flips only the targeted line", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.boolean(), { minLength: 3, maxLength: 3 }),
        async (flags) => {
          const ctx = makeFakeContext("mfr-a");
          const seeded = flags.map((flag, i) =>
            makeLine({ id: `line-${i}`, name: `L${i}`, recyclingEnabled: flag }),
          );
          seeded.forEach((line) => ctx.seedLine(line));

          const update = createUpdateProductLineRoute({
            authenticate: async () => ctx.context,
          });
          const res = await update(
            jsonRequest("https://app.example/api/v1/product-lines/line-1", {
              recyclingEnabled: !flags[1],
            }),
            paramsCtx({ id: "line-1" }),
          );
          expect(res.status).toBe(200);
          expect(ctx.lines.get("line-1")?.recyclingEnabled).toBe(!flags[1]);
          expect(ctx.lines.get("line-0")?.recyclingEnabled).toBe(flags[0]);
          expect(ctx.lines.get("line-2")?.recyclingEnabled).toBe(flags[2]);
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("Property 17: encryption key material never appears in manufacturer responses", () => {
  it("list/get/create/rotate bodies contain no active or retired key in raw or base64 form", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(alnum(16, 40), { minLength: 3, maxLength: 3 }),
        async (keys) => {
          const [currentKey, retiredKey, newKey] = keys as [string, string, string];
          const ctx = makeFakeContext("mfr-a");
          const line = makeLine({ id: "line-1", encryptionKey: currentKey });
          ctx.seedLine(line);
          ctx.history.push({
            id: "hist-1",
            productLineId: line.id,
            keyVersion: 0,
            encryptionKey: retiredKey,
            retiredAt: "2026-01-01T00:00:00.000Z",
          });

          const forbidden = [currentKey, retiredKey, newKey, Buffer.from(currentKey).toString("base64"), Buffer.from(retiredKey).toString("base64"), Buffer.from(newKey).toString("base64")];
          const assertClean = (text: string) => {
            for (const secret of forbidden) {
              expect(text).not.toContain(secret);
            }
          };

          const list = createListProductLinesRoute({ authenticate: async () => ctx.context });
          assertClean(
            await (
              await list(
                jsonRequest("https://app.example/api/v1/product-lines", undefined, "GET"),
                paramsCtx(),
              )
            ).text(),
          );

          const get = createGetProductLineRoute({ authenticate: async () => ctx.context });
          assertClean(
            await (
              await get(
                jsonRequest("https://app.example/api/v1/product-lines/line-1", undefined, "GET"),
                paramsCtx({ id: "line-1" }),
              )
            ).text(),
          );

          const create = createCreateProductLineRoute({
            authenticate: async () => ctx.context,
            generateKey: () => newKey,
          });
          assertClean(
            await (
              await create(
                jsonRequest("https://app.example/api/v1/product-lines", {
                  name: "New Line",
                  unitSize: "50cl",
                  imageUrl: "product-images:mfr-a/products/x.png",
                }),
                paramsCtx(),
              )
            ).text(),
          );

          const update = createUpdateProductLineRoute({
            authenticate: async () => ctx.context,
            generateKey: () => newKey,
          });
          assertClean(
            await (
              await update(
                jsonRequest("https://app.example/api/v1/product-lines/line-1", {
                  rotateKey: true,
                }),
                paramsCtx({ id: "line-1" }),
              )
            ).text(),
          );
        },
      ),
      { numRuns: 50 },
    );
  });
});

describe("Property 16: every non-2xx response is a documented JSON error envelope", () => {
  const codes = Object.keys(ERROR_STATUS) as ApiErrorCode[];

  it("ApiError codes serialize with their documented status and message", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: codes.length - 1 }),
        alnum(3, 20),
        async (index, message) => {
          const code = codes[index]!;
          const handler = withApi(async () => {
            throw new ApiError(code, message);
          });
          const res = await handler(
            jsonRequest("https://app.example/api/v1/x", {}),
            paramsCtx(),
          );
          expect(res.status).toBe(ERROR_STATUS[code]);
          const body = (await res.json()) as { error: { code: string; message: string } };
          expect(body.error).toEqual({ code, message });
        },
      ),
      { numRuns: 100 },
    );
  });

  it("unknown errors become a generic 500 envelope that never leaks internals", async () => {
    await fc.assert(
      fc.asyncProperty(alnum(6, 20), async (marker) => {
        const handler = withApi(async () => {
          throw new Error(`database exploded ${marker} password=hunter2`);
        });
        const res = await handler(
          jsonRequest("https://app.example/api/v1/x", {}),
          paramsCtx(),
        );
        expect(res.status).toBe(500);
        const text = await res.text();
        expect(text).not.toContain(marker);
        expect(text).not.toContain("hunter2");
        const body = JSON.parse(text) as { error: { code: string } };
        expect(body.error.code).toBe("INTERNAL_ERROR");
      }),
      { numRuns: 50 },
    );
  });
});

describe("counterfeit threshold floor (Task 12.3)", () => {
  it("rejects threshold values below the minimum of 2 with 422", async () => {
    const ctx = makeFakeContext("mfr-a");
    ctx.seedLine(makeLine({ id: "line-1" }));
    const update = createUpdateProductLineRoute({
      authenticate: async () => ctx.context,
    });
    const res = await update(
      jsonRequest("https://app.example/api/v1/product-lines/line-1", {
        counterfeitThreshold: 1,
      }),
      paramsCtx({ id: "line-1" }),
    );
    expect(res.status).toBe(422);
    expect(ctx.lines.get("line-1")?.counterfeitThreshold).toBe(5);
  });
});

/* ------------------------------------------------------------------ */
/* Property 13: analytics aggregation oracle                           */
/* ------------------------------------------------------------------ */

interface SeedCode {
  lineIdx: number;
  daysAgo: number;
}
interface SeedScan {
  codeIdx: number;
  valid: boolean;
  city: string | null;
  country: string | null;
  lat: number | null;
  lng: number | null;
  daysAgo: number;
}

function analyticsFixture(codes: SeedCode[], scans: SeedScan[]) {
  const mfr = "mfr-a";
  const now = new Date();
  // Backdate by 1s so seeds stamped "now" don't land exactly on the
  // handler window's exclusive upper bound (`< to` at query time).
  const isoDaysAgo = (days: number) =>
    new Date(now.getTime() - days * 86_400_000 - 1_000).toISOString();

  const lines = [0, 1, 2, 3].map((i) =>
    makeLine({ id: `line-${i}`, name: `Product ${i}`, manufacturerId: mfr }),
  );
  const codeRows = codes.map((code, i) => ({
    id: `code-${i}`,
    manufacturer_id: mfr,
    product_line_id: `line-${code.lineIdx}`,
    serial: `S${i}`,
    created_at: isoDaysAgo(code.daysAgo),
  }));
  const codeById = new Map(codeRows.map((row) => [row.id, row]));
  const scanRows = scans.map((scan, i) => ({
    id: `scan-${i}`,
    code_serial: `S${scan.codeIdx}`,
    code_id: `code-${scan.codeIdx}`,
    valid: scan.valid,
    city: scan.city,
    country: scan.country,
    geo_lat_trunc: scan.lat,
    geo_lng_trunc: scan.lng,
    created_at: isoDaysAgo(scan.daysAgo),
  }));

  const inWindow = (row: { created_at: string }, w: { from: string; to: string }) =>
    row.created_at >= w.from && row.created_at < w.to;

  const repositories = {
    productLines: {
      listForManufacturer: async () => lines,
    },
    codes: {
      countForManufacturer: async (
        _mfr: string,
        window?: { from: string; to: string },
      ) =>
        codeRows.filter((row) => !window || inWindow(row, window)).length,
      monthlyCounts: async (_mfr: string, window: { from: string; to: string }) => {
        const grouped = new Map<string, number>();
        for (const row of codeRows.filter((r) => inWindow(r, window))) {
          const month = row.created_at.slice(0, 7);
          grouped.set(month, (grouped.get(month) ?? 0) + 1);
        }
        return [...grouped.entries()].map(([month, count]) => ({ month, count }));
      },
    },
    scanEvents: {
      countVerifiedForManufacturer: async () =>
        scanRows.filter((row) => row.valid && codeById.has(row.code_id)).length,
      verifiedBreakdown: async (_mfr: string, window: { from: string; to: string }) => {
        const grouped = new Map<string, number>();
        for (const scan of scanRows.filter((r) => r.valid && inWindow(r, window))) {
          const lineId = codeById.get(scan.code_id)!.product_line_id;
          grouped.set(lineId, (grouped.get(lineId) ?? 0) + 1);
        }
        return [...grouped.entries()]
          .map(([productLineId, scanCount]) => ({
            productLineId,
            name: lines.find((l) => l.id === productLineId)!.name,
            scanCount,
          }))
          .sort((a, b) => b.scanCount - a.scanCount || a.name.localeCompare(b.name));
      },
      geoTopLocations: async (
        _mfr: string,
        window: { from: string; to: string },
        limit: number,
      ) => {
        const grouped = new Map<string, { city: string; country: string; scanCount: number }>();
        for (const scan of scanRows.filter((r) => inWindow(r, window))) {
          const city =
            scan.city ??
            (scan.geo_lat_trunc !== null && scan.geo_lng_trunc !== null
              ? `${scan.geo_lat_trunc}, ${scan.geo_lng_trunc}`
              : "Unknown");
          const country = scan.country ?? "Unknown";
          const key = `${city} ${country}`;
          const entry = grouped.get(key) ?? { city, country, scanCount: 0 };
          entry.scanCount += 1;
          grouped.set(key, entry);
        }
        return [...grouped.values()]
          .sort(
            (a, b) =>
              b.scanCount - a.scanCount ||
              a.country.localeCompare(b.country) ||
              a.city.localeCompare(b.city),
          )
          .slice(0, limit);
      },
    },
  };

  return { mfr, now, lines, codeRows, scanRows, repositories };
}

describe("Property 13: analytics aggregation correctness against a brute-force oracle", () => {
  it("summary, monthly buckets, breakdown percentages, and geo top-10 match exact counts over seeded data", async () => {
    const codeArb = fc.record({
      lineIdx: fc.integer({ min: 0, max: 3 }),
      daysAgo: fc.integer({ min: 0, max: 240 }),
    });
    const scanArb = fc.record({
      codeIdx: fc.integer({ min: 0, max: 9 }),
      valid: fc.boolean(),
      city: fc.constantFrom("Lagos", "Nairobi", null),
      country: fc.constantFrom("Nigeria", "Kenya", null),
      lat: fc.constantFrom(6.45, -1.29, null),
      lng: fc.constantFrom(3.39, 36.82, null),
      daysAgo: fc.integer({ min: 0, max: 240 }),
    });

    await fc.assert(
      fc.asyncProperty(
        fc.array(codeArb, { maxLength: 40 }),
        fc.array(scanArb, { maxLength: 40 }),
        async (seedCodes, seedScansInput) => {
          const seedScans =
            seedCodes.length === 0
              ? []
              : seedScansInput.map((scan) => ({
                  ...scan,
                  codeIdx: scan.codeIdx % seedCodes.length,
                }));
          const fx = analyticsFixture(seedCodes, seedScans);
          const before = fx.now;
          const handler = createGetAnalyticsRoute({
            authenticate: async () =>
              ({
                manufacturerId: fx.mfr,
                repositories: fx.repositories,
              }) as never,
          });

          const res = await handler(
            jsonRequest("https://app.example/api/v1/analytics", undefined, "GET"),
            paramsCtx(),
          );
          expect(res.status).toBe(200);
          const body = (await res.json()) as {
            data: {
              summary: Record<string, number>;
              monthly: Array<{ month: string; label: string; count: number }>;
              perProductLine: Array<{
                productLineId: string;
                scanCount: number;
                percentage: number;
              }>;
              topLocations: Array<{ label: string; scanCount: number }>;
            };
          };

          // Summary oracle.
          const monthStart = new Date(
            Date.UTC(before.getUTCFullYear(), before.getUTCMonth(), 1),
          ).toISOString();
          const nextMonth = new Date(
            Date.UTC(before.getUTCFullYear(), before.getUTCMonth() + 1, 1),
          ).toISOString();
          expect(body.data.summary).toEqual({
            totalCodes: fx.codeRows.length,
            activeProductLines: fx.lines.length,
            codesThisMonth: fx.codeRows.filter(
              (r) => r.created_at >= monthStart && r.created_at < nextMonth,
            ).length,
            verifiedScans: fx.scanRows.filter((r) => r.valid).length,
          });

          // Monthly oracle: exactly the previous 6 calendar months.
          const monthKeys = buildMonthKeys(6, before);
          const expectedMonthly = monthKeys.map((key) => ({
            month: key,
            label: monthKeyToLabel(key),
            count: fx.codeRows.filter((r) => r.created_at.slice(0, 7) === key).length,
          }));
          expect(body.data.monthly).toEqual(expectedMonthly);

          // Breakdown oracle (counts + percentages over the 6-month window).
          const window6 = previousMonthsWindow(6, before);
          const inWindow = (iso: string) => iso >= window6.from && iso < window6.to;
          const validInWindow = fx.scanRows.filter((r) => r.valid && inWindow(r.created_at));
          const byLine = new Map<string, number>();
          for (const scan of validInWindow) {
            const lineId = fx.codeRows.find((c) => c.id === scan.code_id)!.product_line_id;
            byLine.set(lineId, (byLine.get(lineId) ?? 0) + 1);
          }
          const total = validInWindow.length;
          const actualByLine = new Map(
            body.data.perProductLine.map((row) => [row.productLineId, row]),
          );
          expect(actualByLine.size).toBe(byLine.size);
          for (const [lineId, count] of byLine) {
            const row = actualByLine.get(lineId)!;
            expect(row.scanCount).toBe(count);
            expect(row.percentage).toBe(
              total > 0 ? Math.round((count / total) * 100 * 10) / 10 : 0,
            );
          }

          // Geo oracle: brute-force top 10 over ALL scans in window.
          const geoGroups = new Map<string, { city: string; country: string; scanCount: number }>();
          for (const scan of fx.scanRows.filter((r) => inWindow(r.created_at))) {
            const city =
              scan.city ??
              (scan.geo_lat_trunc !== null && scan.geo_lng_trunc !== null
                ? `${scan.geo_lat_trunc}, ${scan.geo_lng_trunc}`
                : "Unknown");
            const country = scan.country ?? "Unknown";
            const key = `${city} ${country}`;
            const entry = geoGroups.get(key) ?? { city, country, scanCount: 0 };
            entry.scanCount += 1;
            geoGroups.set(key, entry);
          }
          const expectedGeo = [...geoGroups.values()]
            .sort(
              (a, b) =>
                b.scanCount - a.scanCount ||
                a.country.localeCompare(b.country) ||
                a.city.localeCompare(b.city),
            )
            .slice(0, 10)
            .map((row) => ({
              label: [row.city, row.country].filter(Boolean).join(", ") || "Unknown",
              scanCount: row.scanCount,
            }));
          expect(body.data.topLocations).toEqual(expectedGeo);
        },
      ),
      { numRuns: 50 },
    );
  });
});
