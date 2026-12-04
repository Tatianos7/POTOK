-- Owner-scoped manual future diary; never writes FACT or generation tables.
begin;
set local lock_timeout='4s';
create schema potok_free_diary_v1;
revoke all on schema potok_free_diary_v1 from public,anon,authenticated,service_role;
grant usage on schema potok_free_diary_v1 to authenticated;
create table potok_free_diary_v1.forward_entries(
 id uuid primary key default pg_catalog.gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 source_key text not null, day date not null, meal text not null check(meal in ('breakfast','lunch','dinner','snack')),
 snapshot jsonb not null, removed boolean not null default false,
 unique(owner_id,day,meal,source_key)
);
alter table potok_free_diary_v1.forward_entries enable row level security;
revoke all on potok_free_diary_v1.forward_entries from public,anon,authenticated,service_role;

create function potok_free_diary_v1.read_day(p_day date) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(snapshot||jsonb_build_object('id',id,'day',day,'meal',meal) order by source_key),'[]'::jsonb)
 from potok_free_diary_v1.forward_entries
 where owner_id=auth.uid() and day=p_day and not removed
$$;
create function potok_free_diary_v1.remove_entry(p_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 update potok_free_diary_v1.forward_entries set removed=true where owner_id=auth.uid() and id=p_id;
 return found;
end $$;
create function potok_free_diary_v1.copy_meal(p_day date,p_meal text,p_days date[],p_target text,p_keys text[],p_zone text)
returns integer language plpgsql security definer set search_path='' as $$
declare
 v_owner uuid:=auth.uid(); v_today date; v_rows jsonb; v_native boolean:=true; v_day date; v_row jsonb; v_count integer:=0;
begin
 if v_owner is null then raise exception 'authentication required' using errcode='42501'; end if;
 if not exists(select 1 from pg_catalog.pg_timezone_names where name=p_zone) then
   raise exception 'invalid timezone' using errcode='22023'; end if;
 v_today:=(now() at time zone p_zone)::date;
 if p_day is null or p_day not between date '0001-01-01' and date '9999-12-31'
  or p_meal is null or p_target is null or p_meal not in ('breakfast','lunch','dinner','snack') or p_target not in ('breakfast','lunch','dinner','snack')
  or coalesce(array_ndims(p_days),0)<>1 or cardinality(p_days) not between 1 and 31
  or coalesce(array_ndims(p_keys),0)<>1 or cardinality(p_keys) not between 1 and 100
  or exists(select from unnest(p_days) d where d is null or d<=v_today or d>date '9999-12-31' or (d=p_day and p_meal=p_target))
  or exists(select from unnest(p_keys) k where k is null or k !~ '^[gnf]:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  or cardinality(p_days)<>(select count(distinct d) from unnest(p_days) d)
  or cardinality(p_keys)<>(select count(distinct k) from unnest(p_keys) k) then
   raise exception 'invalid date or entries' using errcode='22023';
 end if;
 select jsonb_agg(jsonb_build_object('key',s.key,'snap',s.snap) order by s.key) into v_rows
 from (
   select 'g:'||g.id::text as key,jsonb_build_object(
    'name',g.product_name,
    'amount',case when g.display_amount>0 and nullif(btrim(g.display_unit),'') is not null then g.display_amount else g.weight end,
    'unit',case when g.display_amount>0 and nullif(btrim(g.display_unit),'') is not null then btrim(g.display_unit) else 'г' end,
    'calories',g.calories,'protein',g.protein,'fat',g.fat,'carbs',g.carbs,'fiber',g.fiber
   ) as snap
   from public.food_diary_entries g where g.user_id=v_owner and g.date=p_day and p_day<=v_today and g.meal_type=p_meal and ('g:'||g.id::text)=any(p_keys)
   union all
   select 'n:'||n.id::text,jsonb_build_object(
    'name',concat_ws(' · ',n.name,n.brand),'amount',n.amount,'unit',case when n.unit='ml' then 'мл' else 'порц.' end,
    'calories',(n.totals->>'calories')::numeric,'protein',(n.totals->>'protein')::numeric,
    'fat',(n.totals->>'fat')::numeric,'carbs',(n.totals->>'carbs')::numeric,'fiber',(n.totals->>'fiber')::numeric
   )
   from potok_native_manual_v1.entries n where n.user_id=v_owner and n.day=p_day and n.meal_type=p_meal and n.deleted_at is null and ('n:'||n.id::text)=any(p_keys)
   union all
   select f.source_key,f.snapshot from potok_free_diary_v1.forward_entries f
   where f.owner_id=v_owner and f.day=p_day and f.meal=p_meal and not f.removed and ('f:'||f.id::text)=any(p_keys)
 ) s;
 if coalesce(jsonb_array_length(v_rows),0)<>cardinality(p_keys) then raise exception 'source changed' using errcode='P0002'; end if;
 if exists(select from jsonb_array_elements(v_rows) x where coalesce(btrim(x->'snap'->>'name'),'')=''
  or exists(select from unnest(array['amount','calories','protein','fat','carbs']) k where coalesce(x->'snap'->>k,'') !~ '^[0-9]{1,14}(\.[0-9]{1,8})?$')
  or (x->'snap'->>'amount')::numeric<=0) then raise exception 'invalid snapshot' using errcode='22023'; end if;
 if to_regprocedure('potok_native_manual_v1.web_pilot_access_v1()') is not null then
   execute 'select potok_native_manual_v1.web_pilot_access_v1()' into v_native;
 end if;
 if v_native is distinct from true and exists(select from jsonb_array_elements(v_rows) x where x->>'key' like 'n:%') then
   raise exception 'native units unavailable' using errcode='42501';
 end if;
 for v_day in select d from unnest(p_days)d order by d loop
  for v_row in select value from jsonb_array_elements(v_rows) loop
   insert into potok_free_diary_v1.forward_entries(owner_id,source_key,day,meal,snapshot)
   values(v_owner,v_row->>'key',v_day,p_target,v_row->'snap')
   on conflict(owner_id,day,meal,source_key) do nothing;
   if found then v_count:=v_count+1;
   elsif not exists(select from potok_free_diary_v1.forward_entries f where f.owner_id=v_owner and f.day=v_day
       and f.meal=p_target and f.source_key=v_row->>'key' and f.snapshot=v_row->'snap' and not f.removed) then
     raise exception 'existing copy changed' using errcode='23505';
   end if;
  end loop;
 end loop;
 return v_count;
end $$;

create function public.read_free_diary_forward_day_v1(p_day date) returns jsonb
language sql stable security invoker set search_path='' as $$select potok_free_diary_v1.read_day(p_day)$$;
create function public.remove_free_diary_forward_entry_v1(p_id uuid) returns boolean
language sql security invoker set search_path='' as $$select potok_free_diary_v1.remove_entry(p_id)$$;
create function public.copy_free_diary_forward_meal_v1(p_day date,p_meal text,p_days date[],p_target text,p_keys text[],p_zone text)
returns integer language sql security invoker set search_path='' as $$
 select potok_free_diary_v1.copy_meal(p_day,p_meal,p_days,p_target,p_keys,p_zone)
$$;
revoke all on all functions in schema potok_free_diary_v1 from public,anon,authenticated,service_role;
revoke all on function public.read_free_diary_forward_day_v1(date),public.remove_free_diary_forward_entry_v1(uuid),
 public.copy_free_diary_forward_meal_v1(date,text,date[],text,text[],text) from public,anon,authenticated,service_role;
grant execute on function potok_free_diary_v1.read_day(date),potok_free_diary_v1.remove_entry(uuid),
 potok_free_diary_v1.copy_meal(date,text,date[],text,text[],text),public.read_free_diary_forward_day_v1(date),
 public.remove_free_diary_forward_entry_v1(uuid),public.copy_free_diary_forward_meal_v1(date,text,date[],text,text[],text) to authenticated;
commit;
