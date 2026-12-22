import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {verifyCatalogScopeReceipt} from './account-erasure-durable-rehearsal.mjs';
const PGlite=process.env.POTOK_PGLITE_MODULE?(await import(process.env.POTOK_PGLITE_MODULE)).PGlite:null;
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const A=id(1),B=id(2),K=id(3),SH=id(4),PA=id(5),PB=id(6),AL=id(7),BR=id(8),LE=id(9);
const sql=await readFile(new URL('../../supabase/migration_drafts/20261221_account_catalog_erasure_candidate_v1.sql',import.meta.url),'utf8');
async function fixture(){
 const db=new PGlite();
 await db.exec([
 'create role anon;create role authenticated;create role service_role;',
 'create schema auth;create table auth.users(id uuid primary key);',
 'create schema potok_private_catalog_intake;',
 'create table public.foods(id uuid primary key,canonical_food_id uuid references public.foods(id) on delete set null,created_by_user_id uuid references auth.users(id) on delete set null,source text,verified bool,product_scope text,source_version text,photo text,name text,brand text,barcode text,unit text default \'g\',calories numeric,protein numeric default 10,fat numeric default 5,carbs numeric default 17,catalog_hidden_at timestamptz,updated_at timestamptz default now());',
 'create table public.food_aliases(id uuid primary key,canonical_food_id uuid references public.foods(id) on delete cascade,created_by_user_id uuid references auth.users(id) on delete set null,source text,verified bool,alias text,updated_at timestamptz default now());',
 'create table potok_private_catalog_intake.product_offers_v1(fingerprint text primary key,product jsonb,review_status text,published_food_id uuid references public.foods(id) on delete set null,reviewed_by uuid);',
 'create table public.favorite_products(id uuid primary key,user_id uuid,canonical_food_id uuid references foods(id));',
 'create table public.food_alias_apply_audit(id uuid primary key,alias_id uuid references food_aliases(id) on delete set null,canonical_food_id uuid references foods(id) on delete set null);',
 'create table public.food_diary_entries(id uuid primary key,user_id uuid,canonical_food_id uuid references foods(id) on delete set null,calories numeric);',
 'create table public.food_missing_food_drafts(id uuid primary key,applied_food_id uuid references foods(id) on delete set null);',
 'create table public.food_search_events(id uuid primary key,user_id uuid,selected_canonical_food_id uuid references foods(id) on delete set null);',
 'create table public.food_search_review_queue(id uuid primary key,applied_alias_id uuid references food_aliases(id) on delete set null,suggested_canonical_food_id uuid references foods(id) on delete set null);',
 'create table public.recipes(id uuid primary key,user_id uuid,ingredients jsonb);',
 'create table public.recipe_ingredients(id uuid primary key,recipe_id uuid references recipes(id),food_id uuid references foods(id));',
 "insert into auth.users values ('"+A+"'),('"+B+"');",
 "insert into foods(id,canonical_food_id,created_by_user_id,source,verified,product_scope,source_version,name,calories) values ('"+SH+"','"+SH+"','"+A+"','brand',true,null,'admin-reviewed-voluntary-offer-v1','Public verified',155),('"+PA+"','"+PA+"','"+A+"','user',false,null,null,'A personal',110),('"+PB+"','"+PB+"','"+B+"','user',false,null,null,'B personal',190);",
 "insert into food_aliases(id,canonical_food_id,created_by_user_id,source,verified,alias) values ('"+AL+"','"+PA+"','"+A+"','user',false,'A alias');",
 "insert into potok_private_catalog_intake.product_offers_v1 values ('accepted','{\"name\":\"Public verified\",\"brand\":null,\"barcode\":null,\"basis\":\"grams\",\"calories\":155,\"protein\":10,\"fat\":5,\"carbs\":17}','accepted','"+SH+"','"+B+"'),('pending','{\"name\":\"Not public\"}','pending',null,null),('rejected','{\"name\":\"Rejected\"}','rejected',null,null);",
 "insert into food_diary_entries values ('"+BR+"','"+B+"','"+SH+"',151);"
 ].join('\n'));
 await db.exec(sql);
 return db;
}
async function plan(db,owner=A){return (await db.query('select potok_private_catalog_intake.account_catalog_erasure_manifest_v1($1) as m',[owner])).rows[0].m;}
async function apply(db,m,owner=A,key=K){return (await db.query('select potok_private_catalog_intake.account_catalog_erasure_apply_v1($1,$2,$3::jsonb) as r',[owner,key,JSON.stringify(m)])).rows[0].r;}
async function coordinator(db,m,owner=A){
 await db.exec("create schema potok_closure;create table potok_closure.fixture_jobs(owner uuid,closure_key uuid,digest text,state text,applied bool default false,receipt_allowed bool default true,primary key(owner,closure_key));"+
 "create function potok_closure.authorize_catalog_erasure_v1(p_owner uuid,p_key uuid,p_digest text) returns text language sql set search_path='' as $$select case when applied then 'applied' else 'ready' end from potok_closure.fixture_jobs where owner=p_owner and closure_key=p_key and digest=p_digest and state='CLOSING' for update$$;"+
 "create function potok_closure.record_catalog_erasure_v1(p_owner uuid,p_key uuid,p_digest text) returns bool language plpgsql set search_path='' as $$begin update potok_closure.fixture_jobs set applied=true where owner=p_owner and closure_key=p_key and digest=p_digest and state='CLOSING' and receipt_allowed;return found;end$$;");
 await db.query("insert into potok_closure.fixture_jobs(owner,closure_key,digest,state) values($1,$2,encode(sha256(convert_to($3::jsonb::text,'UTF8')),'hex'),'CLOSING')",[owner,K,JSON.stringify(m)]);
}
async function stillIntact(db){assert.equal((await db.query('select count(*)::int as c from foods')).rows[0].c,3);assert.equal((await db.query('select created_by_user_id from foods where id=$1',[SH])).rows[0].created_by_user_id,A);}
test('two-account PostgreSQL: accepted public card kept, personal product physically deleted, B snapshot/offer queue unchanged, repeat verified',{skip:!PGlite},async()=>{
 const db=await fixture();try{
  const m=await plan(db);assert.deepEqual(m.foods.map(x=>[x.id,x.action]),[[SH,'scrub_shared_author'],[PA,'delete_personal']]);
  await assert.rejects(apply(db,m),/CANONICAL_COORDINATOR_REQUIRED/);
  const oldFood=(await db.query("select to_jsonb(f)-'created_by_user_id'-'updated_at' as v from foods f where id=$1",[SH])).rows[0].v;
  const oldB=(await db.query('select * from food_diary_entries')).rows;
  const oldOffers=(await db.query('select * from potok_private_catalog_intake.product_offers_v1 order by fingerprint')).rows;
  await coordinator(db,m);
  const r=await apply(db,m);assert.equal(r.status,'catalog_scope_verified');assert.equal(r.completedErasure,false);assert.equal(r.personalFoods,1);assert.equal(r.sharedFoods,1);assert.equal(verifyCatalogScopeReceipt(r.planDigest,r),true);assert.throws(()=>verifyCatalogScopeReceipt('a'.repeat(64),r),/catalog_scope_receipt/);
  assert.deepEqual((await db.query('select id,created_by_user_id from foods order by id')).rows,[{id:SH,created_by_user_id:null},{id:PB,created_by_user_id:B}]);
  assert.deepEqual((await db.query("select to_jsonb(f)-'created_by_user_id'-'updated_at' as v from foods f where id=$1",[SH])).rows[0].v,oldFood);
  assert.deepEqual((await db.query('select * from food_diary_entries')).rows,oldB);
  assert.deepEqual((await db.query('select * from potok_private_catalog_intake.product_offers_v1 order by fingerprint')).rows,oldOffers);
  assert.equal((await db.query('select count(*)::int as c from food_aliases')).rows[0].c,0);
  assert.deepEqual(await apply(db,m),r); // durable receipt permits exact readback
 }finally{await db.close();}
});
test('unverified legacy and pending/rejected linked product must block; no promotion or owner detachment',{skip:!PGlite},async()=>{
 for(const mode of ['legacy','pending','rejected','mixed_scope','offer_mismatch']){
  const db=await fixture();try{
   if(mode==='legacy')await db.query("update foods set source='core',product_scope='core',source_version='manual_core_v1' where id=$1",[SH]);
   else if(mode==='mixed_scope')await db.query("update foods set product_scope='personal' where id=$1",[SH]);
   else if(mode==='offer_mismatch')await db.query("update foods set calories=999 where id=$1",[SH]);
   else await db.query("update potok_private_catalog_intake.product_offers_v1 set review_status=$1 where published_food_id=$2",[mode,SH]);
   const m=await plan(db);assert.equal(m.foods.find(x=>x.id===SH).action,'review_required');await coordinator(db,m);
   await assert.rejects(apply(db,m),/REVIEW_REQUIRED/);await stillIntact(db);
  }finally{await db.close();}
 }
});
test('direct/JSON references, FK drift, wrong owner, lost receipt, stale row all fail atomically',{skip:!PGlite},async()=>{
 for(const mode of ['other_diary','own_diary','recipe_json','foreign_alias','new_fk','row_changed','wrong_owner','receipt_failed']){
  const db=await fixture();try{
   const m=await plan(db);await coordinator(db,m);
   if(mode==='other_diary'||mode==='own_diary')await db.query('insert into food_diary_entries values($1,$2,$3,10)',[LE,mode==='other_diary'?B:A,PA]);
   if(mode==='recipe_json')await db.query('insert into recipes values($1,$2,$3)',[LE,B,JSON.stringify([{food_id:PA}])]);
   if(mode==='foreign_alias')await db.query("insert into food_aliases(id,canonical_food_id,created_by_user_id,source,verified) values($1,$2,$3,'user',false)",[LE,PA,B]);
   if(mode==='new_fk')await db.exec('create table public.unreviewed_dependency(food_id uuid references public.foods(id) on delete cascade)');
   if(mode==='row_changed')await db.query("update foods set calories=123 where id=$1",[PA]);
   if(mode==='receipt_failed')await db.exec('update potok_closure.fixture_jobs set receipt_allowed=false');
   await assert.rejects(apply(db,m,mode==='wrong_owner'?B:A),/CATALOG_ERASURE_/);await stillIntact(db);
  }finally{await db.close();}
 }
});
test('ordinary roles cannot access candidate, offers or manifest; no new API privileges',{skip:!PGlite},async()=>{
 const db=await fixture();try{
  for(const role of ['anon','authenticated','service_role']){
   const x=(await db.query("select has_function_privilege($1,'potok_private_catalog_intake.account_catalog_erasure_apply_v1(uuid,uuid,jsonb)','execute') as apply,has_function_privilege($1,'potok_private_catalog_intake.account_catalog_erasure_manifest_v1(uuid)','execute') as manifest,has_table_privilege($1,'potok_private_catalog_intake.product_offers_v1','select') as offers",[role])).rows[0];
   assert.deepEqual(x,{apply:false,manifest:false,offers:false});
  }
 }finally{await db.close();}
});

