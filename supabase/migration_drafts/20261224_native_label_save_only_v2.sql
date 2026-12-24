-- Additive draft, applied only after the appropriate native barcode v2 migration.
-- Save a private product without ever creating, deleting or modifying a diary entry.
begin;
set local lock_timeout = '4s';
do $$ begin
  if pg_catalog.to_regprocedure('potok_native_manual_v1.barcode_owner_v2()') is null
    or pg_catalog.to_regprocedure('potok_native_manual_v1.valid_gtin_v2(text)') is null
    or pg_catalog.to_regprocedure('potok_native_manual_v1.list_labels_v1(uuid,integer)') is null
    or not exists (select 1 from pg_catalog.pg_attribute
      where attrelid='potok_native_manual_v1.labels'::regclass and attname='barcode'
        and attnum>0 and not attisdropped) then
    raise exception 'native_label_only_prerequisites_missing';
  end if;
end $$;

create function potok_native_manual_v1.save_label_only_v2(
  p_food_id uuid, p_name text, p_brand text, p_basis text, p_per_basis jsonb, p_barcode text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  -- Same live session + existing release gate as the native barcode write.
  v_owner uuid := potok_native_manual_v1.barcode_owner_v2();
  v_name text := pg_catalog.btrim(p_name, E' \t\n\r');
  v_brand text := nullif(pg_catalog.btrim(p_brand, E' \t\n\r'), '');
  v_label jsonb := '{}'::jsonb;
  v_key text;
  v_value numeric;
  v_existing potok_native_manual_v1.labels%rowtype;
begin
  if p_food_id is null or v_name is null or pg_catalog.char_length(v_name) not between 1 and 200
    or pg_catalog.char_length(v_brand) > 120 or p_basis is null or p_basis not in ('PER_100_ML','PER_PORTION')
    or (p_barcode is not null and not potok_native_manual_v1.valid_gtin_v2(p_barcode))
    or pg_catalog.jsonb_typeof(p_per_basis) is distinct from 'object'
    or p_per_basis - array['calories','protein','fat','carbs','fiber'] <> '{}'::jsonb then
    raise exception 'native_label_only_invalid' using errcode='22023';
  end if;
  foreach v_key in array array['calories','protein','fat','carbs','fiber'] loop
    if v_key='fiber' and p_per_basis -> v_key = 'null'::jsonb then
      v_label := v_label || pg_catalog.jsonb_build_object(v_key,null);
    else
      if pg_catalog.jsonb_typeof(p_per_basis -> v_key) is distinct from 'string' then
        raise exception 'native_label_only_invalid' using errcode='22023';
      end if;
      v_value := potok_native_manual_v1.decimal_v1(p_per_basis ->> v_key);
      v_label := v_label || pg_catalog.jsonb_build_object(v_key,v_value::numeric(12,3)::text);
    end if;
  end loop;
  -- Validate representable nutrition for exactly its declared basis.
  -- No portion is chosen or recorded by this operation.
  perform potok_native_manual_v1.scaled_totals_v1(p_basis,
    case when p_basis='PER_100_ML' then 100 else 1 end, v_label);
  if p_barcode is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(v_owner::text),
      pg_catalog.hashtext('gtin:'||p_barcode));
    if exists (select 1 from public.foods f where f.source='user'
      and f.created_by_user_id=v_owner and f.barcode=p_barcode) then
      raise exception 'native_barcode_basis_conflict' using errcode='23505';
    end if;
  else
    -- Serializes identical unbarcoded label-only submissions without merging
    -- any preexisting labels or altering their historical entry references.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(v_owner::text),
      pg_catalog.hashtext('label-value:'||pg_catalog.jsonb_build_array(v_name,v_brand,p_basis,v_label)::text));
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(v_owner::text),
    pg_catalog.hashtext('label:'||p_food_id::text));
  select l.* into v_existing from potok_native_manual_v1.labels l
    where l.user_id=v_owner and l.id=p_food_id for update;
  if not found then
    if p_barcode is not null then
      select l.* into v_existing from potok_native_manual_v1.labels l
        where l.user_id=v_owner and l.barcode=p_barcode for update;
    else
      select l.* into v_existing from potok_native_manual_v1.labels l
        where l.user_id=v_owner and l.barcode is null and l.name=v_name
          and l.brand is not distinct from v_brand and l.basis=p_basis and l.per_basis=v_label
        order by l.id limit 1 for update;
    end if;
    if not found then
      insert into potok_native_manual_v1.labels(user_id,id,name,brand,basis,per_basis,barcode)
        values(v_owner,p_food_id,v_name,v_brand,p_basis,v_label,p_barcode)
        on conflict(user_id,id) do nothing;
      select l.* into strict v_existing from potok_native_manual_v1.labels l
        where l.user_id=v_owner and l.id=p_food_id for update;
    end if;
  end if;
  if (v_existing.name,v_existing.brand,v_existing.basis,v_existing.per_basis,v_existing.barcode)
    is distinct from (v_name,v_brand,p_basis,v_label,p_barcode) then
    raise exception 'native_label_only_conflict' using errcode='23505';
  end if;
  return pg_catalog.jsonb_build_object('id',v_existing.id,'name',v_existing.name,'brand',v_existing.brand,
    'basis',v_existing.basis,'unit',case when v_existing.basis='PER_100_ML' then 'ml' else 'portion' end,
    'per_basis',v_existing.per_basis,'barcode',v_existing.barcode);
end $$;

create function public.save_native_manual_food_label_only_v2(
  p_food_id uuid,p_name text,p_brand text,p_basis text,p_per_basis jsonb,p_barcode text
) returns jsonb language sql security invoker set search_path='' as $$
 select potok_native_manual_v1.save_label_only_v2(p_food_id,p_name,p_brand,p_basis,p_per_basis,p_barcode);
$$;
revoke all on function potok_native_manual_v1.save_label_only_v2(uuid,text,text,text,jsonb,text),
  public.save_native_manual_food_label_only_v2(uuid,text,text,text,jsonb,text)
  from public,anon,authenticated,service_role;
grant execute on function potok_native_manual_v1.save_label_only_v2(uuid,text,text,text,jsonb,text),
  public.save_native_manual_food_label_only_v2(uuid,text,text,text,jsonb,text) to authenticated;
commit;
