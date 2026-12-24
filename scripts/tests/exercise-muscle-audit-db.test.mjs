import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const {PGlite}=await import(process.env.POTOK_PGLITE_MODULE || '@electric-sql/pglite');
const baseline=JSON.parse(await readFile(new URL('../catalog/exercise-muscle-audit-baseline.json',import.meta.url),'utf8')).activeRows;
const sql=await readFile(new URL('../../supabase/migration_drafts/20261224_exercise_muscle_audit_v1.sql',import.meta.url),'utf8');
const oldAlias='ab100000-0000-4000-8000-000000000001';
const custom='ab100000-0000-4000-8000-000000000002';
const owner='ab100000-0000-4000-8000-000000000003';
const archived='ab100000-0000-4000-8000-000000000004';
const rdl='d7bd1c61-07cb-489f-8eb8-14db6602862b';
const labels=[...new Set([...baseline.flatMap(r=>r.before),...['Бицепс','Бицепс бедра','Большая круглая мышца','Большая ягодичная мышца','Верх трапеций','Вращательная манжета плеча','Грудь','Грудь — верх','Задние дельты','Икроножная мышца','Икроножные мышцы','Камбаловидная мышца','Квадрицепс','Косые мышцы','Малая ягодичная мышца','Передние дельты','Плечевая мышца (брахиалис)','Поперечная мышца живота','Предплечья','Приводящие мышцы','Прямая мышца живота','Разгибатели спины','Ромбовидные','Сгибатели бедра','Сердечно-сосудистая система','Средние дельты','Средняя ягодичная мышца','Трапеция — средняя','Трицепс','Широчайшие мышцы спины']])];
const rows=async(db,s,p=[]) => (await db.query(s,p)).rows;
async function setup(db){
  await db.exec(`create table public.exercise_categories(id uuid primary key default gen_random_uuid(),name text unique not null);
   create table public.exercises(id uuid primary key,name text not null,category_id uuid references exercise_categories(id),catalog_content_id text,is_custom boolean not null default false,created_by_user_id uuid,archived_at timestamptz,canonical_exercise_id uuid);
   create table public.muscles(id uuid primary key default gen_random_uuid(),name text unique not null);
   create table public.exercise_muscles(exercise_id uuid references exercises(id),muscle_id uuid references muscles(id),primary key(exercise_id,muscle_id));
   create table public.workout_entries(id uuid primary key default gen_random_uuid(),exercise_id uuid not null references exercises(id),weight numeric,reps int);
   create role authenticated nologin; create role anon nologin;
   alter table exercise_muscles enable row level security;
   create policy shared_or_owner on exercise_muscles for select to authenticated using (exists(select 1 from exercises e where e.id=exercise_id and (not e.is_custom or e.created_by_user_id=nullif(current_setting('app.user',true),'')::uuid)));
   grant select on exercise_muscles,muscles,exercises,exercise_categories to authenticated; grant insert,update,delete on exercise_muscles to authenticated;`);
  await db.query('insert into exercise_categories(name) select unnest($1::text[])',[[...new Set(baseline.map(r=>r.category))]]);
  await db.query('insert into muscles(name) select unnest($1::text[])',[labels]);
  await db.query(`insert into exercises(id,name,category_id,catalog_content_id,canonical_exercise_id) select (r->>'id')::uuid,r->>'name',c.id,r->>'contentId',(r->>'id')::uuid from jsonb_array_elements($1::jsonb) r join exercise_categories c on c.name=r->>'category'`,[JSON.stringify(baseline)]);
  await db.query(`insert into exercise_muscles select (r->>'id')::uuid,m.id from jsonb_array_elements($1::jsonb) r cross join lateral jsonb_array_elements_text(r->'before') l join muscles m on m.name=l`,[JSON.stringify(baseline)]);
  await db.query(`insert into exercises(id,name,category_id,catalog_content_id,is_custom,created_by_user_id,archived_at,canonical_exercise_id) select $1::uuid,'Historical alias',category_id,catalog_content_id,false,null::uuid,null::timestamptz,id from exercises where id=$4 union all select $2::uuid,'Personal',category_id,null,true,$5::uuid,null::timestamptz,null::uuid from exercises where id=$4 union all select $3::uuid,'Archived',category_id,catalog_content_id,false,null::uuid,now(),$3::uuid from exercises where id=$4`,[oldAlias,custom,archived,rdl,owner]);
  await db.query(`insert into exercise_muscles select unnest($1::uuid[]),m.id from muscles m where m.name='Поясница'`,[[oldAlias,custom,archived]]);
  await db.query(`insert into workout_entries(exercise_id,weight,reps) select unnest($1::uuid[]),22.5,8`,[[oldAlias,custom,archived,rdl]]);
}
const snapshot=async(db)=>Object.fromEntries(await Promise.all(['exercises','muscles','exercise_muscles','workout_entries'].map(async name=>[name,await rows(db,`select to_jsonb(t) data from ${name} t order by to_jsonb(t)::text`)])));
const linked=async(db,id)=>(await rows(db,'select m.name from exercise_muscles em join muscles m on m.id=em.muscle_id where em.exercise_id=$1 order by m.name',[id])).map(r=>r.name);

