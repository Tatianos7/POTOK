import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
const { PGlite } = await import(process.env.POTOK_PGLITE_MODULE);
const repair = readFileSync('supabase/migration_drafts/20261223_workout_fact_idempotency_stage_repair.sql', 'utf8');
test('staging partial index rejects actual REST conflict target; additive repair preserves legacy rows and safe retry', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create table workout_entries(id bigint generated always as identity primary key,
      workout_day_id uuid not null, idempotency_key text, display_amount numeric not null, metric_type text not null,
      deleted_at timestamptz);
      create unique index workout_entries_day_idempotency_idx on workout_entries(workout_day_id,idempotency_key) where idempotency_key is not null;
      insert into workout_entries(workout_day_id,idempotency_key,display_amount,metric_type)
      values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',null,7,'weight'),('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',null,8,'weight');`);
    const before=(await db.query('select * from workout_entries order by id')).rows;
    const insert=(day,key,amount,metric)=>db.query(`insert into workout_entries(workout_day_id,idempotency_key,display_amount,metric_type)
      values ($1,$2,$3,$4) on conflict(workout_day_id,idempotency_key) do nothing returning *`,[day,key,amount,metric]);
    const day='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', other='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    await assert.rejects(insert(day,'cycle',4.2,'distance'),e=>e.code==='42P10');
    await db.exec(repair);
    await db.exec(repair);
    assert.deepEqual((await db.query('select * from workout_entries order by id')).rows,before);
    assert.equal((await insert(day,'cycle',4.2,'distance')).rows.length,1);
    assert.equal((await insert(day,'cycle',4.2,'distance')).rows.length,0);
    assert.equal((await insert(day,'march',12,'time')).rows.length,1);
    assert.equal((await insert(day,'bridge',5,'time')).rows.length,1);
    assert.equal((await insert(other,'cycle',3,'distance')).rows.length,1);
    await db.query("update workout_entries set display_amount=9,deleted_at=now() where idempotency_key='cycle' and workout_day_id=$1",[day]);
    assert.equal((await insert(day,'cycle',4.2,'distance')).rows.length,0);
    const row=(await db.query("select * from workout_entries where workout_day_id=$1 and idempotency_key='cycle'",[day])).rows[0];
    assert.equal(Number(row.display_amount),9); assert.ok(row.deleted_at);
  } finally {await db.close();}
});
