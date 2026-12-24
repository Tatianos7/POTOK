-- Staging-only additive candidate. This is not the Production migration.
-- Legacy native writes and existing labels remain unchanged (NULL barcode).
begin;
set local lock_timeout='4s';
-- Fail closed if used on the Production-style gated schema.
do $$ begin
  if to_regprocedure('potok_native_manual_v1.web_pilot_access_v1()') is not null
    or to_regclass('potok_native_manual_v1.web_pilot') is not null
    or to_regclass('potok_native_manual_v1.free_rollout') is not null then
    raise exception 'native_barcode_staging_only';
  end if;
end $$;

create function potok_native_manual_v1.valid_gtin_v2(p_code text)
returns boolean language sql immutable strict set search_path='' as $$
 select case when p_code ~ '^(?:[0-9]{8}|[0-9]{12}|[0-9]{13}|[0-9]{14})$'
 then ((10 - (select sum(substr(p_code,i,1)::integer *
   case when (length(p_code)-i)%2=1 then 3 else 1 end)
   from generate_series(1,length(p_code)-1) i)%10)%10) = right(p_code,1)::integer
 else false end
$$;
revoke all on function potok_native_manual_v1.valid_gtin_v2(text) from public,anon,authenticated,service_role;

-- Staging's existing native writer is already available to authenticated owners.
-- This additive endpoint also requires a live matching authenticated session.
create function potok_native_manual_v1.barcode_owner_v2() returns uuid
language plpgsql stable security definer set search_path='' as $$
declare v_owner uuid:=auth.uid(); v_session text:=auth.jwt()->>'session_id';
begin
 if v_owner is null or auth.jwt()->>'role' is distinct from 'authenticated' or
   v_session is null or v_session !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or
   not exists(select 1 from auth.sessions s where s.id=v_session::uuid and s.user_id=v_owner) then
  raise exception 'native_barcode_auth_required' using errcode='42501';
 end if;
 return v_owner;
end $$;
revoke all on function potok_native_manual_v1.barcode_owner_v2() from public,anon,authenticated,service_role;


alter table potok_native_manual_v1.labels add column barcode text
 check(barcode is null or potok_native_manual_v1.valid_gtin_v2(barcode));
create unique index native_label_owner_barcode_v2
 on potok_native_manual_v1.labels(user_id,barcode) where barcode is not null;

-- The existing private gram write path is direct INSERT, not the native RPC.
-- Serialize cross-basis claims using the same owner/code advisory lock. No
-- changes to shared products, unrelated owner rows, or preexisting gram duplicates.
create function potok_native_manual_v1.guard_gram_barcode_v2()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.source='user' and new.created_by_user_id is not null and
   potok_native_manual_v1.valid_gtin_v2(new.barcode) then
   -- BEFORE triggers run ahead of RLS WITH CHECK. Do not reveal whether a
   -- foreign owner's barcode exists through a conflict error on a forged row.
   if pg_catalog.current_setting('role',true) in ('authenticated','anon') and
     auth.uid() is distinct from new.created_by_user_id then
     raise exception 'native_barcode_owner_required' using errcode='42501';
   end if;
   if tg_op='UPDATE' and (old.source,old.created_by_user_id,old.barcode)
      is not distinct from (new.source,new.created_by_user_id,new.barcode) then return new; end if;
   perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(new.created_by_user_id::text),pg_catalog.hashtext('gtin:'||new.barcode));
   if exists(select 1 from potok_native_manual_v1.labels l where l.user_id=new.created_by_user_id and l.barcode=new.barcode) then
     raise exception 'native_barcode_basis_conflict' using errcode='23505';
   end if;
 end if;
 return new;
end $$;
revoke all on function potok_native_manual_v1.guard_gram_barcode_v2() from public,anon,authenticated,service_role;
create trigger guard_native_label_barcode_v2 before insert or update of barcode,source,created_by_user_id
 on public.foods for each row execute function potok_native_manual_v1.guard_gram_barcode_v2();

