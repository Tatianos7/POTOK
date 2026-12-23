import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const { PGlite } = await import(process.env.POTOK_PGLITE_MODULE || '@electric-sql/pglite');
const read = file=>readFile(new URL('../../supabase/'+file,import.meta.url),'utf8');
const schema=(await read('workout_schema.sql')).replace(/CREATE EXTENSION IF NOT EXISTS "pgcrypto";/i,'');
const identity=await read('migrations/20261209143519_workout_catalog_identity_v1.sql');
const privacy=await read('migration_drafts/20261221_free_exercise_link_privacy_v1.sql');
const v1=await read('migration_drafts/20261223_exercise_expansion_v1.sql');
const v2=await read('migration_drafts/20261223_exercise_expansion_v2.sql');
const v3=await read('migration_drafts/20261223_exercise_expansion_v3.sql');
const v4=await read('migration_drafts/20261223_exercise_expansion_v4.sql');
const v5=await read('migration_drafts/20261223_exercise_expansion_v5.sql');
const inputs = [{ label:'v1', draft:v1, size:16 }, {label:'v2 following v1', draft:v2, prior:[v1], size:41}, {label:'v3 following v1 and v2', draft:v3,prior:[v1,v2],size:25}, {label:'v4 following v1, v2 and v3',draft:v4,prior:[v1,v2,v3],size:12}];
const getExpected = draft=>[...draft.matchAll(/\('([0-9a-f-]{36})'::uuid, '([a-z0-9_]+)'/g)].map(m=>({id:m[1],slug:m[2]}));
const A='ab100000-0000-4000-8000-000000000001', B='ab100000-0000-4000-8000-000000000002';
const DAY='ab100000-0000-4000-8000-000000000003', CUSTOM='ab100000-0000-4000-8000-000000000004';
const rows=async(db,sql,params=[]) => (await db.query(sql,params)).rows;
const count=async(db,sql,params=[]) => (await rows(db,sql,params))[0].n;
async function setup(db){
  await db.exec(`create role authenticated nologin; create role anon nologin;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth to authenticated,anon;
    insert into auth.users values ('${A}'),('${B}');`);
  await db.exec(schema);
  await db.exec(`alter table public.exercises add column archived_at timestamptz;
      grant select on public.exercise_categories,public.muscles to authenticated;
      grant select,insert,update,delete on public.exercises,public.exercise_muscles,public.workout_days,public.workout_entries to authenticated;`);
  await db.exec('begin;'+identity+'\ncommit;');
  await db.exec(privacy);
  const old=(await rows(db,'select id,category_id from public.exercises where is_custom=false order by id limit 1'))[0];
  await db.query('insert into public.exercises(id,category_id,name,is_custom,created_by_user_id) values($1,$2,$3,true,$4)',[CUSTOM,old.category_id,'Personal - A',A]);
  const m=(await rows(db,'select id from public.muscles order by id limit 1'))[0].id;
  await db.query('insert into public.exercise_muscles values($1,$2)',[CUSTOM,m]);
  await db.query('insert into public.workout_days(id,user_id,date) values($1,$2,$3)',[DAY,A,'2026-12-01']);
  await db.query('insert into public.workout_entries(workout_day_id,exercise_id,sets,reps,weight) values($1,$2,3,7,17.5)',[DAY,old.id]);
  return old;
}
async function actor(db,user){
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user]);
  await db.exec('set role authenticated');
}
const snapshot=async db => {
  const values={};
  for(const name of ['exercises','muscles','exercise_muscles','workout_days','workout_entries']){
    const tableRows=await rows(db,'select to_jsonb(t) as data from public.'+name+' t order by to_jsonb(t)::text');
    values[name]=tableRows.map(r=>r.data);
  }
  return values;
};

