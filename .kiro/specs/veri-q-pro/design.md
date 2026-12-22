# Design Document — VeriQPro MVP

## Overview

VeriQPro is a QR code-based product authentication platform for the FMCG sector. This design extends the existing Next.js 15 / React 19 app (register, OTP, login, dashboard, product-line, generate-code, view-code, analytics, success pages — currently static mock UIs) into a working MVP backed by secure server-side logic.

The MVP delivers six capabilities end to end:

1. **Manufacturer authentication** — registration with full company profile, email-OTP MFA (reuse existing `/register`, `/otp`, `/login`, `/success` flows), password strength enforcement, bcrypt hashing, session persistence, rate-limited auth endpoints, and middleware-enforced route guards.
2. **Product Line management** — CRUD over a manufacturer's product lines with duplicate-name prevention and unique identifiers, with images/logos stored in a Supabase storage bucket.
3. **Encrypted QR generation** — HMAC-SHA256-signed payloads (product id, batch number, dates, unique serial token, signature) rendered with `react-qr-code`, downloadable as PNG, persisted server-side, with per-account authorisation and global serial-token uniqueness.
4. **Consumer scan authentication** — public `/verify/[token]` route that validates the HMAC signature, shows product details or a counterfeit warning, records Scan_Events (valid and invalid), and awards reward points.
5. **Gamification** — configurable points per scan, duplicate-scan window prevention, tier milestones (Bronze/Silver/Gold/Platinum), leaderboard (top 20), and an optional recycling module awarding a proximity-verified bonus at registered recycling centres.
6. **Analytics & counterfeit alerts** — manufacturer dashboard with summary metrics, monthly generation bar chart, per-product scan breakdown, geographic top-10 scan locations, per-product-line configurable counterfeit threshold, and near-real-time alerts on threshold breach.

Plus a versioned REST API (`/api/v1`) with API-key auth and bulk code generation, rate limiting, and structured JSON errors.

### Revision Summary (this revision)

This revision changes four cross-cutting concerns while leaving the pure domain core, API surface, and the 19 correctness properties intact:

- **State management** — all client-side data fetching and caching moves from ad-hoc `fetch` calls inside container components to **Redux Toolkit (RTK)**: a Redux store at the app root, typed RTK Query API slices covering every `/api/v1` endpoint group, entity caches with tag-based invalidation, and typed hooks (`useQuery`, `useMutation`) consumed by components.
- **Loading states** — every async-driven screen renders a spinner or skeleton component during pending RTK Query states, with consistent error and empty states.
- **Styling** — **Tailwind CSS exclusively** for all screens (existing and new), with a modern design language: rounded cards, subtle shadows, gradient accents, a consistent spacing scale, a dark-accent palette, smooth transitions/hover states, and glassmorphism-style dashboard cards where appropriate. Recharts charts use Tailwind-consistent design tokens.
- **Persistence** — the Prisma/SQLite layer is replaced by **Supabase**: an equivalent Postgres schema, RLS policies enforcing per-manufacturer isolation as defence-in-depth alongside application-level RBAC, server-route-only Supabase clients (service-role key server-side only), a storage bucket for product images/logos, and Postgres functions/triggers where helpful (unique-serial insert helper, ledger totals). The pure core modules (payload codec, HMAC sign/verify, tiers, rewards, geo, password policy) are unchanged because they are framework-agnostic; only the repository layer is adapted to Supabase clients.
- **Security hardening** — security headers (CSP, HSTS, X-Frame-Options DENY, X-Content-Type-Options, Referrer-Policy), middleware auth guards for `/dashboard`, HttpOnly+Secure+SameSite cookies, CSRF handling for cookie-authenticated mutations, timing-safe comparisons throughout, secrets only in environment variables, key rotation support for per-product-line encryption keys, and an append-only, audit-friendly points ledger — on top of the unchanged rate limiting, TLS, and PII-truncation requirements.

### Design Principles

- **Key material never leaves the server.** QR payloads embed a signature, never the HMAC key. Supabase credentials follow the same rule: the service-role key exists only in server environment variables, and the anon key is never granted table privileges that bypass RLS.
- **Extend, don't rewrite.** Existing route structure, component conventions (`container/` per screen, `StepOne/StepTwo` step pattern), and Recharts usage are preserved; the wrapper's mobile-only gate is relaxed for the responsive dashboard. Data access is centralized in RTK Query slices instead of scattered fetch effects.
- **Boring, verifiable core.** Payload encoding/signing/verification, tier computation, and scan-event analytics aggregation are pure functions — they are the primary targets of property-based testing — and they remain untouched by the Redux/Supabase revisions.
- **Server-authoritative.** The browser never talks to Supabase directly; every read/write flows through `/api/v1` route handlers that enforce auth, RBAC, validation, and audit rules.

---

## Architecture

### System Context

```mermaid
flowchart LR
  subgraph Manufacturer
    MBrowser["Manufacturer Browser<br/>(desktop + mobile)"]
  end
  subgraph Consumer
    CPhone["Consumer Phone<br/>(mobile browser + camera)"]
  end
  subgraph ThirdParty
    TP["ERP / Inventory Client"]
  end
  subgraph VeriQPro["VeriQPro System (Next.js 15 app)"]
    Pages["App Router Pages<br/>(register/otp/login/dashboard/verify)"]
    Redux["Redux Store<br/>(RTK Query API slices)"]
    API["REST API /api/v1"]
    Core["Core domain modules<br/>(pure functions)"]
    SupaServer["Supabase server client<br/>(service-role, server routes only)"]
  end
  subgraph Supabase["Supabase Project"]
    PG[("Postgres<br/>(RLS-enabled tables,<br/>unique serial, ledger totals fn)")]
    Storage[("Storage bucket<br/>(product images / logos)")]
  end
  MBrowser --> Pages
  CPhone --> Pages
  TP --> API
  Pages --> Redux
  Redux -->|RTK Query fetch| API
  API --> Core
  Core --> SupaServer
  SupaServer --> PG
  SupaServer --> Storage
```

Notes on the diagram: manufacturer and consumer browsers interact only with Next.js routes. The Redux store sits between React screens and the `/api/v1` layer, caching and deduplicating requests. All Supabase access originates from server-side route handlers via the service-role server client; no browser code holds Supabase credentials.

### Layered Architecture

The system follows a four-layer architecture inside the single Next.js app:

1. **Presentation layer** — React Client Components under `src/app/**`. Screens delegate to container components (`src/app/<route>/container/*`), matching the existing convention. Components **do not fetch**; they consume typed RTK Query hooks from the store's API slices and render pending/empty/error states through shared spinner/skeleton components. No domain logic lives in components. Styling is Tailwind utility classes only, composed through the shared design tokens described under *Presentation Components*.
2. **Client state layer (`src/store/`)** — a single Redux store created with RTK's `configureStore`, provided at the app root:
   - `src/store/index.ts` — store definition, typed `RootState` / `AppDispatch`, and `makeStore()` for SSR-safe instantiation.
   - `src/store/provider.tsx` — client-side `<StoreProvider>` mounted in the root layout (Next.js App Router pattern: a small client component wrapping `Provider` from `react-redux`).
   - `src/store/api/` — RTK Query API slices, one per endpoint group, each created with `createApi` + a `fetchBaseQuery` anchored at `/api/v1` with `credentials: "include"` and tag-based cache invalidation.
   - `src/store/slices/` — minimal local UI slices where genuinely local state is needed (e.g., an auth slice mirroring session status for optimistic navigation and a `ui` slice for global toast/banner state). All server data lives in RTK Query caches; local slices never duplicate server state.
