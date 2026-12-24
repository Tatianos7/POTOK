-- Apply only along with the approved barcode schema after export preflight.
begin;
set local lock_timeout='4s';
create function potok_private_data_export.read_own_free_data_barcode_v2()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 v_owner uuid:=auth.uid();
 v_result jsonb;
 v_sections jsonb;
begin
 -- Reuse the current, already hardened v1 owner and live-session authorization.
 v_result:=potok_private_data_export.read_own_free_data_v1();
 if v_owner is null or v_result->>'ownerId' is distinct from v_owner::text then
   raise exception 'export_auth_required' using errcode='42501';
 end if;
 v_sections:=v_result->'sections';
 v_sections:=jsonb_set(v_sections,'{native_personal_labels}',
   potok_private_data_export.collect_section_v1(v_owner,$query$
     select potok_private_data_export.pick_scalars_v1(to_jsonb(t),array['name','brand','basis','barcode']) ||
       jsonb_build_object('per_basis',potok_private_data_export.pick_scalars_v1(t.per_basis,array['calories','protein','fat','carbs','fiber'])) as item
     from potok_native_manual_v1.labels t where t.user_id=$1
   $query$));
 if octet_length(v_sections::text)>8000000 then raise exception 'export_limit' using errcode='54000'; end if;
 return v_result || jsonb_build_object('sections',v_sections,'status',
   case when exists(select 1 from jsonb_each(v_sections) s where s.value->>'status'<>'ready') then 'partial' else 'ready' end);
end $$;
revoke all on function potok_private_data_export.read_own_free_data_barcode_v2() from public,anon,authenticated,service_role;
grant execute on function potok_private_data_export.read_own_free_data_barcode_v2() to authenticated;
-- Existing clients keep the same envelope/sections and now include barcode
-- in the native personal labels section; no privacy or session guard is bypassed.
create or replace function public.export_own_free_data_v1() returns jsonb
language sql stable security invoker set search_path='' as $$
 select potok_private_data_export.read_own_free_data_barcode_v2()
$$;
commit;
