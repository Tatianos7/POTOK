-- CANDIDATE ONLY. Requires retirement fence candidate. No automatic migration.
-- Exact Staging private nutrition paths, observed 2026-12-21. Destructive worker
-- has no app/API grant. Does not touch shared candidate manifests, recipes, food
-- cards, other accounts, or bypass immutable/history requirements. Full hosted
-- worker fencing, external provider and backup proof remain activation gates.
create table potok_closure.retirement_nutrition_jobs_v1(
 account_id uuid primary key references potok_closure.retirement_fences_v1(account_id) on delete restrict,
 closure_key uuid not null unique, plan_digest text not null check(plan_digest ~ '^[0-9a-f]{64}$'),
 authorization_digest text not null check(authorization_digest ~ '^[0-9a-f]{64}$'),
 backup_ledger_digest text not null check(backup_ledger_digest ~ '^[0-9a-f]{64}$'),
 independent_anchor_digest text not null check(independent_anchor_digest ~ '^[0-9a-f]{64}$'),
 writer_fence_digest text not null check(writer_fence_digest ~ '^[0-9a-f]{64}$'),
 reviewed_policy_digest text not null check(reviewed_policy_digest ~ '^[0-9a-f]{64}$'),
 expected_counts jsonb not null check(jsonb_typeof(expected_counts)='object'),
 state text not null default 'PENDING' check(state in ('PENDING','RUNNING','VERIFIED')),
 result_counts jsonb,
 check((state='VERIFIED')=(result_counts is not null))
);
alter table potok_closure.retirement_nutrition_jobs_v1 enable row level security;
revoke all on potok_closure.retirement_nutrition_jobs_v1 from public,anon,authenticated,service_role;