3. **API layer** — Next.js Route Handlers under `src/app/api/**`, guarded by edge/node middleware (`src/middleware.ts`) for dashboard-route auth checks and security headers:
   - `/api/v1/auth/*` — register, verify-otp, resend-otp, login, logout, session (session cookie auth).
   - `/api/v1/product-lines` — CRUD, owned by session manufacturer.
   - `/api/v1/codes` — single + bulk QR generation, list/view.
   - `/api/v1/verify/[token]` — public consumer verification + scan-event recording + reward awarding.
   - `/api/v1/rewards/*` — consumer points, tier, leaderboard.
   - `/api/v1/analytics` — dashboard metrics, breakdowns, geography, alerts, threshold config.
   - `/api/v1/api-keys` — manufacturer API key issuance.
   All handlers validate/sanitise input with Zod schemas at the boundary and return structured JSON errors. Handlers orchestrate domain modules against the repository layer (`src/lib/server/repositories/`), which now owns all Supabase client access.
4. **Domain/core layer** — pure TypeScript modules under `src/lib/core/` (no I/O): payload codec, HMAC sign/verify, token generation, tier computation, leaderboard ranking, scan aggregation, recycling proximity (haversine distance), password policy. These modules are unchanged by this revision; only their callers' persistence targets changed.

### Request Flows

**QR generation flow (UI → store → API → Supabase):**
```mermaid
sequenceDiagram
  participant M as Manufacturer UI component
  participant R as Redux store (codesApi slice)
  participant API as /api/v1/codes
  participant Gen as core/qr-payload
  participant DB as Supabase Postgres
  M->>R: useGenerateCodeMutation().dispatch
  R->>R: pending state → screen renders spinner
  R->>API: POST /codes {productId, batch, mfgDate, expDate}
  API->>API: session check + Zod validation
  API->>DB: load product line (owner check + RLS)
  API->>Gen: buildPayload(product, batch, dates)
  Gen->>Gen: serial = randomUUID-base32
  Gen->>Gen: sig = HMAC_SHA256(encKey, canonical(payload))
  Gen-->>API: {payloadB64, signature, serialToken}
  API->>DB: insert Code row (unique index on serial)
  alt serial collision
    DB-->>API: unique violation (23505)
    API->>Gen: regenerate (retry ≤3)
  end
  API-->>R: 201 {code record}
  R->>R: cache update + Codes tag invalidation
  R-->>M: fulfilled state → QR card rendered
```

**Consumer verification flow:**
```mermaid
sequenceDiagram
  participant C as Consumer browser
  participant V as /verify/[token] page
  participant API as /api/v1/verify/[token]
  participant Sig as core/verify
  participant RW as Reward_Engine
  participant AL as Alert_Engine
  C->>V: GET /verify/<encoded payload>
  V->>API: lookup + verify
  API->>Sig: decode payload, HMAC verify (timing-safe)
  Sig-->>API: {valid, product?, batch, dates}
  API->>API: record Scan_Event (valid or invalid, truncated geo)
  API->>RW: award points if valid + consumer session + not duplicate-window
  RW-->>API: {pointsAwarded, totalPoints, tier, tierChanged}
  API->>AL: increment rolling-24h counter for serial
  AL-->>API: alertRaised?
  API-->>V: {result, product details, points, alert}
  V-->>C: render result / counterfeit warning (+ recycle option if enabled)
```

**Client data flow (all screens):**
```mermaid
flowchart LR
  subgraph Screen["Container component"]
    Hook["useXxxQuery() / useXxxMutation()"]
    States{"RTK Query state"}
  end
  subgraph Store["Redux store"]
    Slice["API slice<br/>(endpoint + tags)"]
    Cache["Entity cache"]
  end
  Hook --> Slice --> Cache
  Slice -->|fetch /api/v1| API["Route handler"]
  API --> Repo["Repository (Supabase server client)"]
  States -->|pending| Spinner["Spinner / skeleton"]
  States -->|rejected| Err["Error banner"]
  States -->|fulfilled + empty| Empty["Empty state"]
  States -->|fulfilled| Data["Render data"]
```

### Deployment Shape (MVP)

Single Next.js application (App Router, Node runtime for API routes needing crypto/Supabase server clients) with a hosted **Supabase project** providing Postgres (RLS-enabled schema), Auth-adjacent infrastructure, and a storage bucket for product images/logos. Server-side secrets live only in environment variables (`SESSION_SECRET`, `OTP_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`, `RESEND_API_KEY`); the service-role key is never bundled into client code or exposed to route middleware running on the edge. TLS termination is handled by the hosting platform; the app sets HSTS and rejects non-TLS requests in production middleware settings.

---

## Components and Interfaces

### Client State Architecture (Redux Toolkit)

The store is the single source of client-side server data. Its shape:

```ts
// src/store/index.ts
import { configureStore } from "@reduxjs/toolkit";
import { authApi } from "./api/auth";
import { productLinesApi } from "./api/product-lines";
import { codesApi } from "./api/codes";
import { verifyApi } from "./api/verify";
import { rewardsApi } from "./api/rewards";
import { analyticsApi } from "./api/analytics";
import { apiKeysApi } from "./api/api-keys";
import { sessionSlice } from "./slices/session";

export const makeStore = () =>
  configureStore({
    reducer: {
      [authApi.reducerPath]: authApi.reducer,
      [productLinesApi.reducerPath]: productLinesApi.reducer,
      [codesApi.reducerPath]: codesApi.reducer,
      [verifyApi.reducerPath]: verifyApi.reducer,
      [rewardsApi.reducerPath]: rewardsApi.reducer,
      [analyticsApi.reducerPath]: analyticsApi.reducer,
      [apiKeysApi.reducerPath]: apiKeysApi.reducer,
      session: sessionSlice.reducer,
    },
    middleware: (gDM) =>
      gDM({ serializableCheck: false }).concat(
        authApi.middleware, productLinesApi.middleware, codesApi.middleware,
        verifyApi.middleware, rewardsApi.middleware, analyticsApi.middleware,
        apiKeysApi.middleware,
      ),
  });

export type AppStore = ReturnType<typeof makeStore>;
export type RootState = ReturnType<AppStore["getState"]>;
export type AppDispatch = AppStore["dispatch"];
export const useAppDispatch = () => useDispatch<AppDispatch>();
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector;
```

```tsx
// src/store/provider.tsx — mounted once in src/app/layout.tsx inside <body>
"use client";
export function StoreProvider({ children }: { children: React.ReactNode }) {
  const storeRef = useRef<AppStore>();
  if (!storeRef.current) storeRef.current = makeStore();
  return <Provider store={storeRef.current}>{children}</Provider>;
}
```

A shared `baseApi` helper (`src/store/api/base.ts`) constructs `fetchBaseQuery({ baseUrl: "/api/v1", credentials: "include" })`, unwraps the `{ "data": ... }` envelope, and normalizes `{ "error": { code, message } }` failures into typed `ApiError` payloads carried in the RTK Query `error` field.

### API Slices (`src/store/api/`)

| Slice | Key endpoints (RTK Query) | Tags | Consumed by |
|---|---|---|---|
| `authApi` | `register`, `verifyOtp`, `resendOtp`, `login`, `logout` (mutations); `getSession` (query) | `Session`, `Manufacturer` | `/register`, `/otp`, `/login`, `/success`, dashboard logout button |
| `productLinesApi` | `getProductLines`, `getProductLine`, `createProductLine`, `updateProductLine` (incl. threshold, recycling toggle, key rotation), `softDeleteProductLine` | `ProductLines`, `ProductLine(id)` | product-line screen steps, generate-code StepOne, view-code StepOne, analytics threshold config |
| `codesApi` | `generateCode`, `generateBulkCodes`, `listCodes(productLineId)` | `Codes`, `ProductLine(id)` | generate-code StepTwo, view-code StepTwo |
| `verifyApi` | `verifyToken(token)` | — (cache: never; consumers must always re-verify) | `/verify/[token]`, `/scan` result pane |
| `rewardsApi` | `getMyRewards`, `getLeaderboard` (polling interval ≤ 60 s), `recyclingCheckIn` | `Rewards`, `Leaderboard` | `/profile`, `/leaderboard`, `/recycle` |
| `analyticsApi` | `getAnalytics`, `getAlerts`, `resolveAlert`, `updateThreshold` | `Analytics`, `Alerts`, `ProductLine(id)` | `/dashboard/analytics`, dashboard home summary cards |
| `apiKeysApi` | `listApiKeys`, `issueApiKey` | `ApiKeys` | dashboard API-keys panel |

