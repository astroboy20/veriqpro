/**
 * Shared DTO / domain interfaces for VeriQPro.
 *
 * These types are consumed by BOTH the client RTK Query API slices
 * (`src/store/api/**`) and the server route handlers (`src/app/api/**`).
 * Server-sensitive fields (password hashes, HMAC encryption keys, API-key
 * hashes) live only on the domain interfaces below and MUST NOT appear on the
 * client-safe DTOs exported alongside them. Repositories own the
 * snake_case column <-> camelCase field mapping; nothing in this file performs
 * I/O or references persistence directly.
 */

/* ------------------------------------------------------------------ */
/* Shared primitives                                                   */
/* ------------------------------------------------------------------ */

export type ISODate = string;
export type ULID = string;

export type ManufacturerStatus = "PENDING" | "ACTIVE" | "SUSPENDED";

/* ------------------------------------------------------------------ */
/* Manufacturer                                                        */
/* ------------------------------------------------------------------ */

/** Domain record as persisted server-side (includes password hash). */
export interface Manufacturer {
  id: ULID;
  holderName: string;
  holderEmail: string;
  /** bcrypt hash (cost 12). Server-only: never exposed to clients. */
  passwordHash: string;
  companyName: string;
  companyEmail: string;
  address: string;
  city: string;
  country: string;
  industryType: string;
  companySize: string;
  yearEstablished: number;
  website?: string | null;
  description?: string | null;
  logoUrl?: string | null;
  status: ManufacturerStatus;
  createdAt: ISODate;
}

/** Client-safe manufacturer shape (no password hash). */
export type ManufacturerDto = Omit<Manufacturer, "passwordHash">;

/* ------------------------------------------------------------------ */
/* Product line                                                        */
/* ------------------------------------------------------------------ */

/** Domain record as persisted server-side (includes signing key material). */
export interface ProductLine {
  id: ULID;
  manufacturerId: ULID;
  name: string;
  unitSize: string;
  imageUrl: string;
  /** Base64 32-byte HMAC secret. Server-only: never transmitted to clients. */
  encryptionKey: string;
  keyVersion: number;
  /** Minimum 2, default 5; scans beyond this within 24 h raise an alert. */
  counterfeitThreshold: number;
  recyclingEnabled: boolean;
  createdAt: ISODate;
}

/** Client-safe product line shape (no signing key material). */
export type ProductLineDto = Omit<ProductLine, "encryptionKey">;

/** Retired signing key kept so previously issued codes stay verifiable. */
export interface ProductLineKeyHistory {
  id: ULID;
  productLineId: ULID;
  keyVersion: number;
  /** Server-only. */
  encryptionKey: string;
  retiredAt: ISODate;
}

/* ------------------------------------------------------------------ */
/* QR code                                                             */
/* ------------------------------------------------------------------ */

/** Domain record as persisted server-side (includes signature material). */
export interface Code {
  id: ULID;
  productLineId: ULID;
  serial: string;
  batch: string;
  manufacturedOn: ISODate;
  expiresOn: ISODate;
  /** Canonical serialization that was signed. Server-only. */
  payloadCanonical: string;
  /** HMAC-SHA256 signature over the canonical payload. Server-only. */
  signature: string;
  keyVersion: number;
  createdAt: ISODate;
}

/**
 * Client-safe code shape for manufacturer dashboards: identification fields
 * plus the QR-facing token (payload + signature) that the QR image encodes.
 * It deliberately omits canonical/signature internals, which only the
 * verification path needs.
 */
export type CodeDto = Omit<
  Code,
  "payloadCanonical" | "signature"
> & {
  /** QR payload token (base64url payload + "." + signature). */
  token?: string;
};

/* ------------------------------------------------------------------ */
/* Scan events                                                         */
/* ------------------------------------------------------------------ */

export interface ScanEvent {
  id: ULID;
  codeSerial: string;
  /** Null when the attempted serial is unknown or the signature is invalid. */
  codeId?: ULID | null;
  valid: boolean;
  consumerId?: ULID | null;
  city?: string | null;
  country?: string | null;
  /** Consumer location truncated to ~2 decimal places (PII reduction). */
  geoLatTrunc?: number | null;
  geoLngTrunc?: number | null;
  createdAt: ISODate;
}

/** Scan-event rows exposed to third-party API clients (same shape; listed for completeness). */
export type ScanEventDto = ScanEvent;

