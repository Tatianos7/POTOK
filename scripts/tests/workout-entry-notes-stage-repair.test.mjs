import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const { PGlite } = await import(process.env.POTOK_PGLITE_MODULE || '@electric-sql/pglite');
const draft=await readFile(new URL('../../supabase/migration_drafts/20261223_workout_entry_notes_stage_repair.sql',import.meta.url),'utf8');
const A='ab200000-0000-4000-8000-000000000001', B='ab200000-0000-4000-8000-000000000002';
const DA='ab200000-0000-4000-8000-000000000003', DB='ab200000-0000-4000-8000-000000000004', DA2='ab200000-0000-4000-8000-000000000005';
const schema=`
create role authenticated nologin; create role anon nologin; create role service_role nologin bypassrls;
create schema auth; create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema auth to authenticated,anon;
insert into auth.users values ('${A}'),('${B}');
create table public.workout_days(id uuid primary key,user_id uuid not null references auth.users(id) on delete cascade, date date not null);
insert into public.workout_days values ('${DA}','${A}','2026-12-23'),('${DB}','${B}','2026-12-23'),('${DA2}','${A}','2026-12-24');
alter table public.workout_days enable row level security;
grant select,insert,update,delete on public.workout_days to authenticated;
create policy workout_days_own on public.workout_days for all to authenticated
  using(user_id=auth.uid()) with check(user_id=auth.uid());
create table public.workout_entries(id uuid primary key,workout_day_id uuid not null references public.workout_days(id) on delete cascade, deleted_at timestamptz);
insert into public.workout_entries(id,workout_day_id) select id,id from public.workout_days;
alter table public.workout_entries enable row level security;
grant select,insert,update,delete on public.workout_entries to authenticated;
create policy workout_entries_own on public.workout_entries for all to authenticated
 using(exists(select 1 from public.workout_days d where d.id=workout_entries.workout_day_id and d.user_id=auth.uid()))
 with check(exists(select 1 from public.workout_days d where d.id=workout_entries.workout_day_id and d.user_id=auth.uid()));
alter default privileges in schema public grant select,insert,update,delete,truncate,references,trigger on tables to anon,authenticated;
`;
async function actor(db,user) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user]);
  await db.exec('set role authenticated');
}
const rows=async(db,sql,params=[]) => (await db.query(sql,params)).rows;
const upsert=async (db,user,day,text) => rows(db,
  'insert into public.workout_entry_notes(user_id,workout_entry_id,text) values($1,$2,$3) on conflict(workout_entry_id) do update set text=excluded.text returning *',[user,day,text]);
test('entry note repair: owner can create, reopen, edit and delete only their own day; foreign identities and cross-day upserts denied', async t=>{
  const db=new PGlite(); t.after(()=>db.close());
  await db.exec(schema);
  const old=await rows(db,'select * from public.workout_days order by id');
  await db.exec(draft);
  const privilege=(role,priv)=>rows(db,"select has_table_privilege($1,'public.workout_entry_notes',$2) allowed",[role,priv]).then(x=>x[0].allowed);
  for(const priv of ['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) assert.equal(await privilege('anon',priv),false,'anon '+priv);
  for(const priv of ['SELECT','INSERT','UPDATE','DELETE']) assert.equal(await privilege('authenticated',priv),true,priv);
  for(const priv of ['TRUNCATE','REFERENCES','TRIGGER']) assert.equal(await privilege('authenticated',priv),false,priv);
  // A must not claim B’s day before B has a note, even using A’s own user_id.
  await actor(db,A);
  await assert.rejects(upsert(db,A,DB,'foreign day'),/row-level security/);
  await assert.rejects(upsert(db,B,DA,'foreign owner'),/row-level security/);
  const [a]=await upsert(db,A,DA,'A1');
  assert.equal(a.text,'A1');
  await actor(db,B);
  assert.deepEqual(await rows(db,'select * from public.workout_entry_notes'),[]);
  await assert.rejects(upsert(db,B,DA,'B theft'),/row-level security/);
  await assert.rejects(upsert(db,B,DA2,'B theft vacant day'),/row-level security/);
  const [b]=await upsert(db,B,DB,'B1');
  assert.equal(b.text,'B1');
  assert.deepEqual(await rows(db,'update public.workout_entry_notes set text=$1 where id=$2 returning id',['bad',a.id]),[]);
  assert.deepEqual(await rows(db,'delete from public.workout_entry_notes where id=$1 returning id',[a.id]),[]);
  await assert.rejects(rows(db,'update public.workout_entry_notes set workout_entry_id=$1 where id=$2 returning id',[DA,b.id]),/row-level security/);
  await actor(db,A);
  assert.equal((await rows(db,'select text from public.workout_entry_notes where workout_entry_id=$1',[DA]))[0].text,'A1');
  const [a2]=await upsert(db,A,DA,'A2');
  assert.equal(a2.id,a.id); assert.equal(a2.text,'A2');
  assert.deepEqual(await rows(db,'select text from public.workout_entry_notes where workout_entry_id=$1',[DB]),[]);
  assert.equal((await rows(db,'delete from public.workout_entry_notes where workout_entry_id=$1 returning id',[DA])).length,1);
  await actor(db,B);
  assert.equal((await rows(db,'select text from public.workout_entry_notes'))[0].text,'B1');
  await db.exec('reset role; set role anon');
  await assert.rejects(rows(db,'select * from public.workout_entry_notes'),/permission denied/);
  await db.exec('reset role');
  assert.deepEqual(await rows(db,'select * from public.workout_days order by id'),old);
  await actor(db,A); await upsert(db,A,DA2,'cascade A');
  await rows(db,'delete from public.workout_days where id=$1 returning id',[DA2]);
  assert.deepEqual(await rows(db,'select * from public.workout_entry_notes'),[]);
  await db.exec('reset role');
  assert.equal((await rows(db,'select count(*)::int as n from public.workout_entry_notes'))[0].n,1);
  await rows(db,'delete from auth.users where id=$1 returning id',[B]);
  assert.equal((await rows(db,'select count(*)::int as n from public.workout_entry_notes'))[0].n,0);
});
test('existing entry notes table is never overwritten; failed reapply rolls back', async t=>{
  const db=new PGlite();t.after(()=>db.close());
  await db.exec(schema);await db.exec(draft);
  await actor(db,A);await upsert(db,A,DA,'preserve');
  await db.exec('reset role');
  await assert.rejects(db.exec(draft),/already exists/);
  await db.exec('rollback');
  await actor(db,A);
  assert.equal((await rows(db,'select text from public.workout_entry_notes'))[0].text,'preserve');
});

test('soft-deleted entry note remains private and cannot be recreated or edited', async t=>{
  const db=new PGlite(); t.after(()=>db.close());
  await db.exec(schema); await db.exec(draft);
  await actor(db,A); await upsert(db,A,DA,'preserve hidden');
  await rows(db,'update workout_entries set deleted_at=now() where id=$1',[DA]);
  assert.deepEqual(await rows(db,'select * from workout_entry_notes'),[]);
  await assert.rejects(upsert(db,A,DA,'recreate'),/row-level security/);
  assert.deepEqual(await rows(db,'update workout_entry_notes set text=$1 returning id',['bad']),[]);
  assert.deepEqual(await rows(db,'delete from workout_entry_notes returning id'),[]);
  await db.exec('reset role');
  assert.equal((await rows(db,'select text from workout_entry_notes'))[0].text,'preserve hidden');
  await rows(db,'delete from workout_entries where id=$1',[DA]);
  assert.deepEqual(await rows(db,'select * from workout_entry_notes'),[]);
});
