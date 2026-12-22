-- VeriQPro MVP schema (Task 3.1).
-- Requirements: 2.3, 2.4, 3.5, 3.7, 8.3.
--
-- Conventions:
--  * Identifiers are ULIDs (text) generated server-side by repositories
--    (src/lib/core/tokens.ts + ulid) — no client-generated defaults.
--  * Table/column names are snake_case; repositories map to camelCase domain
--    fields from src/lib/core/types.ts.
--  * Timestamps are timestamptz; supabase-js exchanges them as ISO strings.
--  * Key material (product_lines.encryption_key, product_line_key_history)
--    is server-side only and never selected by client-facing reads.

-- manufacturers: one row per manufacturer account (Req 8.3 bcrypt hash)
create table public.manufacturers (
  id               text primary key,
  holder_name      text not null,
  holder_email     text not null unique,
  password_hash    text not null,
  company_name     text not null,
  company_email    text not null,
  address          text not null,
  city             text not null,
  country          text not null,
  industry_type    text not null,
  company_size     text not null,
  year_established int  not null,
  website          text,
  description      text,
  logo_url         text,
  status           text not null default 'PENDING'
                   check (status in ('PENDING', 'ACTIVE', 'SUSPENDED')),
  created_at       timestamptz not null default now()
);

-- otp_challenges: hashed OTP with expiry, attempts and resend cooldown
create table public.otp_challenges (
  id                     text primary key,
  manufacturer_id        text not null unique references public.manufacturers(id) on delete cascade,
  code_hash              text not null,
  expires_at             timestamptz not null,
  attempts               int not null default 0 check (attempts >= 0),
  resend_cooldown_until  timestamptz,
  created_at             timestamptz not null default now()
);

-- consumers: reward account, optionally anonymous until registration.
-- points_total caches ledger_total_for_consumer(id); reached_at is the
-- leaderboard tie-breaker (earlier attainment wins).
create table public.consumers (
  id            text primary key,
  email         text unique,
  display_name  text,
  points_total  int not null default 0,
  reached_at    timestamptz not null default now(),
  created_at    timestamptz not null default now()
);

-- sessions: server-side session store; the cookie carries only the opaque id.
-- Both manufacturer and consumer sessions are supported (SessionRole in
-- src/lib/core/types.ts); exactly one owner column is populated per row.
create table public.sessions (
  id              text primary key,
  manufacturer_id text references public.manufacturers(id) on delete cascade,
  consumer_id     text references public.consumers(id) on delete cascade,
  role            text not null default 'manufacturer'
                  check (role in ('manufacturer', 'consumer')),
  expires_at      timestamptz not null,
  created_at      timestamptz not null default now(),
  check (
    (manufacturer_id is not null and role = 'manufacturer' and consumer_id is null)
    or (consumer_id is not null and role = 'consumer' and manufacturer_id is null)
  )
);
create index sessions_manufacturer_idx on public.sessions (manufacturer_id);
create index sessions_consumer_idx on public.sessions (consumer_id);

-- product_lines: per-line signing key, counterfeit threshold, recycling flag.
-- counterfeit_threshold: minimum 2, default 5 (Req 6.7); the check constraint
-- surfaces Postgres 23514 which repositories translate to VALIDATION_ERROR.
-- unique (manufacturer_id, name) prevents duplicate names per account (Req 2.4).
-- deleted_at supports the soft-delete endpoint (kept out of the domain DTO).
create table public.product_lines (
  id                    text primary key,
  manufacturer_id       text not null references public.manufacturers(id) on delete cascade,
  name                  text not null,
  unit_size             text not null,
  image_url             text not null,
  encryption_key        text not null,
  key_version           int not null default 1,
  counterfeit_threshold int not null default 5 check (counterfeit_threshold >= 2),
  recycling_enabled     boolean not null default false,
  deleted_at            timestamptz,
  created_at            timestamptz not null default now(),
  unique (manufacturer_id, name)
);
create index product_lines_manufacturer_idx on public.product_lines (manufacturer_id);

