-- Isolated only. Requires 20261204_free_diary_forward_copy_v1 and
-- 20261207_free_diary_forward_quantity_v1. Rolls back all test rows.
begin;
insert into auth.users(id) values ('b1000000-0000-0000-0000-000000000001'),('b1000000-0000-0000-0000-000000000002');
select set_config('request.jwt.claim.sub','b1000000-0000-0000-0000-000000000001',true);
insert into potok_free_diary_v1.forward_entries(id,owner_id,source_key,day,meal,snapshot) values
 ('a1000000-0000-0000-0000-000000000001',auth.uid(),'n:c1000000-0000-0000-0000-000000000001',current_date+1,'breakfast',
 '{"name":"Напиток","amount":200,"unit":"мл","calories":151,"protein":3,"fat":4,"carbs":6,"fiber":null}'),
 ('a1000000-0000-0000-0000-000000000002',auth.uid(),'g:c1000000-0000-0000-0000-000000000002',current_date+1,'breakfast',
 '{"name":"Рецепт","amount":3,"unit":"порц.","calories":1,"protein":2,"fat":3,"carbs":4,"fiber":5}'),
 ('a1000000-0000-0000-0000-000000000003',auth.uid(),'g:c1000000-0000-0000-0000-000000000003',current_date+1,'breakfast',
 '{"name":"Яблоко","amount":90,"unit":"г","calories":50,"protein":0,"fat":0,"carbs":10,"fiber":2}');

set local role authenticated;
do $$
declare
 v_date date:=current_date+1;
 v_id uuid:='a1000000-0000-0000-0000-000000000001';
 v_recipe uuid:='a1000000-0000-0000-0000-000000000002';
 v_operation uuid:='d1000000-0000-0000-0000-000000000001';
 v_keys text[]:=array['f:'||v_id::text,'f:'||v_recipe::text,'f:a1000000-0000-0000-0000-000000000003'];
 r jsonb; first_result jsonb; n integer;