Conventions:

- Every slice defines **typed request/response interfaces** derived from the shared DTO types in `src/lib/core/types.ts`; hooks are exported alongside endpoints (`useGetProductLinesQuery`, `useCreateProductLineMutation`, ...).
- Mutations declare `invalidatesTags` (and where useful `onQueryStarted` optimistic updates) so lists and detail views refresh without manual refetch code in components.
- `verifyApi` uses `refetchOnMountOrArgChange: true` and no caching, since each scan must hit the server to record a Scan_Event.
- Polling endpoints (`leaderboard` ≤ 60 s, analytics ≤ 30 s) use RTK Query's `pollingInterval` rather than hand-rolled timers.

### Presentation Components

Screens extend existing routes; each keeps its `container/` directory and step pattern. All components now consume RTK hooks and Tailwind classes exclusively.

| Route | Existing basis | MVP change |
|---|---|---|
| `/register` | `register/container/register.tsx` (form UI exists) | Submit dispatches `authApi.register`; client-side password policy mirror; logo upload flows through the product-line/logo upload endpoint backed by the Supabase storage bucket. Pending state renders the form-level spinner; field errors come from the Zod-mirrored client schema. |
| `/otp` | `otp/container/otp.tsx` | OTP input dispatches `verifyOtp`; resend button dispatches `resendOtp` with cooldown-aware disabled state; `OTP_INVALID` / lockout errors surfaced in an error banner. |
| `/login` | `login/page.tsx` | Credentials dispatch `login`; generic error message on failure; on success the session slice updates and the router pushes `/dashboard`. |
| `/success` | `success/container/success.tsx` | Unchanged navigation to `/dashboard`. |
| `/dashboard` | `dashboard-home.tsx` menu | Keep menu; add logout (dispatches `logout`, clears cache via `api.util.resetApiState()`); remove mobile-only wrapper gate on dashboard subtree. Summary cards populated by `analyticsApi.getAnalytics`. |
| `/dashboard/product-line` | `product-line.tsx` + steps | StepOne renders `useGetProductLinesQuery` results with spinner while pending, empty state when no lines, and duplicate-name error banners on rejected create mutations; StepTwo creation form dispatches `createProductLine`; product images uploaded to the storage bucket. |
| `/dashboard/generate-code` | `generate-code.tsx` + steps | StepOne selects product line + batch/date fields from the cached product-line entity; generation dispatches `generateCode`; StepTwo renders the signed payload QR with PNG download; bulk generation dispatches `generateBulkCodes` with a progress-styled pending state. |
| `/dashboard/view-code` | `view-code.tsx` + steps | StepOne lists product lines with cached code counts (`Codes` tag); StepTwo lists codes for the selected product with QR preview/download. |
| `/dashboard/analytics` | `analytics.tsx` | Metrics from `useGetAnalyticsQuery` (30 s polling); geographic top-10 list, alerts panel (`useGetAlertsQuery`), per-line threshold configuration via `updateThreshold`; chart cards styled with the shared Tailwind tokens. |
| `/verify/[token]` | new | Public consumer result page (server component for fast first paint) with a client island dispatching `verifyApi.verifyToken` so the result pane shows a spinner while the request is pending and an error card on rejection. |
| `/scan` | new | Camera-based QR scan landing page using `getUserMedia` + BarcodeDetector (fallback: manual URL entry link), then routes to `/verify/[token]`. |
| `/leaderboard`, `/profile` | new | Consumer-facing leaderboard (≤ 60 s polling) and points/tier profile screens, all RTK-driven with spinners. |
| `/recycle` | new | "Recycle & Earn" flow linked from the verify result when the product line has recycling enabled; check-in dispatches `rewardsApi.recyclingCheckIn`. |

**Shared async-state UI components** (`src/components/ui/`):

- `Spinner` — animated SVG/circular indicator using Tailwind animate utilities; accepts size tokens.
- `Skeleton` — pulsing placeholder blocks (`animate-pulse`, rounded) with card/list/chart variants mirroring the layout they stand in for.
- `QueryState` — generic wrapper taking `{ isLoading, isError, isEmpty, onRetry }` plus render props for each state; renders `Skeleton` while the RTK query is pending, an error banner with a retry dispatch on rejection, an empty-state card when data is empty, and children when fulfilled. Every async-driven screen (login, register/OTP, dashboard, product line, generate/view code, analytics, verify, leaderboard, profile, recycle) routes its RTK Query states through this component so loading, error, and empty presentation are consistent across the app.
- `ErrorBanner`, `EmptyState`, `Toast` — shared surfaces mapped from `error.code` to friendly copy.

**Tailwind design language** (applies to every screen, existing and new):

- Utility classes exclusively; `globals.css` contains only the Tailwind directives, a small set of CSS custom properties for the palette tokens, and keyframes used by Tailwind animation utilities — no bespoke component CSS files and no ad-hoc inline styles except chart container sizing.
- Cards: `rounded-2xl`, subtle layered shadows (`shadow-md`/`shadow-lg` with low-opacity dark accents), generous whitespace on a consistent spacing scale (`p-4`/`gap-6` grid rhythm).
- Accents: gradient utilities (`bg-gradient-to-br from-… to-…`) for hero headers, primary buttons, and tier badges; dark-accent palette (deep slate/indigo base with cyan/emerald highlights) defined once as Tailwind theme tokens.
- Motion: `transition-colors`, `transition-transform`, `hover:` and `focus-visible:` variants on all interactive elements, with `disabled:opacity-50` for pending buttons; respects `prefers-reduced-motion`.
- Dashboard cards use a glassmorphism treatment (`bg-white/70 dark:bg-slate-900/70 backdrop-blur`) on the dark-accent dashboard background; consumer screens stay high-contrast and light for outdoor readability.
- Recharts styling reads colors, radii, and fonts from the same Tailwind-consistent tokens (exported as a TS constant from `src/lib/ui/tokens.ts`) so charts match the card system at 375/768/1280 px.

### Server Modules (`src/lib/core/`, pure — unchanged)

```ts
// qr-payload.ts
export interface QrPayload {
  productId: string;      // ULID product identifier
  batch: string;
  manufacturedOn: string;  // ISO date
  expiresOn: string;      // ISO date
  serial: string;         // globally unique token (see tokens.ts)
}
export function canonicalize(p: QrPayload): string;          // stable key-sorted serialization
export function encodePayload(p: QrPayload, sig: string): string; // base64url(JSON payload) + "." + sig
export function decodeToken(token: string): { payload: QrPayload; sig: string } | null;

// crypto-sign.ts
export function signPayload(canonical: string, key: string): string;   // HMAC-SHA256, hex
export function verifySignature(canonical: string, sig: string, key: string): boolean;

// tokens.ts
export function generateSerial(): string;   // 128-bit random, base32/Crockford, no ambiguous chars
export function generateApiKey(): { id: string; hash: string; plaintext: string };

// tiers.ts
export type Tier = "Bronze" | "Silver" | "Gold" | "Platinum";
export const TIER_BOUNDS = { Bronze: 0, Silver: 500, Gold: 2000, Platinum: 5000 } as const;
export function tierForPoints(points: number): Tier;
export function tierProgress(points: number): { tier: Tier; next: Tier | null; pointsToNext: number | null };

// rewards.ts
export function computeAward({ valid, duplicateWindow, recyclingEligible, pointsPerScan, recyclingBonus }): number;

// geo.ts
export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number;
export function isWithinRadius(a: GeoPoint, centre: GeoPoint, radiusMetres: number): boolean;
export function truncateGeo(geo: { lat: number; lng: number }): { lat: number; lng: number }; // ~2 decimal places (≈1.1km) for PII reduction

// password.ts
export function validatePassword(pw: string): { ok: boolean; reason?: string };

// errors.ts
export class ApiError extends Error { code: string; status: number; message: string; }
```

