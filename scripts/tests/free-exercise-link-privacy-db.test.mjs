import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

const { PGlite } = await import(process.env.POTOK_PGLITE_MODULE || process.env.PGLITE_MODULE || '@electric-sql/pglite');
const read = (file) => readFile(new URL('../../supabase/' + file, import.meta.url), 'utf8');
const schema = (await read('workout_schema.sql')).replace(/CREATE EXTENSION IF NOT EXISTS "pgcrypto";/i, '');
const definitions = (await read('migrations/20260409_exercise_definition_user_media_foundation.sql')).replace(/create extension if not exists pgcrypto;/i, '');
const migration = await read('migration_drafts/20261221_free_exercise_link_privacy_v1.sql');
const rpc = await read('migrations/20261209153746_workout_custom_exercise_update_v1.sql');
const [A,B,E1,E2,ARCHIVED,ORPHAN,BAD_STANDARD] = Array.from({length:7},(_,i) => 'aa111100-0000-4000-8000-'+String(i+1).padStart(12,'0'));
const count = async (db, sql, params=[]) => (await db.query(sql, params)).rows[0].n;

async function fixture(db, production) {
  await db.exec(`
    create role authenticated nologin; create role anon nologin;
    create schema auth; create schema storage; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create function auth.role() returns text language sql stable as $$
      select nullif(current_setting('request.jwt.claim.role',true),'') $$;
    grant usage on schema auth to authenticated,anon;
    insert into auth.users values ('${A}'),('${B}');
    create table storage.buckets(id text primary key,name text,public boolean);
    create table storage.objects(bucket_id text not null,name text not null,primary key(bucket_id,name));
    alter table storage.objects enable row level security;
  `);
  // Real checked-in workout schema and custom exercise RPC; emulate the observed
  // production and Stage policy/grant differences, not cloud credentials/data.
  await db.exec(schema);
  await db.exec(`
    alter table public.exercises add column archived_at timestamptz;
    alter view public.exercises_full_view set (security_invoker=true);
    drop policy "Anyone can read exercise categories" on public.exercise_categories;
    create policy "exercise_categories_select_authenticated" on public.exercise_categories for select to authenticated using(auth.role()='authenticated');
    drop policy "Anyone can insert exercise categories" on public.exercise_categories;
    grant select on public.exercise_categories, public.muscles, public.exercises_full_view to authenticated;
    grant select,insert,update,delete on public.exercises,public.exercise_muscles,public.workout_days,public.workout_entries to authenticated;
    drop policy "Anyone can read standard exercises" on public.exercises;
    drop policy "Users can read their custom exercises" on public.exercises;
    drop policy "Users can create custom exercises" on public.exercises;
    drop policy "Users can update their custom exercises" on public.exercises;
    drop policy "Anyone can read exercise muscle links" on public.exercise_muscles;
    create policy "Users can create custom exercises" on public.exercises for insert with check(auth.uid()=created_by_user_id and is_custom and archived_at is null);
    create policy "Users can update their custom exercises" on public.exercises for update using(created_by_user_id=auth.uid() and is_custom) with check(created_by_user_id=auth.uid() and is_custom);
  `);
  if (production) {
    await db.exec(`
      grant select,insert,update,delete on public.exercises,public.exercise_muscles,public.muscles to anon;
      create policy "Anyone can read standard exercises" on public.exercises for select using(is_custom=false or created_by_user_id=auth.uid());
      create policy "Anyone can read exercise muscle links" on public.exercise_muscles for select using(true);
      create policy exercise_muscles_select_authenticated on public.exercise_muscles for select to authenticated using(true);
    `);
    await db.exec(definitions);
  } else {
    await db.exec(`
      alter policy "Users can create custom exercises" on public.exercises to authenticated;
      alter policy "Users can update their custom exercises" on public.exercises to authenticated;
      alter policy "Users can delete their custom exercises" on public.exercises to authenticated;
      alter policy "Users can create muscle links for their custom exercises" on public.exercise_muscles to authenticated;
      alter policy "Users can delete muscle links for their custom exercises" on public.exercise_muscles to authenticated;
      create policy "Anyone can read standard exercises" on public.exercises for select to authenticated using(is_custom=false);
      create policy "Users can read their custom exercises" on public.exercises for select to authenticated using(is_custom and created_by_user_id=auth.uid());
      create policy "Anyone can read exercise muscle links" on public.exercise_muscles for select to authenticated using(auth.role()='authenticated');
      grant select on public.exercises_full_view to anon;
    `);
  }
  await db.exec(rpc);
  const standard=(await db.query('select e.id from public.exercises e where not e.is_custom and exists(select 1 from public.exercise_muscles l where l.exercise_id=e.id) order by e.name limit 1')).rows[0].id;
  const standardUnlinked=(await db.query('select m.id from public.muscles m where not exists(select 1 from public.exercise_muscles l where l.exercise_id=$1 and l.muscle_id=m.id) order by m.id limit 1',[standard])).rows[0].id;
  const category=(await db.query('select category_id from public.exercises where id=$1',[standard])).rows[0].category_id;
  const muscles=(await db.query('select id from public.muscles order by name limit 3')).rows.map(r=>r.id);
  for (const [id,name,custom,owner,archive] of [
    [E1,'Mine A',true,A,null],[E2,'Mine B',true,B,null],
    [ARCHIVED,'Archived A',true,A,'2026-12-01T00:00:00Z'],
    [ORPHAN,'Orphaned custom',true,null,null],
    [BAD_STANDARD,'Misclassified standard',false,B,null],
  ]) {
    await db.query('insert into public.exercises(id,name,category_id,is_custom,created_by_user_id,archived_at) values($1,$2,$3,$4,$5,$6)',[id,name,category,custom,owner,archive]);
    await db.query('insert into public.exercise_muscles(exercise_id,muscle_id) values($1,$2)',[id,muscles[0]]);
  }
  if(production) {
    await db.query('insert into public.exercise_definitions(exercise_id,description) values($1,$2)',[standard,'Standard technique']);
    await db.query('insert into public.exercise_definition_media(exercise_id,media_type,url,sort_order) values($1,$2,$3,0)',[standard,'image','https://fixture.invalid/standard.jpg']);
    // Historical bad metadata, only in disposable fixture; prove read safety
    // independent of write trigger rather than relying on an empty live table.
    await db.exec('alter table public.exercise_definitions disable trigger exercise_definitions_public_only_trigger; alter table public.exercise_definition_media disable trigger exercise_definition_media_public_only_trigger');
    await db.query('insert into public.exercise_definitions(exercise_id,description) values($1,$2)',[E2,'Never exposed']);
    await db.query('insert into public.exercise_definition_media(exercise_id,media_type,url,sort_order) values($1,$2,$3,0)',[E2,'image','https://fixture.invalid/private.jpg']);
    await db.exec('alter table public.exercise_definitions enable trigger exercise_definitions_public_only_trigger; alter table public.exercise_definition_media enable trigger exercise_definition_media_public_only_trigger');
  }
  return {standard,standardUnlinked,category,muscles};
}

