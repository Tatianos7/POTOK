-- CANDIDATE ONLY. Exact Staging private Free shapes reviewed 2026-12-21.
-- Does not authorize hosted execution, legal retention, actual provider storage
-- deletion, or application-wide write fencing. Existing protected direct owner
-- channel is retained for profile deletion. No DELETE on storage.objects.
-- Replacing reviewed existing functions must never accidentally create a
-- new publicly executable endpoint on another environment.
do $$ begin
 if to_regprocedure('public.recipe_ingredients_recompute_trigger()') is null
 or to_regprocedure('potok_private_catalog_intake.submit_offer_v1(jsonb)') is null then raise exception 'RETIREMENT_FREE_EXISTING_FUNCTION_REQUIRED';end if;
end $$;
create table potok_closure.retirement_free_jobs_v1(
 account_id uuid primary key references potok_closure.retirement_fences_v1(account_id) on delete restrict,
 closure_key uuid not null unique,
 plan_digest text not null check(plan_digest ~ '^[0-9a-f]{64}$'),
 authorization_digest text not null check(authorization_digest ~ '^[0-9a-f]{64}$'),
 backup_ledger_digest text not null check(backup_ledger_digest ~ '^[0-9a-f]{64}$'),
 independent_anchor_digest text not null check(independent_anchor_digest ~ '^[0-9a-f]{64}$'),
 writer_fence_digest text not null check(writer_fence_digest ~ '^[0-9a-f]{64}$'),
 reviewed_private_policy_digest text not null check(reviewed_private_policy_digest ~ '^[0-9a-f]{64}$'),
 reviewed_support_policy_digest text not null check(reviewed_support_policy_digest ~ '^[0-9a-f]{64}$'),
 legal_hold_clear_digest text not null check(legal_hold_clear_digest ~ '^[0-9a-f]{64}$'),
 storage_absence_digest text not null check(storage_absence_digest ~ '^[0-9a-f]{64}$'),
 cross_reference_review_digest text not null check(cross_reference_review_digest ~ '^[0-9a-f]{64}$'),
 expected_counts jsonb not null check(jsonb_typeof(expected_counts)='object'),
 state text not null default 'PENDING' check(state in ('PENDING','RUNNING_PRE','PRE_DONE','RUNNING_POST','VERIFIED')),
 result_counts jsonb,
 check((state='VERIFIED')=(result_counts is not null))
);
alter table potok_closure.retirement_free_jobs_v1 enable row level security;
revoke all on potok_closure.retirement_free_jobs_v1 from public,anon,authenticated,service_role;

create function potok_closure.assert_free_fk_graph_v1() returns void language plpgsql security definer set search_path='pg_catalog' as $$
begin
 if exists(
 with expected(relation,referenced,conname,definition) as(values
 ('potok_recipe_capture_v1.diary_entries','public.food_diary_entries','diary_entries_entry_id_fkey','FOREIGN KEY (entry_id) REFERENCES food_diary_entries(id) ON DELETE CASCADE'),
 ('public.exercise_muscles','public.exercises','exercise_muscles_exercise_id_fkey','FOREIGN KEY (exercise_id) REFERENCES exercises(id) ON DELETE CASCADE'),
 ('public.exercises','public.exercises','exercises_canonical_exercise_id_fkey','FOREIGN KEY (canonical_exercise_id) REFERENCES exercises(id) ON DELETE RESTRICT'),
 ('public.favorite_recipes','public.recipes','favorite_recipes_recipe_id_fkey','FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE'),
 ('public.habit_logs','public.habits','habit_logs_habit_id_fkey','FOREIGN KEY (habit_id) REFERENCES habits(id) ON DELETE CASCADE'),
 ('public.recipe_collections','public.recipes','recipe_collections_recipe_id_fkey','FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE'),
 ('public.recipe_ingredients','public.recipes','recipe_ingredients_recipe_id_fkey','FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE'),
 ('public.user_exercise_media','public.exercises','user_exercise_media_exercise_id_fkey','FOREIGN KEY (exercise_id) REFERENCES exercises(id) ON DELETE CASCADE'),
 ('public.user_exercise_media','public.workout_entries','user_exercise_media_workout_entry_id_fkey','FOREIGN KEY (workout_entry_id) REFERENCES workout_entries(id) ON DELETE SET NULL'),
 ('public.user_premium_plan_selections','public.user_goals','user_premium_plan_selections_user_goal_id_fkey','FOREIGN KEY (user_goal_id) REFERENCES user_goals(user_id) ON DELETE SET NULL'),
 ('public.workout_entries','public.exercises','workout_entries_exercise_id_fkey','FOREIGN KEY (exercise_id) REFERENCES exercises(id) ON DELETE RESTRICT'),
 ('public.workout_entries','public.workout_days','workout_entries_workout_day_id_fkey','FOREIGN KEY (workout_day_id) REFERENCES workout_days(id) ON DELETE CASCADE'),
 ('public.workout_planned_entries','public.exercises','workout_planned_entries_exercise_id_fkey','FOREIGN KEY (exercise_id) REFERENCES exercises(id) ON DELETE RESTRICT'),
 ('public.workout_planned_entries','public.workout_days','workout_planned_entries_workout_day_id_fkey','FOREIGN KEY (workout_day_id) REFERENCES workout_days(id) ON DELETE CASCADE'),
 ('potok_free_diary_v1.quantity_revisions','potok_free_diary_v1.forward_entries','quantity_revisions_entry_id_fkey','FOREIGN KEY (entry_id) REFERENCES potok_free_diary_v1.forward_entries(id) ON DELETE CASCADE'),
 ('potok_native_manual_v1.copy_receipts','potok_native_manual_v1.entries','copy_receipts_user_id_target_entry_id_fkey','FOREIGN KEY (user_id, target_entry_id) REFERENCES potok_native_manual_v1.entries(user_id, id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED'),
 ('potok_native_manual_v1.entries','potok_native_manual_v1.labels','entries_user_id_food_id_fkey','FOREIGN KEY (user_id, food_id) REFERENCES potok_native_manual_v1.labels(user_id, id) ON DELETE CASCADE'),
 ('potok_native_manual_v1.label_reuse_receipts','potok_native_manual_v1.entries','label_reuse_receipts_user_id_entry_id_fkey','FOREIGN KEY (user_id, entry_id) REFERENCES potok_native_manual_v1.entries(user_id, id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED'),
 ('potok_private_support.events_v1','potok_private_support.cases_v1','events_v1_case_id_fkey','FOREIGN KEY (case_id) REFERENCES potok_private_support.cases_v1(id) ON DELETE CASCADE'),
 ('potok_private_support.messages_v1','potok_private_support.cases_v1','messages_v1_case_id_fkey','FOREIGN KEY (case_id) REFERENCES potok_private_support.cases_v1(id) ON DELETE CASCADE')
 ), observed as(
 select ns.nspname::text||'.'||rel.relname::text,rn.nspname::text||'.'||ref.relname::text,c.conname::text,
 replace(pg_get_constraintdef(c.oid),'REFERENCES public.','REFERENCES ')
 from pg_constraint c join pg_class rel on rel.oid=c.conrelid join pg_namespace ns on ns.oid=rel.relnamespace
 join pg_class ref on ref.oid=c.confrelid join pg_namespace rn on rn.oid=ref.relnamespace
 where c.contype='f' and rn.nspname::text||'.'||ref.relname::text in ('potok_recipe_capture_v1.diary_entries','potok_recipe_capture_v1.attempts','public.food_diary_entries','potok_free_diary_v1.quantity_revisions','potok_free_diary_v1.forward_entries','potok_diary_metadata_v1.revisions','potok_native_manual_v1.copy_receipts','potok_native_manual_v1.label_reuse_receipts','potok_native_manual_v1.entries','potok_native_manual_v1.labels','public.favorite_products','public.favorite_recipes','public.recipe_collections','public.recipe_ingredients','public.recipes','public.user_exercise_media','public.workout_entries','public.workout_planned_entries','public.workout_days','public.exercise_muscles','public.exercises','public.measurement_photo_assets','public.measurement_photo_retirements','public.measurement_photo_history','public.measurement_photo_deletions','public.measurement_photo_album_revisions','public.measurement_history','public.user_measurements','public.habit_logs','public.habits','public.goal_trajectory','public.progress_trends','public.user_state','public.analytics_events','potok_private_admin.presence_v1','potok_private_support.messages_v1','potok_private_support.events_v1','potok_private_support.cases_v1','potok_private_support.staff_v1','public.user_profiles','public.user_goals')
 )
 (select * from expected except select * from observed) union all (select * from observed except select * from expected)
 ) then raise exception 'RETIREMENT_FREE_FK_DRIFT';end if;
