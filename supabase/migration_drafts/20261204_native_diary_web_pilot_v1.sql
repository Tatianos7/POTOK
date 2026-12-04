-- Production pilot after reader-only v1. Keeps all native reads intact.
-- Starts with no pilot account: a separate explicit enrollment grants access.
begin;
set local lock_timeout = '4s';

create table potok_native_manual_v1.web_pilot (
  singleton boolean primary key default true check (singleton),
  user_id uuid not null references auth.users(id) on delete cascade
);
alter table potok_native_manual_v1.web_pilot enable row level security;
revoke all on potok_native_manual_v1.web_pilot from public, anon, authenticated, service_role;

create function potok_native_manual_v1.web_pilot_access_v1()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from potok_native_manual_v1.web_pilot w where w.user_id = auth.uid()
  );
$$;
revoke all on function potok_native_manual_v1.web_pilot_access_v1() from public, anon, authenticated, service_role;
grant execute on function potok_native_manual_v1.web_pilot_access_v1() to authenticated;

create function public.native_manual_diary_web_pilot_access_v1()
returns boolean language sql stable security invoker set search_path = '' as $$
  select potok_native_manual_v1.web_pilot_access_v1();
$$;
revoke all on function public.native_manual_diary_web_pilot_access_v1() from public, anon, authenticated, service_role;
grant execute on function public.native_manual_diary_web_pilot_access_v1() to authenticated;

