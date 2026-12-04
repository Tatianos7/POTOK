-- Candidate for separately approved first-phase migration. No hosted apply has been performed.
-- Source: exact tested PR #385 drafts at c5fb23cb5bf1a16eeda5a63714e5318de546ad32.
-- Install only schema + owner-scoped day/progress reads; no write EXECUTE grants, no copy RPCs.
begin;
set local lock_timeout = '4s';
-- Draft for disposable PostgreSQL first. Not an automatically applied migration.
-- This schema MUST stay out of PostgREST exposed schemas. Older clients and
-- Premium continue using the established gram ledger; do not activate native
-- writing until version-aware readers have been checked.

create schema potok_native_manual_v1;
revoke all on schema potok_native_manual_v1 from public, anon, authenticated, service_role;
grant usage on schema potok_native_manual_v1 to authenticated;

create table potok_native_manual_v1.labels (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  name text not null check (char_length(name) between 1 and 200),
  brand text check (char_length(brand) between 1 and 120),
  basis text not null check (basis in ('PER_100_ML', 'PER_PORTION')),
  per_basis jsonb not null,
  primary key (user_id, id)
);

create table potok_native_manual_v1.entries (
  user_id uuid not null,
  id uuid not null,
  food_id uuid not null,
  day date not null,
  meal_type text not null check (meal_type in ('breakfast', 'lunch', 'dinner', 'snack')),
  name text not null,
  brand text,
  basis text not null,
  unit text not null,
  amount numeric(12,3) not null check (amount > 0),
  per_basis jsonb not null,
  totals jsonb not null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (user_id, id),
  foreign key (user_id, food_id) references potok_native_manual_v1.labels(user_id, id) on delete cascade,
  check ((basis = 'PER_100_ML' and unit = 'ml') or (basis = 'PER_PORTION' and unit = 'portion'))
);
create index entries_owner_day_idx on potok_native_manual_v1.entries (user_id, day, created_at, id);
create index entries_owner_label_idx on potok_native_manual_v1.entries (user_id, food_id);

alter table potok_native_manual_v1.labels enable row level security;
alter table potok_native_manual_v1.entries enable row level security;
revoke all on all tables in schema potok_native_manual_v1 from public, anon, authenticated, service_role;
-- Clients have no direct table grants or policies. Private helpers below
-- deliberately cross that boundary after authenticating the owner.

create function potok_native_manual_v1.decimal_v1(p_value text)
returns numeric
language plpgsql
immutable strict
set search_path = ''
as $$
begin
  if p_value !~ '^(0|[1-9][0-9]{0,8})(\.[0-9]{1,3})?$' then
    raise exception 'native_manual_invalid_decimal' using errcode = '22023';
  end if;
  return p_value::numeric(12,3);
end;
$$;

create function potok_native_manual_v1.entry_json_v1(p_row potok_native_manual_v1.entries)
returns jsonb
language sql
stable strict
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'id', p_row.id, 'food_id', p_row.food_id, 'day', p_row.day,
    'meal_type', p_row.meal_type, 'name', p_row.name, 'brand', p_row.brand,
    'basis', p_row.basis, 'unit', p_row.unit, 'amount', p_row.amount::text,
    'per_basis', p_row.per_basis, 'totals', p_row.totals,
    'normalized_grams', null, 'status', 'ESTIMATE', 'version', 1,
    'created_at', p_row.created_at
  );
$$;

create function potok_native_manual_v1.scaled_totals_v1(p_basis text, p_amount numeric, p_label jsonb)
returns jsonb language plpgsql immutable strict set search_path = '' as $$
declare
  v_key text;
  v_total numeric;
  v_totals jsonb := '{}'::jsonb;
begin
  foreach v_key in array array['calories', 'protein', 'fat', 'carbs', 'fiber'] loop
    v_total := pg_catalog.round((p_label ->> v_key)::numeric * p_amount *
      (case when p_basis = 'PER_100_ML' then 0.01 else 1 end), 3);
    if v_total > 999999.990 then
      raise exception 'native_manual_total_out_of_range' using errcode = '22023';
    end if;
    v_totals := v_totals || pg_catalog.jsonb_build_object(v_key, v_total::text);
  end loop;
  return v_totals;
end;
$$;

create function potok_native_manual_v1.save_entry_v1(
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

create function potok_native_manual_v1.read_day_v1(p_day date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'native_manual_auth_required' using errcode = '42501';
  end if;
  if p_day is null or not pg_catalog.isfinite(p_day) then
    raise exception 'native_manual_invalid_day' using errcode = '22023';
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(potok_native_manual_v1.entry_json_v1(e) order by e.created_at, e.id)
    from potok_native_manual_v1.entries as e
    where e.user_id = v_user_id and e.day = p_day and e.deleted_at is null
  ), '[]'::jsonb);
end;
$$;