end $$;

create function potok_closure.free_retirement_owner_v1(p_relation text,p_row jsonb) returns uuid
language plpgsql security definer set search_path='pg_catalog' as $$
declare a uuid;
begin
 case p_relation
 when 'potok_recipe_capture_v1.diary_entries' then a:=(p_row->>'user_id')::uuid;
 when 'potok_recipe_capture_v1.attempts' then a:=(p_row->>'user_id')::uuid;
 when 'public.food_diary_entries' then a:=(p_row->>'user_id')::uuid;
 when 'potok_free_diary_v1.quantity_revisions' then select owner_id into strict a from potok_free_diary_v1.forward_entries where id=(p_row->>'entry_id')::uuid;
 when 'potok_free_diary_v1.forward_entries' then a:=(p_row->>'owner_id')::uuid;
 when 'potok_diary_metadata_v1.revisions' then a:=(p_row->>'owner_id')::uuid;
 when 'potok_native_manual_v1.copy_receipts' then a:=(p_row->>'user_id')::uuid;
 when 'potok_native_manual_v1.label_reuse_receipts' then a:=(p_row->>'user_id')::uuid;
 when 'potok_native_manual_v1.entries' then a:=(p_row->>'user_id')::uuid;
 when 'potok_native_manual_v1.labels' then a:=(p_row->>'user_id')::uuid;
 when 'public.favorite_products' then a:=(p_row->>'user_id')::uuid;
 when 'public.favorite_recipes' then a:=(p_row->>'user_id')::uuid;
 when 'public.recipe_collections' then a:=(p_row->>'user_id')::uuid;
 when 'public.recipe_ingredients' then select user_id into strict a from public.recipes where id=(p_row->>'recipe_id')::uuid;
 when 'public.recipes' then a:=(p_row->>'user_id')::uuid;
 when 'public.user_exercise_media' then a:=(p_row->>'user_id')::uuid;
 when 'public.workout_entries' then select user_id into strict a from public.workout_days where id=(p_row->>'workout_day_id')::uuid;
 when 'public.workout_planned_entries' then select user_id into strict a from public.workout_days where id=(p_row->>'workout_day_id')::uuid;
 when 'public.workout_days' then a:=(p_row->>'user_id')::uuid;
 when 'public.exercise_muscles' then select created_by_user_id into strict a from public.exercises where id=(p_row->>'exercise_id')::uuid;
 when 'public.exercises' then a:=(p_row->>'created_by_user_id')::uuid;
 when 'public.measurement_photo_assets' then a:=(p_row->>'user_id')::uuid;
 when 'public.measurement_photo_retirements' then a:=(p_row->>'user_id')::uuid;
 when 'public.measurement_photo_history' then a:=(p_row->>'user_id')::uuid;
 when 'public.measurement_photo_deletions' then a:=(p_row->>'user_id')::uuid;
 when 'public.measurement_photo_album_revisions' then a:=(p_row->>'user_id')::uuid;
 when 'public.measurement_history' then a:=(p_row->>'user_id')::uuid;
 when 'public.user_measurements' then a:=(p_row->>'user_id')::uuid;
 when 'public.habit_logs' then a:=(p_row->>'user_id')::uuid;
 when 'public.habits' then a:=(p_row->>'user_id')::uuid;
 when 'public.goal_trajectory' then a:=(p_row->>'user_id')::uuid;
 when 'public.progress_trends' then a:=(p_row->>'user_id')::uuid;
 when 'public.user_state' then a:=(p_row->>'user_id')::uuid;
 when 'public.analytics_events' then a:=(p_row->>'user_id')::uuid;
 when 'potok_private_admin.presence_v1' then a:=(p_row->>'user_id')::uuid;
 when 'potok_private_support.messages_v1' then select owner_id into strict a from potok_private_support.cases_v1 where id=(p_row->>'case_id')::uuid;
 when 'potok_private_support.events_v1' then select owner_id into strict a from potok_private_support.cases_v1 where id=(p_row->>'case_id')::uuid;
 when 'potok_private_support.cases_v1' then a:=(p_row->>'owner_id')::uuid;
 when 'potok_private_support.staff_v1' then a:=(p_row->>'account_id')::uuid;
 when 'public.user_profiles' then a:=(p_row->>'user_id')::uuid;
 when 'public.user_goals' then a:=(p_row->>'user_id')::uuid;
 else raise exception 'RETIREMENT_FREE_UNKNOWN_RELATION';end case;
 -- Shared exercise rows and anonymous analytics may have no owner. This is
 -- not a permission grant; the original RLS/ACL remain authoritative.
 if a is null and p_relation not in ('public.exercises','public.exercise_muscles','public.analytics_events') then raise exception 'RETIREMENT_FREE_OWNER_UNKNOWN';end if;
 return a;
