import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const PGlite=process.env.POTOK_PGLITE_MODULE?(await import(process.env.POTOK_PGLITE_MODULE)).PGlite:null;
const draft=readFileSync(new URL('../../supabase/migration_drafts/20261221_account_private_nutrition_cleanup_candidate_v1.sql',import.meta.url),'utf8');
const uuid=n=>'12000000-0000-4000-8000-'+String(n).padStart(12,'0'),A=uuid(1),B=uuid(2),K=uuid(3),D='a'.repeat(64);
async function fixture(){const db=new PGlite();await db.exec(`
create role anon;create role authenticated;create role service_role;
create schema auth;create schema potok_closure;
create table auth.users(id uuid primary key);insert into auth.users values('${A}'),('${B}');
create table auth.sessions(id uuid primary key,user_id uuid);create table auth.refresh_tokens(user_id text);
create table potok_closure.retirement_fences_v1(account_id uuid primary key,closure_key uuid,plan_digest text,authorization_digest text,backup_ledger_digest text,state text);
create table potok_closure.retirement_policy_approvals_v1(account_id uuid,closure_key uuid,category text,decision text,policy_digest text,authorization_digest text);
create schema potok_nutrition;
create table potok_nutrition.generation_preparation_source_revocations_v1(fixture_id uuid primary key,source_ref uuid);
create table potok_nutrition.generation_preparation_sources_v1(fixture_id uuid primary key,source_ref uuid,request_operation_id uuid,account_id uuid,unique(source_ref));
create table potok_nutrition.generation_validation_receipt_revocations_v1(fixture_id uuid primary key,receipt_ref uuid);
create table potok_nutrition.generation_validation_receipt_bindings_v1(fixture_id uuid primary key,request_operation_id uuid,receipt_ref uuid,account_id uuid,unique(receipt_ref));
create table potok_nutrition.generation_validation_warnings_v1(fixture_id uuid primary key,request_operation_id uuid);
create table potok_nutrition.generation_validation_inputs_v1(fixture_id uuid primary key,request_operation_id uuid,account_id uuid,unique(request_operation_id));
create table potok_nutrition.validated_plan_replacement_offers_v1(fixture_id uuid primary key,account_id uuid,selection_id uuid,expected_plan_revision uuid);
create table public.adaptive_nutrition_events(fixture_id uuid primary key,user_id uuid,operation_id uuid,supersedes_event_id uuid,event_id uuid,selection_id uuid,source_plan_revision uuid,unique(user_id,event_id));
create table potok_nutrition.adaptive_nutrition_generation_requests_v2(fixture_id uuid primary key,account_id uuid,request_operation_id uuid,activation_operation_id uuid,generated_operation_id uuid,selection_id uuid,unique(request_operation_id));
create table potok_nutrition.nutrition_authority_heads_v1(fixture_id uuid primary key,account_id uuid,current_preference_revision uuid,current_safety_revision uuid);
create table potok_nutrition.nutrition_preference_snapshots_v1(fixture_id uuid primary key,account_id uuid,revision_id uuid,supersedes_revision_id uuid,unique(account_id,revision_id));
create table potok_nutrition.nutrition_safety_snapshots_v1(fixture_id uuid primary key,account_id uuid,revision_id uuid,supersedes_revision_id uuid,unique(account_id,revision_id));
create table potok_nutrition.adaptive_nutrition_goal_targets_v1(fixture_id uuid primary key,account_id uuid);
create table public.user_premium_meal_selections(fixture_id uuid primary key,user_premium_plan_selection_id uuid);
create table public.adaptive_nutrition_graph_revisions(fixture_id uuid primary key,user_id uuid,selection_id uuid,plan_revision uuid,created_by_operation_id uuid,activation_operation_id uuid,generation_operation_id uuid,supersedes_plan_revision uuid,unique(user_id,selection_id,plan_revision));
create table public.adaptive_nutrition_operations(fixture_id uuid primary key,user_id uuid,operation_id uuid,selection_id uuid,unique(user_id,operation_id));
create table public.user_premium_plan_selections(fixture_id uuid primary key,user_id uuid,id uuid,plan_revision uuid,unique(user_id,id),unique(id));
create table public.food_diary_entries(fixture_id uuid primary key,user_id uuid,nutrition_event_id uuid);
insert into potok_nutrition.generation_preparation_source_revocations_v1(fixture_id,source_ref) values('${A}','${A}'),('${B}','${B}');
insert into potok_nutrition.generation_preparation_sources_v1(fixture_id,source_ref,request_operation_id,account_id) values('${A}','${A}','${A}','${A}'),('${B}','${B}','${B}','${B}');
insert into potok_nutrition.generation_validation_receipt_revocations_v1(fixture_id,receipt_ref) values('${A}','${A}'),('${B}','${B}');
insert into potok_nutrition.generation_validation_receipt_bindings_v1(fixture_id,request_operation_id,receipt_ref,account_id) values('${A}','${A}','${A}','${A}'),('${B}','${B}','${B}','${B}');
insert into potok_nutrition.generation_validation_warnings_v1(fixture_id,request_operation_id) values('${A}','${A}'),('${B}','${B}');
insert into potok_nutrition.generation_validation_inputs_v1(fixture_id,request_operation_id,account_id) values('${A}','${A}','${A}'),('${B}','${B}','${B}');
insert into potok_nutrition.validated_plan_replacement_offers_v1(fixture_id,account_id,selection_id,expected_plan_revision) values('${A}','${A}','${A}','${A}'),('${B}','${B}','${B}','${B}');
insert into public.adaptive_nutrition_events(fixture_id,user_id,operation_id,supersedes_event_id,event_id,selection_id,source_plan_revision) values('${A}','${A}','${A}','${A}','${A}','${A}','${A}'),('${B}','${B}','${B}','${B}','${B}','${B}','${B}');
insert into potok_nutrition.adaptive_nutrition_generation_requests_v2(fixture_id,account_id,request_operation_id,activation_operation_id,generated_operation_id,selection_id) values('${A}','${A}','${A}','${A}','${A}','${A}'),('${B}','${B}','${B}','${B}','${B}','${B}');
insert into potok_nutrition.nutrition_authority_heads_v1(fixture_id,account_id,current_preference_revision,current_safety_revision) values('${A}','${A}','${A}','${A}'),('${B}','${B}','${B}','${B}');
insert into potok_nutrition.nutrition_preference_snapshots_v1(fixture_id,account_id,revision_id,supersedes_revision_id) values('${A}','${A}','${A}','${A}'),('${B}','${B}','${B}','${B}');
insert into potok_nutrition.nutrition_safety_snapshots_v1(fixture_id,account_id,revision_id,supersedes_revision_id) values('${A}','${A}','${A}','${A}'),('${B}','${B}','${B}','${B}');
insert into potok_nutrition.adaptive_nutrition_goal_targets_v1(fixture_id,account_id) values('${A}','${A}'),('${B}','${B}');
insert into public.user_premium_meal_selections(fixture_id,user_premium_plan_selection_id) values('${A}','${A}'),('${B}','${B}');
insert into public.adaptive_nutrition_graph_revisions(fixture_id,user_id,selection_id,plan_revision,created_by_operation_id,activation_operation_id,generation_operation_id,supersedes_plan_revision) values('${A}','${A}','${A}','${A}','${A}','${A}','${A}','${A}'),('${B}','${B}','${B}','${B}','${B}','${B}','${B}','${B}');
insert into public.adaptive_nutrition_operations(fixture_id,user_id,operation_id,selection_id) values('${A}','${A}','${A}','${A}'),('${B}','${B}','${B}','${B}');
insert into public.user_premium_plan_selections(fixture_id,user_id,id,plan_revision) values('${A}','${A}','${A}','${A}'),('${B}','${B}','${B}','${B}');
alter table potok_nutrition.adaptive_nutrition_generation_requests_v2 add constraint adaptive_nutrition_generation_requests_account_request_fk_v2 FOREIGN KEY (account_id, request_operation_id) REFERENCES public.adaptive_nutrition_operations(user_id, operation_id) ON DELETE RESTRICT;
alter table potok_nutrition.adaptive_nutrition_generation_requests_v2 add constraint adaptive_nutrition_generation_requests_activation_fk_v2 FOREIGN KEY (account_id, activation_operation_id) REFERENCES public.adaptive_nutrition_operations(user_id, operation_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
alter table potok_nutrition.adaptive_nutrition_generation_requests_v2 add constraint adaptive_nutrition_generation_requests_generated_fk_v2 FOREIGN KEY (account_id, generated_operation_id) REFERENCES public.adaptive_nutrition_operations(user_id, operation_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
alter table potok_nutrition.adaptive_nutrition_generation_requests_v2 add constraint adaptive_nutrition_generation_requests_selection_fk_v2 FOREIGN KEY (account_id, selection_id) REFERENCES public.user_premium_plan_selections(user_id, id) ON DELETE RESTRICT;
alter table potok_nutrition.generation_preparation_source_revocations_v1 add constraint generation_preparation_source_revocations_v1_source_ref_fkey FOREIGN KEY (source_ref) REFERENCES potok_nutrition.generation_preparation_sources_v1(source_ref) ON DELETE RESTRICT;
alter table potok_nutrition.generation_preparation_sources_v1 add constraint generation_preparation_sources_v1_request_operation_id_fkey FOREIGN KEY (request_operation_id) REFERENCES potok_nutrition.generation_validation_inputs_v1(request_operation_id) ON DELETE RESTRICT;
alter table potok_nutrition.generation_validation_inputs_v1 add constraint generation_validation_inputs_v1_request_operation_id_fkey FOREIGN KEY (request_operation_id) REFERENCES potok_nutrition.adaptive_nutrition_generation_requests_v2(request_operation_id) ON DELETE RESTRICT;
alter table potok_nutrition.generation_validation_receipt_bindings_v1 add constraint generation_validation_receipt_binding_request_operation_id_fkey FOREIGN KEY (request_operation_id) REFERENCES potok_nutrition.adaptive_nutrition_generation_requests_v2(request_operation_id) ON DELETE RESTRICT;
alter table potok_nutrition.generation_validation_receipt_revocations_v1 add constraint generation_validation_receipt_revocations_v1_receipt_ref_fkey FOREIGN KEY (receipt_ref) REFERENCES potok_nutrition.generation_validation_receipt_bindings_v1(receipt_ref) ON DELETE RESTRICT;
alter table potok_nutrition.generation_validation_warnings_v1 add constraint generation_validation_warnings_v1_request_operation_id_fkey FOREIGN KEY (request_operation_id) REFERENCES potok_nutrition.generation_validation_inputs_v1(request_operation_id) ON DELETE RESTRICT;
alter table potok_nutrition.nutrition_authority_heads_v1 add constraint nutrition_authority_heads_v1_preference_fk FOREIGN KEY (account_id, current_preference_revision) REFERENCES potok_nutrition.nutrition_preference_snapshots_v1(account_id, revision_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
alter table potok_nutrition.nutrition_authority_heads_v1 add constraint nutrition_authority_heads_v1_safety_fk FOREIGN KEY (account_id, current_safety_revision) REFERENCES potok_nutrition.nutrition_safety_snapshots_v1(account_id, revision_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
alter table potok_nutrition.nutrition_preference_snapshots_v1 add constraint nutrition_preference_snapshots_v1_supersedes_fk FOREIGN KEY (account_id, supersedes_revision_id) REFERENCES potok_nutrition.nutrition_preference_snapshots_v1(account_id, revision_id) ON DELETE RESTRICT;
alter table potok_nutrition.nutrition_safety_snapshots_v1 add constraint nutrition_safety_snapshots_v1_supersedes_fk FOREIGN KEY (account_id, supersedes_revision_id) REFERENCES potok_nutrition.nutrition_safety_snapshots_v1(account_id, revision_id) ON DELETE RESTRICT;
alter table potok_nutrition.validated_plan_replacement_offers_v1 add constraint validated_plan_replacement_offers_v1_source_graph_fk FOREIGN KEY (account_id, selection_id, expected_plan_revision) REFERENCES public.adaptive_nutrition_graph_revisions(user_id, selection_id, plan_revision) ON DELETE RESTRICT;
alter table potok_nutrition.validated_plan_replacement_offers_v1 add constraint validated_plan_replacement_offers_v1_selection_fk FOREIGN KEY (account_id, selection_id) REFERENCES public.user_premium_plan_selections(user_id, id) ON DELETE RESTRICT;
alter table public.adaptive_nutrition_events add constraint adaptive_nutrition_events_operation_fk FOREIGN KEY (user_id, operation_id) REFERENCES public.adaptive_nutrition_operations(user_id, operation_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
alter table public.adaptive_nutrition_graph_revisions add constraint adaptive_nutrition_graph_revisions_operation_fk FOREIGN KEY (user_id, created_by_operation_id) REFERENCES public.adaptive_nutrition_operations(user_id, operation_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
alter table public.adaptive_nutrition_graph_revisions add constraint adaptive_nutrition_graph_revisions_v2_activation_operation_fk FOREIGN KEY (user_id, activation_operation_id) REFERENCES public.adaptive_nutrition_operations(user_id, operation_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
alter table public.adaptive_nutrition_graph_revisions add constraint adaptive_nutrition_graph_revisions_v2_generation_operation_fk FOREIGN KEY (user_id, generation_operation_id) REFERENCES public.adaptive_nutrition_operations(user_id, operation_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
alter table public.adaptive_nutrition_operations add constraint adaptive_nutrition_operations_selection_fk FOREIGN KEY (user_id, selection_id) REFERENCES public.user_premium_plan_selections(user_id, id) ON DELETE RESTRICT;
alter table public.adaptive_nutrition_events add constraint adaptive_nutrition_events_supersedes_fk FOREIGN KEY (user_id, supersedes_event_id) REFERENCES public.adaptive_nutrition_events(user_id, event_id) ON DELETE RESTRICT;
alter table public.adaptive_nutrition_events add constraint adaptive_nutrition_events_source_graph_fk FOREIGN KEY (user_id, selection_id, source_plan_revision) REFERENCES public.adaptive_nutrition_graph_revisions(user_id, selection_id, plan_revision) ON DELETE RESTRICT;
alter table public.adaptive_nutrition_events add constraint adaptive_nutrition_events_selection_fk FOREIGN KEY (user_id, selection_id) REFERENCES public.user_premium_plan_selections(user_id, id) ON DELETE RESTRICT;
alter table public.adaptive_nutrition_graph_revisions add constraint adaptive_nutrition_graph_revisions_v2_supersedes_fk FOREIGN KEY (user_id, selection_id, supersedes_plan_revision) REFERENCES public.adaptive_nutrition_graph_revisions(user_id, selection_id, plan_revision) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
alter table public.adaptive_nutrition_graph_revisions add constraint adaptive_nutrition_graph_revisions_selection_fk FOREIGN KEY (user_id, selection_id) REFERENCES public.user_premium_plan_selections(user_id, id) ON DELETE RESTRICT;
alter table public.food_diary_entries add constraint food_diary_entries_nutrition_event_fk FOREIGN KEY (user_id, nutrition_event_id) REFERENCES public.adaptive_nutrition_events(user_id, event_id) ON DELETE RESTRICT;
alter table public.user_premium_meal_selections add constraint user_premium_meal_selections_user_premium_plan_selection_i_fkey FOREIGN KEY (user_premium_plan_selection_id) REFERENCES public.user_premium_plan_selections(id) ON DELETE CASCADE;
alter table public.user_premium_plan_selections add constraint user_premium_plan_selections_graph_head_fk FOREIGN KEY (user_id, id, plan_revision) REFERENCES public.adaptive_nutrition_graph_revisions(user_id, selection_id, plan_revision) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

create function potok_nutrition.reject_immutable_change_v1() returns trigger language plpgsql as $$begin raise exception 'ORIGINAL_IMMUTABLE';end$$;
create function potok_nutrition.reject_immutable_change_v2() returns trigger language plpgsql as $$begin raise exception 'ORIGINAL_IMMUTABLE';end$$;
create function potok_nutrition.validation_store_immutable_v1() returns trigger language plpgsql as $$begin raise exception 'ORIGINAL_IMMUTABLE';end$$;
CREATE TRIGGER potok_generation_request_delete_guard_v2 BEFORE DELETE OR TRUNCATE ON potok_nutrition.adaptive_nutrition_generation_requests_v2 FOR EACH STATEMENT EXECUTE FUNCTION potok_nutrition.reject_immutable_change_v2();
CREATE TRIGGER potok_goal_target_immutable_v1 BEFORE DELETE OR UPDATE OR TRUNCATE ON potok_nutrition.adaptive_nutrition_goal_targets_v1 FOR EACH STATEMENT EXECUTE FUNCTION potok_nutrition.reject_immutable_change_v2();
CREATE TRIGGER preparation_revocation_immutable BEFORE DELETE OR UPDATE ON potok_nutrition.generation_preparation_source_revocations_v1 FOR EACH ROW EXECUTE FUNCTION potok_nutrition.validation_store_immutable_v1();
CREATE TRIGGER preparation_source_immutable BEFORE DELETE OR UPDATE ON potok_nutrition.generation_preparation_sources_v1 FOR EACH ROW EXECUTE FUNCTION potok_nutrition.validation_store_immutable_v1();
CREATE TRIGGER validation_inputs_immutable BEFORE DELETE OR UPDATE ON potok_nutrition.generation_validation_inputs_v1 FOR EACH ROW EXECUTE FUNCTION potok_nutrition.validation_store_immutable_v1();
CREATE TRIGGER receipt_binding_immutable BEFORE DELETE OR UPDATE ON potok_nutrition.generation_validation_receipt_bindings_v1 FOR EACH ROW EXECUTE FUNCTION potok_nutrition.validation_store_immutable_v1();
CREATE TRIGGER receipt_revocation_immutable BEFORE DELETE OR UPDATE ON potok_nutrition.generation_validation_receipt_revocations_v1 FOR EACH ROW EXECUTE FUNCTION potok_nutrition.validation_store_immutable_v1();
CREATE TRIGGER validation_warnings_immutable BEFORE DELETE OR UPDATE ON potok_nutrition.generation_validation_warnings_v1 FOR EACH ROW EXECUTE FUNCTION potok_nutrition.validation_store_immutable_v1();
CREATE TRIGGER potok_preference_snapshots_immutable_v1 BEFORE DELETE OR UPDATE OR TRUNCATE ON potok_nutrition.nutrition_preference_snapshots_v1 FOR EACH STATEMENT EXECUTE FUNCTION potok_nutrition.reject_immutable_change_v2();
CREATE TRIGGER potok_safety_snapshots_immutable_v1 BEFORE DELETE OR UPDATE OR TRUNCATE ON potok_nutrition.nutrition_safety_snapshots_v1 FOR EACH STATEMENT EXECUTE FUNCTION potok_nutrition.reject_immutable_change_v2();
CREATE TRIGGER potok_validated_plan_offers_immutable_v1 BEFORE DELETE OR UPDATE OR TRUNCATE ON potok_nutrition.validated_plan_replacement_offers_v1 FOR EACH STATEMENT EXECUTE FUNCTION potok_nutrition.reject_immutable_change_v1();
CREATE TRIGGER potok_events_immutable_v1 BEFORE DELETE OR UPDATE OR TRUNCATE ON public.adaptive_nutrition_events FOR EACH STATEMENT EXECUTE FUNCTION potok_nutrition.reject_immutable_change_v1();
CREATE TRIGGER potok_graph_revisions_immutable_v1 BEFORE DELETE OR UPDATE OR TRUNCATE ON public.adaptive_nutrition_graph_revisions FOR EACH STATEMENT EXECUTE FUNCTION potok_nutrition.reject_immutable_change_v1();
CREATE TRIGGER potok_operations_delete_guard_v1 BEFORE DELETE OR TRUNCATE ON public.adaptive_nutrition_operations FOR EACH STATEMENT EXECUTE FUNCTION potok_nutrition.reject_immutable_change_v1();
`);
 await db.exec(draft);
 const start=async()=>{await db.query("insert into potok_closure.retirement_fences_v1 values($1,$2,$3,$3,$3,'FROZEN')",[A,K,D]);await db.query("insert into potok_closure.retirement_policy_approvals_v1 values($1,$2,'private_nutrition','ERASE_APPROVED',$3,$3)",[A,K,D]);const counts=(await db.query('select potok_closure.nutrition_cleanup_counts_v1($1) c',[A])).rows[0].c;await db.query("insert into potok_closure.retirement_nutrition_jobs_v1(account_id,closure_key,plan_digest,authorization_digest,backup_ledger_digest,independent_anchor_digest,writer_fence_digest,reviewed_policy_digest,expected_counts) values($1,$2,$3,$3,$3,$3,$3,$3,$4)",[A,K,D,counts]);return counts;};
 const counts=async owner=>(await db.query('select potok_closure.nutrition_cleanup_counts_v1($1) c',[owner])).rows[0].c;
 const remove=async(owner=A,key=K,digest=D)=>(await db.query('select potok_closure.remove_private_nutrition_v1($1,$2,$3) r',[owner,key,digest])).rows[0].r;
 return {db,start,counts,remove};}
