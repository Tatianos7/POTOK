-- FREE privacy cutover (draft, requires verified environment-specific approval).
-- Preserve legacy data and the existing daily text/barcode counters. No writes
-- to product, recipe, goal or diary records. Install before publishing client;
-- older clients' best-effort raw telemetry will then fail closed.
begin;

create schema if not exists potok_private_search_metrics;
revoke all on schema potok_private_search_metrics from public, anon, authenticated;
grant usage on schema potok_private_search_metrics to authenticated;

create table if not exists potok_private_search_metrics.food_search_daily_v1 (
  day date not null,
  channel text not null check (channel in ('text','barcode')),
  found bigint not null check (found >= 0),
  missed bigint not null check (missed >= 0),
  primary key (day, channel)
);
create table if not exists potok_private_search_metrics.product_usage_daily_v1 (
  day date not null,
  event_name text not null check (event_name in ('create_habit','complete_habit','add_food','save_recipe')),
  event_count bigint not null check (event_count >= 0),
  primary key (day, event_name)
);
alter table potok_private_search_metrics.food_search_daily_v1 enable row level security;
alter table potok_private_search_metrics.product_usage_daily_v1 enable row level security;
revoke all on table potok_private_search_metrics.food_search_daily_v1,
  potok_private_search_metrics.product_usage_daily_v1 from public, anon, authenticated;

-- Same signature and semantics as the already-deployed Staging metric.
create or replace function potok_private_search_metrics.increment_v1(p_channel text, p_found boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if p_channel is null or p_channel not in ('text','barcode') or p_found is null then
    raise exception 'invalid search metric' using errcode = '22023';
  end if;
  insert into potok_private_search_metrics.food_search_daily_v1 as daily (day, channel, found, missed)
  values (
    (pg_catalog.now() at time zone 'UTC')::date,
    p_channel,
    case when p_found then 1 else 0 end,
    case when p_found then 0 else 1 end
  ) on conflict (day, channel) do update
    set found = daily.found + excluded.found, missed = daily.missed + excluded.missed;
end;
$$;

create or replace function potok_private_search_metrics.increment_product_usage_v1(p_event_name text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if p_event_name is null or p_event_name not in ('create_habit','complete_habit','add_food','save_recipe') then
    raise exception 'invalid product usage metric' using errcode = '22023';
  end if;
  insert into potok_private_search_metrics.product_usage_daily_v1 as daily (day, event_name, event_count)
  values ((pg_catalog.now() at time zone 'UTC')::date, p_event_name, 1)
  on conflict (day, event_name) do update
    set event_count = daily.event_count + excluded.event_count;
end;
$$;

create or replace function potok_private_search_metrics.admin_totals_v1()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
declare cutoff date := (pg_catalog.now() at time zone 'UTC')::date - 29;
begin
  if auth.uid() is null or public.has_verified_entitlement_v1('admin') is distinct from true then
    raise exception 'administrator required' using errcode='42501';
  end if;
  select jsonb_build_object(
    'textFound', coalesce(sum(search_daily.found) filter (where search_daily.channel='text'),0),
    'textMissed', coalesce(sum(search_daily.missed) filter (where search_daily.channel='text'),0),
    'barcodeFound', coalesce(sum(search_daily.found) filter (where search_daily.channel='barcode'),0),
    'barcodeMissed', coalesce(sum(search_daily.missed) filter (where search_daily.channel='barcode'),0),
    'usage', (select jsonb_build_object(
      'addFood',coalesce(sum(event_count) filter (where event_name='add_food'),0),
      'saveRecipe',coalesce(sum(event_count) filter (where event_name='save_recipe'),0),
      'createHabit',coalesce(sum(event_count) filter (where event_name='create_habit'),0),
      'completeHabit',coalesce(sum(event_count) filter (where event_name='complete_habit'),0)
    ) from potok_private_search_metrics.product_usage_daily_v1 where day>=cutoff)
  ) into result from potok_private_search_metrics.food_search_daily_v1 search_daily where search_daily.day>=cutoff;
  return result;
end;
$$;

revoke all on function potok_private_search_metrics.increment_v1(text,boolean),
  potok_private_search_metrics.increment_product_usage_v1(text),
  potok_private_search_metrics.admin_totals_v1() from public, anon, authenticated;
grant execute on function potok_private_search_metrics.increment_v1(text,boolean),
  potok_private_search_metrics.increment_product_usage_v1(text),
  potok_private_search_metrics.admin_totals_v1() to authenticated;

create or replace function public.record_food_search_metric_v1(p_channel text, p_found boolean)
returns void language sql security invoker set search_path='' as $$
  select potok_private_search_metrics.increment_v1(p_channel,p_found);
$$;
create or replace function public.record_product_usage_metric_v1(p_event_name text)
returns void language sql security invoker set search_path='' as $$
  select potok_private_search_metrics.increment_product_usage_v1(p_event_name);
$$;
create or replace function public.admin_aggregate_usage_metrics_v1()
returns jsonb language sql stable security invoker set search_path='' as $$
  select potok_private_search_metrics.admin_totals_v1();
$$;
revoke all on function public.record_food_search_metric_v1(text,boolean),
  public.record_product_usage_metric_v1(text),
  public.admin_aggregate_usage_metrics_v1() from public, anon, authenticated;
grant execute on function public.record_food_search_metric_v1(text,boolean),
  public.record_product_usage_metric_v1(text),
  public.admin_aggregate_usage_metrics_v1() to authenticated;

-- Older clients cannot insert personal payloads, alter historical analytics
-- or delete rows. Existing data remains for separate retention review. The
-- historical search review is still available to verified admins only.
do $$
declare target text;
declare policy record;
declare col record;
begin
  foreach target in array array['food_search_events','analytics_events'] loop
    if to_regclass('public.' || target) is null then continue; end if;
    execute format('alter table public.%I enable row level security',target);
    execute format('revoke all on table public.%I from public,anon,authenticated',target);
    -- Revoke legacy column-level ACLs too; table-level revoke alone is insufficient.
    for col in select attname from pg_catalog.pg_attribute
      where attrelid=to_regclass('public.' || target) and attnum>0 and not attisdropped
    loop
      execute format('revoke all privileges (%I) on table public.%I from public,anon,authenticated',col.attname,target);
    end loop;
    for policy in select policyname from pg_policies where schemaname='public' and tablename=target loop
      execute format('drop policy %I on public.%I',policy.policyname,target);
    end loop;
    if target='food_search_events' then
      execute 'grant select (id,query,normalized_query,context,event_type,result_count,candidate_canonical_food_ids,created_at)
        on public.food_search_events to authenticated';
      execute 'create policy food_search_events_verified_admin_read on public.food_search_events
        for select to authenticated using ((select public.has_verified_entitlement_v1(''admin'')) is true)';
    end if;
  end loop;
end;
$$;

commit;