end $$;

create function potok_closure.guard_free_retirement_write_v1() returns trigger
language plpgsql security definer set search_path='pg_catalog' as $$
declare a uuid;b uuid;
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'READ_COMMITTED_TRANSACTION_REQUIRED';end if;
 a:=potok_closure.free_retirement_owner_v1(tg_table_schema||'.'||tg_table_name,to_jsonb(new));
 if tg_op='UPDATE' then
  b:=potok_closure.free_retirement_owner_v1(tg_table_schema||'.'||tg_table_name,to_jsonb(old));
  if a is distinct from b then raise exception 'RETIREMENT_FREE_OWNER_CHANGED';end if;
 end if;
 if a is not null then
  perform pg_advisory_xact_lock(hashtextextended('potok-closure-v1:'||a::text,0));
  if exists(select 1 from potok_closure.retirement_fences_v1 where account_id=a) then raise exception 'RETIREMENT_FREE_WRITE_FENCED' using errcode='42501';end if;
 end if;
 return new;
end $$;
create function potok_closure.guard_free_retirement_delete_v1() returns trigger
language plpgsql security definer set search_path='pg_catalog' as $$
declare a uuid;
begin
 begin
  a:=potok_closure.free_retirement_owner_v1(tg_table_schema||'.'||tg_table_name,to_jsonb(old));
 exception when no_data_found then
  -- Parent has already gone in an existing, authorized FK CASCADE. The
  -- parent's own guard checked its owner. Never accept a missing parent in
  -- a direct delete or in an unreviewed relationship.
  if pg_trigger_depth()>1 and (tg_table_schema||'.'||tg_table_name) in
   ('potok_free_diary_v1.quantity_revisions','public.recipe_ingredients','public.workout_entries','public.workout_planned_entries','public.exercise_muscles','potok_private_support.messages_v1','potok_private_support.events_v1') then return old;end if;
  raise;
 end;
 if a is null then return old;end if;
 perform pg_advisory_xact_lock(hashtextextended('potok-closure-v1:'||a::text,0));
 if exists(select 1 from potok_closure.retirement_fences_v1 where account_id=a)
 and not exists(select 1 from potok_closure.retirement_free_jobs_v1 j join potok_closure.retirement_fences_v1 f on f.account_id=j.account_id and f.closure_key=j.closure_key
 where j.account_id=a and j.state in ('RUNNING_PRE','RUNNING_POST') and f.state='FROZEN' and f.plan_digest=j.plan_digest and f.authorization_digest=j.authorization_digest and f.backup_ledger_digest=j.backup_ledger_digest)
 then raise exception 'RETIREMENT_FREE_DELETE_FENCED';end if;
 return old;
end $$;
create trigger retirement_free_write_fence_v1 before insert or update on potok_recipe_capture_v1.diary_entries for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on potok_recipe_capture_v1.diary_entries for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on potok_recipe_capture_v1.attempts for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on potok_recipe_capture_v1.attempts for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on public.food_diary_entries for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on public.food_diary_entries for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on potok_free_diary_v1.quantity_revisions for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on potok_free_diary_v1.quantity_revisions for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on potok_free_diary_v1.forward_entries for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on potok_free_diary_v1.forward_entries for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on potok_diary_metadata_v1.revisions for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on potok_diary_metadata_v1.revisions for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on potok_native_manual_v1.copy_receipts for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on potok_native_manual_v1.copy_receipts for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on potok_native_manual_v1.label_reuse_receipts for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on potok_native_manual_v1.label_reuse_receipts for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on potok_native_manual_v1.entries for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on potok_native_manual_v1.entries for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on potok_native_manual_v1.labels for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on potok_native_manual_v1.labels for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on public.favorite_products for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on public.favorite_products for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on public.favorite_recipes for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on public.favorite_recipes for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on public.recipe_collections for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on public.recipe_collections for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on public.recipe_ingredients for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on public.recipe_ingredients for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on public.recipes for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on public.recipes for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on public.user_exercise_media for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on public.user_exercise_media for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on public.workout_entries for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on public.workout_entries for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on public.workout_planned_entries for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on public.workout_planned_entries for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on public.workout_days for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on public.workout_days for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on public.exercise_muscles for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on public.exercise_muscles for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on public.exercises for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on public.exercises for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on public.measurement_photo_assets for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on public.measurement_photo_assets for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on public.measurement_photo_retirements for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on public.measurement_photo_retirements for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on public.measurement_photo_history for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on public.measurement_photo_history for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on public.measurement_photo_deletions for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on public.measurement_photo_deletions for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on public.measurement_photo_album_revisions for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on public.measurement_photo_album_revisions for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on public.measurement_history for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on public.measurement_history for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on public.user_measurements for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on public.user_measurements for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on public.habit_logs for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on public.habit_logs for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on public.habits for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on public.habits for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on public.goal_trajectory for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on public.goal_trajectory for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on public.progress_trends for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on public.progress_trends for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on public.user_state for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on public.user_state for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on public.analytics_events for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on public.analytics_events for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on potok_private_admin.presence_v1 for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on potok_private_admin.presence_v1 for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on potok_private_support.messages_v1 for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on potok_private_support.messages_v1 for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on potok_private_support.events_v1 for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on potok_private_support.events_v1 for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on potok_private_support.cases_v1 for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on potok_private_support.cases_v1 for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on potok_private_support.staff_v1 for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on potok_private_support.staff_v1 for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on public.user_profiles for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on public.user_profiles for each row execute function potok_closure.guard_free_retirement_delete_v1();
create trigger retirement_free_write_fence_v1 before insert or update on public.user_goals for each row execute function potok_closure.guard_free_retirement_write_v1();
create trigger retirement_free_delete_fence_v1 before delete on public.user_goals for each row execute function potok_closure.guard_free_retirement_delete_v1();

