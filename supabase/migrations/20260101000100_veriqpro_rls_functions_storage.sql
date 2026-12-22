-- VeriQPro MVP RLS policies, Postgres functions, grants, storage bucket
-- (Task 3.2). Requirements: 8.5, 8.1, 9.2.
--
-- Application-level RBAC (explicit manufacturer_id filters in repositories)
-- remains the PRIMARY enforcement; these policies guarantee isolation even
-- when a filter is missed. All normal server traffic uses the service-role
-- client (bypasses RLS), so the policies below matter for any non-bypass
-- role (anon/authenticated, claimed sessions) — defence-in-depth runs both ways.

-- ------------------------------------------------------------------
-- Helper: current manufacturer / consumer identity claims
-- ------------------------------------------------------------------

-- Supabase RLS patterns embed JWT claims; the design threads the identity
-- through custom GUCs (`app.manufacturer_id` / `app.consumer_id`) that the
-- server client sets per request (see src/lib/server/supabase/server.ts and
-- the set_request_claims RPC below). `current_setting(..., true)` returns
-- NULL when unset so policies fail closed for anonymous access.

create or replace function public.app_manufacturer_id()
returns text
language sql
stable
as $$
  select nullif(current_setting('app.manufacturer_id', true), '');
$$;

create or replace function public.app_consumer_id()
returns text
language sql
stable
as $$
  select nullif(current_setting('app.consumer_id', true), '');
$$;

-- ------------------------------------------------------------------
-- Row Level Security enablement (all manufacturer-scoped tables plus
-- sessions and otp_challenges)
-- ------------------------------------------------------------------

alter table public.manufacturers   enable row level security;
alter table public.otp_challenges  enable row level security;
alter table public.sessions         enable row level security;
alter table public.product_lines    enable row level security;
alter table public.product_line_key_history enable row level security;
alter table public.codes            enable row level security;
alter table public.consumers        enable row level security;
alter table public.points_ledger    enable row level security;
alter table public.scan_events      enable row level security;
alter table public.recycling_centres enable row level security;
alter table public.alerts           enable row level security;
alter table public.api_keys         enable row level security;

-- ------------------------------------------------------------------
-- Owner policies (app.manufacturer_id / app.consumer_id claims)
-- ------------------------------------------------------------------

create policy manufacturers_self_read on public.manufacturers
  for select
  using (id = public.app_manufacturer_id());

create policy manufacturers_self_update on public.manufacturers
  for update
  using (id = public.app_manufacturer_id())
  with check (id = public.app_manufacturer_id());
-- INSERT/DELETE stay service-role only: registration inserts and account
-- deletion are server flows; password_hash is additionally protected by the
-- column-level grants below (anon/authenticated never receive it).

create policy otp_challenges_owner_all on public.otp_challenges
  for all
  using (manufacturer_id = public.app_manufacturer_id())
  with check (manufacturer_id = public.app_manufacturer_id());

create policy sessions_owner_all on public.sessions
  for all
  using (
    manufacturer_id = public.app_manufacturer_id()
    or consumer_id = public.app_consumer_id()
  )
  with check (
    manufacturer_id = public.app_manufacturer_id()
    or consumer_id = public.app_consumer_id()
  );

create policy product_lines_owner_all on public.product_lines
  for all
  using (manufacturer_id = public.app_manufacturer_id())
  with check (manufacturer_id = public.app_manufacturer_id());

create policy product_line_key_history_owner_read on public.product_line_key_history
  for select
  using (exists (
    select 1
    from public.product_lines pl
    where pl.id = product_line_key_history.product_line_id
      and pl.manufacturer_id = public.app_manufacturer_id()
  ));
-- Writes to key history happen only inside the rotation RPC, which is
-- executed by the service-role server client.

create policy codes_owner_read on public.codes
  for select
  using (manufacturer_id = public.app_manufacturer_id());

create policy codes_owner_insert on public.codes
  for insert
  with check (manufacturer_id = public.app_manufacturer_id());

create policy alerts_owner_all on public.alerts
  for all
  using (exists (
    select 1
    from public.product_lines pl
    where pl.id = alerts.product_line_id
      and pl.manufacturer_id = public.app_manufacturer_id()
  ))
  with check (exists (
    select 1
    from public.product_lines pl
    where pl.id = alerts.product_line_id
      and pl.manufacturer_id = public.app_manufacturer_id()
  ));

create policy api_keys_owner_all on public.api_keys
  for all
  using (manufacturer_id = public.app_manufacturer_id())
  with check (manufacturer_id = public.app_manufacturer_id());

create policy consumers_self_read on public.consumers
  for select
  using (id = public.app_consumer_id());

create policy consumers_self_update on public.consumers
  for update
  using (id = public.app_consumer_id())
  with check (id = public.app_consumer_id());