test('real PostgreSQL actual 29 inbound FK patterns, 17 private paths and cyclic selection/graph/operation cleanup', {skip:!PGlite},async()=>{const f=await fixture();try{
 assert.equal(Object.keys(await f.start()).length,17);
 assert.ok(Object.values(await f.counts(A)).every(x=>x===1));assert.ok(Object.values(await f.counts(B)).every(x=>x===1));
 await assert.rejects(f.db.query('delete from potok_nutrition.generation_validation_inputs_v1 where account_id=$1',[B]),/IMMUTABLE_NUTRITION_HISTORY/);
 await assert.rejects(f.db.query('update potok_nutrition.generation_validation_inputs_v1 set account_id=account_id where account_id=$1',[B]),/ORIGINAL_IMMUTABLE/);
 await assert.rejects(f.remove(B),/no rows/);
 await f.db.exec('begin');const r=await f.remove();assert.equal(r.state,'VERIFIED');assert.ok(Object.values(await f.counts(A)).every(x=>x===0));await f.db.exec('rollback');
 assert.ok(Object.values(await f.counts(A)).every(x=>x===1));
 const done=await f.remove();assert.equal(done.state,'VERIFIED');assert.ok(Object.values(await f.counts(A)).every(x=>x===0));assert.ok(Object.values(await f.counts(B)).every(x=>x===1));assert.deepEqual(await f.remove(),done);
 await assert.rejects(f.db.query('insert into public.adaptive_nutrition_operations(fixture_id,user_id) values($1,$1)',[A]),/RETIREMENT_NUTRITION_WRITE_FENCED/);
 }finally{await f.db.close();}});