-- Preserve the exact existing recipe recompute code. During protected direct
-- postgres closure only, skip recomputation of the very recipe that this same
-- atomic transaction must delete. No broad trigger disablement or bypass;
-- ordinary deletes and all insert/update retain existing recompute behavior.
CREATE OR REPLACE FUNCTION public.recipe_ingredients_recompute_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
declare
  v_target_recipe_id uuid;
  v_target_recipe_ids uuid[];
  v_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
  v_uid uuid := auth.uid();
begin
  if tg_op = 'DELETE' and SESSION_USER='postgres' and CURRENT_USER='postgres' then
    if exists(select 1 from public.recipes r join potok_closure.retirement_free_jobs_v1 j on j.account_id=r.user_id join potok_closure.retirement_fences_v1 f on f.account_id=j.account_id and f.closure_key=j.closure_key
      where r.id=old.recipe_id and j.state='RUNNING_PRE' and f.state='FROZEN' and f.plan_digest=j.plan_digest and f.authorization_digest=j.authorization_digest and f.backup_ledger_digest=j.backup_ledger_digest) then return old;end if;
  end if;
  if tg_op = 'DELETE' then
    v_target_recipe_ids := array[old.recipe_id];
  elsif tg_op = 'UPDATE' then
    v_target_recipe_ids := array[old.recipe_id, new.recipe_id];
  else
    v_target_recipe_ids := array[new.recipe_id];
  end if;

  for v_target_recipe_id in
    select distinct recipe_id
    from unnest(v_target_recipe_ids) as t(recipe_id)
    where recipe_id is not null
  loop
    begin
      perform public.recompute_recipe_totals(v_target_recipe_id);
    exception
      when others then
        if sqlerrm = 'recipe_has_no_ingredients' then
          update public.recipes
          set
            total_calories = 0,
            protein = 0,
            fat = 0,
            carbs = 0,
            fiber = 0,
            updated_at = now()
          where id = v_target_recipe_id
            and (v_role = 'service_role' or user_id = v_uid);
        else
          raise;
        end if;
    end;
  end loop;

  if tg_op = 'DELETE' then
    return old;
  end if;

  return new;
end;
$function$
 ;

