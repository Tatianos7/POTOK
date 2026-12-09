import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Run with POTOK_PGLITE_MODULE pointing to a locally installed @electric-sql/pglite module.
// This test can never connect to a hosted database.
assert.ok(process.env.POTOK_PGLITE_MODULE, 'Set POTOK_PGLITE_MODULE to your local PGlite module');
const { PGlite } = await import(process.env.POTOK_PGLITE_MODULE);
const db = new PGlite();
const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const other = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

try {
  await db.exec(`create role authenticated; create role anon;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('app.fixture_owner', true), '')::uuid $$;
    insert into auth.users values ('${owner}'), ('${other}');
    grant usage on schema public, auth to authenticated;`);
  const schema = readFileSync('supabase/workout_schema.sql', 'utf8');
  await db.exec(schema.slice(schema.indexOf('CREATE TABLE IF NOT EXISTS exercise_categories'), schema.indexOf('INSERT INTO exercise_categories')));
  await db.exec(readFileSync('supabase/phase7_4_1_training_units.sql', 'utf8'));
  await db.exec(readFileSync('supabase/migrations/20260409_workout_entry_metric_type.sql', 'utf8'));
  // These columns are already installed on the workout base; emulate them for disposable testing.
  await db.exec(`alter table public.workout_entries
      add column deleted_at timestamptz, add column deleted_by_user_id uuid,
      add column exercise_name_snapshot text, add column exercise_category_id_snapshot uuid,
      add column exercise_category_name_snapshot text, add column canonical_exercise_id_snapshot uuid,
      add column primary_muscles_snapshot text[], add column secondary_muscles_snapshot text[],
      add column muscles_snapshot jsonb;
    grant select, insert, update on public.workout_days, public.workout_entries to authenticated;
    insert into public.exercise_categories (name) values ('QA');
    insert into public.exercises (name, category_id) select 'Fixture', id from public.exercise_categories;`);

  await db.exec(readFileSync('supabase/migrations/20261209120306_workout_plan_fact_v1.sql', 'utf8'));
  const ex = (await db.query('select id from exercises')).rows[0].id;
  assert.equal((await db.query(`select has_table_privilege('anon','public.workout_planned_entries','select') as allowed`)).rows[0].allowed, false);
  assert.equal((await db.query(`select has_function_privilege('anon','public.complete_workout_plan_v1(date,text,jsonb)','execute') as allowed`)).rows[0].allowed, false);

  const { today, future } = (await db.query(`select (now() at time zone 'UTC')::date::text as today,
    ((now() at time zone 'UTC')::date + 1)::text as future`)).rows[0];
  await db.exec(`set role authenticated; set app.fixture_owner to '${owner}'`);
  const makeDay = async (date) => (await db.query(
    'insert into workout_days(user_id,date) values ($1,$2) returning id', [owner, date],
  )).rows[0].id;
  const day = await makeDay(today), futureDay = await makeDay(future);
  const plan = async (dayId, key, amount) => (await db.query(`insert into workout_planned_entries
    (workout_day_id, exercise_id, idempotency_key, metric_type, sets, reps, weight, base_unit, display_unit,
    display_amount, exercise_name_snapshot, primary_muscles_snapshot, muscles_snapshot)
    values ($1,$2,$3,'distance',1,1,$4,'м','м',$4,'Ходьба',ARRAY['quadriceps'],'[{"key":"quadriceps","role":"primary"}]')
    returning id, updated_at::text as version`, [dayId, ex, key, amount])).rows[0];
  const complete = async (date, selected, tz = 'UTC') => (await db.query(
    'select public.complete_workout_plan_v1($1, $2, $3::jsonb) as count', [date,tz,JSON.stringify(selected)],
  )).rows[0].count;
  const getFacts = async () => (await db.query('select * from workout_entries order by display_amount')).rows;
  const futurePlan = await plan(futureDay, 'future', 600);
  const first = await plan(day,'op-1', 600);
  const second = await plan(day,'op-2', 750);
  await db.query("insert into workout_entries(workout_day_id,exercise_id,idempotency_key,display_amount) values ($1,$2,'prior-fact',25)", [day,ex]);
  assert.equal((await getFacts()).length, 1, 'legacy reader sees only previously saved fact');

  await assert.rejects(complete(future, [futurePlan]), (e) => e.code === '22023');
  await assert.rejects(complete(today, [first], 'invalid time zone'), (e) => e.code === '22023');
  await assert.rejects(complete(today, [first, futurePlan]), (e) => e.code === '40001');
  assert.equal((await getFacts()).length, 1, 'a mismatched selection commits nothing');

  const changedSecond = (await db.query(`update workout_planned_entries set weight=800, display_amount=800
    where id=$1 returning id, updated_at::text as version`, [second.id])).rows[0];
  await assert.rejects(complete(today,[first,second]), (e) => e.code === '40001');
  assert.equal((await getFacts()).length, 1, 'conflicting edit leaves every fact unchanged');
  assert.equal(await complete(today,[first,changedSecond]),2);
  assert.equal(await complete(today,[first,changedSecond]),2);
  const facts = await getFacts();
  assert.equal(facts.length,3);
  assert.deepEqual(facts.map((r)=>Number(r.display_amount)), [25,600,800]);
  assert.equal(facts[1].display_unit,'м');
  assert.equal(facts[1].metric_type,'distance');
  assert.equal(facts[1].exercise_name_snapshot,'Ходьба');
  assert.deepEqual(facts[1].primary_muscles_snapshot,['quadriceps']);
  assert.ok(facts[1].muscles_snapshot.length);

  const pending = (await db.query(`select id from workout_planned_entries
    where deleted_at is null and completed_at is null`)).rows;
  assert.deepEqual(pending.map(r=>r.id), [futurePlan.id]);
  await db.query(`update workout_entries set deleted_at=now() where id=$1`, [facts[1].id]);
  assert.equal(await complete(today,[first,changedSecond]),2, 'retry acknowledges the prior action');
  assert.ok((await getFacts()).find(r=>r.id===facts[1].id).deleted_at,'deleted workout fact is not revived');

  await db.exec(`set app.fixture_owner to '${other}'`);
  assert.equal((await db.query('select id from workout_planned_entries')).rows.length,0);
  assert.equal((await getFacts()).length,0);
  await assert.rejects(complete(today,[first]), (e) => e.code==='P0002');
  await assert.rejects(plan(day,'other-owner',200), (e)=>e.code==='42501');
  console.log('PASS isolated PostgreSQL: separate plan, explicit confirmation, version conflict, idempotency, exact units, owner RLS');
} finally {
  await db.close();
}