async function act(db, uid='', role='authenticated') {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role',$2,false)",[uid,role]);
  await db.exec('set role '+role);
}
const links = async(db, id) => (await db.query('select muscle_id from public.exercise_muscles where exercise_id=$1 order by muscle_id',[id])).rows.map(r=>r.muscle_id);
const aggregate = async(db) => (await db.query('select e.id, array_agg(l.muscle_id order by l.muscle_id) as ids from public.exercises e join public.exercise_muscles l on l.exercise_id=e.id where not e.is_custom and e.created_by_user_id is null group by e.id order by e.id')).rows;
const view = async(db, id) => (await db.query('select * from public.exercises_full_view where id=$1',[id])).rows;

for (const production of [false,true]) test(`exercise links: ${production?'production':'staging'} baseline, guest, two owners, standard unchanged, real custom update RPC`, async t => {
  const db=new PGlite();
  t.after(()=>db.close());
  const {standard,standardUnlinked,category,muscles}=await fixture(db,production);
  const before = await aggregate(db);
  const snapshot = (await db.query('select * from public.exercise_muscles order by exercise_id,muscle_id')).rows;
  await act(db,A);
  assert.deepEqual(await links(db,E2),[muscles[0]],'baseline reproduces exposed linked muscle');
  const standardView=await view(db,standard);
  await db.exec('reset role');
  await db.exec(migration); await db.exec(migration);
  assert.deepEqual((await db.query('select * from public.exercise_muscles order by exercise_id,muscle_id')).rows,snapshot,'migration is data preserving');
  assert.deepEqual(await aggregate(db),before);
  await act(db,'','anon');
  await assert.rejects(links(db,E1),/permission denied/);
  await assert.rejects(links(db,standard),/permission denied/);
  await act(db); assert.deepEqual(await links(db,standard),[]); assert.deepEqual(await links(db,E1),[]);
  for(const [owner,own,other] of [[A,E1,E2],[B,E2,E1]]) {
    await act(db,owner);
    assert.deepEqual(await aggregate(db),before);
    assert.deepEqual(await view(db,standard),standardView);
    assert.deepEqual(await links(db,own),[muscles[0]]);
    assert.deepEqual(await links(db,other),[]);
    assert.deepEqual(await links(db,ORPHAN),[]);
    assert.deepEqual(await links(db,BAD_STANDARD),[]);
    assert.deepEqual(await links(db,ARCHIVED),owner===A?[muscles[0]]:[]);
    // Standard and other-owner links may not be changed, own insert/delete and
    // the actual application RPC remain functional.
    await assert.rejects(db.query('insert into public.exercise_muscles values($1,$2)',[other,muscles[1]]),/row-level security/);
    await assert.rejects(db.query('insert into public.exercise_muscles values($1,$2)',[standard,standardUnlinked]),/row-level security/);
    assert.equal((await db.query('delete from public.exercise_muscles where exercise_id=$1 returning exercise_id',[other])).rows.length,0);
    assert.equal((await db.query('delete from public.exercise_muscles where exercise_id=$1 returning exercise_id',[standard])).rows.length,0);
    assert.equal((await db.query('update public.exercise_muscles set muscle_id=$1 where exercise_id=$2 returning exercise_id',[muscles[1],other])).rows.length,0);
    assert.equal((await db.query('insert into public.exercise_muscles values($1,$2) returning muscle_id',[own,muscles[1]])).rows.length,1);
    assert.equal((await db.query('delete from public.exercise_muscles where exercise_id=$1 and muscle_id=$2 returning muscle_id',[own,muscles[1]])).rows.length,1);
    const updated=(await db.query('select public.update_workout_custom_exercise_v1($1,$2,$3,$4,$5) as doc',[own,'Edited own',category,'synthetic', [muscles[1],muscles[2]]])).rows[0].doc;
    assert.equal(updated.exercise_muscles.length,2);
    assert.deepEqual(await links(db,own),[muscles[1],muscles[2]].sort());
    await assert.rejects(db.query('select public.update_workout_custom_exercise_v1($1,$2,$3,$4,$5)',[other,'Wrong owner',category,'synthetic',[muscles[0]]]),/custom exercise unavailable/);
    assert.deepEqual(await links(db,other),[]);
  }
  await db.exec('reset role');
  assert.deepEqual(await aggregate(db),before,'ordinary users cannot alter standard catalogue');
  if(production) {
    await act(db,A);
    assert.equal(await count(db,'select count(*)::int as n from public.exercise_definitions where exercise_id=$1',[standard]),1);
    assert.equal(await count(db,'select count(*)::int as n from public.exercise_definitions where exercise_id=$1',[E2]),0);
    assert.equal(await count(db,'select count(*)::int as n from public.exercise_definition_media where exercise_id=$1',[E2]),0);
    assert.equal(await count(db,'select count(*)::int as n from public.exercise_definition_cards where id=$1',[E2]),0);
    assert.equal(await count(db,"select count(*)::int as n from public.exercise_definition_cards where id=$1 and description='Standard technique'",[standard]),1);
  } else {
    assert.equal((await db.query("select to_regclass('public.exercise_definitions') as r")).rows[0].r,null);
  }
  // Security ceiling protects against a future overly broad policy (even after
  // accidentally returning the guest table grant); migration itself fails on
  // an unexpected policy instead of silently dropping a possibly valid rule.
  await db.exec('reset role; create policy fixture_broad_future on public.exercise_muscles for select using(true); grant select on public.exercise_muscles, public.exercises to anon');
  await act(db,A); assert.deepEqual(await links(db,E2),[]);
  await act(db,'','anon'); assert.deepEqual(await links(db,E1),[]);
  await db.exec('reset role');
  await assert.rejects(db.exec(migration),/unreviewed permissive SELECT\/ALL policy/);
  await db.exec('rollback');
  await act(db,A); assert.deepEqual(await links(db,E2),[]);
});

test('migration rejects unknown policy before any change, retaining original data and write rules',async t=>{
  const db=new PGlite(); t.after(()=>db.close());
  const {standard}=await fixture(db,false);
  await db.exec('create policy unreviewed_link_rw on public.exercise_muscles for all using(true) with check(true)');
  const before=(await db.query('select * from public.exercise_muscles order by exercise_id,muscle_id')).rows;
  const beforePolicy=(await db.query("select * from pg_policies where tablename='exercise_muscles' order by policyname")).rows;
  await assert.rejects(db.exec(migration),/unreviewed permissive SELECT\/ALL policy/);
  await db.exec('rollback');
  assert.deepEqual((await db.query('select * from public.exercise_muscles order by exercise_id,muscle_id')).rows,before);
  assert.deepEqual((await db.query("select * from pg_policies where tablename='exercise_muscles' order by policyname")).rows,beforePolicy);
  assert.ok((await links(db,standard)).length);
});
