-- Geo top locations: fall back to the truncated browser coordinates when a
-- scan carries no CDN city/country label, so launches without Cloudflare /
-- Vercel geo headers still produce a meaningful top-locations list instead
-- of a single "Unknown" bucket. Grouping/ordering semantics unchanged.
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
  select coalesce(
           se.city,
           case
             when se.geo_lat_trunc is not null and se.geo_lng_trunc is not null
               then se.geo_lat_trunc::text || ', ' || se.geo_lng_trunc::text
           end,
           'Unknown'
         ) as city,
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
