-- Additive, after recipe analyzer capture v1 and its graph compatibility change.
begin;
set local lock_timeout = '4s';

create function public.save_personal_recipe_v1(p_attempt_id uuid, p_name text, p_ingredients jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  clean_name text := pg_catalog.btrim(p_name);
  intent jsonb;
  receipt potok_recipe_capture_v1.attempts%rowtype;
  saved public.recipes%rowtype;
  item jsonb;
  ingredient_id uuid;
  grams numeric;
  k numeric := 0;
  b numeric := 0;
  f numeric := 0;
  u numeric := 0;
begin
  if owner_id is null then raise exception 'recipe_auth_required' using errcode = '42501'; end if;
  if p_attempt_id is null or clean_name is null or pg_catalog.char_length(clean_name) not between 1 and 200
     or pg_catalog.jsonb_typeof(p_ingredients) is distinct from 'array' then
    raise exception 'recipe_invalid_content' using errcode = '22023';
  end if;
  if pg_catalog.jsonb_array_length(p_ingredients) not between 1 and 150
     or pg_catalog.octet_length(p_ingredients::text) > 160000 then
    raise exception 'recipe_invalid_content' using errcode = '22023';
  end if;
  intent := pg_catalog.jsonb_build_array('personal_graph_v1', clean_name, p_ingredients);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner_id::text || ':' || p_attempt_id::text,0));
  select * into receipt from potok_recipe_capture_v1.attempts where user_id=owner_id and attempt_id=p_attempt_id;
  if found then
    if receipt.intent is distinct from intent then raise exception 'recipe_attempt_conflict' using errcode='23505'; end if;
    select r.* into saved from public.recipes r where r.user_id=owner_id and r.id=(receipt.result->>'recipe_id')::uuid;
    if not found then raise exception 'recipe_already_removed' using errcode='22023'; end if;
    return pg_catalog.to_jsonb(saved);
  end if;

  for item in select value from pg_catalog.jsonb_array_elements(p_ingredients) loop
    if pg_catalog.jsonb_typeof(item) is distinct from 'object' or
       pg_catalog.char_length(pg_catalog.btrim(item->>'name')) not between 1 and 200 or
       nullif(pg_catalog.btrim(item->>'name'),'') is null or
       pg_catalog.jsonb_typeof(item->'grams') is distinct from 'number' or
       pg_catalog.jsonb_typeof(item->'calories') is distinct from 'number' or
       pg_catalog.jsonb_typeof(item->'proteins') is distinct from 'number' or
       pg_catalog.jsonb_typeof(item->'fats') is distinct from 'number' or
       pg_catalog.jsonb_typeof(item->'carbs') is distinct from 'number' then
      raise exception 'recipe_invalid_ingredient' using errcode='22023';
    end if;
    grams := (item->>'grams')::numeric;
    ingredient_id := (item->>'canonical_food_id')::uuid;
    if grams <= 0 or grams > 999999.99 or pg_catalog.round(grams,2) <> grams or
       exists(select 1 from pg_catalog.unnest(array[(item->>'calories')::numeric,(item->>'proteins')::numeric,
         (item->>'fats')::numeric,(item->>'carbs')::numeric]) as n(value) where n.value not between 0 and 999999.99)
       or not exists(select 1 from public.foods as food
         where food.id=ingredient_id and food.canonical_food_id=food.id
           and (food.source in ('core','brand') or (food.source='user' and food.created_by_user_id=owner_id))) then
      raise exception 'recipe_invalid_ingredient' using errcode='22023';
    end if;
    k := k + (item->>'calories')::numeric;
    b := b + (item->>'proteins')::numeric;
    f := f + (item->>'fats')::numeric;
    u := u + (item->>'carbs')::numeric;
  end loop;
  insert into public.recipes(user_id,name,ingredients,total_calories,protein,fat,carbs)
    values(owner_id,clean_name,p_ingredients,k,b,f,u) returning * into saved;
  insert into public.recipe_ingredients(recipe_id,food_id,amount_g)
    select saved.id, (value->>'canonical_food_id')::uuid, (value->>'grams')::numeric
    from pg_catalog.jsonb_array_elements(p_ingredients);
  -- The graph triggers also update totals; retain the exact enrolled ingredient snapshots.
  update public.recipes as r set total_calories=k,protein=b,fat=f,carbs=u
    where r.id=saved.id and r.user_id=owner_id returning r.* into saved;
  insert into potok_recipe_capture_v1.attempts(user_id,attempt_id,intent,result)
    values(owner_id,p_attempt_id,intent,pg_catalog.jsonb_build_object('recipe_id',saved.id));
  return pg_catalog.to_jsonb(saved);
