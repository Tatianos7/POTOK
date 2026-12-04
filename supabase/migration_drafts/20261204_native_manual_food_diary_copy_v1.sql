-- Additive draft, applied only after explicit approval and isolated checks.
-- Native FACT writes only; the gram ledger is checked read-only to reject mixed sources.
begin;

create table potok_native_manual_v1.copy_receipts (
  user_id uuid not null,
  source_entry_id uuid not null,
  target_day date not null,
  target_meal_type text not null,
  target_entry_id uuid not null,
  primary key (user_id, source_entry_id, target_day, target_meal_type),
  unique (user_id, target_entry_id),
  foreign key (user_id, target_entry_id) references potok_native_manual_v1.entries(user_id, id)
    on delete cascade deferrable initially deferred
);
alter table potok_native_manual_v1.copy_receipts enable row level security;
revoke all on potok_native_manual_v1.copy_receipts from public, anon, authenticated, service_role;

create function potok_native_manual_v1.copy_entries_v1(
  p_source_day date, p_source_meal_type text, p_target_day date, p_target_meal_type text,
  p_source_ids uuid[], p_expected_amounts text[], p_time_zone text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_request record;
  v_source potok_native_manual_v1.entries%rowtype;
  v_destination potok_native_manual_v1.entries%rowtype;
  v_copy_id uuid;
begin
  if v_user_id is null then
    raise exception 'native_copy_auth_required' using errcode = '42501';
  end if;
  if p_time_zone is null or (p_time_zone <> 'UTC' and
     (p_time_zone !~ '^[A-Za-z_]+(/[A-Za-z_+0-9-]+)+$' or not exists
      (select 1 from pg_catalog.pg_timezone_names z where z.name = p_time_zone))) then
    raise exception 'native_copy_invalid_time_zone' using errcode = '22023';
  end if;
  if p_source_day is null or p_target_day is null or
     not pg_catalog.isfinite(p_source_day) or not pg_catalog.isfinite(p_target_day) or
     p_source_day > (pg_catalog.now() at time zone p_time_zone)::date or
     p_target_day > (pg_catalog.now() at time zone p_time_zone)::date or
     p_source_meal_type is null or p_source_meal_type not in ('breakfast', 'lunch', 'dinner', 'snack') or
     p_target_meal_type is null or p_target_meal_type not in ('breakfast', 'lunch', 'dinner', 'snack') or
     (p_source_day = p_target_day and p_source_meal_type = p_target_meal_type) or
     p_source_ids is null or p_expected_amounts is null or
     coalesce(pg_catalog.array_ndims(p_source_ids), 0) <> 1 or
     coalesce(pg_catalog.array_ndims(p_expected_amounts), 0) <> 1 or
     pg_catalog.cardinality(p_source_ids) not between 1 and 100 or
     pg_catalog.cardinality(p_source_ids) <> pg_catalog.cardinality(p_expected_amounts) or
     (select pg_catalog.count(distinct x) from pg_catalog.unnest(p_source_ids) x) <> pg_catalog.cardinality(p_source_ids) then
    raise exception 'native_copy_invalid_selection' using errcode = '22023';
  end if;

  -- A cached gram-only read is insufficient to identify a mixed source.
  -- Deliberately never send its gram rows through this private native route.
  if exists (
    select 1 from public.food_diary_entries e
    where e.user_id = v_user_id and e.date = p_source_day and e.meal_type = p_source_meal_type
  ) then
    raise exception 'native_copy_mixed_source' using errcode = 'PM001';
  end if;

  -- Sort by source ID so overlapping copy requests acquire receipt keys in the
  -- same order. No partial commit: any missing, stale or conflicting row aborts
  -- this statement, including any destination rows and receipts already inserted.
  for v_request in
    select s.source_id, s.expected_amount
    from unnest(p_source_ids, p_expected_amounts) s(source_id, expected_amount)
    order by s.source_id
  loop
    select e.* into v_source from potok_native_manual_v1.entries e
      where e.user_id = v_user_id and e.day = p_source_day and e.meal_type = p_source_meal_type
        and e.id = v_request.source_id and e.deleted_at is null
      for share;
    if not found or v_source.amount is distinct from potok_native_manual_v1.decimal_v1(v_request.expected_amount) then
      raise exception 'native_copy_source_changed' using errcode = 'P0002';
    end if;

    insert into potok_native_manual_v1.copy_receipts
      (user_id, source_entry_id, target_day, target_meal_type, target_entry_id)
      values (v_user_id, v_source.id, p_target_day, p_target_meal_type, pg_catalog.gen_random_uuid())
      on conflict (user_id, source_entry_id, target_day, target_meal_type) do nothing
      returning target_entry_id into v_copy_id;

    if found then
      insert into potok_native_manual_v1.entries
        (user_id, id, food_id, day, meal_type, name, brand, basis, unit, amount, per_basis, totals)
      values (v_user_id, v_copy_id, v_source.food_id, p_target_day, p_target_meal_type,
              v_source.name, v_source.brand, v_source.basis, v_source.unit,
              v_source.amount, v_source.per_basis, v_source.totals);
    else
      select e.* into v_destination from potok_native_manual_v1.copy_receipts r
        join potok_native_manual_v1.entries e on e.user_id = r.user_id and e.id = r.target_entry_id
        where r.user_id = v_user_id and r.source_entry_id = v_source.id
          and r.target_day = p_target_day and r.target_meal_type = p_target_meal_type
          and e.deleted_at is null
        for share of e;
      if not found or
         (v_destination.food_id, v_destination.day, v_destination.meal_type,
          v_destination.name, v_destination.brand, v_destination.basis, v_destination.unit,
          v_destination.amount, v_destination.per_basis, v_destination.totals)
          is distinct from
         (v_source.food_id, p_target_day, p_target_meal_type,
          v_source.name, v_source.brand, v_source.basis, v_source.unit,
          v_source.amount, v_source.per_basis, v_source.totals) then
        raise exception 'native_copy_destination_conflict' using errcode = '23505';
      end if;
    end if;
  end loop;
  return pg_catalog.cardinality(p_source_ids);
end;
$$;

revoke all on function potok_native_manual_v1.copy_entries_v1(date, text, date, text, uuid[], text[], text)
  from public, anon, authenticated, service_role;
grant execute on function potok_native_manual_v1.copy_entries_v1(date, text, date, text, uuid[], text[], text) to authenticated;

create function public.copy_native_manual_food_diary_v1(
  p_source_day date, p_source_meal_type text, p_target_day date, p_target_meal_type text,
  p_source_ids uuid[], p_expected_amounts text[], p_time_zone text default 'UTC'
)
returns integer
language sql
security invoker
set search_path = ''
as $$
  select potok_native_manual_v1.copy_entries_v1(
    p_source_day, p_source_meal_type, p_target_day, p_target_meal_type,
    p_source_ids, p_expected_amounts, p_time_zone
  );
$$;

revoke all on function public.copy_native_manual_food_diary_v1(date, text, date, text, uuid[], text[], text)
  from public, anon, authenticated, service_role;
grant execute on function public.copy_native_manual_food_diary_v1(date, text, date, text, uuid[], text[], text) to authenticated;

commit;