create or replace function potok_native_manual_v1.save_entry_v1(
  p_food_id uuid, p_entry_id uuid, p_day date, p_meal_type text, p_name text,
  p_basis text, p_unit text, p_amount text, p_per_basis jsonb, p_brand text, p_time_zone text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_name text := pg_catalog.btrim(p_name, E' \t\n\r');
  v_brand text := nullif(pg_catalog.btrim(p_brand, E' \t\n\r'), '');
  v_amount numeric(12,3);
  v_label jsonb := '{}'::jsonb;
  v_totals jsonb;
  v_key text;
  v_value numeric;
  v_existing_label potok_native_manual_v1.labels%rowtype;
  v_entry potok_native_manual_v1.entries%rowtype;
begin
  if not potok_native_manual_v1.web_pilot_access_v1() then
    raise exception 'native_diary_pilot_unavailable' using errcode = '42501';
  end if;
  if v_user_id is null then
    raise exception 'native_manual_auth_required' using errcode = '42501';
  end if;
  -- This is actual food only. Resolve the user's local calendar day from
  -- PostgreSQL's clock and a validated zone; do not accept a client clock.
  if p_time_zone is null or (p_time_zone <> 'UTC' and
     (p_time_zone !~ '^[A-Za-z_]+(/[A-Za-z_+0-9-]+)+$' or not exists
      (select 1 from pg_catalog.pg_timezone_names z where z.name = p_time_zone))) then
    raise exception 'native_manual_invalid_timezone' using errcode = '22023';
  end if;
  if p_food_id is null or p_entry_id is null or p_day is null or
     not pg_catalog.isfinite(p_day) or p_day > (pg_catalog.now() at time zone p_time_zone)::date or
     p_meal_type is null or p_meal_type not in ('breakfast', 'lunch', 'dinner', 'snack') or
     v_name is null or pg_catalog.char_length(v_name) not between 1 and 200 or
     pg_catalog.char_length(v_brand) > 120 or
     p_basis is null or p_unit is null or
     not ((p_basis = 'PER_100_ML' and p_unit = 'ml') or (p_basis = 'PER_PORTION' and p_unit = 'portion')) then
    raise exception 'native_manual_invalid_entry' using errcode = '22023';
  end if;
  v_amount := potok_native_manual_v1.decimal_v1(replace(pg_catalog.btrim(p_amount), ',', '.'));
  if v_amount is null or v_amount = 0 then
    raise exception 'native_manual_invalid_amount' using errcode = '22023';
  end if;
  if pg_catalog.jsonb_typeof(p_per_basis) is distinct from 'object' then
    raise exception 'native_manual_invalid_label' using errcode = '22023';
  end if;
  if p_per_basis - array['calories', 'protein', 'fat', 'carbs', 'fiber'] <> '{}'::jsonb then
    raise exception 'native_manual_invalid_label' using errcode = '22023';
  end if;

  foreach v_key in array array['calories', 'protein', 'fat', 'carbs', 'fiber'] loop
    if v_key = 'fiber' and p_per_basis -> v_key = 'null'::jsonb then
      v_label := v_label || pg_catalog.jsonb_build_object(v_key, null);
    else
      if pg_catalog.jsonb_typeof(p_per_basis -> v_key) is distinct from 'string' then
        raise exception 'native_manual_invalid_label' using errcode = '22023';
      end if;
      v_value := potok_native_manual_v1.decimal_v1(p_per_basis ->> v_key);
      v_label := v_label || pg_catalog.jsonb_build_object(v_key, v_value::numeric(12,3)::text);
    end if;
  end loop;
  v_totals := potok_native_manual_v1.scaled_totals_v1(p_basis, v_amount, v_label);

  -- Both records are committed atomically. Composite keys scope conflict
  -- handling to this authenticated owner, even when two users choose the
  -- same UUID. An entry receipt never gets overwritten by a retry.
  insert into potok_native_manual_v1.labels (user_id, id, name, brand, basis, per_basis)
    values (v_user_id, p_food_id, v_name, v_brand, p_basis, v_label)
    on conflict (user_id, id) do nothing;
  select l.* into strict v_existing_label from potok_native_manual_v1.labels as l
    where l.user_id = v_user_id and l.id = p_food_id;
  if (v_existing_label.name, v_existing_label.brand, v_existing_label.basis, v_existing_label.per_basis)
         is distinct from (v_name, v_brand, p_basis, v_label) then
    raise exception 'native_manual_label_conflict' using errcode = '23505';
  end if;

  insert into potok_native_manual_v1.entries
    (user_id, id, food_id, day, meal_type, name, brand, basis, unit, amount, per_basis, totals)
    values (v_user_id, p_entry_id, p_food_id, p_day, p_meal_type, v_name, v_brand,
            p_basis, p_unit, v_amount, v_label, v_totals)
    on conflict (user_id, id) do nothing;
  select e.* into strict v_entry from potok_native_manual_v1.entries as e
    where e.user_id = v_user_id and e.id = p_entry_id;
  if v_entry.deleted_at is not null then
    raise exception 'native_manual_request_retired' using errcode = '23505';
  end if;
  if (v_entry.food_id, v_entry.day, v_entry.meal_type, v_entry.name, v_entry.brand,
      v_entry.basis, v_entry.unit, v_entry.amount, v_entry.per_basis)
       is distinct from (p_food_id, p_day, p_meal_type, v_name, v_brand,
                         p_basis, p_unit, v_amount, v_label) then
    raise exception 'native_manual_request_conflict' using errcode = '23505';
  end if;
  return potok_native_manual_v1.entry_json_v1(v_entry);
end;
$$;

create or replace function potok_native_manual_v1.mutate_entry_v1(
  p_day date, p_entry_id uuid, p_expected_amount text, p_amount text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_expected numeric := potok_native_manual_v1.decimal_v1(p_expected_amount);
  v_amount numeric := potok_native_manual_v1.decimal_v1(p_amount);
  v_row potok_native_manual_v1.entries%rowtype;
begin
  if not potok_native_manual_v1.web_pilot_access_v1() then
    raise exception 'native_diary_pilot_unavailable' using errcode = '42501';
  end if;
  if v_owner is null then raise exception 'native_manual_auth_required' using errcode = '42501'; end if;
  if p_day is null or not pg_catalog.isfinite(p_day) or p_entry_id is null or
     v_expected is null or v_expected <= 0 or (v_amount is not null and v_amount <= 0) then
    raise exception 'native_manual_invalid_amount' using errcode = '22023';
  end if;
  select e.* into v_row from potok_native_manual_v1.entries e
    where e.user_id = v_owner and e.id = p_entry_id and e.day = p_day and e.deleted_at is null for update;
  if not found then
    -- A delete already applied has nothing further to do; no existence leak.
    if p_amount is null then return 'null'::jsonb; end if;
    raise exception 'native_manual_entry_unavailable' using errcode = 'P0002';
  end if;
  if v_row.amount = v_amount then
    return potok_native_manual_v1.entry_json_v1(v_row);
  end if;
  if v_row.amount is distinct from v_expected then
    raise exception 'native_manual_stale_amount' using errcode = '40001';
  end if;
  if p_amount is null then
    update potok_native_manual_v1.entries e set deleted_at = now() where e.user_id = v_owner and e.id = p_entry_id;
    return 'null'::jsonb;
  end if;
  update potok_native_manual_v1.entries e set amount = v_amount,
      totals = potok_native_manual_v1.scaled_totals_v1(v_row.basis, v_amount, v_row.per_basis)
    where e.user_id = v_owner and e.id = p_entry_id returning e.* into v_row;
  return potok_native_manual_v1.entry_json_v1(v_row);
end;
$$;

-- Additive draft, applied only after explicit approval and isolated checks.
-- Native FACT writes only; the gram ledger is checked read-only to reject mixed sources.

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

-- Separate draft: explicit approval is required before any hosted application.
-- Both ledgers are written through the same PostgreSQL transaction. The old
-- native-only endpoint retains its mixed-source guard and receipt semantics.

create function potok_native_manual_v1.copy_native_rows_internal_v1(
  p_source_day date, p_source_meal_type text, p_target_day date, p_target_meal_type text,
  p_source_ids uuid[], p_expected_amounts text[], p_time_zone text, p_require_native_only boolean
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_request record;
  v_source potok_native_manual_v1.entries%rowtype;
  v_destination potok_native_manual_v1.entries%rowtype;
  v_copy_id uuid;
begin
  if not potok_native_manual_v1.web_pilot_access_v1() then
    raise exception 'native_diary_pilot_unavailable' using errcode = '42501';
  end if;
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
  if p_require_native_only and exists (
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

revoke all on function potok_native_manual_v1.copy_native_rows_internal_v1(date, text, date, text, uuid[], text[], text, boolean)
  from public, anon, authenticated, service_role;

create or replace function potok_native_manual_v1.copy_entries_v1(
  p_source_day date, p_source_meal_type text, p_target_day date, p_target_meal_type text,
  p_source_ids uuid[], p_expected_amounts text[], p_time_zone text
)
returns integer
language sql
security definer
set search_path = ''
as $$
  select potok_native_manual_v1.copy_native_rows_internal_v1(
    p_source_day, p_source_meal_type, p_target_day, p_target_meal_type,
    p_source_ids, p_expected_amounts, p_time_zone, true
  );
$$;

create function potok_native_manual_v1.copy_mixed_entries_v1(
  p_source_day date, p_source_meal_type text, p_target_day date, p_target_meal_type text,
  p_gram_source_ids uuid[], p_gram_expected_amounts text[],
  p_native_source_ids uuid[], p_native_expected_amounts text[], p_time_zone text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_today date;
  v_gram_count integer := pg_catalog.cardinality(p_gram_source_ids);
  v_native_count integer := pg_catalog.cardinality(p_native_source_ids);
  v_request record;
  v_source public.food_diary_entries%rowtype;
  v_target public.food_diary_entries%rowtype;
  v_target_matches integer;
  v_seen uuid[] := array[]::uuid[];
  v_expected_amount numeric;
  v_amount numeric;
  v_key text;
  v_id uuid;
begin
  if not potok_native_manual_v1.web_pilot_access_v1() then
    raise exception 'native_diary_pilot_unavailable' using errcode = '42501';
  end if;
  if v_user_id is null then
    raise exception 'mixed_copy_auth_required' using errcode = '42501';
  end if;
  if p_time_zone is null or (p_time_zone <> 'UTC' and
     (p_time_zone !~ '^[A-Za-z_]+(/[A-Za-z_+0-9-]+)+$' or not exists
      (select 1 from pg_catalog.pg_timezone_names z where z.name = p_time_zone))) then
    raise exception 'mixed_copy_invalid_time_zone' using errcode = '22023';
  end if;
  v_today := (pg_catalog.now() at time zone p_time_zone)::date;
  if p_source_day is null or p_target_day is null or
     not pg_catalog.isfinite(p_source_day) or not pg_catalog.isfinite(p_target_day) or
     p_source_day not between date '0001-01-01' and v_today or
     p_target_day not between date '0001-01-01' and v_today or
     p_source_meal_type is null or p_source_meal_type not in ('breakfast', 'lunch', 'dinner', 'snack') or
     p_target_meal_type is null or p_target_meal_type not in ('breakfast', 'lunch', 'dinner', 'snack') or
     (p_source_day = p_target_day and p_source_meal_type = p_target_meal_type) or
     v_gram_count is null or v_native_count is null or
     p_gram_expected_amounts is null or p_native_expected_amounts is null or
     v_gram_count + v_native_count not between 1 and 100 or
     coalesce(pg_catalog.array_ndims(p_gram_source_ids), 0) > 1 or
     coalesce(pg_catalog.array_ndims(p_gram_expected_amounts), 0) > 1 or
     coalesce(pg_catalog.array_ndims(p_native_source_ids), 0) > 1 or
     coalesce(pg_catalog.array_ndims(p_native_expected_amounts), 0) > 1 or
     v_gram_count <> pg_catalog.cardinality(p_gram_expected_amounts) or
     v_native_count <> pg_catalog.cardinality(p_native_expected_amounts) or
     (select pg_catalog.count(distinct x) from pg_catalog.unnest(p_gram_source_ids) x) <> v_gram_count or
     (select pg_catalog.count(distinct x) from pg_catalog.unnest(p_native_source_ids) x) <> v_native_count then
    raise exception 'mixed_copy_invalid_selection' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.food_diary_entries e
    where e.user_id = v_user_id and e.date = p_source_day and e.meal_type = p_source_meal_type
  ) or not exists (
    select 1 from potok_native_manual_v1.entries e
    where e.user_id = v_user_id and e.day = p_source_day and e.meal_type = p_source_meal_type
      and e.deleted_at is null
  ) then
    raise exception 'mixed_copy_source_changed' using errcode = 'P0002';
  end if;

  -- Check/lock the persisted source in the authenticated scope. No value
  -- supplied by the UI is used as nutrition, weight or catalog authority.
  for v_request in
    select s.source_id, s.expected_amount
    from unnest(p_gram_source_ids, p_gram_expected_amounts) s(source_id, expected_amount)
    left join public.food_diary_entries e
      on e.user_id = v_user_id and e.date = p_source_day and e.meal_type = p_source_meal_type and e.id = s.source_id
    order by e.canonical_food_id, s.source_id
  loop
    select e.* into v_source
    from public.food_diary_entries e
    where e.user_id = v_user_id and e.date = p_source_day and e.meal_type = p_source_meal_type and e.id = v_request.source_id
    for share;
    if not found then
      raise exception 'mixed_copy_source_changed' using errcode = 'P0002';
    end if;
    v_expected_amount := potok_native_manual_v1.decimal_v1(v_request.expected_amount);
    if v_expected_amount is null or v_expected_amount <= 0 or v_source.weight is distinct from v_expected_amount then
      raise exception 'mixed_copy_source_changed' using errcode = 'P0002';
    end if;
    v_amount := coalesce(v_source.display_amount, v_source.weight);
    if v_source.canonical_food_id is null or v_source.canonical_food_id = any(v_seen) or
       v_source.nutrition_event_id is not null or v_source.nutrition_component_id is not null or
       coalesce(pg_catalog.to_jsonb(v_source) ->> 'planned', 'false') <> 'false' or
       coalesce(pg_catalog.to_jsonb(v_source) ->> 'entry_kind', 'food') not in ('food', 'product') or
       pg_catalog.to_jsonb(v_source) ->> 'recipe_id' is not null or
       v_source.product_name is null or pg_catalog.btrim(v_source.product_name) = '' or
       v_source.calories is null or v_source.protein is null or v_source.fat is null or v_source.carbs is null or
       v_amount <= 0 or v_amount::text in ('NaN', 'Infinity', '-Infinity') or
       exists (
         select 1 from pg_catalog.unnest(array[v_source.calories, v_source.protein, v_source.fat, v_source.carbs, v_source.fiber]) n
         where n < 0 or n::text in ('NaN', 'Infinity', '-Infinity')
       ) then
      raise exception 'mixed_copy_unsupported_source' using errcode = 'PM002';
    end if;

    -- Same visibility and canonical-root predicates as the gram copy resolver.
    -- Preserve the historical snapshot rather than recalculating it from the
    -- current catalog. No heuristic search or alias repair is permitted.
    perform 1 from public.foods f
    where f.id = v_source.canonical_food_id and f.canonical_food_id = f.id
      and (f.source in ('core', 'brand') or (f.source = 'user' and f.created_by_user_id = v_user_id))
    for share;
    if not found then
      raise exception 'mixed_copy_unsupported_source' using errcode = 'PM002';
    end if;
    v_seen := pg_catalog.array_append(v_seen, v_source.canonical_food_id);

    -- Match the existing gram-copy, basket and manual-add idempotency key.
    -- Also inspect same-canonical legacy rows without that key: an exact row
    -- is a replay, a different row or multiple rows is an ambiguity.
    v_key := pg_catalog.to_char(p_target_day, 'YYYY-MM-DD') || ':' || p_target_meal_type || ':' || v_source.canonical_food_id::text;
    v_target_matches := 0;
    for v_target in
      select e.* from public.food_diary_entries e
      where e.user_id = v_user_id and
        (e.idempotency_key = v_key or
          (e.date = p_target_day and e.meal_type = p_target_meal_type and e.canonical_food_id = v_source.canonical_food_id))
      order by e.id
      for share
    loop
      v_target_matches := v_target_matches + 1;
      if v_target_matches > 1 or v_target.date is distinct from p_target_day or
         v_target.meal_type is distinct from p_target_meal_type or
         v_target.canonical_food_id is distinct from v_source.canonical_food_id or
         v_target.nutrition_event_id is not null or v_target.nutrition_component_id is not null or
         coalesce(pg_catalog.to_jsonb(v_target) ->> 'planned', 'false') <> 'false' or
         coalesce(pg_catalog.to_jsonb(v_target) ->> 'entry_kind', 'food') not in ('food', 'product') or
         pg_catalog.to_jsonb(v_target) ->> 'recipe_id' is not null or
         (v_target.product_name, v_target.weight, v_target.calories, v_target.protein, v_target.fat, v_target.carbs, v_target.fiber,
          coalesce(v_target.base_unit, 'г'), coalesce(v_target.display_unit, 'г'), coalesce(v_target.display_amount, v_target.weight))
         is distinct from
         (v_source.product_name, v_source.weight, v_source.calories, v_source.protein, v_source.fat, v_source.carbs, v_source.fiber,
          coalesce(v_source.base_unit, 'г'), coalesce(v_source.display_unit, 'г'), v_amount) then
        raise exception 'mixed_copy_destination_conflict' using errcode = '23505';
      end if;
    end loop;
    if v_target_matches = 0 then
      insert into public.food_diary_entries (
        id, user_id, date, meal_type, canonical_food_id, product_name, idempotency_key,
        weight, calories, protein, fat, carbs, fiber, base_unit, display_unit, display_amount
      ) values (
        pg_catalog.gen_random_uuid(), v_user_id, p_target_day, p_target_meal_type,
        v_source.canonical_food_id, v_source.product_name, v_key,
        v_source.weight, v_source.calories, v_source.protein, v_source.fat, v_source.carbs, v_source.fiber,
        coalesce(v_source.base_unit, 'г'), coalesce(v_source.display_unit, 'г'), v_amount
      )
      on conflict (user_id, idempotency_key) where idempotency_key is not null do nothing
      returning id into v_id;
      if not found then
        -- A concurrent legacy request won the unique-key race. Roll back the
        -- entire attempted batch; the retry matches whichever snapshot won.
        raise exception 'mixed_copy_destination_retry' using errcode = '40001';
      end if;
      -- Protect FACT if schema defaults change in the future.
      if exists (
        select 1 from public.food_diary_entries e
        where e.id = v_id and (
          e.nutrition_event_id is not null or e.nutrition_component_id is not null or
          coalesce(pg_catalog.to_jsonb(e) ->> 'planned', 'false') <> 'false'
        )
      ) then
        raise exception 'mixed_copy_unsupported_destination' using errcode = 'PM002';
      end if;
    end if;
  end loop;

  -- The helper checks its own owner/source snapshot and uses the existing
  -- native receipt table. A failure propagates and rolls back any gram rows
  -- already inserted in this same RPC. The helper is inaccessible to users.
  if v_native_count > 0 then
    perform potok_native_manual_v1.copy_native_rows_internal_v1(
      p_source_day, p_source_meal_type, p_target_day, p_target_meal_type,
      p_native_source_ids, p_native_expected_amounts, p_time_zone, false
    );
  end if;
  return v_gram_count + v_native_count;
end;
$$;
revoke all on function potok_native_manual_v1.copy_mixed_entries_v1(date, text, date, text, uuid[], text[], uuid[], text[], text)
  from public, anon, authenticated, service_role;
grant execute on function potok_native_manual_v1.copy_mixed_entries_v1(date, text, date, text, uuid[], text[], uuid[], text[], text)
  to authenticated;

create function public.copy_mixed_food_diary_v1(
  p_source_day date, p_source_meal_type text, p_target_day date, p_target_meal_type text,
  p_gram_source_ids uuid[], p_gram_expected_amounts text[],
  p_native_source_ids uuid[], p_native_expected_amounts text[], p_time_zone text default 'UTC'
)
returns integer
language sql
security invoker
set search_path = ''
as $$
  select potok_native_manual_v1.copy_mixed_entries_v1(
    p_source_day, p_source_meal_type, p_target_day, p_target_meal_type,
    p_gram_source_ids, p_gram_expected_amounts, p_native_source_ids, p_native_expected_amounts, p_time_zone
  );
$$;
revoke all on function public.copy_mixed_food_diary_v1(date, text, date, text, uuid[], text[], uuid[], text[], text)
  from public, anon, authenticated, service_role;
grant execute on function public.copy_mixed_food_diary_v1(date, text, date, text, uuid[], text[], uuid[], text[], text)
  to authenticated;

grant execute on function potok_native_manual_v1.save_entry_v1(uuid,uuid,date,text,text,text,text,text,jsonb,text,text) to authenticated;
grant execute on function potok_native_manual_v1.mutate_entry_v1(date,uuid,text,text) to authenticated;
grant execute on function public.save_native_manual_food_diary_v1(uuid,uuid,date,text,text,text,text,text,jsonb,text,text) to authenticated;
grant execute on function public.mutate_native_manual_food_diary_v1(date,uuid,text,text) to authenticated;

commit;
