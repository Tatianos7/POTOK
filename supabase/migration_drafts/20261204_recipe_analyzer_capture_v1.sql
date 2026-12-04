-- Web candidate. Apply with graph_compat_v1 in one approved transaction; do not replay on the existing Staging preview.
begin;
set local lock_timeout = '4s';

create schema potok_recipe_capture_v1;
revoke all on schema potok_recipe_capture_v1 from public, anon, authenticated, service_role;
grant usage on schema potok_recipe_capture_v1 to authenticated;

create table potok_recipe_capture_v1.attempts (
  user_id uuid not null references auth.users(id) on delete cascade,
  attempt_id uuid not null,
  intent jsonb not null,
  result jsonb not null,
  primary key(user_id, attempt_id)
);
create table potok_recipe_capture_v1.diary_entries (
  entry_id uuid primary key references public.food_diary_entries(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  origin_entry_id uuid,
  snapshot jsonb not null
);
alter table potok_recipe_capture_v1.attempts enable row level security;
alter table potok_recipe_capture_v1.diary_entries enable row level security;
revoke all on all tables in schema potok_recipe_capture_v1 from public, anon, authenticated, service_role;

create function potok_recipe_capture_v1.diary_snapshot(p_row public.food_diary_entries)
returns jsonb language sql immutable set search_path = '' as $$
  select pg_catalog.jsonb_build_array(
    p_row.product_name,p_row.weight,p_row.calories,p_row.protein,p_row.fat,p_row.carbs,p_row.fiber,
    p_row.base_unit,p_row.display_unit,p_row.display_amount
  );
$$;
revoke all on function potok_recipe_capture_v1.diary_snapshot(public.food_diary_entries)
  from public, anon, authenticated, service_role;

-- Round once at the storage boundary via exact nonnegative numeric division.
create function potok_recipe_capture_v1.portion_hundredths(
  p_total numeric, p_weight numeric, p_recipe_weight numeric
) returns numeric language sql immutable strict set search_path = '' as $$
  select pg_catalog.div(200*p_total*p_weight+p_recipe_weight,2*p_recipe_weight)*0.01;
$$;
revoke all on function potok_recipe_capture_v1.portion_hundredths(numeric,numeric,numeric)
  from public, anon, authenticated, service_role;

create function potok_recipe_capture_v1.save_capture(
  p_attempt_id uuid, p_mode text, p_name text, p_ingredients jsonb,
  p_day date, p_meal_type text, p_weight_g numeric, p_time_zone text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_name text := pg_catalog.btrim(p_name);
  v_intent jsonb;
  v_previous potok_recipe_capture_v1.attempts%rowtype;
  v_item jsonb;
  v_food public.foods%rowtype;
  v_grams numeric;
  v_input numeric;
  v_nutrient text;
  v_quantity numeric;
  v_food_id uuid;
  v_payload jsonb := '[]'::jsonb;
  v_graph jsonb := '[]'::jsonb;
  v_sum_g numeric := 0;
  v_kcal numeric := 0;
  v_protein numeric := 0;
  v_fat numeric := 0;
  v_carbs numeric := 0;
  v_fiber numeric := 0;
  v_amounts jsonb;
  v_recipe_id uuid;
  v_diary public.food_diary_entries%rowtype;
  v_result jsonb;

begin
  if v_user is null then raise exception 'recipe_capture_auth_required' using errcode = '42501'; end if;
  if p_attempt_id is null or p_mode is null or p_mode not in ('recipe','diary','both') or
     v_name is null or pg_catalog.char_length(v_name) not between 1 and 200 or
     pg_catalog.jsonb_typeof(p_ingredients) is distinct from 'array' or
     pg_catalog.pg_column_size(p_ingredients) > 65536 then
    raise exception 'recipe_capture_invalid' using errcode = '22023';
  end if;
  if pg_catalog.jsonb_array_length(p_ingredients) not between 1 and 100 then
    raise exception 'recipe_capture_invalid' using errcode = '22023';
  end if;
  if p_mode = 'recipe' then
    if p_day is not null or p_meal_type is not null or p_weight_g is not null then
      raise exception 'recipe_capture_invalid' using errcode = '22023';
    end if;
  else
    if p_time_zone is null or (p_time_zone <> 'UTC' and
       (p_time_zone !~ '^[A-Za-z_]+(/[A-Za-z_+0-9-]+)+$' or not exists
        (select 1 from pg_catalog.pg_timezone_names z where z.name = p_time_zone))) then
      raise exception 'recipe_capture_invalid_timezone' using errcode = '22023';
    end if;
    if p_day is null or not pg_catalog.isfinite(p_day) or
       p_day not between date '0001-01-01' and (pg_catalog.now() at time zone p_time_zone)::date or
       p_meal_type is null or p_meal_type not in ('breakfast','lunch','dinner','snack') or
       p_weight_g is null or p_weight_g not between 0.01 and 999999.99 or p_weight_g <> pg_catalog.round(p_weight_g,2) then
      raise exception 'recipe_capture_invalid_diary_destination' using errcode = '22023';
    end if;
  end if;
  v_intent := pg_catalog.jsonb_build_array(p_mode,v_name,p_ingredients,p_day,p_meal_type,p_weight_g,p_time_zone);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('recipe-capture:' || v_user::text || ':' || p_attempt_id::text,0));
  select * into v_previous from potok_recipe_capture_v1.attempts
  where user_id = v_user and attempt_id = p_attempt_id;
  if found then
    if v_previous.intent is distinct from v_intent then
      raise exception 'recipe_capture_attempt_conflict' using errcode = '23505';
    end if;
    if (v_previous.result ->> 'recipe_id' is not null and not exists (
          select 1 from public.recipes where id=(v_previous.result ->> 'recipe_id')::uuid and user_id=v_user
        )) or (v_previous.result ->> 'entry_id' is not null and not exists (
          select 1 from public.food_diary_entries where id=(v_previous.result ->> 'entry_id')::uuid and user_id=v_user
        )) then
      raise exception 'recipe_capture_already_removed' using errcode = 'P0002';
    end if;
    return v_previous.result;
  end if;

  for v_item in select value from pg_catalog.jsonb_array_elements(p_ingredients) loop
    if pg_catalog.jsonb_typeof(v_item) is distinct from 'object' or
       pg_catalog.jsonb_typeof(v_item -> 'grams') is distinct from 'number' or
       pg_catalog.jsonb_typeof(v_item -> 'quantity') is distinct from 'number' or
       coalesce(v_item ->> 'canonical_food_id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or
       pg_catalog.char_length(pg_catalog.btrim(coalesce(v_item ->> 'name',''))) not between 1 and 200 or
       pg_catalog.char_length(coalesce(v_item ->> 'unit','')) not between 1 and 24 or
       pg_catalog.char_length(coalesce(v_item ->> 'display_amount','')) > 32 or
       pg_catalog.char_length(coalesce(v_item ->> 'display_unit','')) > 24 then
      raise exception 'recipe_capture_bad_ingredient' using errcode = '22023';
    end if;
    v_grams := (v_item ->> 'grams')::numeric;
    v_quantity := (v_item ->> 'quantity')::numeric;
    v_food_id := (v_item ->> 'canonical_food_id')::uuid;
    if v_grams not between 0.01 and 999999.99 or v_quantity <= 0 or
       (p_mode <> 'diary' and v_grams <> pg_catalog.round(v_grams,2)) then
      raise exception 'recipe_capture_bad_grams' using errcode = '22023';
    end if;
    select f.* into v_food from public.foods f
    where f.id = v_food_id and f.canonical_food_id = f.id and
      coalesce((pg_catalog.to_jsonb(f)->>'is_searchable')::boolean,true) and
      not coalesce((pg_catalog.to_jsonb(f)->>'needs_review')::boolean,false) and
      (f.source in ('core','brand') or (f.source = 'user' and f.created_by_user_id = v_user))
    for share;
    if not found or exists (select 1 from pg_catalog.unnest(array[v_food.calories,v_food.protein,v_food.fat,v_food.carbs]) n
                            where n is null or n < 0 or n::text in ('NaN','Infinity','-Infinity')) or
       (v_food.fiber is not null and (v_food.fiber < 0 or v_food.fiber::text in ('NaN','Infinity','-Infinity'))) then
      raise exception 'recipe_capture_unavailable_ingredient' using errcode = '22023';
    end if;
    v_amounts := pg_catalog.jsonb_build_object(
      'calories',v_food.calories*v_grams*0.01,'proteins',v_food.protein*v_grams*0.01,
      'fats',v_food.fat*v_grams*0.01,'carbs',v_food.carbs*v_grams*0.01);
    foreach v_nutrient in array array['calories','proteins','fats','carbs'] loop
      if pg_catalog.jsonb_typeof(v_item -> v_nutrient) is distinct from 'number' then
        raise exception 'recipe_capture_missing_analysis' using errcode = '22023';
      end if;
      v_input := (v_item ->> v_nutrient)::numeric;
      if v_input < 0 or pg_catalog.abs(v_input - (v_amounts ->> v_nutrient)::numeric) >
          greatest(1::numeric,pg_catalog.abs((v_amounts ->> v_nutrient)::numeric)) * 0.000000001 then
        raise exception 'recipe_capture_analysis_changed' using errcode = '40001';
      end if;
    end loop;
    v_payload := v_payload || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
      'name',pg_catalog.btrim(v_item ->> 'name'),'grams',v_grams,'canonical_food_id',v_food_id,'resolution_status','resolved',
      'quantity',v_quantity,'unit',v_item ->> 'unit','display_amount',v_item ->> 'display_amount',
      'display_unit',v_item ->> 'display_unit') || v_amounts);
    v_graph := v_graph || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('food_id',v_food_id,'amount_g',v_grams));
    v_sum_g := v_sum_g + v_grams;
    v_kcal := v_kcal + (v_amounts ->> 'calories')::numeric;
    v_protein := v_protein + (v_amounts ->> 'proteins')::numeric;
    v_fat := v_fat + (v_amounts ->> 'fats')::numeric;
    v_carbs := v_carbs + (v_amounts ->> 'carbs')::numeric;
    v_fiber := v_fiber + v_food.fiber*v_grams*0.01; -- unknown stays unknown
  end loop;

  if p_mode in ('recipe','both') then
    insert into public.recipes(user_id,name,ingredients,total_calories,protein,fat,carbs)
      values (v_user,v_name,v_payload,v_kcal,v_protein,v_fat,v_carbs)
      returning id into v_recipe_id;
    if public.replace_recipe_ingredients_atomic(v_recipe_id,v_user,v_graph) <> pg_catalog.jsonb_array_length(v_graph) then
      raise exception 'recipe_capture_graph_changed' using errcode = '22023';
    end if;
    -- The existing graph trigger may round internally before applying the
    -- storage scale. Replace with the already verified exact sum before commit.
    update public.recipes set total_calories=v_kcal,protein=v_protein,fat=v_fat,carbs=v_carbs
      where id=v_recipe_id and user_id=v_user;
  end if;
  if p_mode in ('diary','both') then
    insert into public.food_diary_entries(
      user_id,date,meal_type,canonical_food_id,product_name,idempotency_key,
      weight,calories,protein,fat,carbs,fiber,base_unit,display_unit,display_amount
    ) values (
      v_user,p_day,p_meal_type,null,v_name,
      -- Keep the established recipe-origin key family in the legacy diary
      -- ledger so valid recipe snapshots are included by Progress.
      pg_catalog.to_char(p_day,'YYYY-MM-DD') || ':' || p_meal_type || ':recipe_capture_' || p_attempt_id::text,
      p_weight_g,
      potok_recipe_capture_v1.portion_hundredths(v_kcal,p_weight_g,v_sum_g),
      potok_recipe_capture_v1.portion_hundredths(v_protein,p_weight_g,v_sum_g),
      potok_recipe_capture_v1.portion_hundredths(v_fat,p_weight_g,v_sum_g),
      potok_recipe_capture_v1.portion_hundredths(v_carbs,p_weight_g,v_sum_g),
      potok_recipe_capture_v1.portion_hundredths(v_fiber,p_weight_g,v_sum_g),'г','г',p_weight_g
    ) returning * into v_diary;
    if v_diary.nutrition_event_id is not null or v_diary.nutrition_component_id is not null or
      coalesce(pg_catalog.to_jsonb(v_diary) ->> 'planned','false') <> 'false' then
      raise exception 'recipe_capture_not_fact' using errcode = '22023';
    end if;
    insert into potok_recipe_capture_v1.diary_entries(entry_id,user_id,snapshot)
    values (v_diary.id,v_user,potok_recipe_capture_v1.diary_snapshot(v_diary));
  end if;
  v_result := pg_catalog.jsonb_build_object('recipe_id',v_recipe_id,'entry_id',v_diary.id);
  insert into potok_recipe_capture_v1.attempts(user_id,attempt_id,intent,result)
  values(v_user,p_attempt_id,v_intent,v_result);
  return v_result;