/* ------------------------------------------------------------------ */
/* Consumers, rewards, gamification                                    */
/* ------------------------------------------------------------------ */

export interface Consumer {
  id: ULID;
  email?: string | null;
  displayName?: string | null;
  /** Cached total derived from the append-only points ledger. */
  pointsTotal: number;
  /** Timestamp of last points attainment; leaderboard tie-breaker. */
  reachedAt: ISODate;
  createdAt: ISODate;
}

export interface LeaderboardEntry {
  consumerId: ULID;
  displayName?: string | null;
  pointsTotal: number;
  reachedAt: ISODate;
}

export type Tier = "Bronze" | "Silver" | "Gold" | "Platinum";

export interface TierProgress {
  tier: Tier;
  next: Tier | null;
  pointsToNext: number | null;
}

export type PointsLedgerReason = "AUTH_SCAN" | "RECYCLING_BONUS";

/** Append-only audit row behind every point award. */
export interface PointsLedgerEntry {
  id: ULID;
  consumerId: ULID;
  codeSerial?: string | null;
  reason: PointsLedgerReason;
  points: number;
  createdAt: ISODate;
}

/** Consumer-facing rewards summary (profile screen + verify result payload). */
export interface RewardsSummary {
  balance: number;
  tier: Tier;
  progress: TierProgress;
}

/** Award outcome attached to verification / check-in responses. */
export interface AwardResult {
  pointsAwarded: number;
  balance: number;
  tier: Tier;
  progress: TierProgress;
  tierChanged: boolean;
  duplicateWindow: boolean;
}

/* ------------------------------------------------------------------ */
/* Alerts                                                              */
/* ------------------------------------------------------------------ */

export interface Alert {
  id: ULID;
  codeSerial: string;
  productLineId: ULID;
  scanCount: number;
  windowStart: ISODate;
  resolvedAt?: ISODate | null;
  createdAt: ISODate;
}

export type AlertDto = Alert;

/* ------------------------------------------------------------------ */
/* Recycling                                                           */
/* ------------------------------------------------------------------ */

export interface RecyclingCentre {
  id: ULID;
  name: string;
  address: string;
  lat: number;
  lng: number;
  createdAt: ISODate;
}

export type RecyclingCentreDto = RecyclingCentre;

/** Check-in request body; server decodes the QR token and verifies proximity. */
export interface RecyclingCheckInRequest {
  /** QR code token (base64url payload + "." + signature). */
  token: string;
  lat: number;
  lng: number;
}

/** Check-in response carrying the award outcome plus recycling-specific fields. */
export interface RecyclingCheckInResponse extends AwardResult {
  /** True when the consumer was within 500 m of a registered centre. */
  recyclingBonus: boolean;
  /** Distance to nearest centre in km, or null when no centres are registered. */
  nearestCentreKm: number | null;
}

/* ------------------------------------------------------------------ */
/* API keys                                                            */
/* ------------------------------------------------------------------ */

/** Domain record as persisted server-side (includes key hash). */
export interface ApiKey {
  id: ULID;
  manufacturerId: ULID;
  /** SHA-256 hash of the plaintext key. Server-only. */
  keyHash: string;
  /** First 8 characters of the plaintext, for identification in listings. */
  prefix: string;
  lastUsedAt?: ISODate | null;
  revokedAt?: ISODate | null;
  createdAt: ISODate;
}

/** Client-safe API key shape for listings (no hash material). */
export type ApiKeyDto = Omit<ApiKey, "keyHash">;

/** Issuance response: plaintext key shown exactly once. */
export interface ApiKeyIssuance {
  apiKey: ApiKeyDto;
  /** Plaintext key. Displayed once at issuance; never retrievable afterwards. */
  plaintext: string;
}

/* ------------------------------------------------------------------ */
/* Sessions / auth responses                                           */
/* ------------------------------------------------------------------ */

export type SessionRole = "manufacturer" | "consumer";

/** Session state exposed to clients (no cookie material, no secrets). */
export interface SessionInfo {
  authenticated: boolean;
  role: SessionRole;
  manufacturer?: ManufacturerDto;
  consumer?: Consumer;
}

/** Login / OTP-verify success payload. */
export type AuthSuccess = SessionInfo;

/* ------------------------------------------------------------------ */
/* Verification (consumer result shape)                                */
/* ------------------------------------------------------------------ */

