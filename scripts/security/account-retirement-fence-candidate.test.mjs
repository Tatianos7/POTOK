import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const PGlite=process.env.POTOK_PGLITE_MODULE?(await import(process.env.POTOK_PGLITE_MODULE)).PGlite:null;
import {stagingRestrictManifest} from './account-erasure-restrict-evidence.mjs';
const draft=readFileSync(new URL('../../supabase/migration_drafts/20261221_account_retirement_fence_candidate_v1.sql',import.meta.url),'utf8');
const canonical=readFileSync(new URL('./private-storage-closure-canonical-fixture.sql',import.meta.url),'utf8');
const storageDraft=readFileSync(new URL('../../supabase/migration_drafts/20261222_private_storage_closure_session_candidate_v1.sql',import.meta.url),'utf8');
const id=n=>'12000000-0000-4000-8000-'+String(n).padStart(12,'0');
const A=id(1),B=id(2),K=id(3),SA=id(4),SB=id(5),PA=id(6),PB=id(7),D='a'.repeat(64),R='b'.repeat(64),DATE='2026-01-01T00:00:00Z';
async function fixture(){
 const db=new PGlite();
 await db.exec(`
 create role anon;create role authenticated;create role service_role;
 create schema auth;create schema potok_closure;create schema potok_food_evidence;
 create table auth.users(id uuid primary key, created_at timestamptz not null,is_anonymous boolean not null default false,banned_until timestamptz,deleted_at timestamptz);
 create table auth.sessions(id uuid primary key,user_id uuid not null references auth.users(id) on delete cascade,not_after timestamptz);
 create table auth.refresh_tokens(id int primary key,user_id text not null,revoked boolean);
 create table potok_closure.accounts_v1(account_id uuid primary key references auth.users(id) on delete restrict,state text not null,revision bigint not null default 1,closure_key uuid);
 create table potok_closure.registration_permits_v1(permit_id uuid primary key,account_id uuid not null references auth.users(id) on delete restrict,expected_created_at timestamptz not null,reviewed_source_sha256 text not null,expires_at timestamptz not null);
 create table potok_closure.registration_records_v1(account_id uuid primary key references auth.users(id) on delete restrict,origin text not null,auth_created_at timestamptz not null,permit_id uuid references potok_closure.registration_permits_v1(permit_id) on delete restrict);
 create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('sub',current_setting('fixture.uid',true),'session_id',current_setting('fixture.sid',true),'role','authenticated','exp',4102444800)$$;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.uid',true),'')::uuid$$;
 ${canonical}
 create function potok_closure.guard_transition_v1() returns trigger language plpgsql as $$begin if tg_op<>'UPDATE' then raise exception 'CLOSURE_STATE_RETIREMENT_NOT_REVIEWED';end if; if old.state<>'ACTIVE' or new.state<>'CLOSING' or new.revision<>old.revision+1 or new.closure_key is null then raise exception 'CLOSURE_TRANSITION_INVALID';end if;return new;end$$;
 create function potok_closure.commit_owner_v1() returns trigger language plpgsql as $$begin if new.account_id is distinct from potok_closure.owner_v1() then raise exception 'CLOSURE_OWNER_MISMATCH';end if;return null;end$$;
 create function potok_closure.reject_registration_mutation_v1() returns trigger language plpgsql as $$begin raise exception 'IMMUTABLE_ACCOUNT_REGISTRATION';end$$;
 create trigger monotonic_state_v1 before delete or update on potok_closure.accounts_v1 for each row execute function potok_closure.guard_transition_v1();
 create trigger no_truncate_v1 before truncate on potok_closure.accounts_v1 for each statement execute function potok_closure.guard_transition_v1();
 create constraint trigger commit_owner_v1 after update on potok_closure.accounts_v1 deferrable initially deferred for each row execute function potok_closure.commit_owner_v1();
 create trigger immutable_registration_permit_v1 before delete or update or truncate on potok_closure.registration_permits_v1 for each statement execute function potok_closure.reject_registration_mutation_v1();
 create trigger immutable_registration_record_v1 before delete or update or truncate on potok_closure.registration_records_v1 for each statement execute function potok_closure.reject_registration_mutation_v1();
 insert into auth.users(id,created_at,is_anonymous) values('${A}','${DATE}',false),('${B}','${DATE}',false);
 insert into auth.sessions(id,user_id) values('${SA}','${A}'),('${SB}','${B}');
 insert into auth.refresh_tokens values(1,'${A}',false),(2,'${B}',false);
 insert into potok_closure.accounts_v1(account_id,state) values('${A}','ACTIVE'),('${B}','ACTIVE');
 insert into potok_closure.registration_permits_v1 values('${PA}','${A}','${DATE}','${D}',now()+interval '1 day'),('${PB}','${B}','${DATE}','${D}',now()+interval '1 day');
 insert into potok_closure.registration_records_v1 values('${A}','REVIEWED_EXISTING','${DATE}','${PA}'),('${B}','REVIEWED_EXISTING','${DATE}','${PB}');
 `);
 for(const schema of new Set(stagingRestrictManifest.map(x=>x.relation.split('.')[0])))if(!['public','potok_closure','potok_food_evidence'].includes(schema)) await db.exec("create schema "+schema);
 for(const x of stagingRestrictManifest.filter(x=>!x.relation.startsWith('potok_closure.'))){
  await db.exec(`create table ${x.relation}(id int primary key,${x.ownerColumn} uuid not null constraint ${x.constraint} references auth.users(id)${x.deleteAction==='r'?' on delete restrict':''});`);
  await db.query(`insert into ${x.relation} values(2,$1)`,[B]);
 }
 await db.exec(`
 alter table potok_nutrition.adaptive_nutrition_generation_requests_v2 add column request_operation_id uuid unique;
 update potok_nutrition.adaptive_nutrition_generation_requests_v2 set request_operation_id='${SB}' where account_id='${B}';
 create table potok_nutrition.generation_validation_inputs_v1(request_operation_id uuid primary key references potok_nutrition.adaptive_nutrition_generation_requests_v2(request_operation_id));
 create table potok_nutrition.generation_preparation_sources_v1(source_ref uuid primary key,request_operation_id uuid references potok_nutrition.generation_validation_inputs_v1(request_operation_id));
 create table potok_nutrition.generation_preparation_source_revocations_v1(source_ref uuid references potok_nutrition.generation_preparation_sources_v1(source_ref));
 create table potok_nutrition.generation_validation_receipt_bindings_v1(receipt_ref uuid primary key,request_operation_id uuid references potok_nutrition.adaptive_nutrition_generation_requests_v2(request_operation_id));
 create table potok_nutrition.generation_validation_receipt_revocations_v1(receipt_ref uuid references potok_nutrition.generation_validation_receipt_bindings_v1(receipt_ref));
 create table potok_nutrition.generation_validation_warnings_v1(request_operation_id uuid references potok_nutrition.generation_validation_inputs_v1(request_operation_id));
 create table potok_nutrition.validated_plan_replacement_offers_v1(account_id uuid);
 create table public.adaptive_nutrition_events(user_id uuid);
 create table public.adaptive_nutrition_graph_revisions(user_id uuid);
 create table public.user_premium_plan_selections(user_id uuid);
 insert into potok_nutrition.generation_validation_inputs_v1 values('${SB}');
 insert into potok_nutrition.generation_preparation_sources_v1 values('${SB}','${SB}');
 insert into potok_nutrition.generation_preparation_source_revocations_v1 values('${SB}');
 insert into potok_nutrition.generation_validation_receipt_bindings_v1 values('${SB}','${SB}');
 insert into potok_nutrition.generation_validation_receipt_revocations_v1 values('${SB}');
 insert into potok_nutrition.generation_validation_warnings_v1 values('${SB}');
 `);
 await db.exec(draft);
 const bind=async(a,s)=>{await db.query("select set_config('fixture.uid',$1,false),set_config('fixture.sid',$2,false)",[a,s]);};
 await bind(A,SA);
 const auth=()=>db.query("insert into potok_closure.retirement_authorizations_v1 values($1,$2,$3,array[$4]::uuid[],$5,$5,$5,$5,$5,$5,now()+interval '1 day')",[A,K,DATE,PA,D]);
 const evidence=async()=>{await db.query("insert into potok_closure.retirement_evidence_v1 values($1,$2,$3,$3,$3,$3,$3,$3,$3,$3,$3,now()+interval '1 day')",[A,K,D]);
  for(const [category,decision] of [["registration_records","ERASE_APPROVED"],["private_nutrition","ERASE_APPROVED"],["private_free","ERASE_APPROVED"],["published_shared_catalog","ANONYMIZE_APPROVED"],["access_attestations","ANONYMIZE_APPROVED"],["shared_evidence_history","ANONYMIZE_APPROVED"],["support_billing_provider","ERASE_APPROVED"],["retirement_marker","REVIEWED_MINIMAL_RETENTION"]]) await db.query("insert into potok_closure.retirement_policy_approvals_v1 values($1,$2,$3,$4,$5,$5,$5)",[A,K,category,decision,D]);};
 const completeEvidence=()=>db.query("insert into potok_closure.retirement_completion_evidence_v1 values($1,$2,$3,$3,$3,$4,$3,$3,$3)",[A,K,D,R]);
 const freeze=async()=> (await db.query('select potok_closure.freeze_for_retirement_v1($1) f',[K])).rows[0].f;
 const retire=async(a=A,k=K,d=D)=> (await db.query('select potok_closure.remove_retirement_registration_v1($1,$2,$3) f',[a,k,d])).rows[0].f;
 const verify=async(d=R)=> (await db.query('select potok_closure.verify_retirement_completion_v1($1,$2,$3,$4) f',[A,K,D,d])).rows[0].f;
 const revoke=async()=>{await db.query('delete from auth.sessions where user_id=$1',[A]);await db.query('delete from auth.refresh_tokens where user_id=$1',[A]);};
 const counts=async owner=>(await db.query("select (select count(*)::int from potok_closure.accounts_v1 where account_id=$1) a,(select count(*)::int from potok_closure.registration_records_v1 where account_id=$1) r,(select count(*)::int from potok_closure.registration_permits_v1 where account_id=$1) p,(select count(*)::int from auth.users where id=$1) u",[owner])).rows[0];
 return {db,bind,auth,evidence,completeEvidence,freeze,retire,verify,revoke,counts};
}
test('exact owner registration cleanup, durable fence across Auth deletion, repeat and completion receipt', {skip:!PGlite},async()=>{
 const f=await fixture();try{
  await assert.rejects(f.freeze(),/no rows/);await f.auth();const tomb=await f.freeze();assert.equal(tomb.state,'FROZEN');assert.equal((await f.freeze()).revision,1);
  await assert.rejects(f.db.query('select potok_closure.assert_active_v1()'),/ACCOUNT_NOT_ACTIVE/);
  await assert.rejects(f.retire(),/no rows/);await f.evidence();
  await assert.rejects(f.retire(),/RETIREMENT_AUTH_FENCE_NOT_VERIFIED/);await f.revoke();
  await f.db.query("delete from potok_closure.retirement_policy_approvals_v1 where account_id=$1 and category='shared_evidence_history'",[A]);
  await assert.rejects(f.retire(),/RETIREMENT_POLICY_APPROVALS_INCOMPLETE/);
  await f.db.query("insert into potok_closure.retirement_policy_approvals_v1 values($1,$2,'shared_evidence_history','ANONYMIZE_APPROVED',$3,$3,$3)",[A,K,D]);
  await assert.rejects(f.retire(B),/no rows/);
  await f.db.query('insert into potok_control.access_attestations values(1,$1)',[A]);
  await assert.rejects(f.retire(),/RETIREMENT_OTHER_RESTRICT_ROWS_REMAIN/);
  await f.db.query('delete from potok_control.access_attestations where account_id=$1',[A]); // disposable fixture only
  await f.db.exec('create table public.unknown_ref(id uuid references auth.users(id));');
  await assert.rejects(f.retire(),/RETIREMENT_RESTRICT_SCHEMA_DRIFT/);
  await f.db.exec('drop table public.unknown_ref;');
  await f.db.query('insert into public.user_premium_plan_selections values($1)',[A]);
  await assert.rejects(f.retire(),/RETIREMENT_NUTRITION_ROWS_REMAIN/);
  await f.db.query('delete from public.user_premium_plan_selections where user_id=$1',[A]); // disposable fixture only
  const closed=await f.retire();assert.equal(closed.state,'REGISTRATION_REMOVED');assert.equal((await f.retire()).revision,2);
  assert.deepEqual(await f.counts(A),{a:0,r:0,p:0,u:1});
  assert.deepEqual(await f.counts(B),{a:1,r:1,p:1,u:1});
  await assert.rejects(f.db.query("insert into potok_closure.accounts_v1(account_id,state) values($1,'ACTIVE')",[A]),/RETIRED_ACCOUNT_CANNOT_REGISTER/);
  await assert.rejects(f.verify(),/RETIREMENT_PROVIDER_READBACK_NOT_EMPTY/);
  // Only synthetic fixture simulates successful provider admin deletion.
  await f.db.query('delete from auth.users where id=$1',[A]);
  await assert.rejects(f.verify(),/RETIREMENT_COMPLETION_EVIDENCE_REQUIRED/);await f.completeEvidence();
  assert.equal((await f.verify()).state,'VERIFIED');assert.equal((await f.verify()).revision,3);await assert.rejects(f.verify('c'.repeat(64)),/RETIREMENT_RECEIPT_CHANGED/);
  assert.deepEqual(await f.counts(B),{a:1,r:1,p:1,u:1});await f.bind(B,SB);assert.equal(Number((await f.db.query('select potok_closure.assert_active_v1() rev')).rows[0].rev),1);
 }finally{await f.db.close();}
});
test('retries, mismatched owner evidence and old session fail closed; immutable ordinary rows remain protected',{skip:!PGlite},async()=>{
 const f=await fixture();try{
  await f.auth();await f.bind(B,SB);await assert.rejects(f.freeze(),/no rows/);await f.bind(A,SA);await f.freeze();await f.evidence();await f.revoke();
  await assert.rejects(f.retire(A,K,'c'.repeat(64)),/RETIREMENT_BINDING_MISMATCH/);
  await assert.rejects(f.db.query('delete from potok_closure.registration_permits_v1 where account_id=$1',[B]),/IMMUTABLE/);
  await assert.rejects(f.db.query('update potok_closure.registration_records_v1 set origin=origin'),/IMMUTABLE/);
  await assert.rejects(f.db.query('truncate potok_closure.registration_records_v1'),/IMMUTABLE/);
  await f.db.exec('begin isolation level repeatable read');await assert.rejects(f.retire(),/READ_COMMITTED_TRANSACTION_REQUIRED/);await f.db.exec('rollback');
  await f.db.exec('begin');await f.retire();await f.db.exec('rollback');assert.deepEqual(await f.counts(A),{a:1,r:1,p:1,u:1});
  assert.equal((await f.retire()).state,'REGISTRATION_REMOVED');assert.deepEqual(await f.counts(B),{a:1,r:1,p:1,u:1});
 }finally{await f.db.close();}
});
test('application roles cannot read or invoke destructive retirement candidate',{skip:!PGlite},async()=>{
 const f=await fixture();try{
  for(const role of ['anon','authenticated','service_role']){
    assert.equal((await f.db.query("select has_table_privilege($1,'potok_closure.retirement_fences_v1','select') yes",[role])).rows[0].yes,false);
    assert.equal((await f.db.query("select has_function_privilege($1,'potok_closure.remove_retirement_registration_v1(uuid,uuid,text)','execute') yes",[role])).rows[0].yes,false);
    assert.equal((await f.db.query("select has_function_privilege($1,'potok_closure.freeze_for_retirement_v1(uuid)','execute') yes",[role])).rows[0].yes,false);
    assert.equal((await f.db.query("select has_function_privilege($1,'potok_closure.verify_retirement_completion_v1(uuid,uuid,text,text)','execute') yes",[role])).rows[0].yes,false);
  }
  assert.equal((await f.db.query("select count(*)::int n from pg_constraint where conrelid='potok_closure.retirement_fences_v1'::regclass and contype='f'")).rows[0].n,0);
 }finally{await f.db.close();}
});