for (const {label,draft,prior=[],size} of inputs) {
const expected=getExpected(draft);
test(label+': add-only draft, exact idempotency, ordinary accounts see same new exercises and history is unchanged',async t=>{
  const db=new PGlite(); t.after(()=>db.close());
  await setup(db);
  for (const previous of prior) await db.exec(previous);
  assert.equal(expected.length,size);
  const before=await snapshot(db);
  await db.exec(draft);
  const after=await snapshot(db);
  assert.equal(after.exercises.length,before.exercises.length+expected.length);
  for(const name of Object.keys(before)) {
    const afterSet=new Set(after[name].map(JSON.stringify));
    assert.ok(before[name].every(row=>afterSet.has(JSON.stringify(row))),name+' preserved byte-for-byte JSON values');
  }
  assert.deepEqual(after.workout_days,before.workout_days);
  assert.deepEqual(after.workout_entries,before.workout_entries);
  await db.exec(draft);
  assert.deepEqual(await snapshot(db),after,'replaying exact draft changes no rows');
  for(const owner of [A,B]){
    await actor(db,owner);
    const v=await rows(db,'select catalog_content_id, id, muscles from public.exercises_full_view where id=any($1::uuid[]) order by id',[expected.map(x=>x.id)]);
    assert.equal(v.length,expected.length);
    assert.ok(v.every(x=>x.muscles.length>0));
    assert.equal(await count(db,'select count(*)::int as n from public.exercise_muscles where exercise_id=$1',[CUSTOM]),owner===A?1:0);
    const sample=v[0]; const muscle=(await rows(db,'select id from public.muscles where name=$1',[sample.muscles[0]]))[0];
    assert.equal((await rows(db,'update public.exercises set name=$2 where id=$1 returning id',[sample.id,'unapproved edit'])).length,0);
    assert.equal((await rows(db,'delete from public.exercise_muscles where exercise_id=$1 returning exercise_id',[sample.id])).length,0);
    await assert.rejects(db.query('insert into public.exercise_muscles values($1,$2)',[sample.id,muscle.id]),/row-level security|duplicate/);
    if(owner===B) {
      // Independent ordinary account can log the new exact server row without affecting A.
      const d=(await rows(db,'insert into public.workout_days(user_id,date) values($1,$2) returning id',[B,'2026-12-23']))[0].id;
      await db.query('insert into public.workout_entries(workout_day_id,exercise_id,sets,reps,weight) values($1,$2,2,12,0)',[d,sample.id]);
      assert.equal(await count(db,'select count(*)::int as n from public.workout_entries where workout_day_id=$1',[DAY]),0);
    }
  }
  await db.exec('reset role');
  assert.equal(await count(db,'select count(*)::int as n from public.workout_entries where workout_day_id=$1',[DAY]),1);
});

test(label+': colliding existing standard name aborts the complete package rather than touching any prior exercise or history',async t=>{
  const db=new PGlite(); t.after(()=>db.close());
  await setup(db);
  for (const previous of prior) await db.exec(previous);
  const slug=expected.at(-1).slug;
  const line=draft.split('\n').find(x=>x.includes("'"+slug+"'"));
  const candidateName=line.match(/::uuid, '[^']+', '([^']+)'/)[1];
  const cat=(await rows(db,'select id from public.exercise_categories order by id limit 1'))[0].id;
  await db.query('insert into public.exercises(name,category_id,is_custom) values($1,$2,false)',[candidateName,cat]);
  const before=await snapshot(db);
  await assert.rejects(db.exec(draft),/exercise expansion duplicate/);
  await db.exec('rollback');
  assert.deepEqual(await snapshot(db),before);
});

}

const bridgeCanonical='cb1be12b-733d-43c4-8dd7-13227406402e';
const bridgeGroup=['2e7160ed-b4cb-48f1-a54a-2bf52013ccab','2ecce14e-4d5a-47fb-943a-17502a7370b1','32ba7cdd-86af-4d0d-8572-be7b0678d7e3','51b37b77-051e-40af-9803-1ca9a0d6de51','53751eeb-d28d-4e82-abd6-bc21a78e3943','5a8342ac-b0af-4c12-bbc4-d717e37bd79c','6ddc5615-8892-49f4-9b79-acb95c184ba1','a2c12570-ec74-4865-a0ba-78fd6874bea4',bridgeCanonical];
async function seedBridge(db) {
  const cat=(await rows(db,"select id from exercise_categories where name='Пресс'"))[0].id;
  for(const id of [bridgeCanonical,...bridgeGroup.filter(x=>x!==bridgeCanonical)]) {
    await db.query("insert into exercises (id,name,category_id,canonical_exercise_id,is_custom) values($1,'Мостик',$2,$3,false)",[id,cat,bridgeCanonical]);
  }
  // Old facts referring to canonical and historical alias must stay unchanged.
  for(const id of [bridgeCanonical,bridgeGroup[0]]) {
    await db.query("insert into workout_entries(workout_day_id,exercise_id,sets,reps,weight) values($1,$2,1,1,0)",[DAY,id]);
  }
}
test('v5: replace the legacy bridge in the browse view while retaining all nine historical identities and facts',async t=>{
  const db=new PGlite(); t.after(()=>db.close());
  await setup(db);
  for(const draft of [v1,v2,v3,v4]) await db.exec(draft);
  await seedBridge(db);
  const old=await snapshot(db);
  const [candidate]=getExpected(v5);
  assert.equal(candidate.slug,'gymnastics_bridge');
  await db.exec(v5);
  const after=await snapshot(db);
  assert.equal(after.exercises.length,old.exercises.length+1);
  assert.deepEqual(after.workout_days,old.workout_days);
  assert.deepEqual(after.workout_entries,old.workout_entries);
  const normalize=x=>{const c={...x}; if(bridgeGroup.includes(x.id)){delete c.archived_at;delete c.updated_at;}return c};
  const afterSet=new Set(after.exercises.map(normalize).map(JSON.stringify));
  assert.ok(old.exercises.map(normalize).every(x=>afterSet.has(JSON.stringify(x))));
  assert.equal(await count(db,'select count(*)::int as n from exercises where id=any($1::uuid[]) and archived_at is not null',[bridgeGroup]),9);
  for(const owner of [A,B]){
    await actor(db,owner);
    assert.deepEqual(await rows(db,'select id from exercises_full_view where id=any($1::uuid[])',[bridgeGroup]),[]);
    const view=await rows(db,'select id,exercise_name,category,muscles from exercises_full_view where id=$1',[candidate.id]);
    assert.equal(view.length,1); assert.equal(view[0].category,'Спина'); assert.equal(view[0].exercise_name,'Гимнастический мостик'); assert.equal(view[0].muscles.length,4);
    // Historical records remain directly readable for owner regardless of archive status.
    assert.equal(await count(db,'select count(*)::int as n from workout_entries w join exercises e on e.id=w.exercise_id where w.exercise_id=any($1::uuid[])',[bridgeGroup]),owner===A?2:0);
  }
  await db.exec('reset role');
  await db.exec(v5); assert.deepEqual(await snapshot(db),after);
});
test('v5: unexpected change in legacy bridge fails closed, no archive and no new exercise inserted',async t=>{
  const db=new PGlite();t.after(()=>db.close());await setup(db);await seedBridge(db);
  await db.query("update exercises set description='newly reviewed content' where id=$1",[bridgeGroup[0]]);
  const before=await snapshot(db);
  await assert.rejects(db.exec(v5),/legacy bridge identity changed/);
  await db.exec('rollback');
  assert.deepEqual(await snapshot(db),before);
});