-- key history keeps rotated keys verifiable for previously issued codes
create table public.product_line_key_history (
  id              text primary key,
  product_line_id text not null references public.product_lines(id) on delete cascade,
  key_version     int not null,
  encryption_key  text not null,
  retired_at      timestamptz not null default now(),
  unique (product_line_id, key_version)
);

-- codes: one row per generated QR payload; serial is globally unique (Req 3.7).
-- manufacturer_id is denormalized so repositories can apply explicit ownership
-- filters alongside RLS (Req 3.5/3.6 defence-in-depth) without joining.
-- key_version records which signing key produced the code so verification can
-- resolve the active key first and fall back to the key history after rotation.
create table public.codes (
  id                text primary key,
  manufacturer_id   text not null references public.manufacturers(id) on delete cascade,
  product_line_id   text not null references public.product_lines(id) on delete cascade,
  serial            text not null unique,
  batch             text not null,
  manufactured_on   timestamptz not null,
  expires_on        timestamptz not null,
  payload_canonical text not null,
  signature         text not null,
  key_version       int not null default 1,
  created_at        timestamptz not null default now()
);
create index codes_product_line_idx on public.codes (product_line_id);
create index codes_manufacturer_idx on public.codes (manufacturer_id, created_at);

-- points_ledger: append-only audit trail of every award.
-- The (consumer_id, code_serial, reason, created_at) index serves the
-- duplicate-window check (consumer + serial + AUTH_SCAN within trailing 24 h).
create table public.points_ledger (
  id          text primary key,
  consumer_id text not null references public.consumers(id) on delete cascade,
  code_serial text,
  reason      text not null check (reason in ('AUTH_SCAN', 'RECYCLING_BONUS')),
  points      int not null,
  created_at  timestamptz not null default now()
);
create index points_ledger_window_idx
  on public.points_ledger (consumer_id, code_serial, reason, created_at);
create index points_ledger_consumer_idx on public.points_ledger (consumer_id, created_at);

-- scan_events: one row per verification attempt, valid or invalid (Req 4.4).
-- Only truncated geo (~2 dp) plus city/country labels are stored (Req 8.8).
-- code_serial keeps the attempted serial even when the code row is unknown.
create table public.scan_events (
  id            text primary key,
  code_serial   text not null,
  code_id       text references public.codes(id) on delete set null,
  valid         boolean not null,
  consumer_id   text references public.consumers(id) on delete set null,
  city          text,
  country       text,
  geo_lat_trunc double precision,
  geo_lng_trunc double precision,
  created_at    timestamptz not null default now()
);
create index scan_events_serial_window_idx on public.scan_events (code_serial, created_at);
create index scan_events_created_idx on public.scan_events (created_at);
create index scan_events_code_idx on public.scan_events (code_id);

-- recycling_centres: registered drop-off points (Req 7.4)
create table public.recycling_centres (
  id         text primary key,
  name       text not null,
  address    text not null,
  lat        double precision not null,
  lng        double precision not null,
  created_at timestamptz not null default now()
);

-- alerts: counterfeit threshold breaches.
-- The partial unique index enforces idempotency: at most one OPEN alert per
-- serial per window (resolved_at is null while the alert is open).
create table public.alerts (
  id              text primary key,
  code_serial     text not null,
  product_line_id text not null references public.product_lines(id) on delete cascade,
  scan_count      int not null,
  window_start    timestamptz not null,
  resolved_at     timestamptz,
  created_at      timestamptz not null default now()
);
create unique index alerts_one_open_per_serial_idx
  on public.alerts (code_serial) where resolved_at is null;
create index alerts_open_idx on public.alerts (product_line_id, resolved_at);

-- api_keys: hashed long-lived keys for third-party clients (Req 9.2).
-- key_hash is the SHA-256 of the plaintext and is the lookup key.
create table public.api_keys (
  id              text primary key,
  manufacturer_id text not null references public.manufacturers(id) on delete cascade,
  key_hash        text not null unique,
  prefix          text not null,
  last_used_at    timestamptz,
  revoked_at      timestamptz,
  created_at      timestamptz not null default now()
);
create index api_keys_manufacturer_idx on public.api_keys (manufacturer_id);
