/** In-memory PostgreSQL acceptance: exact repository SQL plus synthetic Auth foundation.
 * Never connects to a hosted database, accepts credentials, publishes a policy/catalog,
 * or creates a real user's meal. The old positive fixture contains empty meal slots;
 * the modern negative fixture proves unadmitted proposals cannot be persisted.
 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRestrictedGenerationSqlGatewayV1} from '../../src/server/generationSqlGatewayV1';
const modulePath=process.env.POTOK_PGLITE_MODULE;
if(!modulePath)throw Error('Provide a local pinned @electric-sql/pglite module in POTOK_PGLITE_MODULE');
const {PGlite}=await import(pathToFileURL(modulePath).href);
const {pgcrypto}=await import(pathToFileURL(join(dirname(modulePath),'contrib/pgcrypto.js')).href);
const db=await PGlite.create({extensions:{pgcrypto}}); // no data directory or network
const exec=async(label:string,sql:string)=>{await db.exec(sql);console.log('PASS',label);};
const file=async(p:string)=>readFile(new URL('../../'+p,import.meta.url),'utf8');
const draft=async(p:string)=>exec(p,await file('docs/premium/drafts/'+p));
const counts=async()=> (await db.query(`select
  (select count(*)::int from potok_nutrition.adaptive_nutrition_generation_requests_v2) as requests,
  (select count(*)::int from public.adaptive_nutrition_graph_revisions) as graphs,
  (select count(*)::int from public.food_diary_entries) as diary,
  (select count(*)::int from public.adaptive_nutrition_events) as events,
  (select count(*)::int from public.adaptive_nutrition_operations) as operations`)).rows[0];
try{
assert.deepEqual((await db.query('select session_user,current_user')).rows[0],{session_user:'postgres',current_user:'postgres'});
await exec('disposable foundation',`
create role anon nologin; create role authenticated nologin; create role service_role nologin;
create schema auth; create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.role() returns text language sql stable as $$select nullif(current_setting('request.jwt.claim.role',true),'')$$;
grant usage on schema auth to anon,authenticated,service_role;
grant execute on function auth.uid(),auth.role() to anon,authenticated,service_role;
create schema extensions; create extension pgcrypto schema extensions;
create table public.user_profiles(user_id uuid primary key references auth.users(id),has_premium boolean not null default false,is_admin boolean not null default false,first_name text,last_name text,middle_name text,birth_date date,age integer,height numeric,goal text,email text,phone text,avatar_url text);
create table public.user_goals(user_id uuid primary key references auth.users(id),calories integer not null,protein numeric(6,2) not null,fat numeric(6,2) not null,carbs numeric(6,2) not null,updated_at timestamptz not null default now(),goal_type text,current_weight numeric(8,2),target_weight numeric(8,2),start_date date,end_date date,months_to_goal integer,bmr integer,tdee integer,training_place text default 'home',gender text,age integer,height numeric(6,2),lifestyle text,intensity text);
create table public.food_diary_entries(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id),date date not null,meal_type text not null,product_name text not null,protein numeric(8,2) not null default 0,fat numeric(8,2) not null default 0,carbs numeric(8,2) not null default 0,calories numeric(8,2) not null default 0,weight numeric(8,2) not null default 0,created_at timestamptz not null default now());
alter table public.user_goals enable row level security; alter table public.user_profiles enable row level security; alter table public.food_diary_entries enable row level security;
`);
await exec('legacy premium schema',await file('supabase/migration_drafts/today-premium-data-model-draft-2026-08-23.sql'));
for(const p of [
'20260921_trusted_entitlement_v2.sql',
'20260921_trusted_entitlement_v2_1_repair.sql',
'20260921_trusted_entitlement_v2_2_repair.sql',
'20260921_adaptive_nutrition_persistence_v1.sql',
'20260921_adaptive_nutrition_runtime_activation_v1.sql',
'20261129_production_plan_provision_v1.sql',
'20260927_adaptive_nutrition_graph_v2_authorities_activation_v1.sql',
'20260930_adaptive_nutrition_protected_execution_binding_v1.sql',
'20261002_adaptive_nutrition_protected_execution_auth_contract_v1.repair.sql',
'20261002_adaptive_nutrition_protected_execution_schema_usage_v1.repair.sql',
])await draft(p);
await exec('disposable synthetic subjects',`insert into auth.users(id) values ('d6eb4e97-90d0-470f-bc4a-2f3e401e1fde'),('8f82ff67-39d1-4bb1-9d55-028af99d5cca')`);
await draft('20260930_adaptive_nutrition_protected_execution_binding_v1.behavioral-acceptance.sql');
assert.deepEqual(await counts(),{requests:0,graphs:0,diary:0,events:0,operations:0});
console.log('PASS baseline persistence/replay/activation/owner read and rollback');
await draft('20261129_production_worker_source_port_v1.sql');
await draft('20261129_production_generation_source_guards_v1.sql');
await draft('20261129_production_generation_readback_v2.sql');
const acceptance=await file('docs/premium/drafts/20260930_adaptive_nutrition_protected_execution_binding_v1.behavioral-acceptance.sql');
const marker='-- 15 malformed output, 16 invalid candidate, 17 graph/manifest digest mismatch all reject atomically.';
assert.equal(acceptance.split(marker).length,2);
await exec('modern pending request fixture',acceptance.split(marker)[0]);
const fixture=(await db.query<{request_operation_id:string;valid_plan_canonical:Uint8Array;account_main:string;account_other:string}>('select request_operation_id,valid_plan_canonical,account_main,account_other from potok_graph_v2_acceptance_config')).rows[0];
async function restricted(role:'potok_generation_reader_v1'|'potok_generation_gateway_v1'|'service_role'|'authenticated',fn:()=>Promise<unknown>){
 await db.exec('SAVEPOINT restricted_probe');
 await db.exec('SET SESSION AUTHORIZATION '+role);
 try{
  assert.deepEqual((await db.query('select session_user as s,current_user as c')).rows[0],{s:role,c:role});
  return await fn();
 }finally{
  await db.exec('ROLLBACK TO SAVEPOINT restricted_probe; RELEASE SAVEPOINT restricted_probe; SET SESSION AUTHORIZATION postgres; RESET ROLE;');
  assert.deepEqual((await db.query('select session_user,current_user')).rows[0],{session_user:'postgres',current_user:'postgres'});
 }
}
await restricted('potok_generation_reader_v1',async()=>{
 await assert.rejects(db.query('select potok_nutrition.read_admitted_generation_goal_preparation_source_v1($1::uuid)',[fixture.request_operation_id]),{code:'42501',message:'SOURCE_PROVENANCE_UNAVAILABLE'});
});
await restricted('potok_generation_reader_v1',async()=>{
 await assert.rejects(db.query('select potok_nutrition.record_generated_week_gateway_v2($1::uuid,$2::bytea)',[fixture.request_operation_id,fixture.valid_plan_canonical]),{code:'42501'});
});
await restricted('potok_generation_gateway_v1',async()=>{
 await assert.rejects(db.query('select potok_nutrition.read_admitted_generation_goal_preparation_source_v1($1::uuid)',[fixture.request_operation_id]),{code:'42501'});
});
await restricted('service_role',async()=>{
 await assert.rejects(db.query('select potok_nutrition.read_admitted_generation_goal_preparation_source_v1($1::uuid)',[fixture.request_operation_id]),{code:'42501'});
});
await restricted('authenticated',async()=>{
 await assert.rejects(db.query('select * from potok_nutrition.generation_validation_inputs_v1'),{code:'42501'});
});
const gateway=createRestrictedGenerationSqlGatewayV1({async query(statement,params){
 const result=await db.query(statement,[...params]);return {rows:result.rows as Record<string,unknown>[]};
}},()=>true);
await restricted('potok_generation_gateway_v1',async()=>{
 const denied=await gateway.rpc('load_generation_request_v2',{p_request_operation_id:fixture.request_operation_id});
 assert.equal(denied.data,null);assert.ok(denied.error);
});
/** Local in-memory role only. No password, network listener or hosted grants. */
await db.exec('ALTER ROLE potok_generation_gateway_v1 LOGIN');
await restricted('potok_generation_gateway_v1',async()=>{
 const loaded=await gateway.rpc<{status:string}>('load_generation_request_v2',{p_request_operation_id:fixture.request_operation_id});
 assert.equal(loaded.error,null);assert.equal(loaded.data?.status,'GENERATING');
});
await db.exec('SET SESSION AUTHORIZATION potok_generation_gateway_v1');
const result=await gateway.rpc<{status:string;reasonCode:string}>('record_generated_week_gateway_v2',{
 p_request_operation_id:fixture.request_operation_id,p_generated_week_plan_canonical:'\\x'+Buffer.from(fixture.valid_plan_canonical).toString('hex')});