-- Current exact quota pseudonym formula from Staging submit_offer_v1. No salt,
-- hash/token or owner data is returned. A rotated historical salt cannot be
-- inferred: reviewed scope must explicitly establish historical retention.
CREATE OR REPLACE FUNCTION potok_private_catalog_intake.submit_offer_v1(p_product jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  owner_id uuid := auth.uid();
  bucket date := (statement_timestamp() at time zone 'UTC')::date;
  quota_token text;
  accepted jsonb;
  used_slots smallint;
begin
  if owner_id is null then
    raise exception 'authentication required' using errcode='42501';
  end if;
  -- Same owner lock as closure; stale access JWT must not recreate quota.
  if current_setting('transaction_isolation')<>'read committed' then raise exception 'READ_COMMITTED_TRANSACTION_REQUIRED';end if;
  perform pg_advisory_xact_lock(hashtextextended('potok-closure-v1:'||owner_id::text,0));
  if exists(select 1 from potok_closure.retirement_fences_v1 where account_id=owner_id) then raise exception 'RETIREMENT_FREE_QUOTA_FENCED' using errcode='42501';end if;
  accepted := potok_private_catalog_intake.normalize_offer_v2(p_product);
  select encode(sha256(convert_to(salt::text||':'||bucket::text||':'||owner_id::text,'UTF8')),'hex')
    into strict quota_token from potok_private_catalog_intake.quota_salt_v1;
  insert into potok_private_catalog_intake.daily_quota_v1 as q(day,token,used)
    values(bucket,quota_token,1)
    on conflict(day,token) do update set used=q.used+1 where q.used<20
    returning used into used_slots;
  if used_slots is null then
    raise exception 'daily product offer limit reached' using errcode='P0001';
  end if;
  insert into potok_private_catalog_intake.product_offers_v1(fingerprint,product)
    values(md5(accepted::text),accepted) on conflict(fingerprint) do nothing;
end;
$function$
;
create function potok_closure.free_cleanup_counts_v1(p_account uuid) returns jsonb language sql security definer set search_path='pg_catalog' as $$
select jsonb_object_agg(relation,n) from (
select 'potok_recipe_capture_v1.diary_entries'::text relation,count(*) n from potok_recipe_capture_v1.diary_entries r where r.user_id=p_account
union all
select 'potok_recipe_capture_v1.attempts'::text relation,count(*) n from potok_recipe_capture_v1.attempts r where r.user_id=p_account
union all
select 'public.food_diary_entries'::text relation,count(*) n from public.food_diary_entries r where r.user_id=p_account
union all
select 'potok_free_diary_v1.quantity_revisions'::text relation,count(*) n from potok_free_diary_v1.quantity_revisions r where r.entry_id in(select id from potok_free_diary_v1.forward_entries where owner_id=p_account)
union all
select 'potok_free_diary_v1.forward_entries'::text relation,count(*) n from potok_free_diary_v1.forward_entries r where r.owner_id=p_account
union all
select 'potok_diary_metadata_v1.revisions'::text relation,count(*) n from potok_diary_metadata_v1.revisions r where r.owner_id=p_account
union all
select 'potok_native_manual_v1.copy_receipts'::text relation,count(*) n from potok_native_manual_v1.copy_receipts r where r.user_id=p_account
union all
select 'potok_native_manual_v1.label_reuse_receipts'::text relation,count(*) n from potok_native_manual_v1.label_reuse_receipts r where r.user_id=p_account
union all
select 'potok_native_manual_v1.entries'::text relation,count(*) n from potok_native_manual_v1.entries r where r.user_id=p_account
union all
select 'potok_native_manual_v1.labels'::text relation,count(*) n from potok_native_manual_v1.labels r where r.user_id=p_account
union all
select 'public.favorite_products'::text relation,count(*) n from public.favorite_products r where r.user_id=p_account
union all
select 'public.favorite_recipes'::text relation,count(*) n from public.favorite_recipes r where r.user_id=p_account
union all
select 'public.recipe_collections'::text relation,count(*) n from public.recipe_collections r where r.user_id=p_account
union all
select 'public.recipe_ingredients'::text relation,count(*) n from public.recipe_ingredients r where r.recipe_id in(select id from public.recipes where user_id=p_account)
union all
select 'public.recipes'::text relation,count(*) n from public.recipes r where r.user_id=p_account
union all
select 'public.user_exercise_media'::text relation,count(*) n from public.user_exercise_media r where r.user_id=p_account
union all
select 'public.workout_entries'::text relation,count(*) n from public.workout_entries r where r.workout_day_id in(select id from public.workout_days where user_id=p_account)
union all
select 'public.workout_planned_entries'::text relation,count(*) n from public.workout_planned_entries r where r.workout_day_id in(select id from public.workout_days where user_id=p_account)
union all
select 'public.workout_days'::text relation,count(*) n from public.workout_days r where r.user_id=p_account
union all
select 'public.exercise_muscles'::text relation,count(*) n from public.exercise_muscles r where r.exercise_id in(select id from public.exercises where created_by_user_id=p_account)
union all
select 'public.exercises'::text relation,count(*) n from public.exercises r where r.created_by_user_id=p_account
union all
select 'public.measurement_photo_assets'::text relation,count(*) n from public.measurement_photo_assets r where r.user_id=p_account
union all
select 'public.measurement_photo_retirements'::text relation,count(*) n from public.measurement_photo_retirements r where r.user_id=p_account
union all
select 'public.measurement_photo_history'::text relation,count(*) n from public.measurement_photo_history r where r.user_id=p_account
union all
select 'public.measurement_photo_deletions'::text relation,count(*) n from public.measurement_photo_deletions r where r.user_id=p_account
union all
select 'public.measurement_photo_album_revisions'::text relation,count(*) n from public.measurement_photo_album_revisions r where r.user_id=p_account
union all
select 'public.measurement_history'::text relation,count(*) n from public.measurement_history r where r.user_id=p_account
union all
select 'public.user_measurements'::text relation,count(*) n from public.user_measurements r where r.user_id=p_account
union all
select 'public.habit_logs'::text relation,count(*) n from public.habit_logs r where r.user_id=p_account
union all
select 'public.habits'::text relation,count(*) n from public.habits r where r.user_id=p_account
union all
select 'public.goal_trajectory'::text relation,count(*) n from public.goal_trajectory r where r.user_id=p_account
union all
select 'public.progress_trends'::text relation,count(*) n from public.progress_trends r where r.user_id=p_account
union all
select 'public.user_state'::text relation,count(*) n from public.user_state r where r.user_id=p_account
union all
select 'public.analytics_events'::text relation,count(*) n from public.analytics_events r where r.user_id=p_account
union all
select 'potok_private_admin.presence_v1'::text relation,count(*) n from potok_private_admin.presence_v1 r where r.user_id=p_account
union all
select 'potok_private_support.messages_v1'::text relation,count(*) n from potok_private_support.messages_v1 r where r.case_id in(select id from potok_private_support.cases_v1 where owner_id=p_account)
union all
select 'potok_private_support.events_v1'::text relation,count(*) n from potok_private_support.events_v1 r where r.case_id in(select id from potok_private_support.cases_v1 where owner_id=p_account)
union all
select 'potok_private_support.cases_v1'::text relation,count(*) n from potok_private_support.cases_v1 r where r.owner_id=p_account
union all
select 'potok_private_support.staff_v1'::text relation,count(*) n from potok_private_support.staff_v1 r where r.account_id=p_account
union all
select 'public.user_profiles'::text relation,count(*) n from public.user_profiles r where r.user_id=p_account
union all
select 'public.user_goals'::text relation,count(*) n from public.user_goals r where r.user_id=p_account
union all
select 'potok_private_catalog_intake.daily_quota_v1',count(*) from potok_private_catalog_intake.daily_quota_v1 r
 where exists(select 1 from potok_private_catalog_intake.quota_salt_v1 s where r.token=encode(sha256(convert_to(s.salt::text||':'||r.day::text||':'||p_account::text,'UTF8')),'hex'))
) q $$;

-- Can be invoked by the protected operator BEFORE provider Storage deletion
-- as well as inside cleanup. Detects known foreign references without returning
-- another owner's contents, paths or IDs. Other JSON/legacy and provider
-- paths still require reviewed cross_reference_review_digest.
create function potok_closure.assert_free_cross_owner_empty_v1(p_account uuid,p_closure_key uuid) returns void
language plpgsql security definer set search_path='pg_catalog' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended('potok-closure-v1:'||p_account::text,0));
 if not exists(select 1 from potok_closure.retirement_fences_v1 where account_id=p_account and closure_key=p_closure_key and state='FROZEN') then raise exception 'RETIREMENT_FREE_FENCE_REQUIRED';end if;
 perform potok_closure.assert_free_fk_graph_v1();
 if (select count(*) from potok_private_catalog_intake.quota_salt_v1)<>1 then raise exception 'RETIREMENT_FREE_QUOTA_SALT_UNREVIEWED';end if;
 -- Prevent even known CASCADE/SET NULL effects on another user's records.
 if exists(select 1 from public.favorite_recipes f join public.recipes r on r.id=f.recipe_id where r.user_id=p_account and f.user_id is distinct from p_account)
 or exists(select 1 from public.recipe_collections c join public.recipes r on r.id=c.recipe_id where r.user_id=p_account and c.user_id is distinct from p_account)
 or exists(select 1 from public.habit_logs l join public.habits h on h.id=l.habit_id where (h.user_id=p_account or l.user_id=p_account) and l.user_id is distinct from h.user_id)
 or exists(select 1 from potok_recipe_capture_v1.diary_entries c join public.food_diary_entries d on d.id=c.entry_id where (d.user_id=p_account or c.user_id=p_account) and c.user_id is distinct from d.user_id)
 or exists(select 1 from potok_recipe_capture_v1.diary_entries c join public.food_diary_entries d on d.id=c.origin_entry_id where d.user_id=p_account and c.user_id is distinct from p_account)
 or exists(select 1 from public.user_exercise_media m join public.workout_entries e on e.id=m.workout_entry_id join public.workout_days d on d.id=e.workout_day_id where (d.user_id=p_account or m.user_id=p_account) and m.user_id is distinct from d.user_id)
 or exists(select 1 from public.workout_entries e join public.workout_days d on d.id=e.workout_day_id where e.deleted_by_user_id=p_account and d.user_id is distinct from p_account)
 or exists(select 1 from public.workout_planned_entries e join public.workout_days d on d.id=e.workout_day_id where e.deleted_by_user_id=p_account and d.user_id is distinct from p_account)
 or exists(select 1 from public.workout_entries e join public.workout_days d on d.id=e.workout_day_id join public.exercises x on x.id=e.exercise_id where x.created_by_user_id=p_account and d.user_id is distinct from p_account)
 or exists(select 1 from public.workout_planned_entries e join public.workout_days d on d.id=e.workout_day_id join public.exercises x on x.id=e.exercise_id where x.created_by_user_id=p_account and d.user_id is distinct from p_account)
 or exists(select 1 from public.user_exercise_media m join public.exercises x on x.id=m.exercise_id where x.created_by_user_id=p_account and m.user_id is distinct from p_account)
 or exists(select 1 from public.exercises x join public.exercises y on y.id=x.canonical_exercise_id where y.created_by_user_id=p_account and x.created_by_user_id is distinct from p_account)
 or exists(select 1 from public.exercises where created_by_user_id=p_account and is_custom is distinct from true)
 or exists(select 1 from public.user_premium_plan_selections s where s.user_goal_id=p_account and s.user_id is distinct from p_account)
 or exists(select 1 from potok_native_manual_v1.copy_receipts c join potok_native_manual_v1.entries e on e.id=c.source_entry_id where e.user_id=p_account and c.user_id is distinct from p_account and not exists(select 1 from potok_native_manual_v1.entries own where own.user_id=c.user_id and own.id=c.source_entry_id))
 or exists(select 1 from potok_private_support.cases_v1 c where c.assignee_id=p_account and c.owner_id is distinct from p_account)
 or exists(select 1 from potok_private_support.events_v1 e join potok_private_support.cases_v1 c on c.id=e.case_id where e.actor_id=p_account and c.owner_id is distinct from p_account)
 then raise exception 'RETIREMENT_FREE_CROSS_OWNER_REFERENCE';end if;
 if exists(select 1 from potok_private_admin.catalog_audit_v1 where admin_id=p_account)
 or exists(select 1 from potok_private_catalog_intake.product_offers_v1 where reviewed_by=p_account)
 then raise exception 'RETIREMENT_FREE_LINKED_ADMIN_EVIDENCE';end if;
 -- B photo URL/path still pointing to A must block BEFORE physical removal.
 if exists(select 1 from public.measurement_photo_assets where user_id is distinct from p_account and (position(p_account::text in storage_path)>0 or position(p_account::text in thumb_path)>0))
 or exists(select 1 from public.measurement_photo_retirements where user_id is distinct from p_account and position(p_account::text in object_path)>0)
 or exists(select 1 from public.measurement_history r where user_id is distinct from p_account and (position(p_account::text in to_jsonb(r.photos)::text)>0 or position(p_account::text in to_jsonb(r.additional_photos)::text)>0))
 or exists(select 1 from public.measurement_photo_history r where user_id is distinct from p_account and (position(p_account::text in to_jsonb(r.photos)::text)>0 or position(p_account::text in to_jsonb(r.additional_photos)::text)>0))
 or exists(select 1 from public.user_measurements r where user_id is distinct from p_account and (position(p_account::text in to_jsonb(r.photos)::text)>0 or position(p_account::text in to_jsonb(r.additional_photos)::text)>0))
 or exists(select 1 from public.user_exercise_media where user_id is distinct from p_account and position(p_account::text in file_path)>0)
 or exists(select 1 from public.recipes where user_id is distinct from p_account and position(p_account::text in image::text)>0)
 or exists(select 1 from public.user_profiles where user_id is distinct from p_account and position(p_account::text in avatar_url)>0)
 then raise exception 'RETIREMENT_FREE_CROSS_OWNER_MEDIA_REFERENCE';end if;
 -- Fixed private identity and known JSON paths, not a generic data export.
 if exists(
 with private_ids(id) as(
 select id from public.recipes where user_id=p_account union
 select id from public.exercises where created_by_user_id=p_account union
 select id from public.workout_days where user_id=p_account union
 select e.id from public.workout_entries e join public.workout_days d on d.id=e.workout_day_id where d.user_id=p_account union
 select id from public.food_diary_entries where user_id=p_account union
 select id from potok_native_manual_v1.entries where user_id=p_account union
 select id from potok_native_manual_v1.labels where user_id=p_account union
 select id from potok_free_diary_v1.forward_entries where owner_id=p_account
 ), foreign_payloads(value) as(
 select ingredients::text from public.recipes where user_id is distinct from p_account union all
 select snapshot::text from potok_recipe_capture_v1.diary_entries where user_id is distinct from p_account union all
 select intent::text from potok_recipe_capture_v1.attempts where user_id is distinct from p_account union all
 select result::text from potok_recipe_capture_v1.attempts where user_id is distinct from p_account union all
 select snapshot::text from potok_free_diary_v1.forward_entries where owner_id is distinct from p_account union all
 select q.snapshot::text from potok_free_diary_v1.quantity_revisions q join potok_free_diary_v1.forward_entries f on f.id=q.entry_id where f.owner_id is distinct from p_account union all
 select metadata::text from public.analytics_events where user_id is distinct from p_account union all
 select diagnostics::text from potok_private_support.cases_v1 where owner_id is distinct from p_account
 )
 select 1 from private_ids i cross join foreign_payloads p where position(i.id::text in p.value)>0
 ) then raise exception 'RETIREMENT_FREE_CROSS_OWNER_JSON_REFERENCE';end if;