create function potok_closure.assert_nutrition_fk_graph_v1() returns void language plpgsql security definer set search_path='pg_catalog' as $$
begin
 if exists(
 with expected(relation,referenced,conname,definition) as(values
 ('potok_nutrition.adaptive_nutrition_generation_requests_v2','public.adaptive_nutrition_operations','adaptive_nutrition_generation_requests_account_request_fk_v2','FOREIGN KEY (account_id, request_operation_id) REFERENCES adaptive_nutrition_operations(user_id, operation_id) ON DELETE RESTRICT'),
 ('potok_nutrition.adaptive_nutrition_generation_requests_v2','public.adaptive_nutrition_operations','adaptive_nutrition_generation_requests_activation_fk_v2','FOREIGN KEY (account_id, activation_operation_id) REFERENCES adaptive_nutrition_operations(user_id, operation_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED'),
 ('potok_nutrition.adaptive_nutrition_generation_requests_v2','public.adaptive_nutrition_operations','adaptive_nutrition_generation_requests_generated_fk_v2','FOREIGN KEY (account_id, generated_operation_id) REFERENCES adaptive_nutrition_operations(user_id, operation_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED'),
 ('potok_nutrition.adaptive_nutrition_generation_requests_v2','public.user_premium_plan_selections','adaptive_nutrition_generation_requests_selection_fk_v2','FOREIGN KEY (account_id, selection_id) REFERENCES user_premium_plan_selections(user_id, id) ON DELETE RESTRICT'),
 ('potok_nutrition.generation_preparation_source_revocations_v1','potok_nutrition.generation_preparation_sources_v1','generation_preparation_source_revocations_v1_source_ref_fkey','FOREIGN KEY (source_ref) REFERENCES potok_nutrition.generation_preparation_sources_v1(source_ref) ON DELETE RESTRICT'),
 ('potok_nutrition.generation_preparation_sources_v1','potok_nutrition.generation_validation_inputs_v1','generation_preparation_sources_v1_request_operation_id_fkey','FOREIGN KEY (request_operation_id) REFERENCES potok_nutrition.generation_validation_inputs_v1(request_operation_id) ON DELETE RESTRICT'),
 ('potok_nutrition.generation_validation_inputs_v1','potok_nutrition.adaptive_nutrition_generation_requests_v2','generation_validation_inputs_v1_request_operation_id_fkey','FOREIGN KEY (request_operation_id) REFERENCES potok_nutrition.adaptive_nutrition_generation_requests_v2(request_operation_id) ON DELETE RESTRICT'),
 ('potok_nutrition.generation_validation_receipt_bindings_v1','potok_nutrition.adaptive_nutrition_generation_requests_v2','generation_validation_receipt_binding_request_operation_id_fkey','FOREIGN KEY (request_operation_id) REFERENCES potok_nutrition.adaptive_nutrition_generation_requests_v2(request_operation_id) ON DELETE RESTRICT'),
 ('potok_nutrition.generation_validation_receipt_revocations_v1','potok_nutrition.generation_validation_receipt_bindings_v1','generation_validation_receipt_revocations_v1_receipt_ref_fkey','FOREIGN KEY (receipt_ref) REFERENCES potok_nutrition.generation_validation_receipt_bindings_v1(receipt_ref) ON DELETE RESTRICT'),
 ('potok_nutrition.generation_validation_warnings_v1','potok_nutrition.generation_validation_inputs_v1','generation_validation_warnings_v1_request_operation_id_fkey','FOREIGN KEY (request_operation_id) REFERENCES potok_nutrition.generation_validation_inputs_v1(request_operation_id) ON DELETE RESTRICT'),
 ('potok_nutrition.nutrition_authority_heads_v1','potok_nutrition.nutrition_preference_snapshots_v1','nutrition_authority_heads_v1_preference_fk','FOREIGN KEY (account_id, current_preference_revision) REFERENCES potok_nutrition.nutrition_preference_snapshots_v1(account_id, revision_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED'),
 ('potok_nutrition.nutrition_authority_heads_v1','potok_nutrition.nutrition_safety_snapshots_v1','nutrition_authority_heads_v1_safety_fk','FOREIGN KEY (account_id, current_safety_revision) REFERENCES potok_nutrition.nutrition_safety_snapshots_v1(account_id, revision_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED'),
 ('potok_nutrition.nutrition_preference_snapshots_v1','potok_nutrition.nutrition_preference_snapshots_v1','nutrition_preference_snapshots_v1_supersedes_fk','FOREIGN KEY (account_id, supersedes_revision_id) REFERENCES potok_nutrition.nutrition_preference_snapshots_v1(account_id, revision_id) ON DELETE RESTRICT'),
 ('potok_nutrition.nutrition_safety_snapshots_v1','potok_nutrition.nutrition_safety_snapshots_v1','nutrition_safety_snapshots_v1_supersedes_fk','FOREIGN KEY (account_id, supersedes_revision_id) REFERENCES potok_nutrition.nutrition_safety_snapshots_v1(account_id, revision_id) ON DELETE RESTRICT'),
 ('potok_nutrition.validated_plan_replacement_offers_v1','public.adaptive_nutrition_graph_revisions','validated_plan_replacement_offers_v1_source_graph_fk','FOREIGN KEY (account_id, selection_id, expected_plan_revision) REFERENCES adaptive_nutrition_graph_revisions(user_id, selection_id, plan_revision) ON DELETE RESTRICT'),
 ('potok_nutrition.validated_plan_replacement_offers_v1','public.user_premium_plan_selections','validated_plan_replacement_offers_v1_selection_fk','FOREIGN KEY (account_id, selection_id) REFERENCES user_premium_plan_selections(user_id, id) ON DELETE RESTRICT'),
 ('public.adaptive_nutrition_events','public.adaptive_nutrition_operations','adaptive_nutrition_events_operation_fk','FOREIGN KEY (user_id, operation_id) REFERENCES adaptive_nutrition_operations(user_id, operation_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED'),
 ('public.adaptive_nutrition_graph_revisions','public.adaptive_nutrition_operations','adaptive_nutrition_graph_revisions_operation_fk','FOREIGN KEY (user_id, created_by_operation_id) REFERENCES adaptive_nutrition_operations(user_id, operation_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED'),
 ('public.adaptive_nutrition_graph_revisions','public.adaptive_nutrition_operations','adaptive_nutrition_graph_revisions_v2_activation_operation_fk','FOREIGN KEY (user_id, activation_operation_id) REFERENCES adaptive_nutrition_operations(user_id, operation_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED'),
 ('public.adaptive_nutrition_graph_revisions','public.adaptive_nutrition_operations','adaptive_nutrition_graph_revisions_v2_generation_operation_fk','FOREIGN KEY (user_id, generation_operation_id) REFERENCES adaptive_nutrition_operations(user_id, operation_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED'),
 ('public.adaptive_nutrition_operations','public.user_premium_plan_selections','adaptive_nutrition_operations_selection_fk','FOREIGN KEY (user_id, selection_id) REFERENCES user_premium_plan_selections(user_id, id) ON DELETE RESTRICT'),
 ('public.adaptive_nutrition_events','public.adaptive_nutrition_events','adaptive_nutrition_events_supersedes_fk','FOREIGN KEY (user_id, supersedes_event_id) REFERENCES adaptive_nutrition_events(user_id, event_id) ON DELETE RESTRICT'),
 ('public.adaptive_nutrition_events','public.adaptive_nutrition_graph_revisions','adaptive_nutrition_events_source_graph_fk','FOREIGN KEY (user_id, selection_id, source_plan_revision) REFERENCES adaptive_nutrition_graph_revisions(user_id, selection_id, plan_revision) ON DELETE RESTRICT'),
 ('public.adaptive_nutrition_events','public.user_premium_plan_selections','adaptive_nutrition_events_selection_fk','FOREIGN KEY (user_id, selection_id) REFERENCES user_premium_plan_selections(user_id, id) ON DELETE RESTRICT'),
 ('public.adaptive_nutrition_graph_revisions','public.adaptive_nutrition_graph_revisions','adaptive_nutrition_graph_revisions_v2_supersedes_fk','FOREIGN KEY (user_id, selection_id, supersedes_plan_revision) REFERENCES adaptive_nutrition_graph_revisions(user_id, selection_id, plan_revision) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED'),
 ('public.adaptive_nutrition_graph_revisions','public.user_premium_plan_selections','adaptive_nutrition_graph_revisions_selection_fk','FOREIGN KEY (user_id, selection_id) REFERENCES user_premium_plan_selections(user_id, id) ON DELETE RESTRICT'),
 ('public.food_diary_entries','public.adaptive_nutrition_events','food_diary_entries_nutrition_event_fk','FOREIGN KEY (user_id, nutrition_event_id) REFERENCES adaptive_nutrition_events(user_id, event_id) ON DELETE RESTRICT'),
 ('public.user_premium_meal_selections','public.user_premium_plan_selections','user_premium_meal_selections_user_premium_plan_selection_i_fkey','FOREIGN KEY (user_premium_plan_selection_id) REFERENCES user_premium_plan_selections(id) ON DELETE CASCADE'),
 ('public.user_premium_plan_selections','public.adaptive_nutrition_graph_revisions','user_premium_plan_selections_graph_head_fk','FOREIGN KEY (user_id, id, plan_revision) REFERENCES adaptive_nutrition_graph_revisions(user_id, selection_id, plan_revision) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED')
 ), observed as(
 select ns.nspname::text||'.'||rel.relname::text,rn.nspname::text||'.'||ref.relname::text,c.conname::text,
 replace(pg_get_constraintdef(c.oid),'REFERENCES public.','REFERENCES ')
 from pg_constraint c join pg_class rel on rel.oid=c.conrelid join pg_namespace ns on ns.oid=rel.relnamespace
 join pg_class ref on ref.oid=c.confrelid join pg_namespace rn on rn.oid=ref.relnamespace
 where c.contype='f' and rn.nspname::text||'.'||ref.relname::text in ('potok_nutrition.generation_preparation_source_revocations_v1','potok_nutrition.generation_preparation_sources_v1','potok_nutrition.generation_validation_receipt_revocations_v1','potok_nutrition.generation_validation_receipt_bindings_v1','potok_nutrition.generation_validation_warnings_v1','potok_nutrition.generation_validation_inputs_v1','potok_nutrition.validated_plan_replacement_offers_v1','public.adaptive_nutrition_events','potok_nutrition.adaptive_nutrition_generation_requests_v2','potok_nutrition.nutrition_authority_heads_v1','potok_nutrition.nutrition_preference_snapshots_v1','potok_nutrition.nutrition_safety_snapshots_v1','potok_nutrition.adaptive_nutrition_goal_targets_v1','public.user_premium_meal_selections','public.adaptive_nutrition_graph_revisions','public.adaptive_nutrition_operations','public.user_premium_plan_selections')
 )
 (select * from expected except select * from observed) union all (select * from observed except select * from expected)
 ) then raise exception 'RETIREMENT_NUTRITION_FK_DRIFT';end if;
