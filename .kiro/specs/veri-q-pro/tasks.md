# Implementation Plan: VeriQPro MVP (QR Product Authentication)

## Overview

Implement the approved VeriQPro MVP design on top of the existing Next.js 15 / React 19 app: pure TypeScript domain modules under `src/lib/core/`, Supabase Postgres persistence with RLS behind server-only repositories, a Redux Toolkit store with RTK Query API slices, Tailwind-only shared async-state UI, the `/api/v1` route surface (session + API-key auth, rate limiting, structured error envelopes), and the manufacturer/consumer screens including `/verify/[token]`, `/scan`, rewards, recycling, analytics, and alerts. Every async screen routes RTK Query state through the shared `QueryState` spinner/skeleton/error/empty wrapper. Testing uses Vitest + fast-check (≥100 runs per property) against the 19 design correctness properties, plus unit, integration, and smoke suites.

## Tasks

- [x] 1. Set up project foundation and shared configuration
  - Add dependencies: `@reduxjs/toolkit`, `react-redux`, `zod`, `bcryptjs` (cost 12), `@supabase/supabase-js`, `ulid` (or equivalent ULID generator), `vitest`, `fast-check`, `@vitejs/plugin-react` (or Next-compatible Vitest setup), `msw` for store tests
  - Add `vitest.config.ts` with path aliases matching `tsconfig.json`, and npm scripts `test` / `test:run` executing `vitest --run` (CI single-shot)
  - Define environment variable surface in `.env.example`: `SESSION_SECRET`, `OTP_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`, `RESEND_API_KEY`; add a runtime guard module (`src/lib/server/env.ts`) that fails fast on missing server secrets
  - Create `src/lib/core/types.ts` with shared DTO/domain interfaces (Manufacturer, ProductLine, Code, ScanEvent, Consumer, LeaderboardEntry, Alert, ApiKey, tier/progress types) used by both API slices and route handlers
  - Create `src/lib/core/errors.ts` with the `ApiError` class (`code`, `status`, `message`) covering the documented error taxonomy
  - _Requirements: 8.1, 9.5_

- [x] 2. Implement pure domain core modules (`src/lib/core/`)
  - [x] 2.1 Implement `qr-payload.ts`
    - `QrPayload` interface (productId, batch, manufacturedOn, expiresOn, serial), `canonicalize` (stable key-sorted serialization), `encodePayload` (base64url payload + "." + signature), `decodeToken` returning payload + signature or null
    - _Requirements: 3.2, 4.1_
  - [x] 2.2 Implement `crypto-sign.ts`
    - `signPayload(canonical, key)` HMAC-SHA256 hex; `verifySignature` using `crypto.timingSafeEqual` comparison
    - _Requirements: 3.3, 8.1_
  - [x] 2.3 Implement `tokens.ts`
    - `generateSerial()`: 128-bit random, base32/Crockford unambiguous alphabet; `generateApiKey()`: `vqk_`-prefixed plaintext + SHA-256 hash + prefix (first 8 chars)
    - _Requirements: 3.7, 9.2_
  - [x] 2.4 Implement `tiers.ts` and `rewards.ts`
    - `TIER_BOUNDS` (Bronze 0, Silver 500, Gold 2000, Platinum 5000), `tierForPoints`, `tierProgress` (tier, next, pointsToNext), tier-change detection helper; `computeAward({valid, duplicateWindow, recyclingEligible, pointsPerScan=10, recyclingBonus=20})`
    - _Requirements: 5.1, 5.5, 7.2, 7.5_
  - [x] 2.5 Implement `geo.ts` and `password.ts`
    - `haversineKm`, `isWithinRadius` (500 m default), `truncateGeo` (~2 decimal places); `validatePassword` enforcing ≥8 chars with upper/lower/digit/special
    - _Requirements: 7.3, 8.8, 1.7_
  - [x]* 2.6 Write unit tests for core modules
    - Example tests pinning tier boundaries (499/500/1999/2000/4999/5000), award defaults 10/20, password boundary lengths 7/8, codec tamper examples
    - _Requirements: 1.7, 5.5, 7.2_