end;
$$;

create function public.set_personal_recipe_yield_v1(p_recipe_id uuid, p_expected_updated_at timestamptz, p_yield_g numeric)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  saved public.recipes%rowtype;
begin
  if owner_id is null then raise exception 'recipe_auth_required' using errcode='42501'; end if;
  if p_expected_updated_at is null or (p_yield_g is not null and
     (p_yield_g not between 0.01 and 999999.99 or pg_catalog.round(p_yield_g,2) <> p_yield_g)) then
    raise exception 'recipe_invalid_weight' using errcode='22023';
  end if;
  select r.* into saved from public.recipes r where r.id=p_recipe_id and r.user_id=owner_id for update;
  if not found then raise exception 'recipe_not_found' using errcode='P0002'; end if;
  if saved.yield_g is not distinct from p_yield_g then return pg_catalog.to_jsonb(saved); end if;
  if saved.updated_at is distinct from p_expected_updated_at then
    raise exception 'recipe_stale' using errcode='40001';
  end if;
  update public.recipes r set yield_g=p_yield_g, updated_at=pg_catalog.clock_timestamp()
    where r.id=p_recipe_id and r.user_id=owner_id returning r.* into saved;
  return pg_catalog.to_jsonb(saved);
end;
$$;

create function public.add_saved_recipe_portion_v1(
  p_attempt_id uuid, p_recipe_id uuid, p_expected_updated_at timestamptz,
  p_day date, p_meal_type text, p_weight_g numeric, p_time_zone text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  intent jsonb;
  receipt potok_recipe_capture_v1.attempts%rowtype;
  saved public.recipes%rowtype;
  diary public.food_diary_entries%rowtype;
  recipe_weight numeric;
begin
  if owner_id is null then raise exception 'recipe_auth_required' using errcode='42501'; end if;
  if p_attempt_id is null or p_recipe_id is null or p_expected_updated_at is null or p_day is null
     or not pg_catalog.isfinite(p_day) or p_meal_type is null or p_meal_type not in ('breakfast','lunch','dinner','snack')
     or p_weight_g is null or p_weight_g not between 0.01 and 999999.99
     or pg_catalog.round(p_weight_g,2) <> p_weight_g or p_time_zone is null
     or not exists(select 1 from pg_catalog.pg_timezone_names z where z.name=p_time_zone) then
    raise exception 'recipe_invalid_portion' using errcode='22023';
  end if;
  if p_day > (pg_catalog.now() at time zone p_time_zone)::date then
    raise exception 'recipe_future_day' using errcode='22023';
  end if;
  intent := pg_catalog.jsonb_build_array('saved_portion_v1',p_recipe_id,p_expected_updated_at,p_day,p_meal_type,p_weight_g,p_time_zone);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner_id::text || ':' || p_attempt_id::text,0));
  select * into receipt from potok_recipe_capture_v1.attempts where user_id=owner_id and attempt_id=p_attempt_id;
  if found then
    if receipt.intent is distinct from intent then raise exception 'recipe_attempt_conflict' using errcode='23505'; end if;
    select d.* into diary from public.food_diary_entries d
      where d.user_id=owner_id and d.id=(receipt.result->>'entry_id')::uuid;
    if not found then raise exception 'recipe_already_removed' using errcode='22023'; end if;
    return pg_catalog.to_jsonb(diary);
  end if;
  select r.* into saved from public.recipes r where r.id=p_recipe_id and r.user_id=owner_id for share;
  if not found then raise exception 'recipe_not_found' using errcode='P0002'; end if;
  if saved.updated_at is distinct from p_expected_updated_at then raise exception 'recipe_stale' using errcode='40001'; end if;
  recipe_weight := saved.yield_g;
  if recipe_weight is null then
    select sum(g.amount_g) into recipe_weight from public.recipe_ingredients g where g.recipe_id=saved.id;
    if recipe_weight is null and pg_catalog.jsonb_typeof(saved.ingredients)='array' and pg_catalog.jsonb_array_length(saved.ingredients)>0
       and not exists(select 1 from pg_catalog.jsonb_array_elements(saved.ingredients) as element
         where pg_catalog.jsonb_typeof(element->'grams') is distinct from 'number') then
      select case when min((element->>'grams')::numeric)>0 then sum((element->>'grams')::numeric) end
        into recipe_weight from pg_catalog.jsonb_array_elements(saved.ingredients) as element;
    end if;
  end if;
  if recipe_weight is null or recipe_weight <= 0 or recipe_weight::text in ('NaN','Infinity','-Infinity')
     or saved.total_calories is null or saved.protein is null or saved.fat is null or saved.carbs is null
     or exists(select 1 from pg_catalog.unnest(array[saved.total_calories,saved.protein,saved.fat,saved.carbs,coalesce(saved.fiber,0)])
           as n(value) where n.value < 0 or n.value::text in ('NaN','Infinity','-Infinity'))
     or greatest(saved.total_calories,saved.protein,saved.fat,saved.carbs,coalesce(saved.fiber,0)) = 0 then
    raise exception 'recipe_nutrition_unavailable' using errcode='22023';
  end if;
  insert into public.food_diary_entries(user_id,date,meal_type,canonical_food_id,product_name,idempotency_key,
    weight,calories,protein,fat,carbs,fiber,base_unit,display_unit,display_amount)
  values(owner_id,p_day,p_meal_type,null,saved.name,
    pg_catalog.to_char(p_day,'YYYY-MM-DD') || ':' || p_meal_type || ':recipe_saved_' || p_attempt_id::text,
    p_weight_g,potok_recipe_capture_v1.portion_hundredths(saved.total_calories,p_weight_g,recipe_weight),
    potok_recipe_capture_v1.portion_hundredths(saved.protein,p_weight_g,recipe_weight),
    potok_recipe_capture_v1.portion_hundredths(saved.fat,p_weight_g,recipe_weight),
    potok_recipe_capture_v1.portion_hundredths(saved.carbs,p_weight_g,recipe_weight),
    potok_recipe_capture_v1.portion_hundredths(saved.fiber,p_weight_g,recipe_weight),'г','г',p_weight_g)
  returning * into diary;
  if diary.nutrition_event_id is not null or diary.nutrition_component_id is not null or
     coalesce(pg_catalog.to_jsonb(diary)->>'planned','false') <> 'false' then
    raise exception 'recipe_entry_not_fact' using errcode='22023';
  end if;
  insert into potok_recipe_capture_v1.diary_entries(entry_id,user_id,snapshot)
    values(diary.id,owner_id,potok_recipe_capture_v1.diary_snapshot(diary));
  insert into potok_recipe_capture_v1.attempts(user_id,attempt_id,intent,result)
    values(owner_id,p_attempt_id,intent,pg_catalog.jsonb_build_object('entry_id',diary.id));
  return pg_catalog.to_jsonb(diary);
end;
$$;

revoke all on function public.save_personal_recipe_v1(uuid,text,jsonb),
  public.set_personal_recipe_yield_v1(uuid,timestamptz,numeric),
  public.add_saved_recipe_portion_v1(uuid,uuid,timestamptz,date,text,numeric,text)
  from public, anon, authenticated, service_role;
grant execute on function public.save_personal_recipe_v1(uuid,text,jsonb),
  public.set_personal_recipe_yield_v1(uuid,timestamptz,numeric),
  public.add_saved_recipe_portion_v1(uuid,uuid,timestamptz,date,text,numeric,text) to authenticated;
commit;