end $$;

-- Resolve only reviewed fixed ownership paths. A direct account_id on a child
-- must agree with the parent request. Unknown mapping blocks.
create function potok_closure.nutrition_retirement_owner_v1(p_relation text,p_row jsonb) returns uuid
language plpgsql security definer set search_path='pg_catalog' as $$
declare a uuid;
begin
 case p_relation
 when 'potok_nutrition.generation_preparation_source_revocations_v1' then select g.account_id into strict a from potok_nutrition.generation_preparation_sources_v1 s join potok_nutrition.generation_validation_inputs_v1 i on i.request_operation_id=s.request_operation_id join potok_nutrition.adaptive_nutrition_generation_requests_v2 g on g.request_operation_id=i.request_operation_id where s.source_ref=(p_row->>'source_ref')::uuid and s.account_id=g.account_id and i.account_id=g.account_id;
 when 'potok_nutrition.generation_preparation_sources_v1' then select g.account_id into strict a from potok_nutrition.generation_validation_inputs_v1 i join potok_nutrition.adaptive_nutrition_generation_requests_v2 g on g.request_operation_id=i.request_operation_id where i.request_operation_id=(p_row->>'request_operation_id')::uuid and i.account_id=g.account_id and (p_row->>'account_id')::uuid=g.account_id;
 when 'potok_nutrition.generation_validation_receipt_revocations_v1' then select g.account_id into strict a from potok_nutrition.generation_validation_receipt_bindings_v1 b join potok_nutrition.adaptive_nutrition_generation_requests_v2 g on g.request_operation_id=b.request_operation_id where b.receipt_ref=(p_row->>'receipt_ref')::uuid and b.account_id=g.account_id;
 when 'potok_nutrition.generation_validation_receipt_bindings_v1' then select g.account_id into strict a from potok_nutrition.adaptive_nutrition_generation_requests_v2 g where g.request_operation_id=(p_row->>'request_operation_id')::uuid and (p_row->>'account_id')::uuid=g.account_id;
 when 'potok_nutrition.generation_validation_warnings_v1' then select g.account_id into strict a from potok_nutrition.generation_validation_inputs_v1 i join potok_nutrition.adaptive_nutrition_generation_requests_v2 g on g.request_operation_id=i.request_operation_id where i.request_operation_id=(p_row->>'request_operation_id')::uuid and i.account_id=g.account_id;
 when 'potok_nutrition.generation_validation_inputs_v1' then select g.account_id into strict a from potok_nutrition.adaptive_nutrition_generation_requests_v2 g where g.request_operation_id=(p_row->>'request_operation_id')::uuid and (p_row->>'account_id')::uuid=g.account_id;
 when 'potok_nutrition.validated_plan_replacement_offers_v1' then a:=(p_row->>'account_id')::uuid;
 when 'public.adaptive_nutrition_events' then a:=(p_row->>'user_id')::uuid;
 when 'potok_nutrition.adaptive_nutrition_generation_requests_v2' then a:=(p_row->>'account_id')::uuid;
 when 'potok_nutrition.nutrition_authority_heads_v1' then a:=(p_row->>'account_id')::uuid;
 when 'potok_nutrition.nutrition_preference_snapshots_v1' then a:=(p_row->>'account_id')::uuid;
 when 'potok_nutrition.nutrition_safety_snapshots_v1' then a:=(p_row->>'account_id')::uuid;
 when 'potok_nutrition.adaptive_nutrition_goal_targets_v1' then a:=(p_row->>'account_id')::uuid;
 when 'public.user_premium_meal_selections' then select user_id into strict a from public.user_premium_plan_selections where id=(p_row->>'user_premium_plan_selection_id')::uuid;
 when 'public.adaptive_nutrition_graph_revisions' then a:=(p_row->>'user_id')::uuid;
 when 'public.adaptive_nutrition_operations' then a:=(p_row->>'user_id')::uuid;
 when 'public.user_premium_plan_selections' then a:=(p_row->>'user_id')::uuid;
 else raise exception 'RETIREMENT_NUTRITION_UNKNOWN_RELATION';end case;
 if a is null then raise exception 'RETIREMENT_NUTRITION_OWNER_UNKNOWN';end if;return a;
