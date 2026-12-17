-- Draft for an isolated test database. Do not copy or delete legacy search rows here.
begin;

create schema if not exists potok_private_search_metrics;
revoke all on schema potok_private_search_metrics from public, anon, authenticated;
grant usage on schema potok_private_search_metrics to authenticated;

create table if not exists potok_private_search_metrics.food_search_daily_v1 (
  day date not null,
  channel text not null check (channel in ('text', 'barcode')),
  found bigint not null check (found >= 0),
  missed bigint not null check (missed >= 0),
  primary key (day, channel)
);
alter table potok_private_search_metrics.food_search_daily_v1 enable row level security;
revoke all on table potok_private_search_metrics.food_search_daily_v1 from public, anon, authenticated;

create or replace function potok_private_search_metrics.increment_v1(p_channel text, p_found boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if p_channel is null or p_channel not in ('text', 'barcode') or p_found is null then
    raise exception 'invalid search metric' using errcode = '22023';
  end if;
  insert into potok_private_search_metrics.food_search_daily_v1 as daily (day, channel, found, missed)
  values (
    (pg_catalog.now() at time zone 'UTC')::date,
    p_channel,
    case when p_found then 1 else 0 end,
    case when p_found then 0 else 1 end
  )
  on conflict (day, channel) do update
    set found = daily.found + excluded.found, missed = daily.missed + excluded.missed;
end;
$$;
revoke all on function potok_private_search_metrics.increment_v1(text, boolean) from public, anon, authenticated;
grant execute on function potok_private_search_metrics.increment_v1(text, boolean) to authenticated;

create or replace function public.record_food_search_metric_v1(p_channel text, p_found boolean)
returns void
language sql
security invoker
set search_path = ''
as $$
  select potok_private_search_metrics.increment_v1(p_channel, p_found);
$$;
revoke all on function public.record_food_search_metric_v1(text, boolean) from public, anon, authenticated;
grant execute on function public.record_food_search_metric_v1(text, boolean) to authenticated;
commit;