create policy points_ledger_owner_read on public.points_ledger
  for select
  using (consumer_id = public.app_consumer_id());
-- Append-only: NO update/delete policies exist for points_ledger; inserts are
-- granted only through the awarding RPC owner below.

create policy scan_events_owner_read on public.scan_events
  for select
  using (exists (
    select 1
    from public.codes c
    where c.id = scan_events.code_id
      and c.manufacturer_id = public.app_manufacturer_id()
  ));

create policy recycling_centres_read_all on public.recycling_centres
  for select
  using (true);
-- Recycling centres are public reference data (check-in is server-mediated);
-- writes remain service-role only.

-- ------------------------------------------------------------------
-- Force RLS even for table owners (defence-in-depth for claimed sessions)
-- ------------------------------------------------------------------

alter table public.manufacturers          force row level security;
alter table public.otp_challenges         force row level security;
alter table public.sessions               force row level security;
alter table public.product_lines          force row level security;
alter table public.product_line_key_history force row level security;
alter table public.codes                  force row level security;
alter table public.points_ledger          force row level security;
alter table public.scan_events            force row level security;
alter table public.alerts                force row level security;
alter table public.api_keys               force row level security;
-- consumers / recycling_centres intentionally NOT forced: consumer rows are
-- read/written by the anonymous verify flow through the service role, and
-- centre reference data is public.

-- ------------------------------------------------------------------
-- Postgres functions / RPCs
-- ------------------------------------------------------------------

-- insert_code_unique: single-statement insert relying on the serial unique
-- index; surfaces 23505 to the caller for retry handling (Req 3.7).
create or replace function public.insert_code_unique(
  p_id                text,
  p_manufacturer_id   text,
  p_product_line_id   text,
  p_serial            text,
  p_batch             text,
  p_manufactured_on   timestamptz,
  p_expires_on        timestamptz,
  p_payload_canonical text,
  p_signature         text,
  p_key_version       int
)
returns public.codes
language sql
as $$
  insert into public.codes (
    id, manufacturer_id, product_line_id, serial, batch,
    manufactured_on, expires_on, payload_canonical, signature, key_version
  )
  values (
    p_id, p_manufacturer_id, p_product_line_id, p_serial, p_batch,
    p_manufactured_on, p_expires_on, p_payload_canonical, p_signature, p_key_version
  )
  returning *;
$$;

-- set_request_claims: pins the per-request identity claims onto the current
-- connection so RLS policies observe the request's manufacturer/consumer
-- identity even for claimed (non-bypass) sessions. Transaction-local only.
create or replace function public.set_request_claims(
  p_manufacturer_id text,
  p_consumer_id     text
)
returns void
language plpgsql
as $$
begin
  if p_manufacturer_id is null then
    perform set_config('app.manufacturer_id', '', true);
  else
    perform set_config('app.manufacturer_id', p_manufacturer_id, true);
  end if;
  if p_consumer_id is null then
    perform set_config('app.consumer_id', '', true);
  else
    perform set_config('app.consumer_id', p_consumer_id, true);
  end if;
end;
$$;

-- ledger_total_for_consumer: exact sum over the append-only ledger (Req 5.2).
create or replace function public.ledger_total_for_consumer(
  p_consumer_id text
)
returns bigint
language sql
stable
as $$
  select coalesce(sum(points), 0)
  from public.points_ledger
  where consumer_id = p_consumer_id;
$$;

-- award_points: transactional award used by the reward engine — appends a
-- ledger row and refreshes the cached consumer total + reached_at atomically,
-- so the cache can always be reconstructed from the ledger (Req 5.1/5.3).
create or replace function public.award_points(
  p_consumer_id text,
  p_code_serial text,
  p_reason      text,
  p_points      int,
  p_ledger_id   text
)
returns bigint
language plpgsql
as $$
declare
  v_total bigint;
begin
  insert into public.points_ledger (id, consumer_id, code_serial, reason, points)
  values (p_ledger_id, p_consumer_id, p_code_serial, p_reason, p_points);

  update public.consumers
     set points_total = public.ledger_total_for_consumer(p_consumer_id),
         reached_at = now()
   where id = p_consumer_id
  returning points_total into v_total;

  return coalesce(v_total, public.ledger_total_for_consumer(p_consumer_id));
end;
$$;

-- rotate_product_line_key: atomic key rotation — archives the current key in
-- product_line_key_history and installs the replacement in one transaction,
-- so a crash can never leave a half-rotated line and previously issued codes
-- keep verifying through the history (Req 8.1 key-rotation support).
create or replace function public.rotate_product_line_key(
  p_product_line_id text,
  p_history_id      text,
  p_new_key         text,
  p_new_version     int
)
returns public.product_lines
language plpgsql
as $$
declare
  v_old public.product_lines;