- [x] 3. Implement Supabase persistence layer (schema, RLS, repositories)
  - [x] 3.1 Create schema migration SQL under `supabase/migrations/`
    - Tables per the design: `manufacturers`, `otp_challenges`, `sessions`, `product_lines` (unique (manufacturer_id, name), threshold check ≥2, recycling flag, key_version), `product_line_key_history`, `codes` (unique serial), `consumers`, `points_ledger` (append-only, window index), `scan_events` (serial-window and created_at indexes), `recycling_centres`, `alerts`, `api_keys`; ULID ids generated server-side
    - _Requirements: 2.3, 2.4, 3.5, 3.7, 8.3_
  - [x] 3.2 Implement RLS policies, Postgres functions, and storage bucket setup
    - Enable RLS on all manufacturer-scoped tables plus `sessions`/`otp_challenges`; owner policies keyed on `app.manufacturer_id` session claim; no anon privileges on encryption-key/history, password_hash, OTP, or API-key tables; `insert_code_unique` RPC (surfaces `23505`), `ledger_total_for_consumer` totals function, transactional award RPC; private `product-images` bucket with server-route-only upload policy
    - _Requirements: 8.5, 8.1, 9.2_
  - [x] 3.3 Implement `src/lib/server/supabase/server.ts`
    - Service-role client factory (`persistSession: false`) that sets the `app.manufacturer_id` / `app.consumer_id` claims per request; import-restricted to server code only (lint guard so nothing under `src/store/**` or client components can import it)
    - _Requirements: 8.1_
  - [x] 3.4 Implement repositories (`src/lib/server/repositories/`)
    - manufacturers, product-lines, codes (retry-on-23505 ≤3 via `insert_code_unique`), scan-events, consumers, points-ledger (append + totals refresh), recycling-centres, alerts, api-keys; each repository takes an injected Supabase client, maps snake_case↔camelCase, translates Postgres error codes (`23505`→conflict codes, `23514`→`VALIDATION_ERROR`), and applies explicit `manufacturer_id` filters alongside RLS
    - _Requirements: 2.3, 2.4, 3.5, 3.6, 3.7, 8.5_
  - [x]* 3.5 Write unit tests for repositories against the mocked Supabase client
    - Build `src/lib/server/__tests__/supabase-mock.ts` (in-memory tables, unique indexes, 23505/23514 simulation); test code insert retry, duplicate-name conflict translation, ledger append + totals
    - _Requirements: 2.4, 3.7_

- [x] 4. Implement Redux store, RTK Query slices, and shared async-state UI
  - [x] 4.1 Create store and provider
    - `src/store/index.ts` (`makeStore`, `RootState`, `AppDispatch`, typed hooks), `src/store/provider.tsx` mounted in `src/app/layout.tsx`; `src/store/api/base.ts` shared `fetchBaseQuery` anchored at `/api/v1`, `credentials: "include"`, unwrapping `{data}` envelopes and normalizing `{error:{code,message}}` into typed errors
    - _Requirements: 9.4, 9.5_
  - [x] 4.2 Implement API slices (`src/store/api/`)
    - `authApi`, `productLinesApi`, `codesApi`, `verifyApi` (no caching, `refetchOnMountOrArgChange`), `rewardsApi` (leaderboard polling ≤60 s), `analyticsApi` (polling ≤30 s), `apiKeysApi`; typed request/response interfaces from `core/types.ts`; exported hooks; `invalidatesTags` on all mutations
    - _Requirements: 5.7, 6.8_
  - [x] 4.3 Implement shared UI components and Tailwind design tokens
    - `Spinner`, `Skeleton` (card/list/chart variants), `QueryState` (pending/empty/rejected/fulfilled render props with retry), `ErrorBanner`, `EmptyState`, `Toast` in `src/components/ui/`; `src/lib/ui/tokens.ts` chart tokens; update `globals.css` and `tailwind.config.ts` to the dark-accent token palette with Tailwind-only styling (rounded cards, gradient accents, transitions, glassmorphism dashboard cards)
    - _Requirements: 10.6, 11.1_
  - [ ]* 4.4 Write RTK slice unit tests
    - Assert tag invalidation per mutation, `verifyApi` never caches, polling intervals within 60 s/30 s bounds, and the architecture guard that components contain no direct `fetch`
    - _Requirements: 5.7, 6.8_

