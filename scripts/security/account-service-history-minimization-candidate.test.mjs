import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const PGlite=process.env.POTOK_PGLITE_MODULE?(await import(process.env.POTOK_PGLITE_MODULE)).PGlite:null;
const draft=readFileSync(new URL('../../supabase/migration_drafts/20261221_account_service_history_minimization_candidate_v1.sql',import.meta.url),'utf8');
const uuid=n=>'12000000-0000-4000-8000-'+String(n).padStart(12,'0'),A=uuid(1),B=uuid(2),K=uuid(3),AA=uuid(4),AB=uuid(5),BB=uuid(6),D='a'.repeat(64);
async function fixture(){const db=new PGlite();await db.exec(`
create role anon;create role authenticated;create role service_role;
create schema auth;create schema potok_closure;create schema potok_control;create schema potok_food_evidence;create schema potok_nonfood;create schema potok_recipe_review;
create table auth.users(id uuid primary key);insert into auth.users values('${A}'),('${B}');
create table auth.sessions(id uuid primary key,user_id uuid);create table auth.refresh_tokens(user_id text);
create table potok_closure.retirement_fences_v1(account_id uuid primary key,closure_key uuid,plan_digest text,authorization_digest text,backup_ledger_digest text,state text);
create table potok_closure.retirement_policy_approvals_v1(account_id uuid,closure_key uuid,category text,decision text,policy_digest text,authorization_digest text);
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
`);await db.exec(draft);
 const start=async()=>{await db.query("insert into potok_closure.retirement_fences_v1 values($1,$2,$3,$3,$3,'FROZEN')",[A,K,D]);await db.query("insert into potok_closure.retirement_policy_approvals_v1 values($1,$2,'access_attestations','ANONYMIZE_APPROVED',$3,$3)",[A,K,D]);await db.query("insert into potok_closure.retirement_service_jobs_v1(account_id,closure_key,plan_digest,authorization_digest,backup_ledger_digest,independent_anchor_digest,writer_fence_digest,approved_policy_digest,reviewed_unlinked_scope_digest,expected_attestations) values($1,$2,$3,$3,$3,$3,$3,$3,$3,2)",[A,K,D]);};
 const run=async()=> (await db.query('select potok_closure.minimize_unlinked_service_history_v1($1,$2,$3) r',[A,K,D])).rows[0].r;
 return {db,start,run};}
test('real PostgreSQL attestation owner chain is replaced only by nonidentifying global count; B and immutable guards preserved, atomic retry',{skip:!PGlite},async()=>{const f=await fixture();try{
 await f.start();await assert.rejects(f.db.query('delete from potok_control.access_attestations where account_id=$1',[B]),/IMMUTABLE_ACCESS_ATTESTATION/);
 await assert.rejects(f.db.query('update potok_control.access_attestations set reason=reason where account_id=$1',[B]),/ORIGINAL_IMMUTABLE/);
 await f.db.exec('begin');await f.run();await f.db.exec('rollback');
 assert.equal((await f.db.query('select count(*)::int n from potok_control.access_attestations where account_id=$1',[A])).rows[0].n,2);
 const r=await f.run();assert.equal(r.state,'VERIFIED');assert.deepEqual(await f.run(),r);
 assert.deepEqual((await f.db.query('select category,total::int from potok_closure.anonymous_service_review_totals_v1')).rows,[{category:'access_review',total:2}]);
 assert.equal((await f.db.query('select count(*)::int n from potok_control.access_attestations where account_id=$1',[A])).rows[0].n,0);
 assert.equal((await f.db.query('select reason from potok_control.access_attestations where account_id=$1',[B])).rows[0].reason,'B private');
 assert.deepEqual((await f.db.query('select snapshot from potok_food_evidence.exact_events_v2 where actor_id=$1',[B])).rows,[{snapshot:{owner:'B'}}]);
 await assert.rejects(f.db.query("insert into potok_recipe_review.decisions_v1(reviewer_id) values($1)",[A]),/RETIREMENT_SERVICE_WRITE_FENCED/);
 }finally{await f.db.close();}});
test('linked raw actor payload/reviewer receipt blocks without destroying identity-bearing canonical history',{skip:!PGlite},async()=>{const f=await fixture();try{
 await f.db.query("insert into potok_food_evidence.exact_events_v2 values($1,$2,'{\"actor\":\"A\",\"payload\":\"sensitive\"}','A private'::bytea)",[A,AA]);await f.start();
 await assert.rejects(f.run(),/RETIREMENT_SHARED_EVIDENCE_REMODEL_REQUIRED/);
 assert.equal((await f.db.query('select count(*)::int n from potok_control.access_attestations where account_id=$1',[A])).rows[0].n,2);
 assert.equal((await f.db.query('select snapshot from potok_food_evidence.exact_events_v2 where actor_id=$1',[A])).rows[0].snapshot.payload,'sensitive');
 assert.equal((await f.db.query('select count(*)::int n from potok_closure.anonymous_service_review_totals_v1')).rows[0].n,0);
 }finally{await f.db.close();}});
test('shared proposal reviewer, referenced profile, FK drift, and missing policy block independently',{skip:!PGlite},async()=>{for(const scenario of ['recipe','profile','fk','policy']){const f=await fixture();try{
 if(scenario==='recipe')await f.db.query("insert into potok_recipe_review.decisions_v1(reviewer_id,recipe_revision_id,decision) values($1,$2,'APPROVED')",[A,AA]);
 if(scenario==='profile')await f.db.query('insert into public.user_profiles(user_id,admin_provenance_id) values($1,$2)',[A,AA]);
 if(scenario==='fk')await f.db.exec('create table public.unreviewed_service_ref(id uuid references potok_control.access_attestations(attestation_id))');
 await f.start();if(scenario==='policy')await f.db.query('delete from potok_closure.retirement_policy_approvals_v1 where account_id=$1',[A]);
 await assert.rejects(f.run(),/REMODEL_REQUIRED|PROFILE_REFERENCE_REMAINS|FK_DRIFT|POLICY_REQUIRED/);
 assert.equal((await f.db.query('select count(*)::int n from potok_control.access_attestations where account_id=$1',[A])).rows[0].n,2);
 }finally{await f.db.close();}}});
