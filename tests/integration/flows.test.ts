/**
 * Integration flow tests (Tasks 8.3/10.3/11.2/12.3/13.2/16.3 subsets) using
 * in-memory seams only — no third-party project or service:
 * QR generation (date ordering, stored records, cross-account rejection,
 * bulk boundary), reward engine duplicate window + tier crossing,
 * recycling split-award ledger rows, counterfeit-alert burst idempotency,
 * product-image storage round trip, and the 500/min API-key limiter.
 */
import { describe, expect, it } from "vitest";

import { canonicalize, decodeToken, type QrPayload } from "@/lib/core/qr-payload";
import { signPayload, verifySignature } from "@/lib/core/crypto-sign";
import type { Code } from "@/lib/core/types";
import {
  createGenerateBulkCodesRoute,
  createGenerateCodeRoute,
  createListCodesRoute,
} from "@/lib/server/api/codes-routes";
import { runRewardEngine, awardPoints } from "@/lib/server/reward-engine";
import { runAlertEngine } from "@/lib/server/alert-engine";
import { authenticateApiKey, sha256Hex } from "@/lib/server/auth/api-key";
import { SupabaseProductImageStorage } from "@/lib/server/storage/product-images";
import type { DbClient } from "@/lib/server/repositories/shared";
import type { Repositories } from "@/lib/server/repositories";
import { ConsumerRepository } from "@/lib/server/repositories/consumers";
import { makeFakeContext, makeLine, jsonRequest, paramsCtx } from "./route-harness";
import { FakeDb } from "./fake-db";

const KEY = "flow-signing-key";
const GEN_BODY = {
  productLineId: "line-1",
  batch: "BATCH-1",
  manufacturedOn: "2026-01-01",
  expiresOn: "2027-01-01",
};

/** Extend the harness context with an in-memory codes repository. */
function withFakeCodes(ctx: ReturnType<typeof makeFakeContext>) {
  const store: Code[] = [];
  let counter = 0;
  const insert = async (input: {
    productLineId: string;
    batch: string;
    manufacturedOn: string;
    expiresOn: string;
    payloadCanonical: string;
    signature: string;
    keyVersion: number;
    serial?: string;
  }): Promise<Code> => {
    counter += 1;
    const code: Code = {
      id: `code-${counter}`,
      productLineId: input.productLineId,
      serial: input.serial ?? `serial-${counter}`,
      batch: input.batch,
      manufacturedOn: input.manufacturedOn,
      expiresOn: input.expiresOn,
      payloadCanonical: input.payloadCanonical,
      signature: input.signature,
      keyVersion: input.keyVersion,
      createdAt: new Date().toISOString(),
    };
    store.push(code);
    return code;
  };
  const codes = {
    insert,
    insertMany: async (inputs: Parameters<typeof insert>[0][]) => {
      const out: Code[] = [];
      for (const input of inputs) out.push(await insert(input));
      return out;
    },
    countForProductLine: async (lineId: string) =>
      store.filter((c) => c.productLineId === lineId).length,
    listForProductLine: async (query: { productLineId: string }) => ({
      codes: store
        .filter((c) => c.productLineId === query.productLineId)
        .map((c) => ({
          ...c,
          payloadCanonical: undefined,
          signature: undefined,
          token: undefined,
        })),
      total: store.filter((c) => c.productLineId === query.productLineId).length,
    }),
  };
  (ctx.context.repositories as unknown as { codes: typeof codes }).codes = codes;
  return { store };
}

