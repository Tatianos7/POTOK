import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectAccountLifecycle,validateLifecycleTarget} from './account-lifecycle-inventory.mjs';
const A='11000000-0000-4000-8000-000000000001', B='22000000-0000-4000-8000-000000000002', C='33000000-0000-4000-8000-000000000003';
const PGlite=process.env.POTOK_PGLITE_MODULE?(await import(process.env.POTOK_PGLITE_MODULE)).PGlite:null;
test('operator inventory accepts dedicated isolated and exact staging targets only',()=>{
 assert.deepEqual(validateLifecycleTarget('postgresql://ops@localhost/potok_lifecycle_qa','local',A),{ssl:false});
 assert.deepEqual(validateLifecycleTarget('postgresql://ops@db.ozidryfvhkcbtpnulakq.supabase.co/postgres','staging',A),{ssl:{rejectUnauthorized:true}});
 for(const [url,env,uuid] of [
 ['postgresql://ops@db.dtsdnhbcwpbfrhcazqkb.supabase.co/postgres','staging',A],
 ['postgresql://ops@db.ozidryfvhkcbtpnulakq.supabase.co/postgres?host=db.example.com','staging',A],
 ['postgresql://ops@localhost/postgres','local',A],
 ['postgresql://ops@remote.test/potok_lifecycle_qa','local',A],
 ['postgresql://ops@localhost/potok_lifecycle_qa','production',A],
 ['postgresql://ops@localhost/potok_lifecycle_qa','local','not-bounded']])assert.throws(()=>validateLifecycleTarget(url,env,uuid));
});
test('missing exact UUID results in no database call',async()=>{
 let calls=0;await assert.rejects(inspectAccountLifecycle({query:async()=>{calls++;}},'unsafe'),/UUID/);assert.equal(calls,0);
});
test('authorized SQL failure rolls back instead of reporting success',async()=>{
 const calls=[];const db={query:async(sql)=>{calls.push(sql);if(sql.includes('pg_catalog.pg_class'))throw Error('inaccessible metadata');return{rows:[]};}};
 await assert.rejects(inspectAccountLifecycle(db,A),/inaccessible metadata/);
 assert.equal(calls.at(-1),'rollback');assert.match(calls[0],/read only/i);assert.ok(calls.includes('set local row_security = off'));
});
const fixture=`
create schema auth;create schema storage;create schema potok_private_support;create schema potok_native_manual_v1;
create table auth.users(id uuid primary key);
create table auth.sessions(id integer primary key,user_id uuid references auth.users(id));
create table public.recipes(id integer primary key,user_id uuid references auth.users(id));
create table public.recipe_ingredients(id integer primary key,recipe_id integer references recipes(id),user_id uuid null);
create table public.workout_days(id integer primary key,user_id uuid not null);
create table public.workout_entries(id integer primary key,workout_day_id integer references workout_days(id),deleted_by_user_id uuid null);
create table public.foods(id integer primary key,created_by_user_id uuid);
create table public.diary_entries(id integer primary key,user_id uuid,food_id integer references foods(id));
create table storage.objects(id integer primary key,name text,bucket_id text,owner_id text null);
create table potok_private_support.cases_v1(id integer primary key,owner_id uuid references auth.users(id),assignee_id uuid references auth.users(id));
create table potok_private_support.messages_v1(id integer primary key,case_id integer references potok_private_support.cases_v1(id),body text);
create table potok_native_manual_v1.entries(user_id uuid,id integer,primary key(user_id,id));
create table potok_native_manual_v1.revisions(user_id uuid,entry_id integer,revision int,foreign key(user_id,entry_id) references potok_native_manual_v1.entries(user_id,id));
create table public.owner_legacy(id integer primary key,account_id varchar(40));
insert into auth.users values ('${A}'),('${B}');
insert into auth.sessions values (1,'${A}'),(2,'${B}');
insert into recipes values (1,'${A}'),(2,'${B}');
insert into recipe_ingredients values (1,1,null),(2,2,null);
insert into workout_days values (1,'${A}'),(2,'${B}');
insert into workout_entries values (1,1,null),(2,2,null);
insert into foods values (1,'${A}'),(2,'${B}');
insert into diary_entries values (1,'${B}',1),(2,'${B}',2);
insert into storage.objects values (1,'${A}/progress/original.jpeg','measurements-photos',null),(2,'${B}/other.jpeg','measurements-photos','${B}'),(3,'${A}suffix/other.jpeg','measurements-photos',null),(4,'legacy/location-not-logged.jpeg','recipe-photos','${A}'),(5,'${B}/legacy-mismatch.jpeg','recipe-photos','${A}'),(7,'user/${A}/measurements/2026-12-01/main_1.jpg','measurements-photos',null),(8,'user/${A}/recipes/40000000-0000-4000-8000-000000000004/cover.jpg','recipe-photos',null),(9,'user/${A}suffix/measurements/a.jpg','measurements-photos',null),(10,'user/${B}/measurements/a.jpg','measurements-photos','${B}');
insert into potok_private_support.cases_v1 values (1,'${A}',null),(2,'${B}',null),(3,'${B}','${A}');
insert into potok_private_support.messages_v1 values (1,1,'private content A'),(2,2,'private content B'),(3,3,'staff assignment only');
insert into potok_native_manual_v1.entries values ('${A}',1),('${B}',1);
insert into potok_native_manual_v1.revisions values ('${A}',1,1),('${B}',1,1);
insert into public.owner_legacy values (1,'${A}'),(2,'${B}');
`;
test('real isolated PostgreSQL: owner, legacy, dependent, scope and Storage metadata with no secret output',{skip:!PGlite},async()=>{
 const db=new PGlite();try {
  await db.exec(fixture);const r=await inspectAccountLifecycle(db,A),find=k=>r.relations.find(x=>x.relation===k);
  assert.equal(r.status,'linked_records_found');assert.equal(r.completedErasure,false);assert.equal(r.coverageIncomplete,false);
  assert.equal(find('auth.users').directMatches,1);assert.equal(find('auth.sessions').directMatches,1);
  assert.equal(find('public.recipe_ingredients').linkedOnlyMatches,1);assert.equal(find('public.workout_entries').linkedOnlyMatches,1);
  assert.equal(find('public.owner_legacy').directMatches,1);assert.equal(find('public.diary_entries').directMatches,0);assert.equal(find('public.diary_entries').linkedOnlyMatches,1);
  assert.equal(find('potok_private_support.cases_v1').directMatches,2);assert.equal(find('potok_private_support.messages_v1').linkedOnlyMatches,1);
  assert.equal(find('potok_native_manual_v1.revisions').directMatches,1);
  assert.deepEqual(r.storageByBucket,[{bucket:'measurements-photos',metadataMatches:2},{bucket:'recipe-photos',metadataMatches:3}]);
  for(const secret of [A,B,'private content','.jpeg'])assert.ok(!JSON.stringify(r).includes(secret));
  assert.equal((await db.query('select count(*)::int as n from storage.objects')).rows[0].n,9);
  assert.equal((await db.query('select count(*)::int as n from auth.users')).rows[0].n,2);
  const other=await inspectAccountLifecycle(db,B);assert.equal(other.relations.find(x=>x.relation==='auth.users').directMatches,1);assert.equal(other.metadataFingerprint,r.metadataFingerprint);
  const absent=await inspectAccountLifecycle(db,C);assert.equal(absent.status,'no_matches_in_inspected_sql_scope');assert.equal(absent.completedErasure,false);assert.ok(absent.requiresSeparateVerification.includes('backup_retention_and_isolated_restore_replay'));
 }finally{await db.close();}
});
test('real isolated PostgreSQL: bounded path discovery refuses unqualified success',{skip:!PGlite},async()=>{
 const db=new PGlite();try {
  await db.exec(fixture);const r=await inspectAccountLifecycle(db,C,{maxDepth:0});
  assert.equal(r.status,'coverage_review_required');assert.equal(r.truncatedForeignKeyPaths,true);assert.equal(r.completedErasure,false);
  await db.exec('drop table storage.objects');const noStorage=await inspectAccountLifecycle(db,C);
  assert.equal(noStorage.coverageIncomplete,true);assert.equal(noStorage.storageMetadataAvailable,false);assert.equal(noStorage.status,'coverage_review_required');
 }finally{await db.close();}
});
test('real isolated PostgreSQL: physical snapshot restore detects reintroduced synthetic UUID',{skip:!PGlite},async()=>{
 const db=new PGlite();let restored;try{
  await db.exec(fixture);assert.equal((await inspectAccountLifecycle(db,C)).status,'no_matches_in_inspected_sql_scope');
  await db.query('insert into public.owner_legacy values (3,$1)',[C]);
  const path=C+'/synthetic-backup.jpeg';
  await db.query("insert into storage.objects values (6,$1,'recipe-photos',null)",[path]);
  const baseline=await inspectAccountLifecycle(db,C),other=await inspectAccountLifecycle(db,B);
  assert.equal(baseline.totals.directMatches,2);
  const snapshot=await db.dumpDataDir('gzip');assert.ok(snapshot.size>0);
  await db.query('delete from public.owner_legacy where account_id=$1',[C]);
  await db.query('delete from storage.objects where id=6 and name=$1',[path]);
  assert.equal((await inspectAccountLifecycle(db,C)).status,'no_matches_in_inspected_sql_scope');
  restored=new PGlite({loadDataDir:snapshot});const old=await inspectAccountLifecycle(restored,C);
  assert.equal(old.status,'linked_records_found');assert.equal(old.relations.find(x=>x.relation==='public.owner_legacy').directMatches,1);assert.equal(old.storageByBucket[0].metadataMatches,1);assert.equal(old.metadataFingerprint,baseline.metadataFingerprint);assert.equal(old.completedErasure,false);
  await restored.query('delete from public.owner_legacy where account_id=$1',[C]);await restored.query('delete from storage.objects where id=6 and name=$1',[path]);
  assert.equal((await inspectAccountLifecycle(restored,C)).status,'no_matches_in_inspected_sql_scope');assert.deepEqual((await inspectAccountLifecycle(restored,B)).totals,other.totals);
 }finally{await restored?.close();await db.close();}
});
test('real isolated PostgreSQL: restricted role cannot turn hidden RLS rows into zero counts',{skip:!PGlite},async()=>{
 const db=new PGlite();try{
  await db.exec(`create schema auth;create schema storage;create table auth.users(id uuid primary key);create table storage.objects(id integer,name text,bucket_id text,owner_id text);create table public.secret_rows(id integer,user_id uuid);insert into auth.users values ('${A}');insert into public.secret_rows values (1,'${A}');alter table public.secret_rows enable row level security;create role lifecycle_restricted;grant usage on schema auth,storage,public to lifecycle_restricted;grant select on all tables in schema auth,storage,public to lifecycle_restricted;set role lifecycle_restricted;`);
  await assert.rejects(inspectAccountLifecycle(db,A),/row-level security/i);await db.exec('reset role');const r=await inspectAccountLifecycle(db,A);
  assert.equal(r.relations.find(x=>x.relation==='public.secret_rows').directMatches,1);assert.equal(r.completedErasure,false);
 }finally{await db.close();}
});