### Server Orchestration (`src/lib/server/`)

- `supabase/server.ts` — creates the service-role Supabase client (`createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })`). This module is imported **only** by route handlers and server-side repositories; nothing under `src/app/**` client components or `src/store/**` may import it. RLS is bypassed for the service role, so repositories always apply explicit `manufacturer_id` filters in addition to RLS (defence-in-depth runs both ways).
- `repositories/` — Supabase-backed data access with the same domain-facing interfaces as before: manufacturers, product-lines, codes, scan-events, consumers, points-ledger, recycling-centres, alerts, api-keys. Each repository takes a Supabase client (enabling mocked-client unit tests) and owns: table mapping, ULID generation, Postgres error translation (`23505` unique violation → typed conflict errors), transactional ledger appends, and RPC calls (`insert_code_unique`, `ledger_total_for_consumer`). The codes repository retries serial collisions against the unique index rather than relying on client-side pre-checks.
- `auth/session.ts` — HttpOnly, Secure, SameSite=Lax session cookie holding a signed session id; 24-hour sliding expiry; `getSession()` used by all protected handlers (RBAC: manufacturer scope filters every query by `manufacturerId`). Cookie mutations issued on login/OTP-verify/logout only. SameSite=Lax permits top-level navigations while blocking cross-site POSTs; in addition, all cookie-authenticated mutating endpoints require either a same-origin `X-Requested-With`/CSRF token header or a non-simple `Content-Type`, and reject requests bearing a `Origin` header for a foreign host.
- `auth/otp.ts` — 6-digit OTP generation, hashed storage with expiry, resend cooldown, and attempt lockout after 5 failed verifications per challenge (persisted in `otp_challenges.attempts`).
- `auth/api-key.ts` — `Authorization: Bearer vqk_...` lookup by SHA-256 hash with prefix pre-filter and timing-safe comparison; records `last_used_at`; revoked keys fail authentication.
- `rate-limit.ts` — token-bucket middleware factory: auth endpoints 10 req/IP/min; API-key endpoints 500 req/min with `Retry-After` on 429. Unchanged.
- `alert-engine.ts` — rolling 24-hour scan-count evaluation per serial against the product line's threshold; creates Alert rows idempotently (one open alert per serial per window).
- `reward-engine.ts` — duplicate-window check (serial+consumer within 24h) via the indexed ledger, points ledger append (transactional), tier-change detection, consumer totals refresh from the Postgres ledger totals function.
- `crypto/keys.ts` — per-product-line encryption key management: 32-byte secrets generated server-side, stored encrypted at rest in `product_lines.encryption_key`, exposed only to signing/verification code, and a `key_history` mechanism so rotation keeps previously issued codes verifiable (see Data Models). Rotation is exposed through `PATCH /api/v1/product-lines/:id` with `rotateKey: true` (session auth only).

### Middleware (`src/middleware.ts`)

- Dashboard route guard: any navigation to `/dashboard/**` without a present, structurally valid session cookie redirects to `/login?next=…` (full expiry is re-checked server-side on each request; middleware is a fast pre-filter only). Consumer routes (`/verify`, `/scan`, `/leaderboard`) remain public.
- Security headers applied to every response: `Content-Security-Policy` (script-src 'self'; no inline scripts except the Next.js nonce pattern; frame-ancestors 'none'), `Strict-Transport-Security` (max-age with includeSubDomains), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`.
- Production-mode rejection of plain-HTTP requests (TLS enforcement).

### API Surface (v1) — unchanged

| Method & Path | Auth | Purpose |
|---|---|---|
| `POST /api/v1/auth/register` | public | Create manufacturer (pending OTP). |
| `POST /api/v1/auth/verify-otp` | public | Activate account, create session. |
| `POST /api/v1/auth/resend-otp` | public | Re-issue OTP (cooldown). |
| `POST /api/v1/auth/login` | public | Password login, create session. |
| `POST /api/v1/auth/logout` | session | Destroy session. |
| `GET/POST /api/v1/product-lines` | session or API key | List / create product lines. |
| `GET/PATCH/DELETE /api/v1/product-lines/:id` | session or API key | Read / update (incl. threshold, recycling toggle, key rotation) / soft-delete. |
| `POST /api/v1/codes` | session or API key | Generate one code (single). |
| `POST /api/v1/codes/bulk` | session or API key | Generate up to 1,000 codes; returns all payloads. |
| `GET /api/v1/codes?productLineId=` | session | List generated codes for a product line. |
| `GET /api/v1/verify/:token` | public | Verify payload, record scan event, award points. |
| `GET /api/v1/rewards/me` | consumer session | Points balance, tier, progress. |
| `GET /api/v1/rewards/leaderboard` | public | Top 20 consumers by points. |
| `POST /api/v1/recycling/check-in` | consumer session | Claim recycling bonus with geo attestation. |
| `GET /api/v1/analytics` | session | Summary metrics, 6-month chart, per-product breakdown, top-10 geo. |
| `GET /api/v1/analytics/alerts` | session | Active counterfeit alerts. |
| `GET /api/v1/api-keys` / `POST /api/v1/api-keys` | session | List / issue API keys (plaintext shown once). |

All responses are JSON. Errors use `{ "error": { "code": "STRING_CODE", "message": "human readable" } }` with appropriate HTTP status (`400`, `401`, `403`, `404`, `409`, `422`, `429`, `500`). Success envelopes use `{ "data": ... }`, which the shared RTK `baseQuery` unwraps before caching.

### Reward / Tier / Leaderboard Interfaces

- Points ledger is append-only (`points_ledger` rows: consumer_id, code_serial, reason enum `AUTH_SCAN | RECYCLING_BONUS`, points, created_at). Totals are derived by the Postgres function `ledger_total_for_consumer(consumer_id)` (sum over the ledger) and cached on the consumer row for leaderboard reads; every award appends a ledger row and refreshes the cached total inside one transaction, so the cache can always be reconstructed from the ledger.
- `tierForPoints` implements the fixed bounds; the verify response includes tier progress so the UI can show congratulations on tier change.
- Leaderboard endpoint returns top 20 ordered by total points desc, ties broken by earlier `reached_at` timestamp; cached server-side for at most 60 seconds and polled client-side at the same cadence via `rewardsApi` polling.

---

## Data Models

Persistence moves from Prisma/SQLite to a **Supabase Postgres schema**. Identifiers remain ULIDs (sortable, collision-free) generated server-side by repositories. Table/column names use snake_case; TypeScript interfaces stay camelCase with explicit column mapping in the repository layer.

### Schema (Postgres / Supabase)

```sql
-- manufacturers: one row per manufacturer account
create table manufacturers (
  id                 text primary key,                  -- ULID, generated server-side
  holder_name        text not null,
  holder_email       text not null unique,
  password_hash      text not null,                      -- bcrypt, cost >= 12
  company_name       text not null,
  company_email      text not null,
  address            text not null,
  city               text not null,
  country            text not null,
  industry_type      text not null,
  company_size       text not null,
  year_established   int  not null,
  website            text,
  description        text,
  logo_url           text,                               -- public/signed URL into storage bucket
  status             text not null default 'PENDING',    -- PENDING | ACTIVE | SUSPENDED
  created_at         timestamptz not null default now()
);

-- otp_challenges: hashed OTP with expiry, attempts, lockout
create table otp_challenges (
  id              text primary key,
  manufacturer_id text not null unique references manufacturers(id) on delete cascade,
  code_hash       text not null,
  expires_at      timestamptz not null,
  attempts        int not null default 0,
  resend_cooldown_until timestamptz,
  created_at      timestamptz not null default now()
);