assert.equal(result.error,null);assert.equal(result.data?.status,'REJECTED');
assert.equal(result.data?.reasonCode,'GENERATION_SOURCE_PROVENANCE_UNAVAILABLE');
await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE;');
assert.deepEqual((await db.query('select session_user,current_user')).rows[0],{session_user:'postgres',current_user:'postgres'});
const current=(await db.query('select status,generated_operation_id,activation_operation_id from potok_nutrition.adaptive_nutrition_generation_requests_v2 where request_operation_id=$1',[fixture.request_operation_id])).rows[0];
assert.deepEqual(current,{status:'REJECTED',generated_operation_id:null,activation_operation_id:null});
assert.equal((await db.query('select count(*)::int as n from public.adaptive_nutrition_graph_revisions')).rows[0].n,0);
assert.equal((await db.query('select count(*)::int as n from public.food_diary_entries')).rows[0].n,0);
assert.equal((await db.query("select count(*)::int as n from public.adaptive_nutrition_operations where action_type in ('PLAN_GENERATED_V2','PLAN_ACTIVATED_V2')")).rows[0].n,0);
// The modern user-facing readback must not expose a failed request or graph.
await restricted('authenticated',async()=>{
 await db.query("select set_config('request.jwt.claim.sub',$1,true)",[fixture.account_main]);
 assert.deepEqual((await db.query('select public.adaptive_nutrition_read_generation_plan_v2($1::uuid) as r',[fixture.request_operation_id])).rows[0].r,{kind:'unavailable'});
});
await restricted('authenticated',async()=>{
 await db.query("select set_config('request.jwt.claim.sub',$1,true)",[fixture.account_other]);
 const r=(await db.query<{r:{kind:string}}>('select public.adaptive_nutrition_read_generation_plan_v2($1::uuid) as r',[fixture.request_operation_id])).rows[0].r;
 assert.ok(['denied','not_found'].includes(r.kind));assert.deepEqual(Object.keys(r),['kind']);
});
await db.exec('ROLLBACK');
assert.deepEqual(await counts(),{requests:0,graphs:0,diary:0,events:0,operations:0});
console.log('PASS modern source fence and role isolation: no plan, graph, diary effects');


} finally { await db.close(); }