end $$;

create function potok_closure.remove_private_free_v1(p_account uuid,p_closure_key uuid,p_plan_digest text,p_phase text) returns jsonb
language plpgsql security definer set search_path='pg_catalog' as $$
declare f potok_closure.retirement_fences_v1%rowtype;j potok_closure.retirement_free_jobs_v1%rowtype; actual jsonb; goal_count bigint;
begin
 -- Exact existing profile entitlement guard requires direct postgres owner
 -- channel, not an ordinary Supabase RPC or service key. No new role grant.
 if SESSION_USER<>'postgres' or CURRENT_USER<>'postgres' then raise exception 'RETIREMENT_FREE_OWNER_CHANNEL_REQUIRED';end if;
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'READ_COMMITTED_TRANSACTION_REQUIRED';end if;
 if p_phase not in ('PRE','POST') then raise exception 'RETIREMENT_FREE_PHASE_INVALID';end if;
 perform pg_advisory_xact_lock(hashtextextended('potok-entitlement-v2:'||p_account::text||':admin',0));
 perform 1 from auth.users where id=p_account for share;
 perform pg_advisory_xact_lock(hashtextextended('potok-closure-v1:'||p_account::text,0));
 select * into strict f from potok_closure.retirement_fences_v1 where account_id=p_account and closure_key=p_closure_key for update;
 select * into strict j from potok_closure.retirement_free_jobs_v1 where account_id=p_account and closure_key=p_closure_key for update;
 if f.state<>'FROZEN' or f.plan_digest is distinct from p_plan_digest or j.plan_digest<>f.plan_digest or j.authorization_digest<>f.authorization_digest or j.backup_ledger_digest<>f.backup_ledger_digest then raise exception 'RETIREMENT_FREE_BINDING_MISMATCH';end if;
 if exists(select 1 from auth.sessions where user_id=p_account) or exists(select 1 from auth.refresh_tokens where user_id=p_account::text) then raise exception 'RETIREMENT_FREE_ACTIVE_SESSION';end if;
 if not exists(select 1 from potok_closure.retirement_policy_approvals_v1 p where p.account_id=p_account and p.closure_key=p_closure_key and p.category='private_free' and p.decision='ERASE_APPROVED' and p.policy_digest=j.reviewed_private_policy_digest and p.authorization_digest=f.authorization_digest)
 then raise exception 'RETIREMENT_FREE_POLICY_REQUIRED';end if;
 if exists(select 1 from potok_private_support.cases_v1 where owner_id=p_account) or exists(select 1 from potok_private_support.staff_v1 where account_id=p_account) then
  if not exists(select 1 from potok_closure.retirement_policy_approvals_v1 p where p.account_id=p_account and p.closure_key=p_closure_key and p.category='support_billing_provider' and p.decision='ERASE_APPROVED' and p.policy_digest=j.reviewed_support_policy_digest and p.authorization_digest=f.authorization_digest)
  then raise exception 'RETIREMENT_SUPPORT_POLICY_REQUIRED';end if;
 end if;
 perform potok_closure.assert_free_cross_owner_empty_v1(p_account,p_closure_key);
 -- Actual Storage metadata zero readback is additional proof, never a
 -- substitute for prior provider Storage.remove and signed URL verification.
 if exists(select 1 from storage.objects where owner=p_account or owner_id=p_account::text or split_part(name,'/',1)=p_account::text or (split_part(name,'/',1)='user' and split_part(name,'/',2)=p_account::text))
 then raise exception 'RETIREMENT_FREE_STORAGE_NOT_EMPTY';end if;
 actual:=potok_closure.free_cleanup_counts_v1(p_account);
 if j.state='VERIFIED' then
  if exists(select 1 from jsonb_each_text(actual) where value<>'0') then raise exception 'RETIREMENT_FREE_READBACK_CHANGED';end if;
  return to_jsonb(j);
 end if;
 if p_phase='PRE' and j.state='PRE_DONE' then
  if exists(select 1 from jsonb_each_text(actual) where key<>'public.user_goals' and value<>'0') or actual->'public.user_goals' is distinct from j.expected_counts->'public.user_goals' then raise exception 'RETIREMENT_FREE_PRE_READBACK_CHANGED';end if;
  return to_jsonb(j);
 end if;
 if p_phase='PRE' then
  if j.state<>'PENDING' or actual is distinct from j.expected_counts then raise exception 'RETIREMENT_FREE_PLAN_CHANGED';end if;
  update potok_closure.retirement_free_jobs_v1 set state='RUNNING_PRE' where account_id=p_account and closure_key=p_closure_key;
  delete from potok_recipe_capture_v1.diary_entries r where r.user_id=p_account;
  delete from potok_recipe_capture_v1.attempts r where r.user_id=p_account;
  delete from public.food_diary_entries r where r.user_id=p_account;
  delete from potok_free_diary_v1.quantity_revisions r where r.entry_id in(select id from potok_free_diary_v1.forward_entries where owner_id=p_account);
  delete from potok_free_diary_v1.forward_entries r where r.owner_id=p_account;
  delete from potok_diary_metadata_v1.revisions r where r.owner_id=p_account;
  delete from potok_native_manual_v1.copy_receipts r where r.user_id=p_account;
  delete from potok_native_manual_v1.label_reuse_receipts r where r.user_id=p_account;
  delete from potok_native_manual_v1.entries r where r.user_id=p_account;
  delete from potok_native_manual_v1.labels r where r.user_id=p_account;
  delete from public.favorite_products r where r.user_id=p_account;
  delete from public.favorite_recipes r where r.user_id=p_account;
  delete from public.recipe_collections r where r.user_id=p_account;
  delete from public.recipe_ingredients r where r.recipe_id in(select id from public.recipes where user_id=p_account);
  delete from public.recipes r where r.user_id=p_account;
  delete from public.user_exercise_media r where r.user_id=p_account;
  delete from public.workout_entries r where r.workout_day_id in(select id from public.workout_days where user_id=p_account);
  delete from public.workout_planned_entries r where r.workout_day_id in(select id from public.workout_days where user_id=p_account);
  delete from public.workout_days r where r.user_id=p_account;
  delete from public.exercise_muscles r where r.exercise_id in(select id from public.exercises where created_by_user_id=p_account);
  delete from public.exercises r where r.created_by_user_id=p_account;
  delete from public.measurement_photo_assets r where r.user_id=p_account;
  delete from public.measurement_photo_retirements r where r.user_id=p_account;
  delete from public.measurement_photo_history r where r.user_id=p_account;
  delete from public.measurement_photo_deletions r where r.user_id=p_account;
  delete from public.measurement_photo_album_revisions r where r.user_id=p_account;
  delete from public.measurement_history r where r.user_id=p_account;
  delete from public.user_measurements r where r.user_id=p_account;
  delete from public.habit_logs r where r.user_id=p_account;
  delete from public.habits r where r.user_id=p_account;
  delete from public.goal_trajectory r where r.user_id=p_account;
  delete from public.progress_trends r where r.user_id=p_account;
  delete from public.user_state r where r.user_id=p_account;
  delete from public.analytics_events r where r.user_id=p_account;
  delete from potok_private_admin.presence_v1 r where r.user_id=p_account;
  delete from potok_private_support.messages_v1 r where r.case_id in(select id from potok_private_support.cases_v1 where owner_id=p_account);
  delete from potok_private_support.events_v1 r where r.case_id in(select id from potok_private_support.cases_v1 where owner_id=p_account);
  delete from potok_private_support.cases_v1 r where r.owner_id=p_account;
  delete from potok_private_support.staff_v1 r where r.account_id=p_account;
  delete from public.user_profiles r where r.user_id=p_account;
  delete from potok_private_catalog_intake.daily_quota_v1 r
   where exists(select 1 from potok_private_catalog_intake.quota_salt_v1 s where r.token=encode(sha256(convert_to(s.salt::text||':'||r.day::text||':'||p_account::text,'UTF8')),'hex'));
  actual:=potok_closure.free_cleanup_counts_v1(p_account);
  if exists(select 1 from jsonb_each_text(actual) where key<>'public.user_goals' and value<>'0') or actual->'public.user_goals' is distinct from j.expected_counts->'public.user_goals' then raise exception 'RETIREMENT_FREE_PRE_READBACK_NOT_EMPTY';end if;
  update potok_closure.retirement_free_jobs_v1 set state='PRE_DONE' where account_id=p_account and closure_key=p_closure_key returning * into j;
  return to_jsonb(j);
 end if;
 -- Goals are referenced by Premium selections. Never SET NULL or mutate
 -- them via cascade. The existing private nutrition scope must finish first.
 if j.state<>'PRE_DONE' or not exists(select 1 from potok_closure.retirement_nutrition_jobs_v1 n where n.account_id=p_account and n.closure_key=p_closure_key and n.state='VERIFIED' and n.plan_digest=f.plan_digest and n.authorization_digest=f.authorization_digest and n.backup_ledger_digest=f.backup_ledger_digest)
 or exists(select 1 from public.user_premium_plan_selections where user_goal_id=p_account)
 then raise exception 'RETIREMENT_FREE_NUTRITION_PREREQUISITE';end if;
 if exists(select 1 from jsonb_each_text(actual) where key<>'public.user_goals' and value<>'0') or actual->'public.user_goals' is distinct from j.expected_counts->'public.user_goals' then raise exception 'RETIREMENT_FREE_POST_PLAN_CHANGED';end if;
 update potok_closure.retirement_free_jobs_v1 set state='RUNNING_POST' where account_id=p_account and closure_key=p_closure_key;
 delete from public.user_goals where user_id=p_account;
 actual:=potok_closure.free_cleanup_counts_v1(p_account);
 if exists(select 1 from jsonb_each_text(actual) where value<>'0') then raise exception 'RETIREMENT_FREE_POST_READBACK_NOT_EMPTY';end if;
 update potok_closure.retirement_free_jobs_v1 set state='VERIFIED',result_counts=j.expected_counts where account_id=p_account and closure_key=p_closure_key returning * into j;
 return to_jsonb(j);