export interface VerifiedProduct {
  productLineId: ULID;
  name: string;
  unitSize: string;
  imageUrl: string;
  batch: string;
  manufacturedOn: ISODate;
  expiresOn: ISODate;
  recyclingEnabled: boolean;
}

/**
 * Consumer verification result. An invalid signature or unknown serial is a
 * RENDERED RESULT (`valid: false` + counterfeit warning copy), NOT an ApiError:
 * the scan event is still recorded with `valid = false`.
 */
export interface VerifyResult {
  valid: boolean;
  /** Populated only when valid. */
  product?: VerifiedProduct;
  /** Awarded points/tier payload when a signed-in consumer scanned a valid code. */
  award?: AwardResult;
  /** Anonymous consumers still see details plus this registration prompt. */
  registrationPrompt?: boolean;
}

/* ------------------------------------------------------------------ */
/* API request / response DTOs (shared by /api/v1 handlers and slices) */
/* ------------------------------------------------------------------ */

/** Registration payload (Requirement 1.1 field set). */
export interface RegisterRequest {
  holderName: string;
  holderEmail: string;
  password: string;
  companyName: string;
  companyEmail: string;
  address: string;
  city: string;
  country: string;
  industryType: string;
  companySize: string;
  yearEstablished: number;
  website?: string | null;
  description?: string | null;
  logoUrl?: string | null;
}

/** Registration acknowledgement: account created, awaiting OTP. */
export interface RegisterResponse {
  manufacturerId: ULID;
  status: ManufacturerStatus;
}

export interface VerifyOtpRequest {
  holderEmail: string;
  otp: string;
}

export interface ResendOtpRequest {
  holderEmail: string;
}

/** Resend acknowledgement with the active cooldown, for disabled resend UI. */
export interface ResendOtpResponse {
  resent: boolean;
  cooldownSeconds?: number;
}

export interface LoginRequest {
  holderEmail: string;
  password: string;
}

/** Product line detail payload: DTO plus exact generated-code count (Req 2.5). */
export interface ProductLineDetail extends ProductLineDto {
  codeCount: number;
}

export interface CreateProductLineRequest {
  name: string;
  unitSize: string;
  imageUrl: string;
}

/** Storage-upload response served by `POST /api/v1/uploads/product-image`. */
export interface ProductLineImageUploadResponse {
  /** Persistable value for `image_url` / `logo_url` columns. */
  storagePath: string;
  /** Bucket-internal object path. */
  bucketPath: string;
  /** Short-lived signed read URL served to the caller. */
  signedUrl: string;
  sizeBytes: number;
  contentType: string;
}

/** PATCH body; `rotateKey: true` rotates the signing key server-side. */
export interface UpdateProductLineRequest {
  name?: string;
  unitSize?: string;
  imageUrl?: string;
  counterfeitThreshold?: number;
  recyclingEnabled?: boolean;
  rotateKey?: boolean;
}

export interface GenerateCodeRequest {
  productLineId: ULID;
  batch: string;
  manufacturedOn: ISODate;
  expiresOn: ISODate;
}

/** Bulk generation body; server caps `quantity` at 1,000 (Req 9.3). */
export interface GenerateBulkCodesRequest extends GenerateCodeRequest {
  quantity: number;
}

/* Analytics read model (Requirement 6.1–6.4). */

export interface AnalyticsSummaryMetrics {
  totalCodes: number;
  activeProductLines: number;
  codesThisMonth: number;
  verifiedScans: number;
}

/** One bar of the previous-6-months generation chart (Req 6.2). */
export interface MonthlyCodeBucket {
  /** Calendar month key, e.g. "2026-01". */
  month: string;
  /** Human-readable axis label, e.g. "Jan 26". */
  label: string;
  count: number;
}

/** Per-product-line scan breakdown with absolute count and share (Req 6.3). */
export interface ProductLineScanBreakdown {
  productLineId: ULID;
  name: string;
  scanCount: number;
  /** Share of total verified scans, 0–100. */
  percentage: number;
}

/** Top-10 geographic scan origin (city or country label) (Req 6.4). */
export interface GeoScanLocation {
  label: string;
  scanCount: number;
}

export interface AnalyticsResponse {
  summary: AnalyticsSummaryMetrics;
  monthly: MonthlyCodeBucket[];
  perProductLine: ProductLineScanBreakdown[];
  topLocations: GeoScanLocation[];
}

/** Counterfeit-threshold configuration body (min 2, default 5; Req 6.7). */
export interface UpdateThresholdRequest {
  counterfeitThreshold: number;
}
