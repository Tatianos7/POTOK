-- Additive personal snapshot only. Do not mix weightless ingredients into Graph v1.
begin;
set local lock_timeout = '4s';

create function potok_recipe_capture_v1.save_mixed_meal_recipe_v1(
  p_attempt_id uuid, p_name text, p_day date, p_meal_type text,
  p_gram_ids uuid[], p_gram_amounts numeric[], p_native_ids uuid[], p_native_amounts numeric[]
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  clean_name text := pg_catalog.btrim(p_name);
  intent jsonb;
  receipt potok_recipe_capture_v1.attempts%rowtype;
  saved public.recipes%rowtype;
  ingredients jsonb;
  gram_count bigint;
  native_count bigint;
  matches boolean;
  kcal numeric;
  protein_total numeric;
  fat_total numeric;
  carbs_total numeric;
  fiber_total numeric;
  allowed boolean;
begin
  if owner_id is null then raise exception 'recipe_auth_required' using errcode='42501'; end if;
  if pg_catalog.to_regprocedure('potok_native_manual_v1.web_pilot_access_v1()') is not null then
    execute 'select potok_native_manual_v1.web_pilot_access_v1()' into allowed;
    if allowed is distinct from true then
      raise exception 'native_diary_pilot_unavailable' using errcode='42501';
    end if;
  end if;
  if p_attempt_id is null or clean_name is null or pg_catalog.char_length(clean_name) not between 1 and 200
     or p_day is null or not pg_catalog.isfinite(p_day) or p_meal_type is null
     or p_meal_type not in ('breakfast','lunch','dinner','snack')
     or p_gram_ids is null or p_gram_amounts is null or p_native_ids is null or p_native_amounts is null
     or pg_catalog.cardinality(p_native_ids) < 1
     or pg_catalog.cardinality(p_gram_ids) + pg_catalog.cardinality(p_native_ids) > 150
     or pg_catalog.cardinality(p_gram_ids) <> pg_catalog.cardinality(p_gram_amounts)
     or pg_catalog.cardinality(p_native_ids) <> pg_catalog.cardinality(p_native_amounts)
     or exists (select 1 from pg_catalog.unnest(p_gram_amounts || p_native_amounts) a
                where a is null or a not between 0.001 and 99999999.999) then
    raise exception 'recipe_invalid_content' using errcode='22023';
  end if;
  intent := pg_catalog.jsonb_build_array('mixed_meal_snapshot_v1',clean_name,p_day,p_meal_type,
    p_gram_ids,p_gram_amounts,p_native_ids,p_native_amounts);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner_id::text || ':' || p_attempt_id::text,0));
  select * into receipt from potok_recipe_capture_v1.attempts where user_id=owner_id and attempt_id=p_attempt_id;
  if found then
    if receipt.intent is distinct from intent then raise exception 'recipe_attempt_conflict' using errcode='23505'; end if;
    select r.* into saved from public.recipes r where r.user_id=owner_id and r.id=(receipt.result->>'recipe_id')::uuid;
    if not found then raise exception 'recipe_already_removed' using errcode='22023'; end if;
    return pg_catalog.to_jsonb(saved);
  end if;

  -- Both ledgers read in one statement. An omitted, moved, changed or foreign
  -- row rejects the entire capture. The plan ledger is intentionally not read.
  with entries as (
    select 0 as kind, d.id, pg_catalog.array_position(p_gram_ids,d.id) as pos, d.weight as amount,
      d.calories as k, d.protein as b, d.fat as f, d.carbs as u, d.fiber as fi,
      pg_catalog.jsonb_build_object('name', d.product_name, 'canonical_food_id', d.canonical_food_id,
        'quantity', coalesce(d.display_amount, d.weight),
        'unit', case when d.display_amount is not null then coalesce(nullif(d.display_unit,''),'г') else 'г' end,
        'grams',d.weight,'calories',d.calories,'proteins',d.protein,'fats',d.fat,'carbs',d.carbs,'fiber',d.fiber) as item
    from public.food_diary_entries d
    where d.user_id=owner_id and d.date=p_day and d.meal_type=p_meal_type
      and coalesce(pg_catalog.to_jsonb(d)->>'planned','false')='false'
    union all
    select 1,n.id,pg_catalog.array_position(p_native_ids,n.id),n.amount,
      (n.totals->>'calories')::numeric,(n.totals->>'protein')::numeric,
      (n.totals->>'fat')::numeric,(n.totals->>'carbs')::numeric,(n.totals->>'fiber')::numeric,
      pg_catalog.jsonb_build_object('name',n.name,'brand',n.brand,'quantity',n.amount,
        'unit',case n.unit when 'ml' then 'мл' else 'порц.' end,'grams',null,
        'source_unit',n.unit,'calories',(n.totals->>'calories')::numeric,'proteins',(n.totals->>'protein')::numeric,
        'fats',(n.totals->>'fat')::numeric,'carbs',(n.totals->>'carbs')::numeric,'fiber',(n.totals->>'fiber')::numeric)
    from potok_native_manual_v1.entries n
    where n.user_id=owner_id and n.day=p_day and n.meal_type=p_meal_type and n.deleted_at is null
  )
  select count(*) filter (where kind=0),count(*) filter (where kind=1),
    pg_catalog.bool_and(coalesce(pos is not null and k>=0 and b>=0 and f>=0 and u>=0 and
      amount=case kind when 0 then p_gram_amounts[pos] else p_native_amounts[pos] end,false)),
    pg_catalog.jsonb_agg(item order by kind,pos),sum(k),sum(b),sum(f),sum(u),coalesce(sum(fi),0)
  into gram_count,native_count,matches,ingredients,kcal,protein_total,fat_total,carbs_total,fiber_total
  from entries;
  if gram_count <> pg_catalog.cardinality(p_gram_ids) or native_count <> pg_catalog.cardinality(p_native_ids)
     or matches is distinct from true then
    raise exception 'recipe_meal_changed' using errcode='40001';
  end if;

  -- Keep the exact original per-item precision in the snapshot; recipes totals
  -- have the existing two-decimal storage precision. Weight stays unknown until measured.
  insert into public.recipes(user_id,name,ingredients,total_calories,protein,fat,carbs,fiber,yield_g)
    values(owner_id,clean_name,ingredients,kcal,protein_total,fat_total,carbs_total,fiber_total,null) returning * into saved;
  insert into potok_recipe_capture_v1.attempts(user_id,attempt_id,intent,result)
    values(owner_id,p_attempt_id,intent,pg_catalog.jsonb_build_object('recipe_id',saved.id));
  return pg_catalog.to_jsonb(saved);
end;
$$;

create function public.save_mixed_meal_recipe_v1(
  p_attempt_id uuid, p_name text, p_day date, p_meal_type text,
  p_gram_ids uuid[], p_gram_amounts numeric[], p_native_ids uuid[], p_native_amounts numeric[]
) returns jsonb language sql security invoker set search_path = '' as $$
  select potok_recipe_capture_v1.save_mixed_meal_recipe_v1(
    p_attempt_id,p_name,p_day,p_meal_type,p_gram_ids,p_gram_amounts,p_native_ids,p_native_amounts);
$$;

revoke all on function potok_recipe_capture_v1.save_mixed_meal_recipe_v1(uuid,text,date,text,uuid[],numeric[],uuid[],numeric[]),
  public.save_mixed_meal_recipe_v1(uuid,text,date,text,uuid[],numeric[],uuid[],numeric[])
  from public, anon, authenticated, service_role;
grant execute on function potok_recipe_capture_v1.save_mixed_meal_recipe_v1(uuid,text,date,text,uuid[],numeric[],uuid[],numeric[]),
  public.save_mixed_meal_recipe_v1(uuid,text,date,text,uuid[],numeric[],uuid[],numeric[]) to authenticated;
commit;