- [x] 5. Implement API middleware, error envelope, session/OTP/API-key auth, and rate limiting
  - [x] 5.1 Implement `withApi` wrapper and Zod boundary validation
    - Structured `{error:{code,message}}` responses with documented status codes; centralized Postgres error translation; Zod schemas for every request body/query at the API boundary
    - _Requirements: 8.6, 9.5_
  - [x] 5.2 Implement session, OTP, and API-key auth (`src/lib/server/auth/`)
    - HttpOnly+Secure+SameSite=Lax session cookie with opaque id, 24 h sliding expiry against `sessions`; OTP generation/hashed storage/expiry/resend cooldown/lockout after 5 attempts; API-key auth via SHA-256 hash lookup with prefix pre-filter, timing-safe compare, `last_used_at` recording, revoked keys rejected; bcrypt cost 12 with constant-time login failure paths; CSRF origin check + same-origin token for cookie-authenticated mutations
    - _Requirements: 1.4, 1.7, 8.3, 8.4, 9.2_
  - [x] 5.3 Implement rate limiter (`src/lib/server/rate-limit.ts`)
    - Token-bucket factory: 10 req/IP/min for auth endpoints, 500 req/min for API-key endpoints; `429` responses include `Retry-After`
    - _Requirements: 8.7, 9.6_
  - [x] 5.4 Implement `src/middleware.ts`
    - Dashboard route guard redirecting unauthenticated `/dashboard/**` navigation to `/login?next=…`; security headers on every response (CSP with Next.js nonce pattern, HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options`, `Referrer-Policy`); production plain-HTTP rejection
    - _Requirements: 1.8, 8.2_
  - [x]* 5.5 Write unit tests for auth and rate-limit modules
    - Session expiry/validity windows, CSRF rejection, 429 with `Retry-After`, constant-time credential failures
    - _Requirements: 1.6, 8.4, 8.7, 9.6_

- [x] 6. Implement manufacturer auth flows (API + screens)
  - [x] 6.1 Implement `/api/v1/auth/*` route handlers
    - register (full field set, account ACTIVE immediately, session cookie in the same response), login (generic invalid-credentials error), logout (delete session + clear cookie), session read, profile update (logo); auth rate limiting applied on register/login. Email OTP was removed from scope — no mailer dependency.
    - _Requirements: 1.1, 1.5, 1.6, 1.7, 1.8_
  - [x] 6.2 Wire existing auth screens to RTK Query with Tailwind restyle
    - `/register` form dispatches `authApi.register` with client-side password-policy mirror, field errors from mirrored Zod schema, pending spinner and disabled submit, then uploads the optional logo and persists it via `PATCH /auth/profile`; `/login` dispatches `login` with generic error banner and pushes `/dashboard` on success; dashboard logout dispatches `logout` + resets every API slice cache. (No `/otp` or `/success` screens — OTP removed from scope.)
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 1.6_
  - [x]* 6.3 Write auth-flow unit/integration tests
    - Happy-path registration, generic credential errors, session persistence across navigation, logout invalidation, duplicate-email rejection (`tests/integration/auth-flow.test.ts`)
    - _Requirements: 1.2, 1.3, 1.4, 1.5_

- [x] 7. Implement product line management (API + screens + storage)
  - [x] 7.1 Implement product-line endpoints and upload route
    - `GET/POST /api/v1/product-lines`, `GET/PATCH/DELETE /api/v1/product-lines/:id` (updates incl. counterfeit threshold, recycling toggle, key rotation via `rotateKey`); session-or-API-key auth with per-manufacturer RBAC; authenticated storage upload route validating type/size, writing to the `product-images` bucket, setting `image_url`/`logo_url`, serving signed URLs; duplicate name → 409 `PRODUCT_LINE_DUPLICATE_NAME`; encryption-key generation/rotation with versioned history in one transaction
    - _Requirements: 2.1, 2.3, 2.4, 3.3, 6.7, 7.6, 8.1, 8.5_
  - [x] 7.2 Wire product-line screens
    - StepOne renders `useGetProductLinesQuery` through `QueryState` (spinner/empty/duplicate-name error banner); StepTwo creation form dispatches `createProductLine` with image upload; product detail shows name, unit size, image, and exact generated-code count
    - _Requirements: 2.1, 2.2, 2.4, 2.5_
  - [x]* 7.3 Write product-line unit/integration tests
    - 422 on missing required fields, duplicate-name 409 with unchanged state, cross-account update forbidden, storage upload rejections (`UPLOAD_REJECTED`), key-rotation keeps old codes verifiable
    - _Requirements: 2.1, 2.4, 3.6, 8.1_

- [x] 8. Implement QR code generation (API + screens)
  - [x] 8.1 Implement `/api/v1/codes` endpoints
    - Single generation: ownership check on the product line, payload build (productId, batch, mfg/exp dates with ordering validation), serial via `generateSerial`, HMAC signature with the line's active key, persist via `insert_code_unique` with collision retry; bulk generation up to 1,000 with `BULK_LIMIT_EXCEEDED` above that; `GET /api/v1/codes?productLineId=` listing owned codes; never return key material in any response
    - _Requirements: 3.1, 3.2, 3.3, 3.5, 3.6, 3.7, 9.3, 8.1_
  - [x] 8.2 Wire generate-code and view-code screens
    - StepOne selects product line + batch/date fields from cached entities; StepTwo renders the signed payload QR with `react-qr-code` plus PNG download; bulk mutation renders progress-styled pending state; view-code steps list lines with cached code counts and per-product code lists with QR preview/download; all states routed through `QueryState`
    - _Requirements: 3.1, 3.4, 3.5_
  - [x]* 8.3 Write QR generation unit/integration tests
    - Date-ordering rejection, stored record fields (payload, timestamp, account), cross-account rejection with nothing persisted (RLS also blocking when the app filter is omitted), bulk boundary 1,000/1,001
    - _Requirements: 3.1, 3.5, 3.6, 9.3_

- [-] 9. Implement consumer verification and scan routes
  - [x] 9.1 Implement `/api/v1/verify/[token]` handler with scan-event recording
    - Decode payload, resolve signing key by `codes.key_version` (active key preferred, history fallback), timing-safe HMAC verify plus serial existence check; valid → product details (name, batch, dates); invalid/unknown serial → counterfeit-warning result (not an API error); record exactly one `Scan_Event` per attempt with truncated geo and city/country labels; integrate reward engine and alert engine; anonymous consumers see details + registration prompt without blocking
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 8.8_
  - [x] 9.2 Implement `/verify/[token]` and `/scan` pages
    - Server-rendered public verify page with a client island dispatching `verifyApi.verifyToken` (spinner while pending, error card on rejection, counterfeit-warning styling on invalid results); camera scan page using `getUserMedia` + `BarcodeDetector` with manual URL entry fallback; mobile-first 375 px layout, ≥14 px text, recycle CTA when the line has recycling enabled
    - _Requirements: 4.1, 4.2, 4.3, 4.6, 10.1, 10.3, 10.4, 10.5, 10.6, 7.1_
  - [ ]* 9.3 Write verify/scan unit/integration tests
    - Valid-signature detail response, invalid/unknown serial → counterfeit warning + recorded invalid scan event, anonymous prompt, verification within the 3-second budget, camera fallback rendering
    - _Requirements: 4.2, 4.3, 4.4, 4.6, 4.7_

- [x] 10. Implement rewards, gamification, and consumer screens
  - [x] 10.1 Implement reward engine and rewards endpoints
    - `src/lib/server/reward-engine.ts`: duplicate-window check (consumer + serial + `AUTH_SCAN` within trailing 24 h via the indexed ledger), transactional ledger append + cached-total refresh, tier-change detection, recycling-bonus append when eligible; `GET /api/v1/rewards/me` (consumer session: balance, tier, progress), `GET /api/v1/rewards/leaderboard` (top 20, points desc, ties by earlier `reached_at`, server cache ≤60 s)
    - _Requirements: 4.5, 5.1, 5.2, 5.3, 5.4, 5.5, 5.7_
  - [x] 10.2 Implement `/profile` and `/leaderboard` screens
    - Profile shows total points, current tier, progress to next tier, congratulatory notification on tier change; leaderboard polls ≤60 s through `QueryState`; consumer registration prompt flow from verify results creates consumer sessions
    - _Requirements: 4.6, 5.2, 5.4, 5.6, 5.7_
  - [x]* 10.3 Write reward unit/integration tests
    - Duplicate-window prevention for same serial/consumer, ledger totals match cached balance after each award, tier-crossing notification render at 500 points
    - _Requirements: 5.1, 5.3, 5.6_

- [x] 11. Implement recycling module
  - [x] 11.1 Implement recycling centres, check-in endpoint, and `/recycle` screen
    - Recycling-centre CRUD (name, address, lat/lng) via repositories; `POST /api/v1/recycling/check-in` with geo attestation: haversine check within 500 m of a registered centre, award bonus ledger row (`RECYCLING_BONUS`, default 20) only inside radius, standard points otherwise; per-product-line recycling toggle isolation; `/recycle` screen dispatches `rewardsApi.recyclingCheckIn` with pending spinner and result feedback
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6_
  - [x]* 11.2 Write recycling unit/integration tests
    - Centre CRUD round trip, inside-radius bonus + standard points vs outside-radius standard-only, flag toggle leaves other lines unchanged, recycling ledger rows recorded
    - _Requirements: 7.2, 7.4, 7.5, 7.6_

- [x] 12. Implement analytics dashboard and counterfeit alerts
  - [x] 12.1 Implement analytics endpoints and alert engine
    - `src/lib/server/alert-engine.ts`: rolling 24 h per-serial scan count vs the line's threshold, idempotent single open alert per serial per window; `GET /api/v1/analytics` (total codes, active lines, codes this calendar month, verified scans, previous-6-month monthly buckets, per-line breakdown with counts + percentages, geographic top-10), `GET /api/v1/analytics/alerts`, alert resolve action, threshold update with minimum 2/default 5; near-real-time refresh cadence ≤30 s
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.7, 6.8_
  - [x] 12.2 Wire analytics screens and dashboard home
    - Summary cards from `analyticsApi.getAnalytics` (30 s polling), Recharts monthly bar chart styled from `src/lib/ui/tokens.ts`, per-product scan breakdown, top-10 geographic list, alerts panel with resolve action, per-line threshold configuration form, alert detail view (product name, serial, scan count, geo summary); responsive multi-column layout at 1280 px and stacked single column at 375/768 px with legible chart axes; remove mobile-only wrapper gate on the dashboard subtree
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.6, 6.8, 11.1, 11.2, 11.3, 11.4_
  - [x]* 12.3 Write analytics unit/integration tests
    - Aggregation counts vs seeded data, threshold-burst sequence raising a visible alert, alert detail content, threshold <2 rejection including `23514` translation
    - _Requirements: 6.5, 6.6, 6.7_

- [x] 13. Implement API keys and third-party API surface completion
  - [x] 13.1 Implement `/api/v1/api-keys` endpoints and dashboard panel
    - List/issue keys per manufacturer (`generateApiKey`, hash-stored, plaintext shown once, prefix identification, revocation); dashboard API-keys panel consuming `apiKeysApi` with pending spinner; API-key auth path across product-lines/codes/analytics endpoints with 500/min rate limit and `Retry-After`; scan-event retrieval endpoint for third-party clients scoped to the key's manufacturer
    - _Requirements: 9.1, 9.2, 9.4, 9.5, 9.6_
  - [ ]* 13.2 Write API-key unit/integration tests
    - Valid key authenticates; revoked/unknown key returns 401; bulk generation and scan retrieval scoped to the key's manufacturer; API burst beyond 500/min returns 429 with `Retry-After`
    - _Requirements: 9.1, 9.2, 9.6_

- [x] 14. Checkpoint — core implementation complete
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 15. Write property-based tests for the 19 design correctness properties (fast-check, ≥100 runs each, tagged `Feature: veri-q-pro, Property {n}: {summary}`)
  - [x]* 15.1 Property test — QR payload codec round trip with tamper resistance
    - **Property 1: Encoding then decoding yields the original payload; HMAC signing deterministic per key/payload and key-sensitive; single-field mutations fail verification while originals verify (including rotated key versions)**
    - **Validates: Requirements 3.2, 3.3, 4.1, 4.2, 4.3**
  - [x]* 15.2 Property test — serial uniqueness and code persistence round trip
    - **Property 2: All generated serials (bulk ≤1,000) pairwise distinct, non-empty, charset-conformant; persisted Code records round-trip with field equality through the Supabase codes repository and unique index**
    - **Validates: Requirements 3.5, 3.7, 9.3**
  - [ ]* 15.3 Property test — cross-account access denied (RBAC + RLS)
    - **Property 3: Foreign-manufacturer session/API-key requests are rejected with no persisted changes; listings return exactly the caller's resources; RLS-scoped reads return only owned rows even when repository ownership filters are omitted**
    - **Validates: Requirements 2.2, 3.6, 8.5**
  - [x]* 15.4 Property test — product line name uniqueness within an account
    - **Property 4: Per-account persisted name sets stay duplicate-free; duplicate attempts return conflicts; cross-account duplicates permitted**
    - **Validates: Requirements 2.3, 2.4**
  - [x]* 15.5 Property test — product detail content and code-count consistency
    - **Property 5: Detail payloads contain name/unit size/image and the reported code count equals the exact count of referencing Code records**
    - **Validates: Requirements 2.1, 2.5**
  - [x]* 15.6 Property test — award computation rule and duplicate-window predicate
    - **Property 6: Awards equal standard points for valid non-duplicate scans, add the recycling bonus when eligible, zero otherwise; duplicate-window predicate true exactly when an AUTH_SCAN award exists within the trailing 24 h**
    - **Validates: Requirements 4.5, 5.1, 5.3, 7.2, 7.5**
  - [x]* 15.7 Property test — balance equals ledger sum; tier bounds and progress
    - **Property 7: Reported balance equals ledger sum via totals function and cached total; tier assignment matches fixed bounds, is monotone non-decreasing, progress arithmetic is correct, and boundary-crossing deltas flag tier changes**
    - **Validates: Requirements 5.2, 5.5, 5.6**
  - [x]* 15.8 Property test — leaderboard ranking invariant
    - **Property 8: Leaderboard holds at most the top 20 consumers ordered by points descending with deterministic tie-breaking, always containing the highest scorer**
    - **Validates: Requirements 5.4**
  - [x]* 15.9 Property test — password policy acceptance/rejection
    - **Property 9: Validator accepts exactly strings meeting all four constraints and length ≥8; single-constraint violations (lengths 7/8 included) rejected**
    - **Validates: Requirements 1.7**
  - [x]* 15.10 Property test — session validity sliding window
    - **Property 10: Session validity holds exactly when inactivity is within 24 h; expired sessions yield unauthenticated responses on protected endpoints**
    - **Validates: Requirements 1.8, 8.4**
  - [ ]* 15.11 Property test — scan-event recording per attempt
    - **Property 11: Mixed valid/invalid verification sequences record exactly one scan event per attempt with correct serial and validity flag**
    - **Validates: Requirements 4.4**
  - [x]* 15.12 Property test — counterfeit alert threshold window predicate
    - **Property 12: Alert predicate true exactly when trailing-24 h scan count exceeds the configured threshold (min 2, default 5); only one open alert per serial per window**
    - **Validates: Requirements 6.5, 6.7**
  - [x]* 15.13 Property test — analytics aggregation correctness
    - **Property 13: Summary metrics equal exact counts; monthly aggregation returns exactly the previous six calendar months with correct bucket counts; breakdown sums equal verified-scan totals with correct percentages; geo listing equals brute-force top 10 descending**
    - **Validates: Requirements 6.1, 6.2, 6.3, 6.4**
  - [x]* 15.14 Property test — recycling proximity and module isolation
    - **Property 14: Haversine distance symmetric and zero only for equal points; within-radius predicate true exactly within 500 m of a registered centre; toggling one line's recycling flag leaves all other lines' flags unchanged**
    - **Validates: Requirements 7.3, 7.6**
  - [x]* 15.15 Property test — rate-limiter window bounds with retry signalling
    - **Property 15: Admitted requests within any 60 s window never exceed the configured bound (10 auth / 500 API-key); every rejection carries 429 + `Retry-After`**
    - **Validates: Requirements 8.7, 9.6**
  - [x]* 15.16 Property test — error envelope conformance
    - **Property 16: Every non-2xx API response parses as a JSON error envelope with a documented non-empty code and human-readable message (including injected Postgres 23505/23514 translation)**
    - **Validates: Requirements 8.6, 9.5**
  - [x]* 15.17 Property test — encryption key non-disclosure
    - **Property 17: No API response body or serialized page payload for manufacturer endpoints contains active or rotated key material in raw or encoded form**
    - **Validates: Requirements 8.1, 8.8**
  - [x]* 15.18 Property test — geo truncation for scan events
    - **Property 18: Persisted scan events store only truncated coordinates within the defined precision; raw values never appear in scan-event responses**
    - **Validates: Requirements 8.8**
  - [x]* 15.19 Property test — API key uniqueness and hash distinctness
    - **Property 19: Generated API key plaintexts are pairwise distinct, stored hashes pairwise distinct, and no hash equals its plaintext**
    - **Validates: Requirements 9.2**

- [ ] 16. Write UI-state property test and cross-cutting test suites
  - [x]* 16.1 Property test — RTK Query state rendering (UI-1)
    - **Property UI-1: For any mocked RTK Query lifecycle state (pending/fulfilled-empty/fulfilled/rejected), the shared `QueryState` wrapper renders exactly one spinner/skeleton subtree while pending, an empty-state when empty, an error banner with retry when rejected, and content when fulfilled**
    - **Validates: loading-state revision across all async screens**
  - [ ]* 16.2 Write UI rendering and viewport example tests
    - Verify page renders within 375 px without horizontal scrolling and ≥14 px text; dashboard multi-column at 1280 px and stacked at 375 px with legible chart axis labels at 375/768/1280
    - _Requirements: 10.1, 10.6, 11.1, 11.2, 11.3, 11.4_
  - [ ]* 16.3 Write integration test suite (`tests/integration/`)
    - Route-handler tests against a disposable Supabase schema: register→OTP mail stub, session persistence, duplicate/conflict flows, cross-account code generation blocked with RLS fallback, verify valid/invalid with 3-second budget, reward duplicate-window prevention, threshold-burst alert, recycling in/out of radius, storage round trip with anon writes denied, 24 h idle session 401, auth 11th request 429, third-party API scoped flows with 429 + `Retry-After`
    - _Requirements: 1.2, 1.8, 2.4, 3.5, 3.6, 4.2, 4.3, 4.4, 4.7, 5.1, 5.3, 6.5, 7.2, 7.5, 8.4, 8.7, 9.1, 9.6_
  - [ ]* 16.4 Write smoke tests (`tests/smoke/`)
    - bcrypt cost 12 and hash verification; security headers on representative responses; RLS enabled on manufacturer-scoped tables with anon key unprivileged and service-role key absent from client bundles; Tailwind-only styling audit of `globals.css` and inline-style limits; `/api/v1` version marker; TLS/production middleware rejection; public server-rendered `/verify/[token]`; leaderboard/analytics cache and poll TTLs; Lighthouse CI mobile ≥80 on the verify page; ≥14 px consumer text audit
    - _Requirements: 5.7, 6.8, 8.1, 8.2, 8.3, 9.4, 10.2, 10.3, 10.6_

- [x] 17. Final checkpoint — full validation
  - Ensure all tests pass (`vitest --run`), ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional (test-related) sub-tasks and can be skipped for a faster MVP, though the property tests are the primary verification of the 19 design correctness properties and are strongly recommended.
- Task ordering is foundational-first: pure core modules (Task 2) and persistence (Task 3) have no dependencies on the app shell; the store/UI layer (Task 4) is consumed by every subsequent screen task; auth/security plumbing (Task 5) precedes all protected endpoints and screens.
- Every implementation task references the granular requirement clauses it satisfies; property sub-tasks reference both their design property number and validated requirement clauses for traceability.
- Repositories accept injected Supabase clients so property iterations run fast against the in-memory mock (`src/lib/server/__tests__/supabase-mock.ts`); integration runs spot-check the same properties against a disposable Supabase schema.
- No production Supabase project is ever touched by tests; email, geo, camera, and external services are stubbed at module boundaries with deterministic seeds.