end $$;

create function potok_closure.assert_completed_free_cleanup_job_v1(p_account uuid,p_closure_key uuid,p_plan_digest text) returns void language plpgsql security definer set search_path='pg_catalog' as $$
begin
 if not exists(select 1 from potok_closure.retirement_free_jobs_v1 j join potok_closure.retirement_fences_v1 f on f.account_id=j.account_id and f.closure_key=j.closure_key
 where j.account_id=p_account and j.closure_key=p_closure_key and j.state='VERIFIED' and f.state in ('FROZEN','REGISTRATION_REMOVED') and f.plan_digest=p_plan_digest and j.plan_digest=f.plan_digest and j.authorization_digest=f.authorization_digest and j.backup_ledger_digest=f.backup_ledger_digest)
 or exists(select 1 from jsonb_each_text(potok_closure.free_cleanup_counts_v1(p_account)) where value<>'0') then raise exception 'RETIREMENT_FREE_RECEIPT_REQUIRED';end if;
end $$;
create function potok_closure.purge_completed_free_cleanup_job_v1(p_account uuid,p_closure_key uuid,p_plan_digest text) returns void language plpgsql security definer set search_path='pg_catalog' as $$
declare n bigint;
begin
 if exists(select 1 from auth.users where id=p_account) or not exists(select 1 from potok_closure.retirement_fences_v1 where account_id=p_account and closure_key=p_closure_key and state='REGISTRATION_REMOVED') then raise exception 'RETIREMENT_FREE_COMPLETION_BINDING';end if;
 perform potok_closure.assert_completed_free_cleanup_job_v1(p_account,p_closure_key,p_plan_digest);
 delete from potok_closure.retirement_free_jobs_v1 where account_id=p_account and closure_key=p_closure_key and state='VERIFIED';
 get diagnostics n=row_count;if n<>1 then raise exception 'RETIREMENT_FREE_RECEIPT_COUNT_CHANGED';end if;
end $$;
revoke all on function potok_closure.assert_free_fk_graph_v1(),potok_closure.free_retirement_owner_v1(text,jsonb),potok_closure.guard_free_retirement_write_v1(),potok_closure.guard_free_retirement_delete_v1(),potok_closure.free_cleanup_counts_v1(uuid),potok_closure.assert_free_cross_owner_empty_v1(uuid,uuid),potok_closure.remove_private_free_v1(uuid,uuid,text,text),potok_closure.assert_completed_free_cleanup_job_v1(uuid,uuid,text),potok_closure.purge_completed_free_cleanup_job_v1(uuid,uuid,text) from public,anon,authenticated,service_role;