test('drift, diary ref, changed plan, live refresh, missing policy and unknown child owner block atomically',{skip:!PGlite},async()=>{const f=await fixture();try{
 // Before freeze, simulate legacy mismatch without weakening immutable triggers:
 // use an independently inserted child whose account_id differs from parent.
 // It is denied by the newly scoped owner resolver.
 await assert.rejects(f.db.query('insert into potok_nutrition.generation_validation_inputs_v1(fixture_id,account_id,request_operation_id) values($1,$2,$3)',[uuid(9),A,B]),/no rows/);
 await f.start();await f.db.query('insert into auth.refresh_tokens values($1)',[A]);await assert.rejects(f.remove(),/ACTIVE_SESSION/);await f.db.query('delete from auth.refresh_tokens where user_id=$1',[A]);
 await f.db.exec('create table public.unknown_ref(owner uuid, op uuid, foreign key(owner,op) references public.adaptive_nutrition_operations(user_id,operation_id))');await assert.rejects(f.remove(),/FK_DRIFT/);await f.db.exec('drop table public.unknown_ref');
 await f.db.query('insert into public.food_diary_entries(fixture_id,user_id,nutrition_event_id) values($1,$1,$1)',[A]);await assert.rejects(f.remove(),/DIARY_REFERENCES_REMAIN/);await f.db.query('delete from public.food_diary_entries where user_id=$1',[A]);
 await f.db.query("delete from potok_closure.retirement_policy_approvals_v1 where account_id=$1",[A]);await assert.rejects(f.remove(),/POLICY_REQUIRED/);
 assert.ok(Object.values(await f.counts(A)).every(x=>x===1));assert.ok(Object.values(await f.counts(B)).every(x=>x===1));
 }finally{await f.db.close();}});