test('independent witnessed ledger intent and terminal marker agree across SQL receipt', {skip:!PGlite},async()=>{
 const {initializeSyntheticDeletionLedger,initializeSyntheticDeletionWitness,advanceSyntheticDeletionWitness,readSyntheticDeletionWitness,projectSyntheticLedger}=await import(process.env.POTOK_INDEPENDENT_LEDGER_MODULE??'./independent-deletion-ledger.mjs');
 const {mkdtempSync,rmSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const folder=mkdtempSync(join(tmpdir(),'potok-retirement-witness-'));
 const {journal,head:h0}=initializeSyntheticDeletionLedger(join(folder,'closure.synthetic-deletions.sqlite'));
 const witness=join(folder,'closure.synthetic-deletions.head');initializeSyntheticDeletionWitness(witness,h0);
 const intent={accountId:A,closureKey:K,planDigest:D,ledgerDigest:D,authorizationDigest:D};
 const f=await fixture();try{
   const h1=journal.appendClosureIntent(intent,h0);
   assert.throws(()=>journal.readVerified(readSyntheticDeletionWitness(witness)),/head_missing_or_stale/);
   advanceSyntheticDeletionWitness(witness,h0,h1);
   const live=journal.readVerified(readSyntheticDeletionWitness(witness));
   assert.deepEqual(live.closures.get(K).intent,intent);
   await f.auth();const fence=await f.freeze();await f.revoke();await f.evidence();
   await f.db.query('update potok_closure.retirement_evidence_v1 set independent_anchor_digest=$1 where account_id=$2',[h1.digest,A]);
   assert.equal(fence.backup_ledger_digest,intent.ledgerDigest);assert.equal(fence.authorization_digest,intent.authorizationDigest);
   await f.retire();await f.db.query('delete from auth.users where id=$1',[A]); // disposable fixture simulates provider
   assert.throws(()=>projectSyntheticLedger(journal,h1,{objects:[]},D),/unfinished_closure/);
   const h2=journal.appendClosureReceipt({...intent,receiptDigest:R},h1);
   assert.throws(()=>journal.readVerified(readSyntheticDeletionWitness(witness)),/head_missing_or_stale/);
   advanceSyntheticDeletionWitness(witness,h1,h2);
   await f.completeEvidence();await f.db.query('update potok_closure.retirement_completion_evidence_v1 set independent_anchor_digest=$1 where account_id=$2',[h2.digest,A]);
   const marker=await f.verify();
   const approved=journal.readVerified(readSyntheticDeletionWitness(witness)).closures.get(K).receipt;
   assert.deepEqual({accountId:marker.account_id,closureKey:marker.closure_key,planDigest:marker.plan_digest,ledgerDigest:marker.backup_ledger_digest,authorizationDigest:marker.authorization_digest,receiptDigest:marker.closure_receipt_digest},approved);
   assert.deepEqual(await f.counts(B),{a:1,r:1,p:1,u:1});
 }finally{journal.close();await f.db.close();rmSync(folder,{recursive:true,force:true});}
});

test('private nutrition inventory follows actual indirect FK chain in dependency order, B descendants never included',{skip:!PGlite},async()=>{
 const f=await fixture();try{
  await f.auth();await f.freeze();
  await f.db.query('insert into potok_nutrition.adaptive_nutrition_generation_requests_v2 values(1,$1,$2)',[A,SA]);
  await f.db.query('insert into potok_nutrition.generation_validation_inputs_v1 values($1)',[SA]);
  await f.db.query('insert into potok_nutrition.generation_preparation_sources_v1 values($1,$1)',[SA]);
  await f.db.query('insert into potok_nutrition.generation_preparation_source_revocations_v1 values($1)',[SA]);
  await f.db.query('insert into potok_nutrition.generation_validation_receipt_bindings_v1 values($1,$1)',[SA]);
  await f.db.query('insert into potok_nutrition.generation_validation_receipt_revocations_v1 values($1)',[SA]);
  await f.db.query('insert into potok_nutrition.generation_validation_warnings_v1 values($1)',[SA]);
  const rows=(await f.db.query('select * from potok_closure.retirement_nutrition_inventory_v1($1,$2)',[A,K])).rows;
  assert.equal(rows.length,16);assert.ok(rows.slice(0,6).every(x=>Number(x.remaining)===1));
  assert.equal(Number(rows[9].remaining),1);assert.equal(Number(rows[10].remaining),0);
  assert.throws(()=>{if(rows.some(r=>Number(r.remaining)>0))throw Error('immutable_nutrition_requires_review');},/immutable_nutrition_requires_review/);
  await assert.rejects(f.db.query('select * from potok_closure.retirement_nutrition_inventory_v1($1,$2)',[B,K]),/RETIREMENT_FENCE_REQUIRED/);
  assert.equal((await f.db.query('select count(*)::int n from potok_nutrition.generation_validation_inputs_v1')).rows[0].n,2);
 }finally{await f.db.close();}
});

test('actual canonical owner check and retirement freeze compose with candidate private Storage policy on both accounts', {skip:!PGlite},async()=>{
 const f=await fixture();try{
  await f.db.exec(`
   create schema storage;
   create table storage.objects(id serial primary key,bucket_id text not null,name text not null);
   alter table storage.objects enable row level security;
   grant usage on schema auth,storage to authenticated,anon;
   grant select,insert,update,delete on storage.objects to authenticated,anon;
   grant usage on sequence storage.objects_id_seq to authenticated;
   create policy fixture_owner on storage.objects to authenticated using (name like 'user/'||auth.uid()::text||'/%') with check (name like 'user/'||auth.uid()::text||'/%');
   `);
  await f.db.exec(storageDraft);
  const own=owner=>'user/'+owner+'/recipes/fixture/cover.jpg';
  await f.db.query("insert into storage.objects(bucket_id,name) values('recipe-photos',$1),('recipe-photos',$2)",[own(A),own(B)]);
  const visible=async()=>Number((await f.db.query('select count(*) n from storage.objects')).rows[0].n);
  await f.db.exec('set role authenticated');assert.equal(await visible(),1);await f.db.exec('reset role');
  await f.auth();await f.freeze(); // actual candidate freeze, canonical owner and commit guard
  await f.db.exec('set role authenticated');assert.equal(await visible(),0);
  await assert.rejects(f.db.query("insert into storage.objects(bucket_id,name) values('recipe-photos',$1)",[own(A)+'-new']),/row-level security/);
  await f.db.exec('reset role');await f.revoke();await f.db.exec('set role authenticated');assert.equal(await visible(),0);
  await f.db.exec('reset role');await f.bind(B,SB);await f.db.exec('set role authenticated');assert.equal(await visible(),1);
  await f.db.query("insert into storage.objects(bucket_id,name) values('recipe-photos',$1)",[own(B)+'-new']);assert.equal(await visible(),2);
  await f.db.exec('reset role');assert.equal(await visible(),3);
 }finally{await f.db.close();}
});