end $$;

create function potok_closure.guard_nutrition_retirement_write_v1() returns trigger
language plpgsql security definer set search_path='pg_catalog' as $$
declare a uuid;b uuid;
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'READ_COMMITTED_TRANSACTION_REQUIRED';end if;
 a:=potok_closure.nutrition_retirement_owner_v1(tg_table_schema||'.'||tg_table_name,to_jsonb(new));
 if tg_op='UPDATE' then
  b:=potok_closure.nutrition_retirement_owner_v1(tg_table_schema||'.'||tg_table_name,to_jsonb(old));
  if a is distinct from b then raise exception 'RETIREMENT_NUTRITION_OWNER_CHANGED';end if;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('potok-closure-v1:'||a::text,0));
 if exists(select 1 from potok_closure.retirement_fences_v1 where account_id=a) then raise exception 'RETIREMENT_NUTRITION_WRITE_FENCED' using errcode='42501';end if;
 return new;
end $$;
create function potok_closure.guard_nutrition_retirement_delete_v1() returns trigger
language plpgsql security definer set search_path='pg_catalog' as $$
declare a uuid;
begin
 a:=potok_closure.nutrition_retirement_owner_v1(tg_table_schema||'.'||tg_table_name,to_jsonb(old));
 perform pg_advisory_xact_lock(hashtextextended('potok-closure-v1:'||a::text,0));
 if not exists(select 1 from potok_closure.retirement_nutrition_jobs_v1 j join potok_closure.retirement_fences_v1 f on f.account_id=j.account_id and f.closure_key=j.closure_key
 where j.account_id=a and j.state='RUNNING' and f.state='FROZEN' and j.plan_digest=f.plan_digest and j.authorization_digest=f.authorization_digest and j.backup_ledger_digest=f.backup_ledger_digest)
 then raise exception 'IMMUTABLE_NUTRITION_HISTORY' using errcode='42501';end if;
 return old;