-- sessions: server-side session store; cookie carries only the opaque id
create table sessions (
  id              text primary key,
  manufacturer_id text not null references manufacturers(id) on delete cascade,
  expires_at      timestamptz not null,                 -- sliding 24h inactivity
  created_at      timestamptz not null default now()
);

-- product_lines: per-line encryption key, threshold, recycling flag
create table product_lines (
  id                    text primary key,
  manufacturer_id       text not null references manufacturers(id) on delete cascade,
  name                  text not null,
  unit_size             text not null,
  image_url             text not null,                   -- storage-bucket URL
  encryption_key        text not null,                   -- base64 32-byte secret, server-side only
  key_version           int not null default 1,          -- bumped on rotation
  counterfeit_threshold int not null default 5 check (counterfeit_threshold >= 2),
  recycling_enabled     boolean not null default false,
  created_at            timestamptz not null default now(),
  unique (manufacturer_id, name)                          -- duplicate-name prevention (Req 2.4)
);

-- key history keeps rotated keys verifiable for previously issued codes
create table product_line_key_history (
  id              text primary key,
  product_line_id text not null references product_lines(id) on delete cascade,
  key_version     int not null,
  encryption_key  text not null,
  retired_at      timestamptz not null default now(),
  unique (product_line_id, key_version)
);

-- codes: one row per generated QR payload; serial globally unique
create table codes (
  id                text primary key,
  product_line_id   text not null references product_lines(id) on delete cascade,
  serial            text not null unique,                -- global uniqueness (Req 3.7)
  batch             text not null,
  manufactured_on   timestamptz not null,
  expires_on        timestamptz not null,
  payload_canonical text not null,                        -- canonical string that was signed
  signature         text not null,
  key_version        int not null default 1,              -- key that signed this code
  created_at         timestamptz not null default now()
);

-- insert_code_unique(...) RPC: single-statement insert relying on the unique
-- index; raises 23505 on collision so repositories retry generation ≤3 times.

-- consumers: reward account, optionally anonymous until registration
create table consumers (
  id            text primary key,
  email         text unique,
  display_name  text,
  points_total  int not null default 0,                  -- cache of ledger_total_for_consumer(id)
  reached_at    timestamptz not null default now(),      -- tie-break for leaderboard ordering
  created_at    timestamptz not null default now()
);

-- points_ledger: append-only audit trail of every award
create table points_ledger (
  id          text primary key,
  consumer_id text not null references consumers(id) on delete cascade,
  code_serial text,
  reason      text not null check (reason in ('AUTH_SCAN','RECYCLING_BONUS')),
  points      int not null,
  created_at  timestamptz not null default now()
);
create index points_ledger_window_idx
  on points_ledger (consumer_id, code_serial, reason, created_at);
-- ledger_total_for_consumer(consumer_id) returns sum(points);
-- award flows append a row and refresh consumers.points_total in one transaction.
-- No UPDATE/DELETE grant exists for this table (append-only, audit-friendly).

-- scan_events: one row per verification attempt (valid or invalid)
create table scan_events (
  id          text primary key,
  code_serial text not null,                              -- serial attempted (exists or not)
  code_id     text references codes(id),                  -- null when token unknown/invalid
  valid       boolean not null,
  consumer_id text,
  city        text,
  country     text,
  geo_lat_trunc double precision,                         -- truncated latitude (~2 dp)
  geo_lng_trunc double precision,
  created_at  timestamptz not null default now()
);
create index scan_events_serial_window_idx on scan_events (code_serial, created_at);  -- alert evaluation
create index scan_events_created_idx on scan_events (created_at);                     -- near-real-time analytics

-- recycling_centres: registered drop-off points
create table recycling_centres (
  id         text primary key,
  name       text not null,
  address    text not null,
  lat        double precision not null,
  lng        double precision not null,
  created_at timestamptz not null default now()
);

-- alerts: counterfeit threshold breaches
create table alerts (
  id              text primary key,
  code_serial     text not null,
  product_line_id text not null references product_lines(id) on delete cascade,
  scan_count      int not null,
  window_start    timestamptz not null,
  resolved_at     timestamptz,
  created_at      timestamptz not null default now()
);
create index alerts_open_idx on alerts (product_line_id, resolved_at);

-- api_keys: hashed long-lived keys for third-party clients
create table api_keys (
  id             text primary key,
  manufacturer_id text not null references manufacturers(id) on delete cascade,
  key_hash       text not null unique,                    -- SHA-256 of plaintext
  prefix         text not null,                           -- first 8 chars for identification
  last_used_at   timestamptz,
  revoked_at     timestamptz,
  created_at     timestamptz not null default now()
);
```

### Row Level Security (defence-in-depth)

Supabase RLS is enabled on every manufacturer-scoped table (`product_lines`, `codes` (via its product line), `alerts`, `api_keys`) plus `sessions` and `otp_challenges`. Application-level RBAC (explicit `manufacturer_id` filters in repositories and handlers) remains the primary enforcement, and RLS guarantees isolation even if a filter is missed. Because all server access uses the service-role client, RLS policies are written against the manufacturer identity threaded through a dedicated Postgres role/session claim (`app.manufacturer_id`), which `supabase/server.ts` sets per request when the client is created; the anon key is not granted any table privileges that could bypass these policies, and the anon role cannot read `product_lines.encryption_key`, `product_line_key_history`, `manufacturers.password_hash`, `otp_challenges`, or `api_keys` under any policy. Representative policies:

```sql
alter table product_lines enable row level security;
create policy product_lines_owner_all on product_lines
  for all using (manufacturer_id = current_setting('app.manufacturer_id', true))
  with check (manufacturer_id = current_setting('app.manufacturer_id', true));

alter table codes enable row level security;
create policy codes_owner_read on codes
  for select using (product_line_id in (
    select id from product_lines where manufacturer_id = current_setting('app.manufacturer_id', true)
  ));

alter table points_ledger enable row level security;
create policy points_ledger_no_update on points_ledger
  for select using (consumer_id = current_setting('app.consumer_id', true));
