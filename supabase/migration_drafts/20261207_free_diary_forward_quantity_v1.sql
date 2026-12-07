-- Additive PLAN-only quantity editing. Apply after 20261204_free_diary_forward_copy_v1.
-- Existing forward_entries.snapshot stays immutable and includes the original display unit.
-- Neither this draft nor its RPC makes an entry factual.
begin;
set local lock_timeout='4s';

create table potok_free_diary_v1.quantity_revisions(
 entry_id uuid not null references potok_free_diary_v1.forward_entries(id) on delete cascade,
 revision integer not null check (revision>0),
 operation_id uuid not null,
 amount numeric not null check(amount>0),
 snapshot jsonb not null,
 created_at timestamptz not null default now(),
 primary key(entry_id,revision),
 unique(entry_id,operation_id)
);
alter table potok_free_diary_v1.quantity_revisions enable row level security;
revoke all on potok_free_diary_v1.quantity_revisions from public,anon,authenticated,service_role;

create or replace function potok_free_diary_v1.read_day(p_day date) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(coalesce(r.snapshot,f.snapshot)||jsonb_build_object(
   'id',f.id,'day',f.day,'meal',f.meal,'revision',coalesce(r.revision,0)
 ) order by f.source_key),'[]'::jsonb)
 from potok_free_diary_v1.forward_entries f
 left join lateral (
   select e.revision,e.snapshot from potok_free_diary_v1.quantity_revisions e
   where e.entry_id=f.id order by e.revision desc limit 1
 ) r on true
 where f.owner_id=auth.uid() and f.day=p_day and not f.removed
$$;

create function potok_free_diary_v1.edit_quantity(
 p_id uuid,p_day date,p_meal text,p_expected_revision integer,p_amount text,p_operation_id uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_owner uuid:=auth.uid();
 v_entry potok_free_diary_v1.forward_entries;
 v_receipt potok_free_diary_v1.quantity_revisions;
 v_amount numeric;
 v_base numeric;
 v_revision integer;
 v_key text;
 v_value numeric;
 v_scaled numeric;
 v_snapshot jsonb;
begin
 if v_owner is null then raise exception 'authentication required' using errcode='42501'; end if;
 if p_id is null or p_day is null or p_meal is null or p_meal not in ('breakfast','lunch','dinner','snack')
    or p_expected_revision is null or p_expected_revision not between 0 and 2147483646 or p_operation_id is null
    or p_amount is null or p_amount !~ '^[0-9]{1,14}(\.[0-9]{1,8})?$' then
   raise exception 'invalid quantity edit' using errcode='22023';
 end if;
 v_amount:=trim_scale(p_amount::numeric);
 if v_amount<=0 then raise exception 'invalid quantity edit' using errcode='22023'; end if;

 -- Owner, date and meal are checked together. The original row is also the lock for remove/edit.
 select * into v_entry from potok_free_diary_v1.forward_entries f
 where f.id=p_id and f.owner_id=v_owner and f.day=p_day and f.meal=p_meal for update;
 if not found then raise exception 'planned entry not found' using errcode='P0002'; end if;

 select * into v_receipt from potok_free_diary_v1.quantity_revisions r
 where r.entry_id=p_id and r.operation_id=p_operation_id;
 if found then
   if v_receipt.amount<>v_amount or v_receipt.revision<>p_expected_revision+1 then
     raise exception 'quantity operation mismatch' using errcode='23505';
   end if;
   -- Return the original receipt even after a later edit or removal; never replay a write.
   return v_receipt.snapshot||jsonb_build_object('id',p_id,'day',p_day,'meal',p_meal,'revision',v_receipt.revision);
 end if;
 if v_entry.removed then raise exception 'planned entry not found' using errcode='P0002'; end if;
 select coalesce(max(r.revision),0) into v_revision from potok_free_diary_v1.quantity_revisions r where r.entry_id=p_id;
 if v_revision<>p_expected_revision then raise exception 'planned entry changed' using errcode='40001'; end if;

 v_base:=(v_entry.snapshot->>'amount')::numeric;
 if v_base is null or v_base<=0 then raise exception 'invalid original snapshot' using errcode='22023'; end if;
 v_snapshot:=v_entry.snapshot||jsonb_build_object('amount',v_amount);
 foreach v_key in array array['calories','protein','fat','carbs','fiber'] loop
   -- Keep absent/unknown fiber unknown. Multiply from the original, never from the rounded previous edit.
   if v_key='fiber' and v_entry.snapshot->>v_key is null then continue; end if;
   v_scaled:=(v_entry.snapshot->>v_key)::numeric*v_amount*100000000::numeric;
   if v_scaled is null or v_scaled<0 then raise exception 'invalid original snapshot' using errcode='22023'; end if;
   -- div/mod avoids intermediate division rounding at an exact half-step.
   v_value:=trim_scale((div(v_scaled,v_base)+case when mod(v_scaled,v_base)*2>=v_base then 1 else 0 end)*0.00000001);
   if v_value is null or v_value<0 or v_value>=100000000000000 then
     raise exception 'quantity totals out of range' using errcode='22023';
   end if;
   v_snapshot:=v_snapshot||jsonb_build_object(v_key,v_value);
 end loop;
 insert into potok_free_diary_v1.quantity_revisions(entry_id,revision,operation_id,amount,snapshot)
 values(p_id,v_revision+1,p_operation_id,v_amount,v_snapshot);
 return v_snapshot||jsonb_build_object('id',p_id,'day',p_day,'meal',p_meal,'revision',v_revision+1);
end $$;

create or replace function potok_free_diary_v1.copy_meal(p_day date,p_meal text,p_days date[],p_target text,p_keys text[],p_zone text)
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
   select f.source_key,coalesce(r.snapshot,f.snapshot) from potok_free_diary_v1.forward_entries f
   left join lateral (
     select e.snapshot from potok_free_diary_v1.quantity_revisions e
     where e.entry_id=f.id order by e.revision desc limit 1
   ) r on true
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


create function public.edit_free_diary_forward_quantity_v1(
 p_id uuid,p_day date,p_meal text,p_expected_revision integer,p_amount text,p_operation_id uuid
) returns jsonb language sql security invoker set search_path='' as $$
 select potok_free_diary_v1.edit_quantity(p_id,p_day,p_meal,p_expected_revision,p_amount,p_operation_id)
$$;
revoke all on function potok_free_diary_v1.edit_quantity(uuid,date,text,integer,text,uuid),
 public.edit_free_diary_forward_quantity_v1(uuid,date,text,integer,text,uuid) from public,anon,authenticated,service_role;
grant execute on function potok_free_diary_v1.edit_quantity(uuid,date,text,integer,text,uuid),
 public.edit_free_diary_forward_quantity_v1(uuid,date,text,integer,text,uuid) to authenticated;
commit;