end $$;
-- All reviewed owner paths take the same account lock for insert/update. An
-- unreviewed external writer or relation remains a reason not to activate.
create trigger retirement_write_fence_v1 before insert or update on potok_nutrition.generation_preparation_source_revocations_v1 for each row execute function potok_closure.guard_nutrition_retirement_write_v1();
create trigger retirement_write_fence_v1 before insert or update on potok_nutrition.generation_preparation_sources_v1 for each row execute function potok_closure.guard_nutrition_retirement_write_v1();
create trigger retirement_write_fence_v1 before insert or update on potok_nutrition.generation_validation_receipt_revocations_v1 for each row execute function potok_closure.guard_nutrition_retirement_write_v1();
create trigger retirement_write_fence_v1 before insert or update on potok_nutrition.generation_validation_receipt_bindings_v1 for each row execute function potok_closure.guard_nutrition_retirement_write_v1();
create trigger retirement_write_fence_v1 before insert or update on potok_nutrition.generation_validation_warnings_v1 for each row execute function potok_closure.guard_nutrition_retirement_write_v1();
create trigger retirement_write_fence_v1 before insert or update on potok_nutrition.generation_validation_inputs_v1 for each row execute function potok_closure.guard_nutrition_retirement_write_v1();
create trigger retirement_write_fence_v1 before insert or update on potok_nutrition.validated_plan_replacement_offers_v1 for each row execute function potok_closure.guard_nutrition_retirement_write_v1();
create trigger retirement_write_fence_v1 before insert or update on public.adaptive_nutrition_events for each row execute function potok_closure.guard_nutrition_retirement_write_v1();
create trigger retirement_write_fence_v1 before insert or update on potok_nutrition.adaptive_nutrition_generation_requests_v2 for each row execute function potok_closure.guard_nutrition_retirement_write_v1();
create trigger retirement_write_fence_v1 before insert or update on potok_nutrition.nutrition_authority_heads_v1 for each row execute function potok_closure.guard_nutrition_retirement_write_v1();
create trigger retirement_write_fence_v1 before insert or update on potok_nutrition.nutrition_preference_snapshots_v1 for each row execute function potok_closure.guard_nutrition_retirement_write_v1();
create trigger retirement_write_fence_v1 before insert or update on potok_nutrition.nutrition_safety_snapshots_v1 for each row execute function potok_closure.guard_nutrition_retirement_write_v1();
create trigger retirement_write_fence_v1 before insert or update on potok_nutrition.adaptive_nutrition_goal_targets_v1 for each row execute function potok_closure.guard_nutrition_retirement_write_v1();
create trigger retirement_write_fence_v1 before insert or update on public.user_premium_meal_selections for each row execute function potok_closure.guard_nutrition_retirement_write_v1();
create trigger retirement_write_fence_v1 before insert or update on public.adaptive_nutrition_graph_revisions for each row execute function potok_closure.guard_nutrition_retirement_write_v1();
create trigger retirement_write_fence_v1 before insert or update on public.adaptive_nutrition_operations for each row execute function potok_closure.guard_nutrition_retirement_write_v1();
create trigger retirement_write_fence_v1 before insert or update on public.user_premium_plan_selections for each row execute function potok_closure.guard_nutrition_retirement_write_v1();
drop trigger potok_generation_request_delete_guard_v2 on potok_nutrition.adaptive_nutrition_generation_requests_v2;
CREATE TRIGGER potok_generation_request_delete_guard_v2 BEFORE TRUNCATE ON potok_nutrition.adaptive_nutrition_generation_requests_v2 FOR EACH STATEMENT EXECUTE FUNCTION potok_nutrition.reject_immutable_change_v2();
create trigger retirement_delete_guard_v1 before delete on potok_nutrition.adaptive_nutrition_generation_requests_v2 for each row execute function potok_closure.guard_nutrition_retirement_delete_v1();
drop trigger potok_goal_target_immutable_v1 on potok_nutrition.adaptive_nutrition_goal_targets_v1;
CREATE TRIGGER potok_goal_target_immutable_v1 BEFORE UPDATE OR TRUNCATE ON potok_nutrition.adaptive_nutrition_goal_targets_v1 FOR EACH STATEMENT EXECUTE FUNCTION potok_nutrition.reject_immutable_change_v2();
create trigger retirement_delete_guard_v1 before delete on potok_nutrition.adaptive_nutrition_goal_targets_v1 for each row execute function potok_closure.guard_nutrition_retirement_delete_v1();
drop trigger preparation_revocation_immutable on potok_nutrition.generation_preparation_source_revocations_v1;
CREATE TRIGGER preparation_revocation_immutable BEFORE UPDATE ON potok_nutrition.generation_preparation_source_revocations_v1 FOR EACH ROW EXECUTE FUNCTION potok_nutrition.validation_store_immutable_v1();
create trigger retirement_delete_guard_v1 before delete on potok_nutrition.generation_preparation_source_revocations_v1 for each row execute function potok_closure.guard_nutrition_retirement_delete_v1();
drop trigger preparation_source_immutable on potok_nutrition.generation_preparation_sources_v1;
CREATE TRIGGER preparation_source_immutable BEFORE UPDATE ON potok_nutrition.generation_preparation_sources_v1 FOR EACH ROW EXECUTE FUNCTION potok_nutrition.validation_store_immutable_v1();
create trigger retirement_delete_guard_v1 before delete on potok_nutrition.generation_preparation_sources_v1 for each row execute function potok_closure.guard_nutrition_retirement_delete_v1();
drop trigger validation_inputs_immutable on potok_nutrition.generation_validation_inputs_v1;
CREATE TRIGGER validation_inputs_immutable BEFORE UPDATE ON potok_nutrition.generation_validation_inputs_v1 FOR EACH ROW EXECUTE FUNCTION potok_nutrition.validation_store_immutable_v1();
create trigger retirement_delete_guard_v1 before delete on potok_nutrition.generation_validation_inputs_v1 for each row execute function potok_closure.guard_nutrition_retirement_delete_v1();
drop trigger receipt_binding_immutable on potok_nutrition.generation_validation_receipt_bindings_v1;
CREATE TRIGGER receipt_binding_immutable BEFORE UPDATE ON potok_nutrition.generation_validation_receipt_bindings_v1 FOR EACH ROW EXECUTE FUNCTION potok_nutrition.validation_store_immutable_v1();
create trigger retirement_delete_guard_v1 before delete on potok_nutrition.generation_validation_receipt_bindings_v1 for each row execute function potok_closure.guard_nutrition_retirement_delete_v1();
drop trigger receipt_revocation_immutable on potok_nutrition.generation_validation_receipt_revocations_v1;
CREATE TRIGGER receipt_revocation_immutable BEFORE UPDATE ON potok_nutrition.generation_validation_receipt_revocations_v1 FOR EACH ROW EXECUTE FUNCTION potok_nutrition.validation_store_immutable_v1();
create trigger retirement_delete_guard_v1 before delete on potok_nutrition.generation_validation_receipt_revocations_v1 for each row execute function potok_closure.guard_nutrition_retirement_delete_v1();
drop trigger validation_warnings_immutable on potok_nutrition.generation_validation_warnings_v1;
CREATE TRIGGER validation_warnings_immutable BEFORE UPDATE ON potok_nutrition.generation_validation_warnings_v1 FOR EACH ROW EXECUTE FUNCTION potok_nutrition.validation_store_immutable_v1();
create trigger retirement_delete_guard_v1 before delete on potok_nutrition.generation_validation_warnings_v1 for each row execute function potok_closure.guard_nutrition_retirement_delete_v1();
drop trigger potok_preference_snapshots_immutable_v1 on potok_nutrition.nutrition_preference_snapshots_v1;
CREATE TRIGGER potok_preference_snapshots_immutable_v1 BEFORE UPDATE OR TRUNCATE ON potok_nutrition.nutrition_preference_snapshots_v1 FOR EACH STATEMENT EXECUTE FUNCTION potok_nutrition.reject_immutable_change_v2();
create trigger retirement_delete_guard_v1 before delete on potok_nutrition.nutrition_preference_snapshots_v1 for each row execute function potok_closure.guard_nutrition_retirement_delete_v1();
drop trigger potok_safety_snapshots_immutable_v1 on potok_nutrition.nutrition_safety_snapshots_v1;
CREATE TRIGGER potok_safety_snapshots_immutable_v1 BEFORE UPDATE OR TRUNCATE ON potok_nutrition.nutrition_safety_snapshots_v1 FOR EACH STATEMENT EXECUTE FUNCTION potok_nutrition.reject_immutable_change_v2();
create trigger retirement_delete_guard_v1 before delete on potok_nutrition.nutrition_safety_snapshots_v1 for each row execute function potok_closure.guard_nutrition_retirement_delete_v1();
drop trigger potok_validated_plan_offers_immutable_v1 on potok_nutrition.validated_plan_replacement_offers_v1;
CREATE TRIGGER potok_validated_plan_offers_immutable_v1 BEFORE UPDATE OR TRUNCATE ON potok_nutrition.validated_plan_replacement_offers_v1 FOR EACH STATEMENT EXECUTE FUNCTION potok_nutrition.reject_immutable_change_v1();
create trigger retirement_delete_guard_v1 before delete on potok_nutrition.validated_plan_replacement_offers_v1 for each row execute function potok_closure.guard_nutrition_retirement_delete_v1();
drop trigger potok_events_immutable_v1 on public.adaptive_nutrition_events;
CREATE TRIGGER potok_events_immutable_v1 BEFORE UPDATE OR TRUNCATE ON public.adaptive_nutrition_events FOR EACH STATEMENT EXECUTE FUNCTION potok_nutrition.reject_immutable_change_v1();
create trigger retirement_delete_guard_v1 before delete on public.adaptive_nutrition_events for each row execute function potok_closure.guard_nutrition_retirement_delete_v1();
drop trigger potok_graph_revisions_immutable_v1 on public.adaptive_nutrition_graph_revisions;
CREATE TRIGGER potok_graph_revisions_immutable_v1 BEFORE UPDATE OR TRUNCATE ON public.adaptive_nutrition_graph_revisions FOR EACH STATEMENT EXECUTE FUNCTION potok_nutrition.reject_immutable_change_v1();
create trigger retirement_delete_guard_v1 before delete on public.adaptive_nutrition_graph_revisions for each row execute function potok_closure.guard_nutrition_retirement_delete_v1();
drop trigger potok_operations_delete_guard_v1 on public.adaptive_nutrition_operations;
CREATE TRIGGER potok_operations_delete_guard_v1 BEFORE TRUNCATE ON public.adaptive_nutrition_operations FOR EACH STATEMENT EXECUTE FUNCTION potok_nutrition.reject_immutable_change_v1();
create trigger retirement_delete_guard_v1 before delete on public.adaptive_nutrition_operations for each row execute function potok_closure.guard_nutrition_retirement_delete_v1();