-- insert granted only through the awarding RPC; update/delete revoked entirely.
```

### Storage Bucket

A private bucket `product-images` stores product line images and manufacturer logos. Uploads are accepted only by an authenticated server route (session-scoped, file type/size validated), which then writes the resulting storage path onto `product_lines.image_url` / `manufacturers.logo_url` and serves images through signed URLs (short-lived) or a CDN-backed public bucket policy chosen per environment. The anon key has no bucket write privileges.

### Supabase Functions

- `insert_code_unique` — insert RPC used by the codes repository; relies on the serial unique index and surfaces `23505` for retry handling.
- `ledger_total_for_consumer` — SQL function summing the append-only ledger for a consumer; used by the reward read model and to rebuild `consumers.points_total` after any drift.
- Award transaction (append ledger row + refresh cached total + record scan event) is implemented as a single Postgres transaction so partial failures cannot award points without a scan record.

### Data Model Decisions

- **Per-product-line encryption keys with versioned history** (not per-manufacturer) so that rotating or revoking a compromised key is scoped to one product, bulk generation for different products cannot share signing material, and previously issued codes remain verifiable via `product_line_key_history` after rotation. `codes.key_version` records which key signed each code; verification resolves the key by version, preferring the active key.
- **Serial uniqueness enforced by Postgres** (unique index + insert RPC), with application-level retry on collision; the serial is also embedded in the signed payload so a fabricated serial cannot pass verification without the key.
- **Append-only points ledger with derived totals** gives an auditable reward history, makes duplicate-window checks a simple indexed lookup (`consumer_id + code_serial + reason = AUTH_SCAN + created_at within 24h`), and guarantees the cached balance can always be recomputed exactly from the ledger.
- **Truncated geo storage** (≈2 decimal places plus city/country labels) satisfies Req 8.8 without storing precise consumer coordinates.
- **Alert idempotency** — one open alert per serial per rolling window prevents alert storms; the dashboard resolves alerts manually.
- **Supabase access confined to server routes** — the browser only ever talks to `/api/v1`; secrets (`SUPABASE_SERVICE_ROLE_KEY` above all) live only in server environment variables, so no client bundle can reach Postgres directly.

---

## Error Handling

### Error Envelope

Every API handler wraps logic in a common `withApi(handler)` helper that converts thrown errors into structured JSON:

```json
{ "error": { "code": "PRODUCT_LINE_DUPLICATE_NAME", "message": "A product line with this name already exists." } }
```

The shared RTK Query `baseQuery` converts these envelopes into typed error objects (`{ code, message, status }`) so every screen can branch on `error.code` uniformly.

### Error Taxonomy

| Condition | Code | HTTP |
|---|---|---|
| Malformed/invalid request body (Zod failure) | `VALIDATION_ERROR` | 422 |
| Missing/expired session or bad API key | `UNAUTHENTICATED` | 401 |
| Resource belongs to another manufacturer | `FORBIDDEN` | 403 |
| Cross-origin cookie-authenticated mutation without CSRF token | `CSRF_REJECTED` | 403 |
| Unknown token/route/resource | `NOT_FOUND` | 404 |
| Duplicate product line name | `PRODUCT_LINE_DUPLICATE_NAME` | 409 |
| Duplicate serial collision after retries | `SERIAL_COLLISION` | 500 (logged, retried transparently) |
| OTP expired or incorrect | `OTP_INVALID` | 400 (attempts tracked; lockout after 5) |
| OTP attempts exhausted | `OTP_LOCKED_OUT` | 429 |
| OTP resend too soon | `OTP_RESEND_COOLDOWN` | 429 |
| Weak password | `PASSWORD_POLICY` | 422 |
| Auth rate limit exceeded | `RATE_LIMITED` | 429 + `Retry-After` |
| API rate limit (>500/min) | `RATE_LIMITED` | 429 + `Retry-After` |
| Bulk request > 1,000 codes | `BULK_LIMIT_EXCEEDED` | 422 |
| Storage upload rejected (type/size) | `UPLOAD_REJECTED` | 422 |
| QR signature invalid or serial unknown | rendered result, not an API error — consumer page shows counterfeit warning (Req 4.3) and scan event recorded with `valid=false` | |

Postgres error codes raised by Supabase are translated centrally: `23505` unique violation → the domain conflict codes above; `23514` check violation (threshold < 2) → `VALIDATION_ERROR`; `42P01`/connection errors → 500 with generic copy and server-side structured logging.

### Client-Side Handling

- Every async screen routes RTK Query state through the shared `QueryState` component: pending → `Spinner`/`Skeleton`, rejected → `ErrorBanner` with retry dispatch, fulfilled-empty → `EmptyState`, fulfilled → content. This applies uniformly to login, register/OTP, dashboard, product line, generate/view code, analytics, verify, leaderboard, profile, and recycle screens.
- Screens render inline error banners from `error.code` (mapped to friendly copy); login failures show a generic "invalid credentials" message that never reveals which field failed (Req 1.6). Mutations disable their submit button and show an inline spinner while pending (`disabled:opacity-50` + spinner) to prevent double submits (including OTP and code generation).
- OTP screen offers resend on `OTP_INVALID`/expiry per Req 1.4 and surfaces the lockout state distinctly after the fifth failed attempt.
- Verify page treats any server error as "unable to verify — try again" while still recording the scan attempt where the request reached the server; the consumer result island shows a spinner during the pending verification request.

### Security Error Handling

- bcrypt cost 12; login compares hashes server-side only; timing-safe comparisons (`crypto.timingSafeEqual`) for HMAC verification, OTP hash comparison, and API-key hash lookup. Password/OTP failure paths return in constant time regardless of whether the account exists.
- Sessions expire after 24h inactivity; logout deletes the session row and clears the cookie. Session cookies are HttpOnly, Secure, SameSite=Lax, and Path-scoped; CSRF protection for cookie-authenticated mutations combines SameSite with an origin check plus a same-origin request token as described under Server Orchestration.
- All handler inputs pass Zod schemas before touching repositories (Req 8.6); repositories use Supabase query builders / parameterized RPCs, preventing SQL injection.
- Rate limiter returns `429` with `Retry-After` seconds until the bucket refills.
- Secrets (`SESSION_SECRET`, `OTP_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, HMAC keys) exist only in server environment variables; none is ever serialized into a response, page payload, or client bundle.
- Encryption-key rotation failures roll back atomically (no half-rotated state): the active key and its history are updated in one transaction, and old codes keep verifying through the key history.

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Property-based testing applies to this feature because its security and business core is a set of pure functions (payload codec, HMAC signing, password policy, tier math, award rules, geo distance, rate-limiter state machine, aggregation/ranking) with large input spaces, exercised by randomized integration states (multi-account product lines, codes, scan events, ledgers) against Supabase-backed repositories. UI layout, Tailwind styling, TLS, email delivery, Lighthouse, cache-TTL checks, and Supabase infrastructure configuration (RLS enablement, bucket policies, header presence) stay outside PBT and are covered by example, integration, and smoke tests listed in the Testing Strategy.

The 19 properties below are preserved from the approved design with identical statements and requirement mappings; only their target-module references changed where the repository layer moved from Prisma/SQLite to Supabase (Properties 2, 3, 7, and 11), and Property 1's generator corpus now also exercises key-version variation to cover encryption-key rotation.

### Property 1: QR payload codec round trip with tamper resistance

For any valid QR payload (product id, batch, manufacturing date, expiration date, unique serial) and any product encryption key (including distinct key versions as produced by rotation), encoding then decoding the token yields the original payload; signing the canonicalized payload with HMAC-SHA256 is deterministic for the same key and payload and differs under a different key; and for any single-field mutation of the payload (batch, dates, serial, product id), signature verification fails while the original verifies.

**Validates: Requirements 3.2, 3.3, 4.1, 4.2, 4.3**

### Property 2: Serial token global uniqueness and charset conformance

For any sequence of serial generation calls (including bulk generation up to 1,000 codes per request), all produced serial tokens are pairwise distinct, non-empty, and composed only of characters from the defined unambiguous alphabet; a persisted Code record exists for every generated payload with field equality on retrieval (create/read round trip through the Supabase codes repository and its unique serial index), including owning manufacturer.

**Validates: Requirements 3.5, 3.7, 9.3**

### Property 3: Cross-account access is denied (RBAC/ownership plus RLS)

For any two distinct manufacturers and any resource (product line, code, analytics data) owned by one of them, requests made under the other manufacturer's session or API key to read, create-against, or update that resource are rejected with an authorisation error, produce no persisted changes, and listing endpoints return exactly the caller's own resources (set equality) with no foreign identifiers present in responses; the same isolation holds at the persistence layer when repository-level ownership filters are omitted, because the RLS policies scoped to the request's manufacturer identity return only owned rows.

**Validates: Requirements 2.2, 3.6, 8.5**

### Property 4: Product line name uniqueness within an account

For any manufacturer and any sequence of product line creation attempts with arbitrary names (including duplicate names and names duplicated across other accounts), the persisted set of product line names within each account remains free of duplicates, duplicate attempts return a conflict error, and duplicate names across different accounts are permitted.

**Validates: Requirements 2.4, 2.3**

### Property 5: Product detail content and code-count consistency

For any product line with any number of generated codes, the product detail payload contains the line's name, unit size, and image, and its reported total generated codes equals the exact count of Code records referencing that line.

**Validates: Requirements 2.5, 2.1**

### Property 6: Award computation rule (scan points, defaults, recycling bonus, duplicate window)