begin
  select * into v_old
  from public.product_lines
  where id = p_product_line_id
  for update;

  if v_old.id is null then
    raise exception 'product line % not found', p_product_line_id;
  end if;

  insert into public.product_line_key_history (id, product_line_id, key_version, encryption_key)
  values (p_history_id, p_product_line_id, v_old.key_version, v_old.encryption_key);

  update public.product_lines
     set encryption_key = p_new_key,
         key_version = p_new_version
   where id = p_product_line_id;

  return (select * from public.product_lines where id = p_product_line_id);
end;
$$;

-- ------------------------------------------------------------------
-- Privilege grants: no anon privileges on sensitive tables/columns
-- ------------------------------------------------------------------

-- Revoke everything from anon/authenticated on every table first…
revoke all on all tables in schema public from anon, authenticated;

-- …then grant only what public flows genuinely need.
grant select on public.recycling_centres to anon, authenticated;

-- otp_challenges / api_keys / product_line_key_history: no grants at all for
-- anon/authenticated (service-role only). manufacturers.password_hash and
-- product_lines.encryption_key are additionally protected by column-level
-- grants (they are simply absent from the granted column lists):
grant select (
  id, holder_name, holder_email, company_name, company_email, address, city,
  country, industry_type, company_size, year_established, website, description,
  logo_url, status, created_at
) on public.manufacturers to authenticated;
grant select (
  id, manufacturer_id, name, unit_size, image_url, key_version,
  counterfeit_threshold, recycling_enabled, deleted_at, created_at
) on public.product_lines to authenticated;

grant execute on function public.ledger_total_for_consumer(text) to authenticated;

-- ------------------------------------------------------------------
-- Storage bucket: private product-images bucket; uploads only through the
-- authenticated server route (service-role client). Anon has no write or
-- read privileges on object rows — images are served through server-minted
-- signed URLs, so no public bucket policy is required.
-- ------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', false, 5242880,
        array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Belt-and-braces for any permissive storage policies shipped by the project
-- template: strip anon/authenticated privileges on object rows outright so
-- the only write/read path is the service-role upload route + signed URLs.
revoke all on table storage.objects from anon, authenticated;
revoke all on table storage.buckets from anon, authenticated;

-- ------------------------------------------------------------------
-- Analytics aggregation RPCs (consumed by the codes / scan-events
-- repositories; Req 6.1-6.4). All of them filter by the owning manufacturer
-- on every aggregated row so repository ownership filters and RLS agree.
-- ------------------------------------------------------------------

-- monthly_code_counts: generation buckets per calendar month between bounds.
create or replace function public.monthly_code_counts(
  p_manufacturer_id text,
  p_from timestamptz,
  p_to   timestamptz
)
returns table (month text, count bigint)
language sql
stable
as $$
  select to_char(date_trunc('month', c.created_at), 'YYYY-MM') as month,
         count(*) as count
  from public.codes c
  where c.manufacturer_id = p_manufacturer_id
    and c.created_at >= p_from
    and c.created_at < p_to
  group by 1
  order by 1;
$$;

-- verified_scan_breakdown: per-product-line verified scan counts between
-- bounds, including lines with zero scans so percentages always sum to the
-- verified total.
create or replace function public.verified_scan_breakdown(
  p_manufacturer_id text,
  p_from timestamptz,
  p_to   timestamptz
)
returns table (product_line_id text, name text, scan_count bigint)
language sql
stable
as $$
  select pl.id as product_line_id,
         pl.name as name,
         count(se.id) as scan_count
  from public.product_lines pl
  left join public.codes c
         on c.product_line_id = pl.id
  left join public.scan_events se
         on se.code_id = c.id
        and se.valid
        and se.created_at >= p_from
        and se.created_at < p_to
  where pl.manufacturer_id = p_manufacturer_id
    and pl.deleted_at is null
  group by pl.id, pl.name
  order by scan_count desc, name asc;
$$;

-- geo_top_locations: top-N scan locations by truncated geo label between
-- bounds; deterministic ordering count desc, country/city ascending.
create or replace function public.geo_top_locations(
  p_manufacturer_id text,
  p_from timestamptz,
  p_to   timestamptz,
  p_limit int
)
returns table (city text, country text, scan_count bigint)
language sql
stable
as $$
  select coalesce(se.city, 'Unknown') as city,
         coalesce(se.country, 'Unknown') as country,
         count(*) as scan_count
  from public.scan_events se
  join public.codes c on c.id = se.code_id
  where c.manufacturer_id = p_manufacturer_id
    and se.created_at >= p_from
    and se.created_at < p_to
  group by 1, 2
  order by scan_count desc, country asc, city asc
  limit greatest(coalesce(p_limit, 10), 1);
$$;