create function potok_native_manual_v1.mutate_entry_v1(
  p_day date, p_entry_id uuid, p_expected_amount text, p_amount text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_expected numeric := potok_native_manual_v1.decimal_v1(p_expected_amount);
  v_amount numeric := potok_native_manual_v1.decimal_v1(p_amount);
  v_row potok_native_manual_v1.entries%rowtype;
begin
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

revoke all on all functions in schema potok_native_manual_v1 from public, anon, authenticated, service_role;
grant execute on function potok_native_manual_v1.read_day_v1(date) to authenticated;

-- Public functions are INVOKER wrappers only. Helpers in the unexposed
-- schema check auth.uid themselves and explicitly scope every SQL operation.
create function public.save_native_manual_food_diary_v1(
  p_food_id uuid, p_entry_id uuid, p_day date, p_meal_type text, p_name text,
  p_basis text, p_unit text, p_amount text, p_per_basis jsonb, p_brand text default null, p_time_zone text default 'UTC'
)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select potok_native_manual_v1.save_entry_v1(
    p_food_id, p_entry_id, p_day, p_meal_type, p_name, p_basis, p_unit, p_amount, p_per_basis, p_brand, p_time_zone
  );
$$;
create function public.read_native_manual_food_diary_day_v1(p_day date)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select potok_native_manual_v1.read_day_v1(p_day);
$$;
revoke all on function public.save_native_manual_food_diary_v1(uuid, uuid, date, text, text, text, text, text, jsonb, text, text) from public, anon, authenticated, service_role;
revoke all on function public.read_native_manual_food_diary_day_v1(date) from public, anon, authenticated, service_role;
grant execute on function public.read_native_manual_food_diary_day_v1(date) to authenticated;

create function public.mutate_native_manual_food_diary_v1(p_day date, p_entry_id uuid, p_expected_amount text, p_amount text)
returns jsonb language sql security invoker set search_path = '' as $$
  select potok_native_manual_v1.mutate_entry_v1(p_day, p_entry_id, p_expected_amount, p_amount);
$$;
revoke all on function public.mutate_native_manual_food_diary_v1(date, uuid, text, text) from public, anon, authenticated, service_role;

-- Additive draft: requires Staging authorization, never applies automatically.

create function potok_native_manual_v1.progress_days_v1(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception 'native_manual_auth_required' using errcode = '42501'; end if;
  if p_from is null or p_to is null or not pg_catalog.isfinite(p_from) or not pg_catalog.isfinite(p_to)
     or p_to < p_from or p_to - p_from > 365 then
    raise exception 'native_manual_invalid_progress_range' using errcode = '22023';
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'date', d.day, 'entry_count', d.entries, 'calories', d.calories::text,
      'protein', d.protein::text, 'fat', d.fat::text, 'carbs', d.carbs::text
    ) order by d.day)
    from (
      select e.day, count(*) as entries,
        sum((e.totals->>'calories')::numeric) as calories,
        sum((e.totals->>'protein')::numeric) as protein,
        sum((e.totals->>'fat')::numeric) as fat,
        sum((e.totals->>'carbs')::numeric) as carbs
      from potok_native_manual_v1.entries e
      where e.user_id = v_owner and e.day between p_from and p_to and e.deleted_at is null
      group by e.day
    ) d
  ), '[]'::jsonb);
end;
$$;
revoke all on function potok_native_manual_v1.progress_days_v1(date,date) from public, anon, authenticated, service_role;
grant execute on function potok_native_manual_v1.progress_days_v1(date,date) to authenticated;

create function public.read_native_manual_diary_progress_v1(p_from date, p_to date)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select potok_native_manual_v1.progress_days_v1(p_from,p_to);
$$;
revoke all on function public.read_native_manual_diary_progress_v1(date,date) from public, anon, authenticated, service_role;
grant execute on function public.read_native_manual_diary_progress_v1(date,date) to authenticated;

do $reader_gate$
begin
  if not pg_catalog.has_function_privilege('authenticated','public.read_native_manual_food_diary_day_v1(date)','execute') or
     not pg_catalog.has_function_privilege('authenticated','public.read_native_manual_diary_progress_v1(date,date)','execute') or
     pg_catalog.has_function_privilege('anon','public.read_native_manual_food_diary_day_v1(date)','execute') or
     pg_catalog.has_function_privilege('anon','public.read_native_manual_diary_progress_v1(date,date)','execute') or
     pg_catalog.has_function_privilege('authenticated','public.save_native_manual_food_diary_v1(uuid,uuid,date,text,text,text,text,text,jsonb,text,text)','execute') or
     pg_catalog.has_function_privilege('authenticated','public.mutate_native_manual_food_diary_v1(date,uuid,text,text)','execute') or
     pg_catalog.has_function_privilege('authenticated','potok_native_manual_v1.save_entry_v1(uuid,uuid,date,text,text,text,text,text,jsonb,text,text)','execute') or
     pg_catalog.has_function_privilege('authenticated','potok_native_manual_v1.mutate_entry_v1(date,uuid,text,text)','execute') then
    raise exception 'native diary reader-only grant gate failed';
  end if;
end
$reader_gate$;
commit;
