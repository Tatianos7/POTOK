begin;

create or replace function potok_recipe_capture_v1.save_capture(
  p_attempt_id uuid, p_mode text, p_name text, p_ingredients jsonb,
  p_day date, p_meal_type text, p_weight_g numeric, p_time_zone text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_inserted_ingredients integer;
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
    -- The recipe was created in this transaction; append its validated ingredients
    -- to this new recipe only. Triggers preserve the existing graph lifecycle.
    insert into public.recipe_ingredients(recipe_id,food_id,amount_g)
    select v_recipe_id, g.food_id, g.amount_g
    from pg_catalog.jsonb_to_recordset(v_graph) as g(food_id uuid,amount_g numeric);
    get diagnostics v_inserted_ingredients = row_count;
    if v_inserted_ingredients <> pg_catalog.jsonb_array_length(v_graph) then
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

commit;