-- These four mutable relation paths retain their existing ordinary behavior.
-- On a frozen account only the scoped cleanup worker can delete. All
-- previously immutable tables above remain immutable except protected DELETE.
create function potok_closure.guard_mutable_nutrition_retirement_delete_v1() returns trigger
language plpgsql security definer set search_path='pg_catalog' as $$
declare a uuid;
begin
 a:=potok_closure.nutrition_retirement_owner_v1(tg_table_schema||'.'||tg_table_name,to_jsonb(old));
 perform pg_advisory_xact_lock(hashtextextended('potok-closure-v1:'||a::text,0));
 if exists(select 1 from potok_closure.retirement_fences_v1 where account_id=a)
 and not exists(select 1 from potok_closure.retirement_nutrition_jobs_v1 j join potok_closure.retirement_fences_v1 f on f.account_id=j.account_id and f.closure_key=j.closure_key
 where j.account_id=a and j.state='RUNNING' and f.state='FROZEN' and j.plan_digest=f.plan_digest and j.authorization_digest=f.authorization_digest and j.backup_ledger_digest=f.backup_ledger_digest)
 then raise exception 'RETIREMENT_NUTRITION_DELETE_FENCED';end if;
 return old;
end $$;
create trigger retirement_mutable_delete_guard_v1 before delete on potok_nutrition.nutrition_authority_heads_v1 for each row execute function potok_closure.guard_mutable_nutrition_retirement_delete_v1();
create trigger retirement_mutable_delete_guard_v1 before delete on public.user_premium_meal_selections for each row execute function potok_closure.guard_mutable_nutrition_retirement_delete_v1();
create trigger retirement_mutable_delete_guard_v1 before delete on public.user_premium_plan_selections for each row execute function potok_closure.guard_mutable_nutrition_retirement_delete_v1();