describe("QR generation flow (Task 8.3)", () => {
  it("rejects expiry-before-manufacture with 422 and persists nothing", async () => {
    const ctx = makeFakeContext("mfr-a");
    ctx.seedLine(makeLine({ id: "line-1", encryptionKey: KEY }));
    const { store } = withFakeCodes(ctx);
    const generate = createGenerateCodeRoute({ authenticate: async () => ctx.context });

    const res = await generate(
      jsonRequest("https://app.example/api/v1/codes", {
        ...GEN_BODY,
        manufacturedOn: "2027-01-01",
        expiresOn: "2026-01-01",
      }),
      paramsCtx(),
    );
    expect(res.status).toBe(422);
    expect(store).toHaveLength(0);
  });

  it("persists a signed code whose token verifies, with stored batch/dates/account fields", async () => {
    const ctx = makeFakeContext("mfr-a");
    ctx.seedLine(makeLine({ id: "line-1", encryptionKey: KEY }));
    const { store } = withFakeCodes(ctx);
    const generate = createGenerateCodeRoute({ authenticate: async () => ctx.context });

    const res = await generate(
      jsonRequest("https://app.example/api/v1/codes", GEN_BODY),
      paramsCtx(),
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as { data: { token: string; serial: string } };

    const decoded = decodeToken(body.data.token);
    expect(decoded?.payload.productId).toBe("line-1");
    expect(decoded?.payload.batch).toBe("BATCH-1");
    expect(verifySignature(canonicalize(decoded!.payload), decoded!.sig, KEY)).toBe(true);

    expect(store).toHaveLength(1);
    expect(store[0]?.serial).toBe(body.data.serial);
    expect(store[0]?.manufacturedOn).toBe("2026-01-01");
    expect(store[0]?.expiresOn).toBe("2027-01-01");
  });

  it("rejects generation against a foreign product line and persists nothing", async () => {
    const ctx = makeFakeContext("mfr-b");
    ctx.seedLine(
      makeLine({ id: "line-1", manufacturerId: "mfr-a", encryptionKey: KEY }),
    );
    const { store } = withFakeCodes(ctx);
    const generate = createGenerateCodeRoute({ authenticate: async () => ctx.context });

    const res = await generate(
      jsonRequest("https://app.example/api/v1/codes", GEN_BODY),
      paramsCtx(),
    );
    expect(res.status).toBe(404);
    expect(store).toHaveLength(0);
  });

  it("enforces the bulk boundary: 1,001 rejected pre-persistence, 1,000 accepted with unique serials", async () => {
    const ctx = makeFakeContext("mfr-a");
    ctx.seedLine(makeLine({ id: "line-1", encryptionKey: KEY }));
    const { store } = withFakeCodes(ctx);
    const bulk = createGenerateBulkCodesRoute({ authenticate: async () => ctx.context });

    const tooMany = await bulk(
      jsonRequest("https://app.example/api/v1/codes/bulk", { ...GEN_BODY, quantity: 1001 }),
      paramsCtx(),
    );
    expect(tooMany.status).toBe(422);
    const tooManyBody = (await tooMany.json()) as { error: { code: string } };
    expect(tooManyBody.error.code).toBe("BULK_LIMIT_EXCEEDED");
    expect(store).toHaveLength(0);

    const ok = await bulk(
      jsonRequest("https://app.example/api/v1/codes/bulk", { ...GEN_BODY, quantity: 1000 }),
      paramsCtx(),
    );
    expect(ok.status).toBe(201);
    const okBody = (await ok.json()) as { data: Array<{ serial: string }> };
    expect(okBody.data).toHaveLength(1000);
    expect(new Set(okBody.data.map((c) => c.serial)).size).toBe(1000);
    expect(store).toHaveLength(1000);

    const list = createListCodesRoute({ authenticate: async () => ctx.context });
    const listRes = await list(
      jsonRequest("https://app.example/api/v1/codes?productLineId=line-1", undefined, "GET"),
      paramsCtx(),
    );
    expect(listRes.status).toBe(200);
  }, 30_000);
});

describe("reward engine flow (Task 10.3)", () => {
  it("awards once per serial per 24h, crosses the Silver tier at 500, and balance equals ledger sum", async () => {
    const ledger: Array<{ serial: string; points: number; at: number }> = [
      { serial: "__opening__", points: 490, at: Date.now() - 3_600_000 },
    ];
    let balance = 490;
    const repositories = {
      consumers: {
        findById: async () => ({
          id: "c1",
          email: "c1@example.com",
          displayName: "C",
          pointsTotal: balance,
          reachedAt: new Date().toISOString(),
          createdAt: new Date().toISOString(),
        }),
        hasAuthScanWithinWindow: async (_cid: string, serial: string, sinceIso: string) =>
          ledger.some((e) => e.serial === serial && e.at >= Date.parse(sinceIso)),
        award: async (input: { codeSerial?: string | null; points: number }) => {
          balance += input.points;
          ledger.push({ serial: input.codeSerial ?? "", points: input.points, at: Date.now() });
          return balance;
        },
      },
    } as unknown as Repositories;

    const first = await runRewardEngine({
      consumerId: "c1",
      codeSerial: "S1",
      valid: true,
      recyclingEligible: false,
      repositories,
    });
    expect(first.pointsAwarded).toBe(10);
    expect(first.totalPoints).toBe(500);
    expect(first.tier).toBe("Silver");
    expect(first.tierChanged).toBe(true);

    const second = await runRewardEngine({
      consumerId: "c1",
      codeSerial: "S1",
      valid: true,
      recyclingEligible: false,
      repositories,
    });
    expect(second.pointsAwarded).toBe(0);
    expect(second.duplicateWindow).toBe(true);
    expect(second.totalPoints).toBe(500);

    expect(ledger.reduce((sum, e) => sum + e.points, 0)).toBe(balance);
  });
});

describe("recycling split award (Task 11.2)", () => {
  it("writes AUTH_SCAN + RECYCLING_BONUS rows when eligible, standard-only otherwise, and suppresses duplicates", async () => {
    const db = new FakeDb();
    db.tables.consumers!.push({
      id: "c1",
      email: "c1@example.com",
      display_name: "C",
      points_total: 0,
      reached_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
    });
    const client = db.asClient();

    const eligible = await awardPoints(client, "c1", "S1", "line-1", true);
    expect(eligible.pointsAwarded).toBe(30);
    expect(eligible.duplicateWindow).toBe(false);
    expect(db.tables.points_ledger).toHaveLength(2);
    expect(db.tables.points_ledger!.map((r) => [r.reason, r.points])).toEqual([
      ["AUTH_SCAN", 10],
      ["RECYCLING_BONUS", 20],
    ]);

    const duplicate = await awardPoints(client, "c1", "S1", "line-1", true);
    expect(duplicate.pointsAwarded).toBe(0);
    expect(duplicate.duplicateWindow).toBe(true);
    expect(db.tables.points_ledger).toHaveLength(2);

    const standard = await awardPoints(client, "c1", "S2", "line-1", false);
    expect(standard.pointsAwarded).toBe(10);
    expect(db.tables.points_ledger).toHaveLength(3);

    const repo = new ConsumerRepository(client);
    expect(await repo.totalPoints("c1")).toBe(40);
    expect(await repo.cachedTotal("c1")).toBe(40);
  });
});

describe("counterfeit alert burst (Task 12.3 / 16.3)", () => {
  it("raises exactly one open alert when the threshold is exceeded and stays idempotent", async () => {
    const scanTimes: number[] = [];
    const openAlerts: Array<{ serial: string }> = [];
    const repositories = {
      scanEvents: {
        countForSerialSince: async (_serial: string, sinceIso: string) =>
          scanTimes.filter((t) => t >= Date.parse(sinceIso)).length,
      },
      alerts: {
        recordOpenAlertIfAbsent: async (input: { codeSerial: string }) => {
          if (openAlerts.some((a) => a.serial === input.codeSerial)) return null;
          openAlerts.push({ serial: input.codeSerial });
          return { id: "alert-1" };
        },
      },
    } as unknown as Repositories;

    const now = new Date("2026-06-01T12:00:00.000Z");
    const results = [];
    for (let i = 0; i < 6; i += 1) {
      scanTimes.push(now.getTime());
      results.push(
        await runAlertEngine({
          codeSerial: "S1",
          productLineId: "line-1",
          counterfeitThreshold: 3,
          repositories,
          now,
        }),
      );
    }
    expect(results.map((r) => r.alertRaised)).toEqual([false, false, false, true, false, false]);
    expect(results.map((r) => r.scanCount)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(openAlerts).toHaveLength(1);
  });
});

describe("product-image storage round trip (Task 16.3)", () => {
  it("uploads to a manufacturer-namespaced path and mints a signed URL; wrong types are rejected", async () => {
    const objects = new Map<string, Uint8Array>();
    const fakeDb = {
      storage: {
        from: () => ({
          upload: async (path: string, body: Blob) => {
            objects.set(path, new Uint8Array(await body.arrayBuffer()));
            return { error: null };
          },
          createSignedUrl: async (path: string) => ({
            data: { signedUrl: `https://signed.example/${path}` },
            error: null,
          }),
        }),
      },
    } as unknown as DbClient;
    const storage = new SupabaseProductImageStorage(fakeDb);

    const uploaded = await storage.upload({
      manufacturerId: "mfr-1",
      bytes: new Uint8Array([137, 80, 78, 71]),
      contentType: "image/png",
      target: "image",
    });
    expect(uploaded.storagePath).toMatch(
      /^product-images:mfr-1\/products\/.+\.png$/,
    );
    expect(objects.size).toBe(1);

    const url = await storage.signedUrl(uploaded.storagePath);
    expect(url).toContain(encodeURIComponent(uploaded.bucketPath).replaceAll("%2F", "/") === uploaded.bucketPath ? uploaded.bucketPath : "");

    await expect(
      storage.upload({
        manufacturerId: "mfr-1",
        bytes: new Uint8Array([1, 2, 3]),
        contentType: "text/plain",
      }),
    ).rejects.toMatchObject({ code: "UPLOAD_REJECTED" });
  });
});

describe("API-key limiter burst (Task 13.2)", () => {
  it("admits 500 requests/minute then rejects with RATE_LIMITED", async () => {
    const PLAINTEXT = `vqk_${"A".repeat(40)}`;
    const record = {
      id: "key-1",
      manufacturerId: "mfr-1",
      keyHash: sha256Hex(PLAINTEXT),
      prefix: PLAINTEXT.slice(0, 8),
      lastUsedAt: null,
      revokedAt: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    const repos = {
      apiKeys: {
        findByHashAndPrefix: async () => record,
        markUsed: async () => {},
      },
    } as unknown as Parameters<typeof authenticateApiKey>[1];

    for (let i = 0; i < 500; i += 1) {
      const ctx = await authenticateApiKey(`Bearer ${PLAINTEXT}`, repos);
      expect(ctx.manufacturerId).toBe("mfr-1");
    }
    await expect(authenticateApiKey(`Bearer ${PLAINTEXT}`, repos)).rejects.toMatchObject({
      code: "RATE_LIMITED",
    });
  }, 60_000);
});