const canonicalSql=await readFile(new URL('../../supabase/migration_drafts/20261221_account_catalog_retirement_coordinator_v1.sql',import.meta.url),'utf8');
const D='a'.repeat(64),E='b'.repeat(64);
async function canonicalCoordinator(db,m){
 await db.exec(`
 create schema potok_closure;
 create table auth.sessions(user_id uuid);
 create table auth.refresh_tokens(user_id text);
 create table potok_closure.retirement_fences_v1(account_id uuid primary key,closure_key uuid,state text,plan_digest text,authorization_digest text,backup_ledger_digest text);
 create table potok_closure.retirement_policy_approvals_v1(account_id uuid,closure_key uuid,category text,decision text,policy_digest text,authorization_digest text);
 create table potok_closure.retirement_free_jobs_v1(account_id uuid,closure_key uuid,state text,plan_digest text,authorization_digest text,backup_ledger_digest text,writer_fence_digest text,independent_anchor_digest text);
 create table potok_closure.retirement_evidence_v1(account_id uuid,closure_key uuid,plan_digest text,catalog_receipt_digest text);
 `);
 await db.exec(canonicalSql);
 await db.query("insert into potok_closure.retirement_fences_v1 values($1,$2,'FROZEN',$3,$3,$3)",[A,K,D]);
 await db.query("insert into potok_closure.retirement_policy_approvals_v1 values($1,$2,'published_shared_catalog','ANONYMIZE_APPROVED',$3,$3)",[A,K,D]);
 await db.query("insert into potok_closure.retirement_free_jobs_v1 values($1,$2,'VERIFIED',$3,$3,$3,$3,$3)",[A,K,D]);
 await db.query("insert into potok_closure.retirement_catalog_jobs_v1(account_id,closure_key,plan_digest,authorization_digest,backup_ledger_digest,writer_fence_digest,independent_anchor_digest,policy_digest,manifest,manifest_digest) values($1,$2,$3,$3,$3,$3,$3,$3,$4::jsonb,encode(sha256(convert_to($4::jsonb::text,'UTF8')),'hex'))",[A,K,D,JSON.stringify(m)]);
}
async function jobState(db){return (await db.query('select state,receipt_digest from potok_closure.retirement_catalog_jobs_v1')).rows[0];}
test('real protected coordinator freezes old/new attribution, binds approved scope, records tested readback and purges transient receipt',{skip:!PGlite},async()=>{
 const db=await fixture();try{
  const m=await plan(db);await canonicalCoordinator(db,m);
  const oldOther=(await db.query('select * from food_diary_entries')).rows;
  for(const sql of [
     "update foods set calories=999 where id='"+PA+"'",
     "update foods set created_by_user_id=null where id='"+SH+"'",
     "delete from foods where id='"+PA+"'",
     "delete from food_aliases where id='"+AL+"'",
     "update foods set created_by_user_id='"+A+"' where id='"+PB+"'",
     "insert into foods(id,created_by_user_id,source) values('"+LE+"','"+A+"','user')",
     "insert into food_aliases(id,created_by_user_id,source) values('"+LE+"','"+A+"','user')"
   ]) await assert.rejects(db.exec(sql),/CATALOG_ERASURE_WRITE_FENCED/);
  await db.query('update foods set calories=191 where id=$1',[PB]); // unaffected account
  for(const role of ['anon','authenticated','service_role']){
    const x=(await db.query("select has_function_privilege($1,'potok_closure.authorize_catalog_erasure_v1(uuid,uuid,text)','execute') as a,has_function_privilege($1,'potok_closure.record_catalog_erasure_v1(uuid,uuid,text)','execute') as r,has_table_privilege($1,'potok_closure.retirement_catalog_jobs_v1','insert') as w",[role])).rows[0];
    assert.deepEqual(x,{a:false,r:false,w:false});
  }
  await db.exec('grant usage on schema public to service_role; grant insert,update,delete,select on public.foods to service_role;set role service_role;');
  try{await assert.rejects(db.query('update public.foods set name=$1 where id=$2',['forbidden',PA]),/CATALOG_ERASURE_WRITE_FENCED/);}finally{await db.exec('reset role');}
  const out=await apply(db,m);assert.equal(out.status,'catalog_scope_verified');assert.equal((await jobState(db)).state,'VERIFIED');
  assert.deepEqual(await apply(db,m),out);assert.deepEqual((await db.query('select * from food_diary_entries')).rows,oldOther);
  assert.deepEqual((await db.query('select id,created_by_user_id from foods order by id')).rows,[{id:SH,created_by_user_id:null},{id:PB,created_by_user_id:B}]);
  await assert.rejects(db.query('select potok_closure.assert_completed_catalog_cleanup_job_v1($1,$2,$3)',[A,K,D]),/CATALOG_ERASURE_VERIFIED_RECEIPT_REQUIRED/);
  await db.query('insert into potok_closure.retirement_evidence_v1 values($1,$2,$3,$4)',[A,K,D,(await jobState(db)).receipt_digest]);
  await db.query('select potok_closure.assert_completed_catalog_cleanup_job_v1($1,$2,$3)',[A,K,D]);
  await assert.rejects(db.query('select potok_closure.purge_completed_catalog_cleanup_job_v1($1,$2,$3)',[A,K,D]),/COMPLETION_BINDING/);
  await db.query("update potok_closure.retirement_fences_v1 set state='REGISTRATION_REMOVED' where account_id=$1",[A]);
  await db.query('delete from auth.users where id=$1',[A]);
  await db.query('select potok_closure.purge_completed_catalog_cleanup_job_v1($1,$2,$3)',[A,K,D]);
  assert.equal(await jobState(db),undefined);
  await assert.rejects(db.query('insert into foods(id,created_by_user_id,source) values($1,$2,$3)',[LE,A,'user']),/CATALOG_ERASURE_WRITE_FENCED/);
 }finally{await db.close();}
});
test('canonical catalog fails closed on session, policy, cross-owner refs, receipt drift and owner mismatch; failed apply rolls back RUNNING',{skip:!PGlite},async()=>{
 const db=await fixture();try{
  const m=await plan(db);await canonicalCoordinator(db,m);
  await db.query('insert into auth.sessions values($1)',[A]);await assert.rejects(apply(db,m),/CATALOG_ERASURE_AUTH_FENCE_REQUIRED/);await db.exec('delete from auth.sessions');
  await db.exec("update potok_closure.retirement_policy_approvals_v1 set decision='missing'");await assert.rejects(apply(db,m),/CATALOG_ERASURE_POLICY_OR_ROWS_REQUIRED/);
  await db.exec("update potok_closure.retirement_policy_approvals_v1 set decision='ANONYMIZE_APPROVED'");
  await db.query('insert into food_diary_entries values($1,$2,$3,10)',[LE,B,PA]);await assert.rejects(apply(db,m),/CATALOG_ERASURE_LINKED_REFERENCE_REVIEW/);
  assert.equal((await jobState(db)).state,'PENDING');await stillIntact(db);await db.query('delete from food_diary_entries where id=$1',[LE]);
  await assert.rejects(apply(db,m,B),/query returned no rows|CATALOG_ERASURE/);
  await apply(db,m);
  await db.query('insert into potok_closure.retirement_evidence_v1 values($1,$2,$3,$4)',[A,K,D,E]);
  await assert.rejects(db.query('select potok_closure.assert_completed_catalog_cleanup_job_v1($1,$2,$3)',[A,K,D]),/CATALOG_ERASURE_VERIFIED_RECEIPT_REQUIRED/);
  await db.query('update potok_closure.retirement_evidence_v1 set catalog_receipt_digest=$1',[(await jobState(db)).receipt_digest]);
  // Deliberately conservative: legitimate later shared content edits need a
  // separately reviewed proof rather than blindly certifying old preserved bytes.
  await db.query("update foods set name='changed' where id=$1",[SH]);
  await assert.rejects(db.query('select potok_closure.assert_completed_catalog_cleanup_job_v1($1,$2,$3)',[A,K,D]),/CATALOG_ERASURE_FINAL_READBACK_CHANGED/);
 }finally{await db.close();}
});

test('typed reference guard and catalog retirement coordinator work together',{skip:!PGlite},async()=>{
 const db=await fixture();try{
  await db.exec(await readFile(new URL('../../supabase/migrations/20261221184514_potok_food_reference_scope_guard_v1.sql',import.meta.url),'utf8'));
  await assert.rejects(db.query('insert into public.favorite_products values($1,$2,$3)',[LE,B,PA]),error=>error.code==='42501');
  await db.query('insert into public.favorite_products values($1,$2,$3)',[LE,B,SH]);
  const m=await plan(db);await canonicalCoordinator(db,m);
  const oldOther=(await db.query('select * from food_diary_entries')).rows;
  const out=await apply(db,m);assert.equal(out.status,'catalog_scope_verified');
  assert.deepEqual((await db.query('select id,created_by_user_id from foods order by id')).rows,[{id:SH,created_by_user_id:null},{id:PB,created_by_user_id:B}]);
  assert.deepEqual((await db.query('select * from food_diary_entries')).rows,oldOther);
  assert.deepEqual((await db.query('select user_id,canonical_food_id from favorite_products')).rows,[{user_id:B,canonical_food_id:SH}]);
 }finally{await db.close();}
});