create function potok_closure.nutrition_cleanup_counts_v1(p_account uuid) returns jsonb language sql security definer set search_path='pg_catalog' as $$
select jsonb_object_agg(relation,n) from (
select 'potok_nutrition.generation_preparation_source_revocations_v1'::text relation,count(*) n from potok_nutrition.generation_preparation_source_revocations_v1 r where r.source_ref in(select s.source_ref from potok_nutrition.generation_preparation_sources_v1 s join potok_nutrition.generation_validation_inputs_v1 i on i.request_operation_id=s.request_operation_id join potok_nutrition.adaptive_nutrition_generation_requests_v2 g on g.request_operation_id=i.request_operation_id where g.account_id=p_account)
union all
select 'potok_nutrition.generation_preparation_sources_v1'::text relation,count(*) n from potok_nutrition.generation_preparation_sources_v1 r where r.request_operation_id in(select g.request_operation_id from potok_nutrition.adaptive_nutrition_generation_requests_v2 g where g.account_id=p_account)
union all
select 'potok_nutrition.generation_validation_receipt_revocations_v1'::text relation,count(*) n from potok_nutrition.generation_validation_receipt_revocations_v1 r where r.receipt_ref in(select b.receipt_ref from potok_nutrition.generation_validation_receipt_bindings_v1 b join potok_nutrition.adaptive_nutrition_generation_requests_v2 g on g.request_operation_id=b.request_operation_id where g.account_id=p_account)
union all
select 'potok_nutrition.generation_validation_receipt_bindings_v1'::text relation,count(*) n from potok_nutrition.generation_validation_receipt_bindings_v1 r where r.request_operation_id in(select g.request_operation_id from potok_nutrition.adaptive_nutrition_generation_requests_v2 g where g.account_id=p_account)
union all
select 'potok_nutrition.generation_validation_warnings_v1'::text relation,count(*) n from potok_nutrition.generation_validation_warnings_v1 r where r.request_operation_id in(select g.request_operation_id from potok_nutrition.adaptive_nutrition_generation_requests_v2 g where g.account_id=p_account)
union all
select 'potok_nutrition.generation_validation_inputs_v1'::text relation,count(*) n from potok_nutrition.generation_validation_inputs_v1 r where r.request_operation_id in(select g.request_operation_id from potok_nutrition.adaptive_nutrition_generation_requests_v2 g where g.account_id=p_account)
union all
select 'potok_nutrition.validated_plan_replacement_offers_v1'::text relation,count(*) n from potok_nutrition.validated_plan_replacement_offers_v1 r where r.account_id=p_account
union all
select 'public.adaptive_nutrition_events'::text relation,count(*) n from public.adaptive_nutrition_events r where r.user_id=p_account
union all
select 'potok_nutrition.adaptive_nutrition_generation_requests_v2'::text relation,count(*) n from potok_nutrition.adaptive_nutrition_generation_requests_v2 r where r.account_id=p_account
union all
select 'potok_nutrition.nutrition_authority_heads_v1'::text relation,count(*) n from potok_nutrition.nutrition_authority_heads_v1 r where r.account_id=p_account
union all
select 'potok_nutrition.nutrition_preference_snapshots_v1'::text relation,count(*) n from potok_nutrition.nutrition_preference_snapshots_v1 r where r.account_id=p_account
union all
select 'potok_nutrition.nutrition_safety_snapshots_v1'::text relation,count(*) n from potok_nutrition.nutrition_safety_snapshots_v1 r where r.account_id=p_account
union all
select 'potok_nutrition.adaptive_nutrition_goal_targets_v1'::text relation,count(*) n from potok_nutrition.adaptive_nutrition_goal_targets_v1 r where r.account_id=p_account
union all
select 'public.user_premium_meal_selections'::text relation,count(*) n from public.user_premium_meal_selections r where r.user_premium_plan_selection_id in(select id from public.user_premium_plan_selections where user_id=p_account)
union all
select 'public.adaptive_nutrition_graph_revisions'::text relation,count(*) n from public.adaptive_nutrition_graph_revisions r where r.user_id=p_account
union all
select 'public.adaptive_nutrition_operations'::text relation,count(*) n from public.adaptive_nutrition_operations r where r.user_id=p_account
union all
select 'public.user_premium_plan_selections'::text relation,count(*) n from public.user_premium_plan_selections r where r.user_id=p_account
) q $$;