For any combination of scan validity, duplicate-window membership, recycling eligibility, and configurable point values (including the defaults of 10 authentication points and 20 recycling bonus), the computed award equals the standard authentication points when the scan is valid and outside the duplicate window, adds the recycling bonus when the scan is recycling-eligible, and is zero otherwise; and for any consumer, serial, and award history, the duplicate-window predicate is true exactly when an authentication award exists for that consumer and serial within the trailing 24 hours.

**Validates: Requirements 4.5, 5.1, 5.3, 7.2, 7.5**

### Property 7: Points balance equals ledger sum and tier assignment is monotone with correct progress

For any consumer with any sequence of ledger entries, the reported total points balance equals the sum of ledger points, whether computed by the Postgres ledger totals function or read from the cached consumer total; and for any non-negative point total (including the boundaries 499, 500, 1,999, 2,000, 4,999, and 5,000), the assigned tier matches the fixed tier bounds table, tier assignment is non-decreasing in points, the reported progress to the next tier matches the tier bounds arithmetic, and any point delta that crosses a tier boundary is flagged as a tier change with the resulting tier equal to the tier of the new total.

**Validates: Requirements 5.2, 5.5, 5.6**

### Property 8: Leaderboard ranking invariant

For any population of consumers with arbitrary point totals (including ties and populations smaller than 20), the leaderboard contains at most the top 20 consumers, is ordered by total points descending with ties broken deterministically by earlier attainment, and always includes the highest-scoring consumer.

**Validates: Requirements 5.4**

### Property 9: Password policy acceptance and rejection

For any string, the password validator accepts it exactly when its length is at least 8 and it contains at least one uppercase letter, one lowercase letter, one digit, and one special character; strings violating exactly one constraint (including boundary lengths 7 and 8) are rejected.

**Validates: Requirements 1.7**

### Property 10: Session validity sliding window

For any pair of current time and last-session-activity timestamps, session validity is true exactly when the elapsed inactivity is within 24 hours, and expiry of an otherwise valid session yields an unauthenticated response on protected endpoints.

**Validates: Requirements 1.8, 8.4**

### Property 11: Scan-event recording per attempt

For any sequence of verification attempts mixing valid and invalid tokens, each attempt results in exactly one additionally recorded scan event carrying the attempted serial and the correct validity flag, so the total count of scan events increases by exactly the number of attempts.

**Validates: Requirements 4.4**

### Property 12: Counterfeit alert threshold window predicate

For any sequence of scan timestamps for a serial and any configured per-product-line threshold (minimum 2, default 5), the alert-raised predicate is true exactly when the count of scans within the trailing 24-hour window exceeds the threshold, and only one open alert exists per serial per window.

**Validates: Requirements 6.5, 6.7**

### Property 13: Analytics aggregation correctness

For any manufacturer with arbitrary codes, product lines, and scan events: each summary metric (total codes, active lines, codes this calendar month, verified scans) equals the exact count over that manufacturer's data; the monthly generation aggregation returns exactly the previous six calendar months with bucket counts equal to the codes created in each month; the per-product-line scan breakdown counts sum to the total verified scans with percentages equal to count over total within rounding tolerance; and the geographic listing equals the brute-force top 10 locations by scan count, ordered descending.

**Validates: Requirements 6.1, 6.2, 6.3, 6.4**

### Property 14: Recycling proximity and module isolation

For any pair of geographic coordinates, the computed haversine distance is symmetric, is zero within tolerance only for equal points, and the within-radius predicate is true exactly when the distance is at most 500 metres from a registered recycling centre; and for any set of product lines with arbitrary recycling flags, toggling the recycling flag of one product line leaves every other product line's flag unchanged.

**Validates: Requirements 7.3, 7.6**

### Property 15: Rate-limiter window bounds with retry signalling

For any sequence of request arrival times against a configured limiter (10 requests per minute per IP for auth endpoints, 500 requests per minute for API-key endpoints), the number of admitted requests within any 60-second window never exceeds the configured bound, and every rejected request responds with HTTP 429 carrying a Retry-After header.

**Validates: Requirements 8.7, 9.6**

### Property 16: Error envelope conformance

For any API request that produces a non-2xx response (unauthenticated, unauthorised, validation failure, not found, conflict, rate limited), the response body parses as a JSON error envelope containing a non-empty error code drawn from the documented taxonomy and a human-readable message.

**Validates: Requirements 9.5, 8.6**

### Property 17: Encryption key non-disclosure

For any manufacturer with arbitrary product-line encryption keys (active or rotated into history), no API response body or serialized page payload for that manufacturer's endpoints ever contains the key material in raw or common encoded form.

**Validates: Requirements 8.1, 8.8**

### Property 18: Geo truncation for scan events

For any consumer scan location coordinates, the persisted scan-event record stores only the truncated geographic form (at most the defined precision), never the raw coordinates, and the raw values do not appear in scan-event responses.

**Validates: Requirements 8.8**

### Property 19: API key uniqueness and hash distinctness

For any number of generated API keys, the plaintext keys are pairwise distinct and their stored hashes are pairwise distinct, and a key's stored hash never equals the plaintext.

**Validates: Requirements 9.2**

---

## Testing Strategy

Dual approach: property-based tests verify the universal properties above across randomized inputs; example/unit and integration tests pin concrete scenarios, error branches, UI behaviour, and Supabase infrastructure configuration. Property-based testing uses **fast-check** (Node/TypeScript ecosystem) via Vitest — no in-house PBT framework. Every property test runs at least 100 iterations and is tagged with a comment in the form **Feature: veri-q-pro, Property {number}: {property text summary}** referencing the design property it validates.

Repository-level property tests run against a mocked Supabase client (`src/lib/server/__tests__/supabase-mock.ts` implements the query-builder surface over an in-memory table model, including unique indexes and `23505` simulation) so randomized iterations stay fast; the same properties are spot-checked against a disposable Supabase schema in integration runs.

### Test Suite Layout

```
src/lib/core/__tests__/            # pure-function property tests (fast-check)
src/lib/server/__tests__/          # orchestration tests with mocked Supabase repositories
src/store/__tests__/               # RTK slice/hook tests incl. loading-state property tests
tests/integration/                 # route-handler tests against a disposable Supabase schema/project
tests/ui/                          # rendering/viewport/Tailwind example tests
tests/smoke/                       # config/headers/RLS/tooling checks
```

### Property Tests (fast-check, >=100 iterations each)

