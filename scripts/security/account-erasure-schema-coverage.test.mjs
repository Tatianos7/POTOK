import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {manifest,compareClosureSchema,scanClosureSourceCalls} from './account-erasure-schema-coverage.mjs';
import {compileSyntheticRelationFences,syntheticFencePrerequisites} from './account-erasure-real-shapes-fixture.mjs';
const PGlite=process.env.POTOK_PGLITE_MODULE?(await import(process.env.POTOK_PGLITE_MODULE)).PGlite:null;
const [A,B,D1,D2,E1,E2,R1,R2,F]=Array.from({length:9},(_,i)=>'12345678-0000-4000-8000-'+String(i+1).padStart(12,'0'));
test('full observed relation inventory blocks every drift and unresolved classification',()=>{
 const actual=structuredClone(manifest.relations);
 const clean=compareClosureSchema(actual);
 assert.equal(clean.completedErasure,false);assert.equal(clean.completeWriteFenceVerified,false);
 assert.equal(clean.candidateRelations.length,39);assert.equal(clean.blockers.length,138);
 assert.ok(clean.blockers.includes('public.foods'));
 assert.ok(clean.blockers.includes('potok_private_support.cases_v1'));
 actual.find(x=>x.name==='public.workout_entries').columns.push('new_actor:uuid');
 actual.push({name:'public.extra',kind:'r',columns:['id:uuid']});
 actual.splice(actual.findIndex(x=>x.name==='public.foods'),1);
 const result=compareClosureSchema(actual);
 assert.equal(result.status,'schema_drift_blocked');
 assert.deepEqual(result.added,['public.extra']);assert.deepEqual(result.missing,['public.foods']);
 assert.deepEqual(result.changed,['public.workout_entries']);
 assert.throws(()=>compareClosureSchema([...actual,actual[0]]),/invalid_actual_metadata/);
 assert.throws(()=>compileSyntheticRelationFences(['public.foods']),/relation_requires_review/);
 assert.throws(()=>compileSyntheticRelationFences(['public.workout_entries']),/linked_parent_fence_required/);
});
test('draft profile fields remain direct-owner scope and force re-review of observed schema',()=>{
 const proposal=manifest.pendingProfileIntroMigration;
 const profile=manifest.relations.find(x=>x.name===proposal.relation);
 assert.equal(profile.classification,'direct_owner_candidate');
 assert.ok(proposal.fields.every(field=>!profile.columns.includes(field)));
 const future=structuredClone(manifest.relations);
 future.find(x=>x.name===proposal.relation).columns.push(...proposal.fields);
 const result=compareClosureSchema(future);
 assert.equal(result.status,'schema_drift_blocked');
 assert.deepEqual(result.changed,['public.user_profiles']);
 assert.equal(result.completedErasure,false);
});
test('disposable PostgreSQL: actual workout DDL and owner links fenced, synthetic real-shape diary and recipe paths', {skip:!PGlite},async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create schema auth;create table auth.users(id uuid primary key);
   create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
   create role authenticated; create role anon;create role fixture_worker;
   insert into auth.users values('${A}'),('${B}');`);
  let workout=await readFile(new URL('../../supabase/workout_schema.sql',import.meta.url),'utf8');
  // PGlite includes gen_random_uuid in core and has no pgcrypto extension loaded.
  workout=workout.replace(/CREATE EXTENSION IF NOT EXISTS "pgcrypto";/i,'');
  await db.exec(workout);
  await db.exec(`create table public.recipes(id uuid primary key,user_id uuid not null,name text);
   create table public.recipe_ingredients(id uuid primary key,recipe_id uuid not null references public.recipes(id),amount_g numeric);
   create table public.food_diary_entries(id uuid primary key,user_id uuid not null,product_name text);
   create schema potok_free_diary_v1;
   create table potok_free_diary_v1.forward_entries(id uuid primary key,owner_id uuid not null,snapshot jsonb);
   create table potok_free_diary_v1.quantity_revisions(entry_id uuid not null references potok_free_diary_v1.forward_entries(id),revision int,amount numeric,primary key(entry_id,revision));
   create table public.user_profiles(id_user uuid primary key,first_name text);
   grant usage on schema auth,potok_free_diary_v1 to authenticated,fixture_worker;
   grant select,insert,update,delete on all tables in schema public,potok_free_diary_v1 to authenticated;
   grant select,insert,update,delete on all tables in schema public,potok_free_diary_v1 to fixture_worker;
   create function public.fixture_privileged_child_write(p_entry uuid,p_day uuid,p_ex uuid) returns void language sql security definer set search_path='' as $$
    insert into public.workout_entries(id,workout_day_id,exercise_id) values(p_entry,p_day,p_ex) $$;
   insert into public.workout_days(id,user_id,date) values('${D1}','${A}','2026-12-01'),('${D2}','${B}','2026-12-01');
   insert into public.recipes values('${R1}','${A}','A'),('${R2}','${B}','B');
   insert into potok_free_diary_v1.forward_entries values('${R1}','${A}','{}'),('${R2}','${B}','{}');
   insert into public.user_profiles values('${A}','A'),('${B}','B');`);
  await db.exec(syntheticFencePrerequisites);
  await db.exec(`insert into closure_rehearsal_only.accounts values('${A}','ACTIVE'),('${B}','ACTIVE');`);
  const tables=['public.workout_days','public.workout_entries','public.recipes','public.recipe_ingredients','public.food_diary_entries','potok_free_diary_v1.forward_entries','potok_free_diary_v1.quantity_revisions','public.user_profiles'];
  await db.exec(compileSyntheticRelationFences(tables));
  const exercise=(await db.query('select id from public.exercises limit 1')).rows[0].id;
  await db.exec(`set role authenticated;select set_config('request.jwt.claim.sub','${A}',false);`);
  await db.query('select public.fixture_privileged_child_write($1,$2,$3)',[E1,D1,exercise]);
  await db.query('insert into public.recipe_ingredients values($1,$2,100)',[E1,R1]);
  await db.query('insert into potok_free_diary_v1.quantity_revisions values($1,1,100)',[R1]);
  await db.query('insert into public.food_diary_entries values($1,$2,$3)',[F,A,'A product']);
  // Atomic synthetic closure state transition, not a hosted API/session simulation.
  await db.exec(`reset role;update closure_rehearsal_only.accounts set state='CLOSING' where id='${A}';set role authenticated;`);
  for(const [sql,params] of [
   ['select public.fixture_privileged_child_write($1,$2,$3)',[E2,D1,exercise]],
   ['update public.workout_days set date=date+1 where id=$1',[D1]],
   ['insert into public.recipe_ingredients values($1,$2,101)',[E2,R1]],
   ['insert into potok_free_diary_v1.quantity_revisions values($1,2,100)',[R1]],
   ['update public.food_diary_entries set product_name=\'bad\' where id=$1',[F]],
   ['update public.user_profiles set first_name=\'bad\' where id_user=$1',[A]],
  ])await assert.rejects(db.query(sql,params),/CLOSURE_OWNER_NOT_ACTIVE/);
  await db.exec('reset role;set role fixture_worker');
  await assert.rejects(db.query('insert into public.recipe_ingredients values($1,$2,105)',[E2,R1]),/CLOSURE_OWNER_NOT_ACTIVE/);
  await db.exec(`reset role;set role authenticated;select set_config('request.jwt.claim.sub','${B}',false);`);
  await db.query('select public.fixture_privileged_child_write($1,$2,$3)',[E2,D2,exercise]);
  await db.query('insert into public.recipe_ingredients values($1,$2,90)',[E2,R2]);
  await db.query('insert into potok_free_diary_v1.quantity_revisions values($1,1,90)',[R2]);
  await db.exec('reset role');
  assert.equal((await db.query('select count(*)::int as c from public.workout_entries')).rows[0].c,2);
  assert.equal((await db.query('select count(*)::int as c from potok_free_diary_v1.quantity_revisions')).rows[0].c,2);
  assert.equal((await db.query('select first_name from public.user_profiles where id_user=$1',[A])).rows[0].first_name,'A');
 }finally{await db.close();}
});

test('source discovery lists literal endpoints, dynamic and unknown paths without claiming closure coverage',()=>{
 const r=scanClosureSourceCalls([{path:'src/service.ts',content:
  "client.from('workout_entries').update(row); client.rpc('complete_workout_plan_v1', args);\nclient.storage.from(BUCKET).upload(path,file); client.from('recipe_collections').select(); client.from('foods').select();"
 }]);
 assert.equal(r.completeWriteFenceVerified,false);
 assert.deepEqual(r.calls.map(x=>[x.name,x.review]),[
 ['workout_entries','linked_owner_candidate'],['complete_workout_plan_v1','rpc_body_review'],
 [null,'dynamic_call_review'],['recipe_collections','unresolved_literal_review'],['foods','undecided']]);
});
