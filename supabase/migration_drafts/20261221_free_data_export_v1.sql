-- Free account export, owner-only, read-only, no files retained on the server.
-- Apply in staging only after approval. No real account data migration.
begin;
set local lock_timeout='3s';
create schema if not exists potok_private_data_export;
revoke all on schema potok_private_data_export from public,anon,authenticated,service_role;
grant usage on schema potok_private_data_export to authenticated;

-- Only scalar fields from an explicit allowlist. No opaque nested payloads, credentials,
-- media paths, signed links or account IDs in the export.
create function potok_private_data_export.pick_scalars_v1(p_value jsonb,p_names text[]) returns jsonb
language sql stable set search_path='' as $$
 select coalesce(jsonb_object_agg(k,p_value->k),'{}'::jsonb) from unnest(p_names) k
 where jsonb_typeof(p_value)='object' and jsonb_typeof(p_value->k) in ('string','number','boolean','null')
$$;
create function potok_private_data_export.pick_array_v1(p_value jsonb,p_names text[]) returns jsonb
language plpgsql stable set search_path='' as $$
begin
 if p_value is null or p_value='null'::jsonb then return '[]'::jsonb; end if;
 if jsonb_typeof(p_value)<>'array' then raise exception 'export_invalid_data' using errcode='22023'; end if;
 if jsonb_array_length(p_value)>5000 then raise exception 'export_limit' using errcode='54000'; end if;
 if exists(select 1 from jsonb_array_elements(p_value) a(v) where jsonb_typeof(v)<>'object') then
    raise exception 'export_invalid_data' using errcode='22023';
 end if;
 return (select coalesce(jsonb_agg(potok_private_data_export.pick_scalars_v1(v,p_names) order by n),'[]'::jsonb)
        from jsonb_array_elements(p_value) with ordinality a(v,n));
end $$;

-- This helper is NOT executable by clients. Its SQL argument is supplied exclusively
-- by hardcoded queries in the zero-argument export routine, never by HTTP input.
-- A section exceeding the safety budget is not silently truncated.
create function potok_private_data_export.collect_section_v1(p_owner uuid,p_query text) returns jsonb
language plpgsql stable set search_path='' as $$
declare v_rows jsonb;
begin
 execute 'select coalesce(jsonb_agg(item),''[]''::jsonb) from (select item from ('||p_query||') projected limit 5001) bounded' into v_rows using p_owner;
 if jsonb_array_length(v_rows)>5000 or octet_length(v_rows::text)>1000000 then
    return jsonb_build_object('status','limit','rows','[]'::jsonb);
 end if;
 return jsonb_build_object('status','ready','rows',v_rows);
exception when undefined_table or undefined_column then
 return jsonb_build_object('status','unavailable','rows','[]'::jsonb);
when program_limit_exceeded then
 return jsonb_build_object('status','limit','rows','[]'::jsonb);
when others then
 -- No SQL error details are exposed to the user or inserted into the export.
 return jsonb_build_object('status','error','rows','[]'::jsonb);
end $$;

create function potok_private_data_export.read_own_free_data_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
 v_owner uuid:=auth.uid();
 v_session text:=auth.jwt()->>'session_id';
 v_sections jsonb:='{}'::jsonb;