| Design Property | Target module(s) | Generator focus |
|---|---|---|
| 1 Payload codec + tamper resistance (incl. key versions) | `core/qr-payload`, `core/crypto-sign`, `server/crypto/keys` key history resolution | random payloads (ids, batches, date pairs with exp>mfg, serials), random keys and key-version pairs (active vs rotated), per-field mutations |
| 2 Serial uniqueness + code round trip | `core/tokens`, Supabase-backed codes repository (mocked client + unique-index simulation) | bulk generation up to 1,000, charset regex oracle, `23505` retry path |
| 3 RBAC cross-account denial incl. RLS fallback | route handlers + repositories (filters present) and repositories with ownership filters deliberately removed (RLS-simulated scoping) | two accounts, random resource ownership matrices |
| 4 In-account name uniqueness | product-line repository/service (unique-constraint translation) | random name sets incl. intra/inter-account duplicates |
| 5 Detail content + code-count consistency | product-line service | random lines with random code counts |
| 6 Award rule + duplicate window | `core/rewards`, reward-engine (ledger-window query against mocked repository) | flag cross-product, configs incl. defaults 10/20, random award histories |
| 7 Balance = ledger sum (Postgres totals function mirrored by mock); tier bounds/monotonicity | `core/tiers`, rewards read model (`ledger_total_for_consumer` mock) | random ledgers; point values incl. 499/500/1999/2000/4999/5000 and random deltas |
| 8 Leaderboard ranking | leaderboard read model | random consumer populations incl. ties, <20 and >20 |
| 9 Password policy | `core/password` | random strings plus constructed one-constraint-violation cases, lengths 7/8 |
| 10 Session sliding window | `server/auth/session` (sessions table mocked via Supabase repository) | random (now, lastSeen) pairs; expired-session access |
| 11 Scan-event per attempt | verify handler + scan-events repository | random valid/invalid token sequences |
| 12 Alert threshold window | `server/alert-engine` | random scan timestamp sequences, thresholds incl. min 2/default 5 |
| 13 Analytics aggregation | analytics service (pure aggregation layer) | random codes/lines/scans across 12 months, many locations |
| 14 Geo radius + module isolation | `core/geo`, product-line PATCH | random coordinate pairs incl. ~500m boundary; multi-line flag toggling |
| 15 Rate limiter bounds | `server/rate-limit` | random arrival sequences; bounds 10 and 500 per 60s; 429 + Retry-After |
| 16 Error envelope conformance (incl. Postgres error translation) | `withApi` wrapper + Supabase error-code translation | faulting request corpus across endpoints, injected `23505`/`23514` errors |
| 17 Key non-disclosure (active + rotated history keys) | all manufacturer endpoints/pages | random keys and key-history sets, response-body scanning |
| 18 Geo truncation | `core/geo.truncateGeo` + scan-events repository | random coordinates, raw-value absence assertions |
| 19 API key uniqueness/hash distinctness | `core/tokens.generateApiKey` | bulk key generation |

**RTK Query state property test (supports the loading-state revision, outside the 19 numbered properties):** for any screen-level component wired to an API slice and any mocked RTK Query lifecycle state (pending / fulfilled-empty / fulfilled / rejected), the component renders exactly one spinner/skeleton subtree while pending, an empty-state block when data is empty, an error banner with retry when rejected, and content when fulfilled — asserted across randomized state fixtures through the shared `QueryState` wrapper. Tagged as **Feature: veri-q-pro, Property UI-1: pending/empty/error/fulfilled rendering per RTK Query state**.

### Unit / Example Tests

- Registration happy path with all fields; optional fields omitted (Req 1.1).
- OTP verify success activates account and redirects (1.3); expired/incorrect OTP error + resend flow with cooldown and lockout after the fifth attempt persisted in `otp_challenges.attempts` (1.4).
- Login success redirect and generic invalid-credentials response identical for unknown email vs wrong password, in constant time (1.5, 1.6).
- Middleware dashboard guard: missing session cookie redirects to `/login`; valid cookie passes; expired session yields 401 from protected endpoints (1.8, 8.4).
- CSRF middleware: cross-origin cookie-authenticated POST without the same-origin token is rejected; same-origin mutation with token succeeds.
- Product line creation missing name/unitSize/image returns 422 (2.1); default threshold 5 on creation and rejection of threshold value 1, including Postgres `23514` translation (6.7).
- Product image/logo upload through the storage route writes to the `product-images` bucket and sets the URL; oversized/wrong-type uploads rejected with `UPLOAD_REJECTED`.
- Generate-code required fields and mfg/exp date ordering rejection (3.1); QR rendering step shows QR and PNG download link (3.4).
- Encryption-key rotation: after rotating a product line's key, previously issued codes still verify via key history and newly generated codes verify with the active key; rollback keeps the previous state intact.
- Anonymous scan shows product details plus registration prompt without blocking results (4.6); the verify result island renders a spinner while the verification request is pending.
- Tier-change congratulations notification render on crossing 500 points (5.6); recycling CTA presence/absence per product line flag (7.1); recycling ledger rows for an eligible scan (7.2).
- Recycling centre CRUD round trip (7.4).
- Alert detail view contains product name, serial, scan count, geo summary (6.6).
- API-key auth flow: valid key authenticates; revoked/unknown key returns 401 (9.2); bulk boundary: 1,000 codes succeed, 1,001 rejected with `BULK_LIMIT_EXCEEDED` (9.3).
- RTK slice tests: mutations invalidate the documented tags; `verifyApi` never caches; leaderboard/analytics polling intervals are within the 60s/30s bounds; components consume hooks only (no direct fetch) (architecture guard).
- Verify page renders in 375px viewport without horizontal overflow and with >=14px text sizes (10.1, 10.6); dashboard renders multi-column at 1280px and single-column stacked at 375px, with legible chart axis labels at 375/768/1280 (11.1–11.4).
- Camera scan page uses getUserMedia/BarcodeDetector with fallback link when unsupported (10.4, 10.5).

### Integration Tests (route handlers against a disposable Supabase schema/project)

- Register -> OTP challenge created and mail stub invoked once (1.2); session persists across navigation without re-authentication (1.8).
- Duplicate product name creation returns 409 and state unchanged (2.4); product line list scoped to account (2.2).
- Code generation stores payload, timestamp, and account; cross-account generation rejected with no code persisted, with the RLS policies also blocking the row even when the application filter is omitted (3.5, 3.6).
- Verify endpoint: valid signature returns product name/batch/dates (4.2); invalid signature or unknown serial returns counterfeit-warning result with a recorded invalid scan event (4.3, 4.4); verification completes within the 3-second budget in the test environment (4.7).
- Reward engine credits points on valid scan and prevents duplicate award for same serial/consumer within 24h via the ledger-window check; the Postgres totals function matches the ledger sum after each award (5.1, 5.3).
- Threshold-burst scan sequence raises a dashboard-visible alert (6.5).
- Recycling scan at a centre location awards standard + bonus rows; scan outside radius awards standard only (7.2, 7.5).
- Storage bucket round trip: upload -> URL issuance -> image renders in product line detail; anon write attempts denied.
- Session idle beyond 24h returns 401 on protected endpoint (8.4); auth endpoint 11th request within a minute returns 429 (8.7).
- Third-party API: create product line, bulk generate codes, retrieve scan events, all scoped to the key's manufacturer (9.1); API burst beyond 500/min returns 429 with Retry-After (9.6); error responses conform to the envelope (9.5).

### Smoke Tests

- bcrypt cost constant equals 12 and stored hashes verify against originals (8.3).
- Security headers present on representative HTML and API responses: CSP, HSTS, X-Frame-Options DENY, X-Content-Type-Options, Referrer-Policy (8.2 and revision hardening).
- RLS enabled on every manufacturer-scoped table; anon key has no privileges on key/hash/OTP tables; service-role key absent from client bundles.
- Tailwind-only styling audit: `globals.css` contains only Tailwind layers/tokens/keyframes; no bespoke component CSS files; inline styles limited to chart container sizing.
- API routes mounted under `/api/v1` with version marker present (9.4).
- TLS/production middleware configuration rejects insecure transport (8.2).
- `/verify/[token]` is a public server-rendered route requiring no native app or auth gate (10.3).
- Leaderboard cache TTL and poll interval <= 60s (5.7); analytics cache TTL and poll interval <= 30s (6.8).
- Lighthouse CI mobile performance >= 80 on the verify page (10.2).
- Consumer-facing screens use minimum 14px text sizes via style audit (10.6).

### Test Tooling Notes

- Runner: Vitest with `--run` for single execution in CI.
- PBT library: fast-check (`fc`), `numRuns` set to at least 100 per property; failing counterexamples recorded and attached to the task/bug report.
- Persistence for tests: a Supabase in-memory mock client for property iterations (fast, deterministic-seeded, models unique indexes and Postgres error codes), plus a disposable Supabase project/schema provisioned per CI integration run (apply the schema SQL, run handler-level tests, tear down). No production project is ever touched by tests.
- Redux store tests use RTK Query's `jest-friendly`-style integration via a per-test store with a mocked `fetchBaseQuery` (or `msw` request interception), asserting cache, tag invalidation, and state transitions.
- Email, geo, camera, and external services are stubbed at the module boundary so property iterations remain fast and deterministic-seeded.
