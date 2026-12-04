-- Separate draft: explicit approval is required before any hosted application.
-- Both ledgers are written through the same PostgreSQL transaction. The old
-- native-only endpoint retains its mixed-source guard and receipt semantics.
begin;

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

commit;
