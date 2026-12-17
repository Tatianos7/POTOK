-- Separate cutover after the anonymized metrics function and Staging web checks.
-- Existing reports/history remain readable to existing authorized roles.
-- No data is updated or deleted. Old clients may attempt to log; those writes fail closed.
begin;
do $$
begin
  if to_regclass('public.food_search_events') is null then
    return; -- Legacy analytics was never installed in this environment.
  end if;
  alter table public.food_search_events enable row level security;
  drop policy if exists food_search_events_retired_insert on public.food_search_events;
  create policy food_search_events_retired_insert on public.food_search_events
    as restrictive for insert to public with check (false);
  drop policy if exists food_search_events_retired_update on public.food_search_events;
  create policy food_search_events_retired_update on public.food_search_events
    as restrictive for update to public using (false) with check (false);
  revoke insert, update on table public.food_search_events from public, anon, authenticated;
end;
$$;
commit;