test('repair is exact, idempotent, updates only shared active primary links, preserves history, and retains RLS', async t=>{
 const db=new PGlite(); t.after(()=>db.close());await setup(db);const before=await snapshot(db);
 await db.exec(sql);const after=await snapshot(db);
 for(const name of ['exercises','muscles','workout_entries']) assert.deepEqual(after[name],before[name]);
 assert.deepEqual(new Set(await linked(db,rdl)),new Set(['Бицепс бедра','Большая ягодичная мышца']));
 for(const id of [oldAlias,custom,archived]) assert.deepEqual(await linked(db,id),['Поясница']);
 const counts=await rows(db,'select count(*)::int as n from exercises e where not e.is_custom and e.archived_at is null and e.id=e.canonical_exercise_id and not exists(select 1 from exercise_muscles em where em.exercise_id=e.id)');assert.equal(counts[0].n,0);
 const byId=(data)=>{const map=new Map();for(const r of data){const values=map.get(r.data.exercise_id)||[];values.push(r.data.muscle_id);map.set(r.data.exercise_id,values.sort());}return map;};
 const a=byId(before.exercise_muscles),b=byId(after.exercise_muscles);assert.equal(baseline.filter(r=>JSON.stringify(a.get(r.id)??[])!==JSON.stringify(b.get(r.id)??[])).length,158);
 await db.exec(sql);assert.deepEqual(await snapshot(db),after);
 await db.exec('set role authenticated');await db.query("select set_config('app.user',$1,false)",[owner]);assert.equal((await linked(db,custom)).length,1);await db.query("select set_config('app.user',$1,false)",[oldAlias]);assert.equal((await linked(db,custom)).length,0);
 assert.equal((await rows(db,'delete from exercise_muscles where exercise_id=$1 returning exercise_id',[rdl])).length,0);
 await db.exec('reset role');
});
test('unexpected shared link drift aborts before any correction',async t=>{
 const db=new PGlite();t.after(()=>db.close());await setup(db);
 await db.query('insert into exercise_muscles select $1,m.id from muscles m where m.name=$2',[rdl,'Трицепс']);const before=await snapshot(db);
 await assert.rejects(db.exec(sql),/exercise muscle audit link drift/);await db.exec('rollback');assert.deepEqual(await snapshot(db),before);
});
test('unexpected identity drift aborts the complete package',async t=>{
 const db=new PGlite();t.after(()=>db.close());await setup(db);
 await db.query("update exercises set name='Changed after audit' where id=$1",[rdl]);const before=await snapshot(db);
 await assert.rejects(db.exec(sql),/exercise muscle audit identity mismatch/);await db.exec('rollback');assert.deepEqual(await snapshot(db),before);
});