end;
$$;
revoke all on function potok_recipe_capture_v1.save_capture(uuid,text,text,jsonb,date,text,numeric,text)
  from public, anon, authenticated, service_role;
grant execute on function potok_recipe_capture_v1.save_capture(uuid,text,text,jsonb,date,text,numeric,text)
  to authenticated;

create function public.save_recipe_analyzer_capture_v1(
  p_attempt_id uuid, p_mode text, p_name text, p_ingredients jsonb,
  p_day date default null, p_meal_type text default null, p_weight_g numeric default null, p_time_zone text default 'UTC'
) returns jsonb language sql security invoker set search_path = '' as $$
  select potok_recipe_capture_v1.save_capture(p_attempt_id,p_mode,p_name,p_ingredients,p_day,p_meal_type,p_weight_g,p_time_zone)
$$;
revoke all on function public.save_recipe_analyzer_capture_v1(uuid,text,text,jsonb,date,text,numeric,text)
  from public, anon, authenticated, service_role;
grant execute on function public.save_recipe_analyzer_capture_v1(uuid,text,text,jsonb,date,text,numeric,text)
  to authenticated;

-- Only the existing same-transaction mixed-copy path calls this helper.
create function potok_recipe_capture_v1.copy_captured_recipe_entry(
  p_source public.food_diary_entries, p_target_day date, p_target_meal_type text
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_origin uuid;
  v_key text;
  v_receipt potok_recipe_capture_v1.diary_entries%rowtype;
  v_existing potok_recipe_capture_v1.diary_entries%rowtype;
  v_target public.food_diary_entries%rowtype;
  v_count int := 0;
begin
  if v_user is null or p_source.user_id is distinct from v_user or p_source.canonical_food_id is not null or
     p_source.nutrition_event_id is not null or p_source.nutrition_component_id is not null or
     coalesce(pg_catalog.to_jsonb(p_source)->>'planned','false') <> 'false' then return null; end if;
  select s.* into v_receipt from potok_recipe_capture_v1.diary_entries s
    where s.user_id=v_user and s.entry_id=p_source.id;
  if not found or v_receipt.snapshot is distinct from potok_recipe_capture_v1.diary_snapshot(p_source)
    then return null; end if;
  v_origin := coalesce(v_receipt.origin_entry_id,v_receipt.entry_id);
  v_key := pg_catalog.to_char(p_target_day,'YYYY-MM-DD') || ':' || p_target_meal_type || ':recipe_copy_' || v_origin::text;
  for v_target in
    select e.* from public.food_diary_entries e
    left join potok_recipe_capture_v1.diary_entries s on s.entry_id=e.id and s.user_id=e.user_id
    where e.user_id=v_user and (e.idempotency_key=v_key or
      (e.date=p_target_day and e.meal_type=p_target_meal_type and coalesce(s.origin_entry_id,s.entry_id)=v_origin))
    order by e.id for share of e
  loop
    v_count := v_count+1;
    select s.* into v_existing from potok_recipe_capture_v1.diary_entries s
    where s.user_id=v_user and s.entry_id=v_target.id;
    if not found or v_count>1 or v_target.date is distinct from p_target_day or
       v_target.meal_type is distinct from p_target_meal_type or
       v_target.canonical_food_id is not null or v_target.nutrition_event_id is not null or
       v_target.nutrition_component_id is not null or coalesce(pg_catalog.to_jsonb(v_target)->>'planned','false') <> 'false' or
       coalesce(v_existing.origin_entry_id,v_existing.entry_id) is distinct from v_origin or
       v_existing.snapshot is distinct from v_receipt.snapshot or
       v_existing.snapshot is distinct from potok_recipe_capture_v1.diary_snapshot(v_target) then
      raise exception 'mixed_copy_recipe_destination_conflict' using errcode='23505';
    end if;
  end loop;
  if v_count>0 then return v_origin; end if;
  insert into public.food_diary_entries(user_id,date,meal_type,canonical_food_id,product_name,idempotency_key,
    weight,calories,protein,fat,carbs,fiber,base_unit,display_unit,display_amount)
  values(v_user,p_target_day,p_target_meal_type,null,p_source.product_name,v_key,
    p_source.weight,p_source.calories,p_source.protein,p_source.fat,p_source.carbs,p_source.fiber,
    p_source.base_unit,p_source.display_unit,p_source.display_amount)
  on conflict(user_id,idempotency_key) where idempotency_key is not null do nothing returning * into v_target;
  if not found then raise exception 'mixed_copy_recipe_destination_retry' using errcode='40001'; end if;
  if potok_recipe_capture_v1.diary_snapshot(v_target) is distinct from v_receipt.snapshot or
     v_target.nutrition_event_id is not null or v_target.nutrition_component_id is not null or
     coalesce(pg_catalog.to_jsonb(v_target)->>'planned','false') <> 'false' then
    raise exception 'mixed_copy_recipe_destination_drift' using errcode='PM002';
  end if;
  insert into potok_recipe_capture_v1.diary_entries(user_id,entry_id,origin_entry_id,snapshot)
    values(v_user,v_target.id,v_origin,v_receipt.snapshot);
  return v_origin;
end;
$$;
revoke all on function potok_recipe_capture_v1.copy_captured_recipe_entry(public.food_diary_entries,date,text)
  from public,anon,authenticated,service_role;

-- Existing gram and native branch are unchanged; add only verified recipe snapshots.
create or replace function potok_native_manual_v1.copy_mixed_entries_v1(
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
  v_seen_recipe_origins uuid[] := array[]::uuid[];
  v_recipe_origin uuid;
  v_expected_amount numeric;
  v_amount numeric;
  v_key text;
  v_id uuid;
  v_has_native_source boolean;
  v_has_captured_source boolean;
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

  select exists (
    select 1 from potok_native_manual_v1.entries e
    where e.user_id = v_user_id and e.day = p_source_day and e.meal_type = p_source_meal_type
      and e.deleted_at is null
  ) into v_has_native_source;
  select exists (
    select 1 from public.food_diary_entries e
    join potok_recipe_capture_v1.diary_entries c on c.entry_id=e.id and c.user_id=e.user_id
    where e.user_id=v_user_id and e.date=p_source_day and e.meal_type=p_source_meal_type
      and e.id=any(p_gram_source_ids)
  ) into v_has_captured_source;

  -- Production pilot is unchanged for any meal involving native units.
  -- Ordinary accounts only gain the zero-native, receipted recipe route.
  if pg_catalog.to_regprocedure('potok_native_manual_v1.web_pilot_access_v1()') is not null then
    if not potok_native_manual_v1.web_pilot_access_v1() and
       (v_native_count > 0 or v_has_native_source or not v_has_captured_source) then
      raise exception 'native_diary_pilot_unavailable' using errcode = '42501';
    end if;
  end if;
  if not exists (
    select 1 from public.food_diary_entries e
    where e.user_id = v_user_id and e.date = p_source_day and e.meal_type = p_source_meal_type
  ) or (not v_has_native_source and (v_native_count > 0 or not v_has_captured_source)) then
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
    if v_source.canonical_food_id is null then
      v_recipe_origin := potok_recipe_capture_v1.copy_captured_recipe_entry(v_source,p_target_day,p_target_meal_type);
      if v_recipe_origin is null or v_recipe_origin = any(v_seen_recipe_origins) then
        raise exception 'mixed_copy_unsupported_recipe_snapshot' using errcode='PM002';
      end if;
      v_seen_recipe_origins := pg_catalog.array_append(v_seen_recipe_origins,v_recipe_origin);
      continue;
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
commit;