-- Preserve the validated v1 nutrition/quantity and atomic entry semantics.
-- A barcode belongs to a private label, never to a converted gram row.
create function potok_native_manual_v1.save_entry_barcode_v2(
 p_food_id uuid,p_entry_id uuid,p_day date,p_meal_type text,p_name text,
 p_basis text,p_unit text,p_amount text,p_per_basis jsonb,p_brand text,p_time_zone text,p_barcode text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_owner uuid:=potok_native_manual_v1.barcode_owner_v2();
 v_code text;
 v_result jsonb;
 v_has_label boolean;
begin
 if not coalesce(potok_native_manual_v1.valid_gtin_v2(p_barcode),false) or p_food_id is null or p_entry_id is null then
  raise exception 'native_barcode_invalid' using errcode='22023';
 end if;
 -- Serialize exact GTIN and native label IDs across v2 requests.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(v_owner::text),pg_catalog.hashtext('gtin:'||p_barcode));
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(v_owner::text),pg_catalog.hashtext('label:'||p_food_id::text));
 select l.barcode into v_code from potok_native_manual_v1.labels l where l.user_id=v_owner and l.id=p_food_id for update;
 v_has_label:=found;
 if v_has_label and v_code is distinct from p_barcode then
  raise exception 'native_barcode_label_conflict' using errcode='23505';
 end if;
 if exists(select 1 from potok_native_manual_v1.labels l where l.user_id=v_owner and l.barcode=p_barcode and l.id<>p_food_id)
  or exists(select 1 from public.foods f where f.source='user' and f.created_by_user_id=v_owner and f.barcode=p_barcode) then
  raise exception 'native_barcode_basis_conflict' using errcode='23505';
 end if;
 -- Do not attach a new code through a replay of a legacy entry.
 if not v_has_label and exists(select 1 from potok_native_manual_v1.entries e where e.user_id=v_owner and e.id=p_entry_id) then
  raise exception 'native_barcode_entry_conflict' using errcode='23505';
 end if;
 v_result:=potok_native_manual_v1.save_entry_v1(p_food_id,p_entry_id,p_day,p_meal_type,p_name,
    p_basis,p_unit,p_amount,p_per_basis,p_brand,p_time_zone);
 if not v_has_label then
   update potok_native_manual_v1.labels l set barcode=p_barcode
   where l.user_id=v_owner and l.id=p_food_id and l.barcode is null;
 end if;
 select l.barcode into strict v_code from potok_native_manual_v1.labels l where l.user_id=v_owner and l.id=p_food_id;
 if v_code is distinct from p_barcode then raise exception 'native_barcode_label_conflict' using errcode='23505'; end if;
 return v_result || jsonb_build_object('barcode',v_code);
end $$;

create function public.save_native_manual_food_diary_barcode_v2(
 p_food_id uuid,p_entry_id uuid,p_day date,p_meal_type text,p_name text,
 p_basis text,p_unit text,p_amount text,p_per_basis jsonb,p_brand text,p_time_zone text,p_barcode text
) returns jsonb language sql security invoker set search_path='' as $$
 select potok_native_manual_v1.save_entry_barcode_v2(p_food_id,p_entry_id,p_day,p_meal_type,p_name,
  p_basis,p_unit,p_amount,p_per_basis,p_brand,p_time_zone,p_barcode)
$$;

-- An exact private native label shadows shared grams in accordance with
-- existing owned-first lookup; cross-basis conflicts fail closed, not guessed.
create function potok_native_manual_v1.lookup_barcode_v2(p_barcode text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 v_owner uuid:=potok_native_manual_v1.barcode_owner_v2();
 v_label potok_native_manual_v1.labels%rowtype;
begin
 if not coalesce(potok_native_manual_v1.valid_gtin_v2(p_barcode),false) then
   raise exception 'native_barcode_invalid' using errcode='22023';
 end if;
 select l.* into v_label from potok_native_manual_v1.labels l where l.user_id=v_owner and l.barcode=p_barcode;
 if not found then return jsonb_build_object('status','none'); end if;
 if exists(select 1 from public.foods f where f.source='user' and f.created_by_user_id=v_owner and f.barcode=p_barcode) then
   return jsonb_build_object('status','ambiguous');
 end if;
 return jsonb_build_object('status','native','label',jsonb_build_object(
   'id',v_label.id,'name',v_label.name,'brand',v_label.brand,'basis',v_label.basis,
   'unit',case when v_label.basis='PER_100_ML' then 'ml' else 'portion' end,
   'per_basis',v_label.per_basis,'barcode',v_label.barcode));
end $$;
create function public.lookup_native_manual_food_barcode_v2(p_barcode text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select potok_native_manual_v1.lookup_barcode_v2(p_barcode)
$$;
revoke all on function potok_native_manual_v1.save_entry_barcode_v2(uuid,uuid,date,text,text,text,text,text,jsonb,text,text,text),
 public.save_native_manual_food_diary_barcode_v2(uuid,uuid,date,text,text,text,text,text,jsonb,text,text,text),
 potok_native_manual_v1.lookup_barcode_v2(text),public.lookup_native_manual_food_barcode_v2(text)
 from public,anon,authenticated,service_role;
grant execute on function potok_native_manual_v1.save_entry_barcode_v2(uuid,uuid,date,text,text,text,text,text,jsonb,text,text,text),
 public.save_native_manual_food_diary_barcode_v2(uuid,uuid,date,text,text,text,text,text,jsonb,text,text,text),
 potok_native_manual_v1.lookup_barcode_v2(text),public.lookup_native_manual_food_barcode_v2(text) to authenticated;
commit;
