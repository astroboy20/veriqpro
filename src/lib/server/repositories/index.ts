/**
 * Repository barrel (Task 3.4). Route handlers compose these repositories with
 * a request-scoped Supabase client created in src/lib/server/supabase/server.ts.
 * Repositories stay import-safe for tests: each accepts an injected client
 * (mocks live in src/lib/server/__tests__/supabase-mock.ts — optional Task 3.5).
 */

import type { DbClient } from "@/lib/server/repositories/shared";
import { ManufacturerRepository } from "@/lib/server/repositories/manufacturers";
import { ProductLineRepository } from "@/lib/server/repositories/product-lines";
import { CodeRepository } from "@/lib/server/repositories/codes";
import { ScanEventRepository } from "@/lib/server/repositories/scan-events";
import { ConsumerRepository } from "@/lib/server/repositories/consumers";
import { RecyclingCentreRepository } from "@/lib/server/repositories/recycling-centres";
import { AlertRepository } from "@/lib/server/repositories/alerts";
import { ApiKeyRepository } from "@/lib/server/repositories/api-keys";

export {
  ManufacturerRepository,
  ProductLineRepository,
  CodeRepository,
  ScanEventRepository,
  ConsumerRepository,
  RecyclingCentreRepository,
  AlertRepository,
  ApiKeyRepository,
};

export type {
  NewManufacturerInput,
  ManufacturerUpdateInput,
  OtpChallengeInput,
  OtpChallengeUpdate,
  PersistedOtpChallenge,
  NewSessionInput,
  PersistedSession,
} from "@/lib/server/repositories/manufacturers";
export type {
  NewProductLineInput,
  ProductLineUpdateInput,
  RotationRequest,
  ProductLineWithKey,
} from "@/lib/server/repositories/product-lines";
export type {
  NewCodeInput,
  CodeInsertOptions,
  CodesListQuery,
  SerialFactory,
} from "@/lib/server/repositories/codes";
export type { NewScanEventInput } from "@/lib/server/repositories/scan-events";
export type {
  NewConsumerInput,
  NewLedgerEntryInput,
} from "@/lib/server/repositories/consumers";
export type {
  NewRecyclingCentreInput,
  RecyclingCentreUpdateInput,
} from "@/lib/server/repositories/recycling-centres";
export type { NewAlertInput } from "@/lib/server/repositories/alerts";

/** Repository set bound to one injected Supabase client. */
export interface Repositories {
  manufacturers: ManufacturerRepository;
  productLines: ProductLineRepository;
  codes: CodeRepository;
  scanEvents: ScanEventRepository;
  consumers: ConsumerRepository;
  recyclingCentres: RecyclingCentreRepository;
  alerts: AlertRepository;
  apiKeys: ApiKeyRepository;
}

/** Compose every repository over a single (request-scoped) client. */
export function createRepositories(db: DbClient): Repositories {
  return {
    manufacturers: new ManufacturerRepository(db),
    productLines: new ProductLineRepository(db),
    codes: new CodeRepository(db),
    scanEvents: new ScanEventRepository(db),
    consumers: new ConsumerRepository(db),
    recyclingCentres: new RecyclingCentreRepository(db),
    alerts: new AlertRepository(db),
    apiKeys: new ApiKeyRepository(db),
  };
}