create function potok_closure.remove_private_nutrition_v1(p_account uuid,p_closure_key uuid,p_plan_digest text)
returns jsonb language plpgsql security definer set search_path='pg_catalog' as $$
declare f potok_closure.retirement_fences_v1%rowtype;j potok_closure.retirement_nutrition_jobs_v1%rowtype; actual jsonb; result jsonb;
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'READ_COMMITTED_TRANSACTION_REQUIRED';end if;
 perform pg_advisory_xact_lock(hashtextextended('potok-entitlement-v2:'||p_account::text||':admin',0));
 perform 1 from auth.users where id=p_account for share;
 perform pg_advisory_xact_lock(hashtextextended('potok-closure-v1:'||p_account::text,0));
 select * into strict f from potok_closure.retirement_fences_v1 where account_id=p_account and closure_key=p_closure_key for update;
 select * into strict j from potok_closure.retirement_nutrition_jobs_v1 where account_id=p_account and closure_key=p_closure_key for update;
 if f.state<>'FROZEN' or f.plan_digest is distinct from p_plan_digest or j.plan_digest<>f.plan_digest or j.authorization_digest<>f.authorization_digest or j.backup_ledger_digest<>f.backup_ledger_digest then raise exception 'RETIREMENT_NUTRITION_BINDING_MISMATCH';end if;
 if exists(select 1 from auth.sessions where user_id=p_account) or exists(select 1 from auth.refresh_tokens where user_id=p_account::text) then raise exception 'RETIREMENT_NUTRITION_ACTIVE_SESSION';end if;
 if not exists(select 1 from potok_closure.retirement_policy_approvals_v1 p where p.account_id=p_account and p.closure_key=p_closure_key and p.category='private_nutrition' and p.decision='ERASE_APPROVED' and p.policy_digest=j.reviewed_policy_digest and p.authorization_digest=f.authorization_digest)
 then raise exception 'RETIREMENT_NUTRITION_POLICY_REQUIRED';end if;
 perform potok_closure.assert_nutrition_fk_graph_v1();
 -- Check both sides of non-composite child ownership before any mutation.
 if exists(select 1 from potok_nutrition.generation_validation_inputs_v1 i join potok_nutrition.adaptive_nutrition_generation_requests_v2 g using(request_operation_id)
 where (i.account_id=p_account or g.account_id=p_account) and i.account_id is distinct from g.account_id)
 or exists(select 1 from potok_nutrition.generation_preparation_sources_v1 s join potok_nutrition.generation_validation_inputs_v1 i using(request_operation_id) join potok_nutrition.adaptive_nutrition_generation_requests_v2 g using(request_operation_id)
 where (s.account_id=p_account or i.account_id=p_account or g.account_id=p_account) and (s.account_id is distinct from g.account_id or i.account_id is distinct from g.account_id))
 or exists(select 1 from potok_nutrition.generation_validation_receipt_bindings_v1 b join potok_nutrition.adaptive_nutrition_generation_requests_v2 g using(request_operation_id)
 where (b.account_id=p_account or g.account_id=p_account) and b.account_id is distinct from g.account_id)
 then raise exception 'RETIREMENT_NUTRITION_CHILD_OWNER_MISMATCH';end if;
 -- Diary has its own canonical cleanup; never delete or detach another path here.
 if exists(select 1 from public.food_diary_entries d join public.adaptive_nutrition_events e on d.user_id=e.user_id and d.nutrition_event_id=e.event_id where e.user_id=p_account)
 then raise exception 'RETIREMENT_NUTRITION_DIARY_REFERENCES_REMAIN';end if;
 actual:=potok_closure.nutrition_cleanup_counts_v1(p_account);
 if j.state='VERIFIED' then
  if exists(select 1 from jsonb_each_text(actual) where value<>'0') then raise exception 'RETIREMENT_NUTRITION_READBACK_CHANGED';end if;
  return to_jsonb(j);
 end if;
 if j.state<>'PENDING' or actual is distinct from j.expected_counts then raise exception 'RETIREMENT_NUTRITION_PLAN_CHANGED';end if;
 update potok_closure.retirement_nutrition_jobs_v1 set state='RUNNING' where account_id=p_account and closure_key=p_closure_key;
 -- Explicit leaf-to-root SQL. Self-reference chains are removed in a single
 -- owner-scoped statement, and the final selection/graph/operation cycle uses
 -- a single data-modifying CTE so RESTRICT checks see all three effects.
 delete from potok_nutrition.generation_preparation_source_revocations_v1 r where r.source_ref in(select s.source_ref from potok_nutrition.generation_preparation_sources_v1 s join potok_nutrition.generation_validation_inputs_v1 i on i.request_operation_id=s.request_operation_id join potok_nutrition.adaptive_nutrition_generation_requests_v2 g on g.request_operation_id=i.request_operation_id where g.account_id=p_account);
 delete from potok_nutrition.generation_preparation_sources_v1 r where r.request_operation_id in(select g.request_operation_id from potok_nutrition.adaptive_nutrition_generation_requests_v2 g where g.account_id=p_account);
 delete from potok_nutrition.generation_validation_receipt_revocations_v1 r where r.receipt_ref in(select b.receipt_ref from potok_nutrition.generation_validation_receipt_bindings_v1 b join potok_nutrition.adaptive_nutrition_generation_requests_v2 g on g.request_operation_id=b.request_operation_id where g.account_id=p_account);
 delete from potok_nutrition.generation_validation_receipt_bindings_v1 r where r.request_operation_id in(select g.request_operation_id from potok_nutrition.adaptive_nutrition_generation_requests_v2 g where g.account_id=p_account);
 delete from potok_nutrition.generation_validation_warnings_v1 r where r.request_operation_id in(select g.request_operation_id from potok_nutrition.adaptive_nutrition_generation_requests_v2 g where g.account_id=p_account);
 delete from potok_nutrition.generation_validation_inputs_v1 r where r.request_operation_id in(select g.request_operation_id from potok_nutrition.adaptive_nutrition_generation_requests_v2 g where g.account_id=p_account);
 delete from potok_nutrition.validated_plan_replacement_offers_v1 r where r.account_id=p_account;
 delete from public.adaptive_nutrition_events r where r.user_id=p_account;
 delete from potok_nutrition.adaptive_nutrition_generation_requests_v2 r where r.account_id=p_account;
 delete from potok_nutrition.nutrition_authority_heads_v1 r where r.account_id=p_account;
 delete from potok_nutrition.nutrition_preference_snapshots_v1 r where r.account_id=p_account;
 delete from potok_nutrition.nutrition_safety_snapshots_v1 r where r.account_id=p_account;
 delete from potok_nutrition.adaptive_nutrition_goal_targets_v1 r where r.account_id=p_account;
 delete from public.user_premium_meal_selections r where r.user_premium_plan_selection_id in(select id from public.user_premium_plan_selections where user_id=p_account);
 with graph as (delete from public.adaptive_nutrition_graph_revisions where user_id=p_account returning 1),
 operations as (delete from public.adaptive_nutrition_operations where user_id=p_account returning 1),
 selections as (delete from public.user_premium_plan_selections where user_id=p_account returning 1)
 select jsonb_build_object('graph',(select count(*) from graph),'operations',(select count(*) from operations),'selections',(select count(*) from selections)) into result;
 actual:=potok_closure.nutrition_cleanup_counts_v1(p_account);
 if exists(select 1 from jsonb_each_text(actual) where value<>'0') then raise exception 'RETIREMENT_NUTRITION_READBACK_NOT_EMPTY';end if;
 update potok_closure.retirement_nutrition_jobs_v1 set state='VERIFIED',result_counts=j.expected_counts where account_id=p_account and closure_key=p_closure_key returning * into j;
 return to_jsonb(j);
end $$;
revoke all on function potok_closure.assert_nutrition_fk_graph_v1(),potok_closure.nutrition_retirement_owner_v1(text,jsonb),potok_closure.guard_nutrition_retirement_write_v1(),potok_closure.guard_nutrition_retirement_delete_v1(),potok_closure.guard_mutable_nutrition_retirement_delete_v1(),potok_closure.nutrition_cleanup_counts_v1(uuid),potok_closure.remove_private_nutrition_v1(uuid,uuid,text) from public,anon,authenticated,service_role;