begin
 if exists(select from jsonb_array_elements(public.read_free_diary_forward_day_v1(v_date)) a where a->>'revision'<>'0')
 then raise exception 'old rows not revision 0'; end if;

 first_result:=public.edit_free_diary_forward_quantity_v1(v_id,v_date,'breakfast',0,'150.00',v_operation);
 if (first_result->>'amount')::numeric is distinct from 150::numeric
    or (first_result->>'calories')::numeric is distinct from 113.25::numeric
    or first_result->>'unit' is distinct from 'мл' or first_result->>'revision' is distinct from '1'
    or first_result->'fiber' is distinct from 'null'::jsonb then raise exception 'ml conversion mismatch: %',first_result; end if;
 perform public.edit_free_diary_forward_quantity_v1(v_id,v_date,'breakfast',1,'200',gen_random_uuid());
 r:=public.edit_free_diary_forward_quantity_v1(v_id,v_date,'breakfast',0,'150',v_operation);
 if r is distinct from first_result then raise exception 'retry did not return original receipt'; end if;
 begin
   perform public.edit_free_diary_forward_quantity_v1(v_id,v_date,'breakfast',0,'151',v_operation);
   raise exception 'mutated replay accepted';
 exception when unique_violation then null; end;
 begin
   perform public.edit_free_diary_forward_quantity_v1(v_id,v_date,'breakfast',1,'99',gen_random_uuid());
   raise exception 'stale edit accepted';
 exception when serialization_failure then null; end;
 begin
   perform public.edit_free_diary_forward_quantity_v1(v_id,v_date,'lunch',2,'99',gen_random_uuid());
   raise exception 'wrong meal accepted';
 exception when no_data_found then null; end;
 begin
   perform public.edit_free_diary_forward_quantity_v1(v_id,v_date+1,'breakfast',2,'99',gen_random_uuid());
   raise exception 'wrong day accepted';
 exception when no_data_found then null; end;
 begin
   perform public.edit_free_diary_forward_quantity_v1(v_id,v_date,'breakfast',2,'0',gen_random_uuid());
   raise exception 'zero accepted';
 exception when invalid_parameter_value then null; end;
 begin
   perform public.edit_free_diary_forward_quantity_v1(v_id,v_date,'breakfast',2,'1e2',gen_random_uuid());
   raise exception 'exponent accepted';
 exception when invalid_parameter_value then null; end;

 r:=public.edit_free_diary_forward_quantity_v1(v_recipe,v_date,'breakfast',0,'1',gen_random_uuid());
 if (r->>'calories')::numeric is distinct from 0.33333333 or r->>'unit' is distinct from 'порц.'
 then raise exception 'fraction rounding mismatch: %',r; end if;
 r:=public.edit_free_diary_forward_quantity_v1(v_recipe,v_date,'breakfast',1,'6',gen_random_uuid());
 if (r->>'calories')::numeric is distinct from 2 or (r->>'fiber')::numeric is distinct from 10
 then raise exception 'original baseline not used: %',r; end if;

 n:=public.copy_free_diary_forward_meal_v1(v_date,'breakfast',array[v_date+1],'lunch',v_keys,'UTC');
 if n is distinct from 3 then raise exception 'mixed copy did not insert exactly three rows'; end if;
 select a into r from jsonb_array_elements(public.read_free_diary_forward_day_v1(v_date+1)) a where a->>'name'='Рецепт';
 if (r->>'amount')::numeric is distinct from 6 or (r->>'calories')::numeric is distinct from 2
    or r->>'revision' is distinct from '0' then raise exception 'copy ignored latest plan snapshot: %',r; end if;
 perform public.edit_free_diary_forward_quantity_v1((r->>'id')::uuid,v_date+1,'lunch',0,'1.5',gen_random_uuid());
 n:=public.copy_free_diary_forward_meal_v1(v_date,'breakfast',array[v_date+1],'lunch',v_keys,'UTC');
 if n is distinct from 0 then raise exception 'copy retry did not preserve target edit'; end if;
 select a into r from jsonb_array_elements(public.read_free_diary_forward_day_v1(v_date+1)) a where a->>'name'='Рецепт';
 if (r->>'amount')::numeric is distinct from 1.5 or (r->>'calories')::numeric is distinct from .5
    or r->>'revision' is distinct from '1' then raise exception 'copy overwrote target edit: %',r; end if;

 perform set_config('request.jwt.claim.sub','b1000000-0000-0000-0000-000000000002',true);
 if public.read_free_diary_forward_day_v1(v_date) is distinct from '[]'::jsonb then raise exception 'cross-owner read'; end if;
 begin
   perform public.edit_free_diary_forward_quantity_v1(v_id,v_date,'breakfast',2,'99',gen_random_uuid());
   raise exception 'cross-owner edit accepted';
 exception when no_data_found then null; end;

 perform set_config('request.jwt.claim.sub','b1000000-0000-0000-0000-000000000001',true);
 perform public.remove_free_diary_forward_entry_v1(v_id);
 r:=public.edit_free_diary_forward_quantity_v1(v_id,v_date,'breakfast',0,'150.0',v_operation);
 if r is distinct from first_result then raise exception 'removed row retry lost receipt'; end if;
 begin
   perform public.edit_free_diary_forward_quantity_v1(v_id,v_date,'breakfast',2,'99',gen_random_uuid());
   raise exception 'edit after removal accepted';
 exception when no_data_found then null; end;
 if exists(select from jsonb_array_elements(public.read_free_diary_forward_day_v1(v_date)) a where a->>'id'=v_id::text)
 then raise exception 'removed planned row reappeared'; end if;
end $$;
reset role;
do $$
begin
 if exists(select from potok_free_diary_v1.forward_entries where id='a1000000-0000-0000-0000-000000000001'
   and ((snapshot->>'amount')::numeric<>200 or (snapshot->>'calories')::numeric<>151))
 then raise exception 'original snapshot was changed'; end if;
 if exists(select from public.food_diary_entries where user_id in ('b1000000-0000-0000-0000-000000000001','b1000000-0000-0000-0000-000000000002'))
 or exists(select from potok_native_manual_v1.entries where user_id in ('b1000000-0000-0000-0000-000000000001','b1000000-0000-0000-0000-000000000002'))
 then raise exception 'planned edit wrote factual rows'; end if;
 if has_function_privilege('anon','public.edit_free_diary_forward_quantity_v1(uuid,date,text,integer,text,uuid)','execute')
 or has_table_privilege('authenticated','potok_free_diary_v1.quantity_revisions','insert')
 then raise exception 'incorrect grants'; end if;
end $$;
rollback;