test('combined private and anonymous service job receipts, exact temporary-owner proof purge before final marker',{skip:!PGlite},async()=>{const f=await fixture();try{
 const AA=uuid(4),AB=uuid(5),BB=uuid(6);
 await f.db.exec(`create schema potok_control;create schema potok_food_evidence;create schema potok_nonfood;create schema potok_recipe_review;
 create table potok_control.access_attestations(attestation_id uuid primary key,account_id uuid,capability text,previous_attestation_id uuid,evidence_ref text,reason text,operator_db_role name,issued_at timestamptz,unique(account_id,attestation_id),unique(account_id,capability,attestation_id),
 constraint access_attestations_previous_fk foreign key(account_id,capability,previous_attestation_id) references potok_control.access_attestations(account_id,capability,attestation_id) on delete restrict);
create table potok_food_evidence.exact_events_v2(actor_id uuid,authority_attestation_id uuid,snapshot jsonb,canonical_bytes bytea,
 constraint exact_events_v2_actor_id_authority_attestation_id_fkey foreign key(actor_id,authority_attestation_id) references potok_control.access_attestations(account_id,attestation_id) on delete restrict);
create table potok_food_evidence.review_events_v1(actor_id uuid,authority_attestation_id uuid,snapshot jsonb,
 constraint review_events_v1_actor_id_authority_attestation_id_fkey foreign key(actor_id,authority_attestation_id) references potok_control.access_attestations(account_id,attestation_id) on delete restrict);
create table potok_nonfood.events_v1(actor_id uuid,authority_id uuid,snapshot jsonb,
 constraint events_v1_actor_id_authority_id_fkey foreign key(actor_id,authority_id) references potok_control.access_attestations(account_id,attestation_id) on delete restrict);
create table potok_food_evidence.exact_requests_v2(actor_id uuid,receipt jsonb,raw_request bytea);
create table potok_food_evidence.review_requests_v1(actor_id uuid,receipt jsonb,canonical_request bytea);
create table potok_nonfood.receipts_v1(actor_id uuid,receipt jsonb,raw_bytes bytea);
create table potok_recipe_review.decisions_v1(reviewer_id uuid,recipe_revision_id uuid,evidence_digest text,request_id uuid,decision text,decided_at timestamptz);
create table public.user_profiles(user_id uuid,admin_provenance_id uuid,premium_provenance_id uuid,
 constraint user_profiles_admin_provenance_fk foreign key(user_id,admin_provenance_id) references potok_control.access_attestations(account_id,attestation_id) on delete restrict,
 constraint user_profiles_premium_provenance_fk foreign key(user_id,premium_provenance_id) references potok_control.access_attestations(account_id,attestation_id) on delete restrict);
create function potok_control.reject_access_attestation_mutation_v2() returns trigger language plpgsql as $$begin raise exception 'ORIGINAL_IMMUTABLE';end$$;
create trigger reject_access_attestation_update_delete_v2 before delete or update on potok_control.access_attestations for each row execute function potok_control.reject_access_attestation_mutation_v2();
create trigger reject_access_attestation_truncate_v2 before truncate on potok_control.access_attestations for each statement execute function potok_control.reject_access_attestation_mutation_v2();
insert into potok_control.access_attestations values('${AA}','${A}','admin',null,'A email raw','A name','private',now()),('${AB}','${A}','admin','${AA}','A raw2','A private reason','private',now()),('${BB}','${B}','admin',null,'B source','B private','private',now());
insert into potok_food_evidence.exact_events_v2 values('${B}','${BB}','{"owner":"B"}','B data'::bytea);
`);
 const service=readFileSync(new URL('../../supabase/migration_drafts/20261221_account_service_history_minimization_candidate_v1.sql',import.meta.url),'utf8');await f.db.exec(service);
 await f.start();await f.db.query("insert into potok_closure.retirement_policy_approvals_v1 values($1,$2,'access_attestations','ANONYMIZE_APPROVED',$3,$3)",[A,K,D]);
 await f.db.query("insert into potok_closure.retirement_service_jobs_v1(account_id,closure_key,plan_digest,authorization_digest,backup_ledger_digest,independent_anchor_digest,writer_fence_digest,approved_policy_digest,reviewed_unlinked_scope_digest,expected_attestations) values($1,$2,$3,$3,$3,$3,$3,$3,$3,2)",[A,K,D]);
 await assert.rejects(f.db.query('select potok_closure.assert_completed_owner_cleanup_jobs_v1($1,$2,$3)',[A,K,D]),/RECEIPTS_REQUIRED/);
 await f.remove();await f.db.query('select potok_closure.minimize_unlinked_service_history_v1($1,$2,$3)',[A,K,D]);
 await f.db.query('select potok_closure.assert_completed_owner_cleanup_jobs_v1($1,$2,$3)',[A,K,D]);
 await assert.rejects(f.db.query('select potok_closure.purge_completed_owner_cleanup_jobs_v1($1,$2,$3)',[A,K,D]),/COMPLETION_BINDING/);
 // Disposable fixture simulates verified existing registration and provider phase.
 await f.db.query("update potok_closure.retirement_fences_v1 set state='REGISTRATION_REMOVED' where account_id=$1",[A]);await f.db.query('delete from auth.users where id=$1',[A]);
 await f.db.query('select potok_closure.purge_completed_owner_cleanup_jobs_v1($1,$2,$3)',[A,K,D]);
 assert.deepEqual((await f.db.query('select (select count(*)::int from potok_closure.retirement_nutrition_jobs_v1) n,(select count(*)::int from potok_closure.retirement_service_jobs_v1) s')).rows,[{n:0,s:0}]);
 assert.deepEqual((await f.db.query('select category,total::int from potok_closure.anonymous_service_review_totals_v1')).rows,[{category:'access_review',total:2}]);assert.ok(Object.values(await f.counts(B)).every(x=>x===1));
 }finally{await f.db.close();}});