begin
 if v_owner is null or auth.jwt()->>'role' is distinct from 'authenticated'
    or v_session is null or v_session !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    or not exists(select 1 from auth.users u where u.id=v_owner)
    or not exists(select 1 from auth.sessions s where s.id=v_session::uuid and s.user_id=v_owner) then
    raise exception 'export_auth_required' using errcode='42501';
 end if;
 v_sections:=v_sections||jsonb_build_object('profile',potok_private_data_export.collect_section_v1(v_owner,$query$select potok_private_data_export.pick_scalars_v1(to_jsonb(t),array['first_name','last_name','middle_name','birth_date','age','height','goal','email','phone','created_at','updated_at']) || jsonb_build_object('coach_settings',potok_private_data_export.pick_scalars_v1(to_jsonb(t)->'coach_settings',array['coach_enabled','coach_mode']),'voice_settings',potok_private_data_export.pick_scalars_v1(to_jsonb(t)->'voice_settings',array['enabled','mode','style','intensity']),'avatar_present',coalesce(nullif(to_jsonb(t)->>'avatar_url',''),'')<>'') item from public.user_profiles t where coalesce(to_jsonb(t)->>'user_id',to_jsonb(t)->>'id_user')=$1::text and coalesce(to_jsonb(t)->>'user_id',$1::text)=$1::text and coalesce(to_jsonb(t)->>'id_user',$1::text)=$1::text$query$));
 v_sections:=v_sections||jsonb_build_object('goals',potok_private_data_export.collect_section_v1(v_owner,$query$select potok_private_data_export.pick_scalars_v1(to_jsonb(t),array['calories','protein','fat','carbs','updated_at','goal_type','current_weight','target_weight','start_date','end_date','months_to_goal','bmr','tdee','training_place','gender','age','height','lifestyle','intensity']) as item from public.user_goals t where t.user_id=$1$query$));
 v_sections:=v_sections||jsonb_build_object('food_diary',potok_private_data_export.collect_section_v1(v_owner,$query$select potok_private_data_export.pick_scalars_v1(to_jsonb(t),array['id','date','meal_type','product_name','protein','fat','carbs','calories','weight','base_unit','display_unit','display_amount','created_at','fiber']) as item from public.food_diary_entries t where t.user_id=$1$query$));
 v_sections:=v_sections||jsonb_build_object('native_food_diary',potok_private_data_export.collect_section_v1(v_owner,$query$select potok_private_data_export.pick_scalars_v1(to_jsonb(t),array['id','day','meal_type','name','brand','basis','unit','amount','created_at']) || jsonb_build_object('per_basis',potok_private_data_export.pick_scalars_v1(t.per_basis,array['calories','protein','fat','carbs','fiber']),'totals',potok_private_data_export.pick_scalars_v1(t.totals,array['calories','protein','fat','carbs','fiber'])) as item from potok_native_manual_v1.entries t where t.user_id=$1 and t.deleted_at is null$query$));
 v_sections:=v_sections||jsonb_build_object('native_personal_labels',potok_private_data_export.collect_section_v1(v_owner,$query$select potok_private_data_export.pick_scalars_v1(to_jsonb(t),array['name','brand','basis']) || jsonb_build_object('per_basis',potok_private_data_export.pick_scalars_v1(t.per_basis,array['calories','protein','fat','carbs','fiber'])) as item from potok_native_manual_v1.labels t where t.user_id=$1$query$));
 v_sections:=v_sections||jsonb_build_object('future_diary',potok_private_data_export.collect_section_v1(v_owner,$query$select jsonb_build_object('day',t.day,'meal',t.meal)||potok_private_data_export.pick_scalars_v1(coalesce(r.snapshot,t.snapshot),array['name','amount','unit','calories','protein','fat','carbs','fiber']) item
from potok_free_diary_v1.forward_entries t left join lateral (select e.snapshot from potok_free_diary_v1.quantity_revisions e where e.entry_id=t.id order by e.revision desc limit 1) r on true
where t.owner_id=$1 and not t.removed$query$));
 v_sections:=v_sections||jsonb_build_object('day_water_and_notes',potok_private_data_export.collect_section_v1(v_owner,$query$select jsonb_build_object('day',r.day,'field',r.field,'value',case when jsonb_typeof(r.value) in ('string','number','null') then r.value else null end) item
from (select distinct on (t.day,t.field) t.day,t.field,t.value from potok_diary_metadata_v1.revisions t where t.owner_id=$1 order by t.day,t.field,t.revision desc) r$query$));
 v_sections:=v_sections||jsonb_build_object('food_entry_notes',potok_private_data_export.collect_section_v1(v_owner,$query$select potok_private_data_export.pick_scalars_v1(to_jsonb(t),array['text','created_at','updated_at']) || jsonb_build_object('meal_entry_id',d.id) item from public.meal_entry_notes t left join public.food_diary_entries d on d.id=t.meal_entry_id and d.user_id=$1 where t.user_id=$1$query$));
 v_sections:=v_sections||jsonb_build_object('personal_foods',potok_private_data_export.collect_section_v1(v_owner,$query$select potok_private_data_export.pick_scalars_v1(to_jsonb(t),array['name','name_original','barcode','calories','protein','fat','carbs','fiber','unit','category','brand','cooking_state','created_at','updated_at']) as item from public.foods t where t.created_by_user_id=$1 and t.source='user'$query$));
 v_sections:=v_sections||jsonb_build_object('favorite_products',potok_private_data_export.collect_section_v1(v_owner,$query$select potok_private_data_export.pick_scalars_v1(to_jsonb(t),array['product_name','protein','fat','carbs','calories','usage_count','created_at']) as item from public.favorite_products t where t.user_id=$1$query$));
 v_sections:=v_sections||jsonb_build_object('favorite_recipes',potok_private_data_export.collect_section_v1(v_owner,$query$select jsonb_build_object('recipe_id',r.id,'recipe_name',r.name,'reference_available',r.id is not null,'created_at',t.created_at) item from public.favorite_recipes t left join public.recipes r on r.id=t.recipe_id and r.user_id=$1 where t.user_id=$1$query$));
 v_sections:=v_sections||jsonb_build_object('recipes',potok_private_data_export.collect_section_v1(v_owner,$query$select potok_private_data_export.pick_scalars_v1(to_jsonb(t),array['id','name','total_calories','protein','fat','carbs','fiber','servings','yield_g','created_at','updated_at']) || jsonb_build_object('ingredients',potok_private_data_export.pick_array_v1(t.ingredients,array['name','quantity','unit','grams','source_unit','brand','calories','protein','proteins','fat','fats','carbs','fiber','display_amount','display_unit','resolution_status']),'photo_present',coalesce(nullif(to_jsonb(t)->>'image',''),'')<>'') as item from public.recipes t where t.user_id=$1$query$));
 v_sections:=v_sections||jsonb_build_object('recipe_ingredients',potok_private_data_export.collect_section_v1(v_owner,$query$select jsonb_build_object('recipe_id',t.recipe_id,'amount_g',t.amount_g,'food_name',f.name,'food_brand',f.brand) item from public.recipe_ingredients t
join public.recipes r on r.id=t.recipe_id and r.user_id=$1
left join public.foods f on f.id=t.food_id and (f.source in ('core','brand') or (f.source='user' and f.created_by_user_id=$1)) and f.catalog_hidden_at is null$query$));
 v_sections:=v_sections||jsonb_build_object('recipe_notes',potok_private_data_export.collect_section_v1(v_owner,$query$select potok_private_data_export.pick_scalars_v1(to_jsonb(t),array['text','created_at','updated_at']) || jsonb_build_object('recipe_id',r.id) item from public.recipe_notes t left join public.recipes r on r.id=t.recipe_id and r.user_id=$1 where t.user_id=$1$query$));
 v_sections:=v_sections||jsonb_build_object('workout_days',potok_private_data_export.collect_section_v1(v_owner,$query$select potok_private_data_export.pick_scalars_v1(to_jsonb(t),array['id','date','created_at','updated_at']) as item from public.workout_days t where t.user_id=$1$query$));
 v_sections:=v_sections||jsonb_build_object('workout_entries',potok_private_data_export.collect_section_v1(v_owner,$query$select potok_private_data_export.pick_scalars_v1(to_jsonb(t),array['id','workout_day_id','sets','reps','weight','metric_type','base_unit','display_unit','display_amount','exercise_name_snapshot','exercise_category_name_snapshot','created_at','updated_at','completed_at']) || jsonb_build_object('exercise_name',coalesce(nullif(to_jsonb(t)->>'exercise_name_snapshot',''),e.name)) item from public.workout_entries t join public.workout_days d on d.id=t.workout_day_id and d.user_id=$1 left join public.exercises e on e.id=t.exercise_id and (e.is_custom=false or e.created_by_user_id=$1) where t.deleted_at is null$query$));
 v_sections:=v_sections||jsonb_build_object('planned_workouts',potok_private_data_export.collect_section_v1(v_owner,$query$select potok_private_data_export.pick_scalars_v1(to_jsonb(t),array['id','workout_day_id','sets','reps','weight','metric_type','base_unit','display_unit','display_amount','exercise_name_snapshot','exercise_category_name_snapshot','created_at','updated_at','completed_at']) || jsonb_build_object('exercise_name',coalesce(nullif(to_jsonb(t)->>'exercise_name_snapshot',''),e.name)) item from public.workout_planned_entries t join public.workout_days d on d.id=t.workout_day_id and d.user_id=$1 left join public.exercises e on e.id=t.exercise_id and (e.is_custom=false or e.created_by_user_id=$1) where t.deleted_at is null$query$));
 v_sections:=v_sections||jsonb_build_object('workout_day_notes',potok_private_data_export.collect_section_v1(v_owner,$query$select potok_private_data_export.pick_scalars_v1(to_jsonb(t),array['text','created_at','updated_at']) || jsonb_build_object('workout_day_id',d.id) item from public.workout_day_notes t left join public.workout_days d on d.id=t.workout_day_id and d.user_id=$1 where t.user_id=$1$query$));
 v_sections:=v_sections||jsonb_build_object('workout_entry_notes',potok_private_data_export.collect_section_v1(v_owner,$query$select potok_private_data_export.pick_scalars_v1(to_jsonb(t),array['text','created_at','updated_at']) || jsonb_build_object('workout_entry_id',e.id) item from public.workout_entry_notes t left join (public.workout_entries e join public.workout_days d on d.id=e.workout_day_id and d.user_id=$1) on e.id=t.workout_entry_id and e.deleted_at is null where t.user_id=$1$query$));
 v_sections:=v_sections||jsonb_build_object('personal_exercises',potok_private_data_export.collect_section_v1(v_owner,$query$select potok_private_data_export.pick_scalars_v1(to_jsonb(t),array['name','description','archived_at','created_at','updated_at']) as item from public.exercises t where t.created_by_user_id=$1 and t.is_custom=true$query$));
 v_sections:=v_sections||jsonb_build_object('measurements',potok_private_data_export.collect_section_v1(v_owner,$query$select potok_private_data_export.pick_scalars_v1(to_jsonb(t),array['updated_at']) || jsonb_build_object('values',potok_private_data_export.pick_array_v1(t.measurements,array['name','value'])) as item from public.user_measurements t where t.user_id=$1$query$));
 v_sections:=v_sections||jsonb_build_object('measurement_history',potok_private_data_export.collect_section_v1(v_owner,$query$select potok_private_data_export.pick_scalars_v1(to_jsonb(t),array['date','day','created_at']) || jsonb_build_object('values',potok_private_data_export.pick_array_v1(t.measurements,array['name','value'])) as item from public.measurement_history t where t.user_id=$1$query$));
 v_sections:=v_sections||jsonb_build_object('progress_photo_metadata',potok_private_data_export.collect_section_v1(v_owner,$query$select potok_private_data_export.pick_scalars_v1(to_jsonb(t),array['day','slot','created_at','updated_at']) as item from public.measurement_photo_assets t where t.user_id=$1$query$));
 v_sections:=v_sections||jsonb_build_object('exercise_media_metadata',potok_private_data_export.collect_section_v1(v_owner,$query$select potok_private_data_export.pick_scalars_v1(to_jsonb(t),array['workout_date','file_type','created_at']) as item from public.user_exercise_media t where t.user_id=$1$query$));
 v_sections:=v_sections||jsonb_build_object('habits',potok_private_data_export.collect_section_v1(v_owner,$query$select potok_private_data_export.pick_scalars_v1(to_jsonb(t),array['id','title','description','frequency','created_at','is_active']) as item from public.habits t where t.user_id=$1$query$));
 v_sections:=v_sections||jsonb_build_object('habit_history',potok_private_data_export.collect_section_v1(v_owner,$query$select potok_private_data_export.pick_scalars_v1(to_jsonb(t),array['date','completed','created_at']) || jsonb_build_object('habit_id',h.id) item from public.habit_logs t left join public.habits h on h.id=t.habit_id and h.user_id=$1 where t.user_id=$1$query$));
 v_sections:=v_sections||jsonb_build_object('support_cases',potok_private_data_export.collect_section_v1(v_owner,$query$select potok_private_data_export.pick_scalars_v1(to_jsonb(t),array['id','category','subject','status','created_at','updated_at']) as item from potok_private_support.cases_v1 t where t.owner_id=$1$query$));
 v_sections:=v_sections||jsonb_build_object('support_messages',potok_private_data_export.collect_section_v1(v_owner,$query$select jsonb_build_object('case_id',t.case_id,'author',t.author,'body',t.body,'created_at',t.created_at) item from potok_private_support.messages_v1 t join potok_private_support.cases_v1 c on c.id=t.case_id and c.owner_id=$1$query$));
 -- Bounded total response; over-budget sections are marked instead of hiding data loss.
 -- Refuse the full download if even bounded metadata cannot be returned.
 if octet_length(v_sections::text)>8000000 then raise exception 'export_limit' using errcode='54000'; end if;
 return jsonb_build_object('version',1,'ownerId',v_owner,'generatedAt',statement_timestamp(),
  'status',case when exists(select 1 from jsonb_each(v_sections) s where s.value->>'status'<>'ready') then 'partial' else 'ready' end,
  'sections',v_sections);
end $$;

create function public.export_own_free_data_v1() returns jsonb
language sql stable security invoker set search_path='' as $$
 select potok_private_data_export.read_own_free_data_v1()
$$;
revoke all on all functions in schema potok_private_data_export from public,anon,authenticated,service_role;
revoke all on function public.export_own_free_data_v1() from public,anon,authenticated,service_role;
grant execute on function potok_private_data_export.read_own_free_data_v1(),public.export_own_free_data_v1() to authenticated;
commit;
