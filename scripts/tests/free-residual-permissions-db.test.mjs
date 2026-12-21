/** Disposable PostgreSQL. Never uses the hosted project. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
const { PGlite } = await import(process.env.PGLITE_MODULE || process.env.POTOK_PGLITE_MODULE || '@electric-sql/pglite');
const migration = await readFile(new URL('../../supabase/migration_drafts/20261221_free_residual_server_permissions_v1.sql', import.meta.url), 'utf8');
const definitions = await readFile(new URL('./fixtures/free-residual-permissions-reviewed-functions.sql',import.meta.url),'utf8');

const admin = '4aa00000-0000-4000-8000-000000000001';
const ordinary = '4aa00000-0000-4000-8000-000000000002';
const expired = '4aa00000-0000-4000-8000-000000000003';
const uncertain = '4aa00000-0000-4000-8000-000000000004';
const foodId = '4aa00000-0000-4000-8000-000000000010';
const eventId = '4aa00000-0000-4000-8000-000000000011';
const reviewId = '4aa00000-0000-4000-8000-000000000012';
const triggerNames = ['ensure_public_exercise_definition_target','update_food_missing_food_drafts_updated_at',
  'update_food_missing_review_queue_updated_at','update_food_search_review_queue_updated_at','update_recipe_notes_updated_at',
  'update_workout_day_notes_updated_at','update_workout_entry_notes_updated_at'];
const timestampTriggers = triggerNames.filter(x=>x.startsWith('update_'));

async function roles(db){
  await db.exec(`create role authenticated; create role anon; create role service_role;
    create schema auth; grant usage on schema auth to authenticated,anon;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
    create function public.has_catalog_admin_access_v1() returns boolean language sql stable as $$
      select case when auth.uid()='${uncertain}' then null when auth.uid()='${admin}' then true else false end
    $$;
    create table public.user_profiles(user_id uuid, is_admin boolean);
    insert into public.user_profiles values ('${admin}',true),('${ordinary}',false),('${expired}',true);`);
}
async function setRole(db, role, uid='') {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid]);
  await db.exec('set role '+role);
}
const sql = async (db,q,args) => (await db.query(q,args)).rows;
const tally = async db => (await sql(db,'select count(*)::int as n from public.food_alias_apply_audit'))[0].n;

test('Staging baseline missing legacy functions: no accidental creation or grants', async t=>{
  const db=new PGlite(); t.after(()=>db.close());
  await roles(db);
  await db.exec(migration);
  await db.exec(migration);
  assert.deepEqual(await sql(db,`select proname from pg_proc where pronamespace='public'::regnamespace
    and proname in ('rls_auto_enable','apply_admin_approved_food_alias','ensure_public_exercise_definition_target')`),[]);
});

test('Production-like baseline: pins seven triggers, preserves event enforcement, rejects raw denied audit payloads',async t=>{
  const db=new PGlite();t.after(()=>db.close());await roles(db);
  await db.exec(`
    create table public.exercises(id uuid primary key,is_custom boolean);
    insert into public.exercises values ('${foodId}',false),('${eventId}',true);
    create table public.exercise_definitions(exercise_id uuid);
    create table public.foods(id uuid primary key,source text);
    create table public.food_search_events(id uuid primary key,event_type text);
    create table public.food_search_review_queue(id uuid primary key,query text,status text, suggested_canonical_food_id uuid,
      applied_alias_id uuid,source_event_ids uuid[],metadata jsonb,alias_applied_by uuid,alias_applied_at timestamptz,
      alias_apply_result text,alias_apply_error text,updated_at timestamptz);
    create table public.food_aliases(id uuid primary key default gen_random_uuid(),canonical_food_id uuid references public.foods(id),
      alias text not null,normalized_alias text generated always as (lower(trim(alias))) stored unique,source text,verified boolean,created_by_user_id uuid);
    create table public.food_alias_apply_audit(id uuid primary key default gen_random_uuid(),source_review_id uuid,alias_id uuid,
      alias text,normalized_alias text,canonical_food_id uuid,applied_by uuid,result text,error text,validation jsonb,comment text);
    create function public.normalize_food_text(value text) returns text language sql immutable as $$ select lower(trim(value)) $$;
    insert into public.foods values ('${foodId}','core');
    insert into public.food_search_events values ('${eventId}','not_found');
    insert into public.food_search_review_queue(id,query,status,suggested_canonical_food_id,source_event_ids,metadata)
      values ('${reviewId}','approved alias','approved','${foodId}',array['${eventId}'::uuid],'{}');
    grant usage on schema public to authenticated,anon;
    revoke all on public.food_alias_apply_audit from public,authenticated,anon;
  `);
  await db.exec(definitions);
  await db.exec(`
    revoke execute on function public.apply_admin_approved_food_alias(uuid,text,text) from public,anon;
    grant execute on function public.apply_admin_approved_food_alias(uuid,text,text) to authenticated;
    revoke execute on function public.rls_auto_enable() from public,anon;
    grant execute on function public.rls_auto_enable() to authenticated,service_role;
    create event trigger fixture_rls_enforcement on ddl_command_end execute function public.rls_auto_enable();
    create trigger exercise_test before insert on public.exercise_definitions for each row
      execute function public.ensure_public_exercise_definition_target();
  `);
  for(const name of timestampTriggers){
    await db.exec(`create table public.fixture_${name}(id integer,updated_at timestamptz);
      insert into public.fixture_${name} values(1,'2000-01-01');
      create trigger fixture_updated before update on public.fixture_${name} for each row execute function public.${name}();`);
  }
  const call = (alias,comment) => sql(db,'select * from public.apply_admin_approved_food_alias($1,$2,$3)',[reviewId,alias,comment]);
  await setRole(db,'authenticated',ordinary);
  assert.equal((await call('synthetic old raw payload','synthetic old private comment'))[0].result,'permission_denied');
  await setRole(db,'postgres');
  assert.equal(await tally(db),1,'reproduced unauthorized audit insertion before migration');
  const before = await sql(db,'select alias,comment,applied_by from public.food_alias_apply_audit');

  await db.exec(migration);
  await db.exec(migration);
  const pinned=await sql(db,"select proname,proconfig from pg_proc where proname=any($1::text[]) order by 1",[triggerNames]);
  assert.equal(pinned.length,7);
  for(const p of pinned) assert.deepEqual(p.proconfig,['search_path=pg_catalog, pg_temp'],p.proname);
  for(const name of timestampTriggers){
    await db.exec(`update public.fixture_${name} set id=2`);
    assert.equal((await sql(db,`select updated_at>'2000-01-01' as ok from public.fixture_${name}`))[0].ok,true);
  }
  await db.query('insert into public.exercise_definitions values ($1)',[foodId]);
  await assert.rejects(db.query('insert into public.exercise_definitions values ($1)',[eventId]),/only public exercises/);
  const eventPerm=(await sql(db,`select has_function_privilege('authenticated','public.rls_auto_enable()','execute') as authed,
    has_function_privilege('anon','public.rls_auto_enable()','execute') as guest,
    has_function_privilege('service_role','public.rls_auto_enable()','execute') as service,
    (select count(*)::int from pg_event_trigger where evtname='fixture_rls_enforcement') as bindings`))[0];
  assert.deepEqual(eventPerm,{authed:false,guest:false,service:true,bindings:1});
  await db.exec('create table public.fixture_after_hardening(id int)');
  assert.equal((await sql(db,"select relrowsecurity from pg_class where oid='public.fixture_after_hardening'::regclass"))[0].relrowsecurity,true);

  for(const uid of [ordinary,expired,uncertain,'']){
    await setRole(db,'authenticated',uid);
    const denied=(await call('synthetic new raw payload','synthetic new private comment'))[0];
    assert.deepEqual(denied,{result:'permission_denied',alias_id:null,error:'Current user is not an admin.'});
  }
  await setRole(db,'anon');
  await assert.rejects(call('guest raw payload','private'),{code:'42501'});
  await setRole(db,'postgres');
  assert.equal(await tally(db),1,'denied calls never add raw rows');
  assert.deepEqual(await sql(db,'select alias,comment,applied_by from public.food_alias_apply_audit'),before,'existing audit history unchanged');
  assert.equal((await sql(db,'select count(*)::int n from public.food_aliases'))[0].n,0,'no forged alias');
  await setRole(db,'authenticated',admin);
  const applied=(await call('approved alias','owner-approved synthetic audit'))[0];
  assert.equal(applied.result,'applied'); assert.ok(applied.alias_id);
  const again=(await call('approved alias','owner-approved synthetic audit'))[0];
  assert.equal(again.result,'already_applied'); assert.equal(again.alias_id,applied.alias_id);
  await setRole(db,'postgres');
  assert.equal(await tally(db),3,'successful authorized actions still audited');
  assert.deepEqual(await sql(db,'select alias,verified,source from public.food_aliases'),[{alias:'approved alias',verified:true,source:'core'}]);
});

test('Unexpected trigger body rejects entire migration instead of silently pinning changed code',async t=>{
  const db=new PGlite();t.after(()=>db.close());await roles(db);
  await db.exec(`create function public.ensure_public_exercise_definition_target() returns trigger language plpgsql as $$begin return new;end$$;`);
  await assert.rejects(db.exec(migration),/Unreviewed residual trigger baseline/);
  await db.exec('rollback');
  assert.equal((await sql(db,"select proconfig from pg_proc where oid='public.ensure_public_exercise_definition_target()'::regprocedure"))[0].proconfig,null);
});
