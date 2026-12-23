import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const pglite = process.env.PGLITE_MODULE || process.env.POTOK_PGLITE_MODULE;
if (!pglite) throw new Error('Provide local PGLite module for isolated database test.');
const {PGlite} = await import(pglite);
const migration = await readFile(new URL('../../supabase/migration_drafts/20261221_free_data_export_v1.sql', import.meta.url),'utf8');

const A='a0000000-0000-4000-8000-000000000001', B='b0000000-0000-4000-8000-000000000002';
const SA='a1000000-0000-4000-8000-000000000001', SB='b1000000-0000-4000-8000-000000000002';
const uid=(owner,n)=> (owner===A?'a':'b')+'2000000-0000-4000-8000-'+String(n).padStart(12,'0');

const schemaSql = `
 create role anon; create role authenticated; create role service_role;
 create schema auth;
 create table auth.users(id uuid primary key);
 create table auth.sessions(id uuid primary key,user_id uuid not null);
 create function auth.jwt() returns jsonb language sql stable as $$
 select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;
 create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
 insert into auth.users values ('${A}'),('${B}');
 insert into auth.sessions values ('${SA}','${A}'),('${SB}','${B}');
 create table public.user_profiles(id_user uuid,first_name text,email text,phone text,avatar_url text,coach_settings jsonb,voice_settings jsonb,is_admin boolean);
 create table public.user_goals(user_id uuid,goal_type text,calories integer);
 create table public.food_diary_entries(id uuid,user_id uuid,date date,meal_type text,product_name text,calories numeric);
 create table public.meal_entry_notes(user_id uuid,meal_entry_id uuid,text text);
 create table public.foods(id uuid,created_by_user_id uuid,source text,name text,brand text,bar_code text,photo text,catalog_hidden_at timestamptz);
 create table public.favorite_products(user_id uuid,product_name text);
 create table public.favorite_recipes(user_id uuid,recipe_id uuid,created_at timestamptz);
 create table public.recipes(id uuid,user_id uuid,name text,ingredients jsonb,image text);
 create table public.recipe_ingredients(recipe_id uuid,food_id uuid,amount_g numeric);
 create table public.recipe_notes(user_id uuid,recipe_id uuid,text text);
 create table public.workout_days(id uuid,user_id uuid,date date);
 create table public.exercises(id uuid,is_custom boolean,created_by_user_id uuid,name text);
 create table public.workout_entries(id uuid,workout_day_id uuid,exercise_id uuid,exercise_name_snapshot text,weight numeric,deleted_at timestamptz);
 create table public.workout_planned_entries(like public.workout_entries);
 create table public.workout_day_notes(user_id uuid,workout_day_id uuid,text text);
 create table public.workout_entry_notes(user_id uuid,workout_entry_id uuid,text text);
 create table public.user_measurements(user_id uuid,measurements jsonb,photos jsonb);
 create table public.measurement_history(user_id uuid,day date,measurements jsonb,photos jsonb);
 create table public.measurement_photo_assets(user_id uuid,day date,slot text,storage_path text,thumb_path text);
 create table public.user_exercise_media(user_id uuid,workout_date date,file_type text,file_path text);
 create table public.habits(id uuid,user_id uuid,title text);
 create table public.habit_logs(habit_id uuid,user_id uuid,date date,completed boolean);
 create schema potok_native_manual_v1;
 create table potok_native_manual_v1.entries(id uuid,user_id uuid,name text,per_basis jsonb,totals jsonb,deleted_at timestamptz);
 create table potok_native_manual_v1.labels(user_id uuid,name text,per_basis jsonb);
 create schema potok_free_diary_v1;
 create table potok_free_diary_v1.forward_entries(id uuid,owner_id uuid,day date,meal text,snapshot jsonb,removed boolean);
 create table potok_free_diary_v1.quantity_revisions(entry_id uuid,revision int,snapshot jsonb);
 create schema potok_diary_metadata_v1;
 create table potok_diary_metadata_v1.revisions(owner_id uuid,day date,field text,revision int,value jsonb);
 create schema potok_private_support;
 create table potok_private_support.cases_v1(id uuid,owner_id uuid,assignee_id uuid,subject text);
 create table potok_private_support.messages_v1(case_id uuid,author text,body text,created_at timestamptz);
`;
async function seed(db, owner) {
 const m = owner===A?'OWN_A':'OTHER_B';
 const own=(n)=>uid(owner,n);
 await db.exec(`
 insert into public.user_profiles values ('${owner}','${m}_profile','${m}@example.invalid',null,'https://signed.invalid?token=SECRET_MEDIA','{"coach_mode":"support","access_token":"SECRET_FIELD"}','{"mode":"off","pin":"SECRET_FIELD"}',true);
 insert into public.user_goals values ('${owner}','${m}_goal',1000);
 insert into public.food_diary_entries values ('${own(1)}','${owner}','2026-01-01','lunch','${m}_meal',10);
 insert into public.meal_entry_notes values ('${owner}','${own(1)}','${m}_meal_note');
 insert into public.foods values ('${own(2)}','${owner}','user','${m}_food',null,null,'SECRET_MEDIA',null);
 insert into public.favorite_products values ('${owner}','${m}_favorite');
 insert into public.recipes values ('${own(3)}','${owner}','${m}_recipe','[{"name":"${m}_ingredient","quantity":10,"unit":"g","signed_url":"SECRET_FIELD"}]','SECRET_MEDIA');
 insert into public.favorite_recipes values ('${owner}','${own(3)}',now());
 insert into public.recipe_ingredients values ('${own(3)}','${own(2)}',100);
 insert into public.recipe_notes values ('${owner}','${own(3)}','${m}_recipe_note');
 insert into public.workout_days values ('${own(4)}','${owner}','2026-01-01');
 insert into public.exercises values ('${own(5)}',true,'${owner}','${m}_exercise');
 insert into public.workout_entries values ('${own(6)}','${own(4)}','${own(5)}',null,10,null);
 insert into public.workout_planned_entries values ('${own(7)}','${own(4)}','${own(5)}',null,12,null);
 insert into public.workout_day_notes values ('${owner}','${own(4)}','${m}_day_note');
 insert into public.workout_entry_notes values ('${owner}','${own(6)}','${m}_entry_note');
 insert into public.user_measurements values ('${owner}','[{"name":"${m}_measurement","value":"1","signed_url":"SECRET_FIELD"}]','["SECRET_MEDIA"]');
 insert into public.measurement_history values ('${owner}','2026-01-01','[{"name":"${m}_history","value":"2"}]','["SECRET_MEDIA"]');
 insert into public.measurement_photo_assets values ('${owner}','2026-01-01','main_1','SECRET_MEDIA','SECRET_MEDIA');
 insert into public.user_exercise_media values ('${owner}','2026-01-01','image','SECRET_MEDIA');
 insert into public.habits values ('${own(8)}','${owner}','${m}_habit');
 insert into public.habit_logs values ('${own(8)}','${owner}','2026-01-01',true);
 insert into potok_native_manual_v1.entries values ('${own(9)}','${owner}','${m}_native','{"calories":"3","pin":"SECRET_FIELD"}','{"calories":"4"}',null);
 insert into potok_native_manual_v1.labels values ('${owner}','${m}_label','{"calories":3}');
 insert into potok_free_diary_v1.forward_entries values ('${own(10)}','${owner}','2026-03-01','lunch','{"name":"${m}_forward","amount":2,"token":"SECRET_FIELD"}',false);
 insert into potok_free_diary_v1.quantity_revisions values ('${own(10)}',1,'{"name":"${m}_forward","amount":5}');
 insert into potok_diary_metadata_v1.revisions values ('${owner}','2026-01-01','lunch',1,'"${m}_old"'),('${owner}','2026-01-01','lunch',2,'"${m}_new"');
 insert into potok_private_support.cases_v1 values ('${own(11)}','${owner}','${owner===A?B:A}','${m}_case');
 insert into potok_private_support.messages_v1 values ('${own(11)}','user','${m}_support',now());
 `);
}
async function setRole(db, role, owner, session) {
 await db.exec('reset role');
 await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({role,sub:owner,session_id:session})]);
 await db.exec('set role '+role);
}
async function read(db) { return (await db.query('select public.export_own_free_data_v1() as result')).rows[0].result; }

test('real PostgreSQL export: 28 categories, two owners, no data leakage, stale session, section error and limits',async()=>{
 const db=new PGlite();
 try {
  await db.exec(schemaSql);
  await seed(db,A); await seed(db,B);
  // Malformed cross-references can never expose the target's private values or relationship identifiers.
  await db.exec(`
    insert into public.recipe_ingredients values ('${uid(A,3)}','${uid(B,2)}',55);
    insert into public.favorite_recipes values ('${A}','${uid(B,3)}',now());
    insert into public.workout_entries values ('${uid(A,12)}','${uid(A,4)}','${uid(B,5)}',null,1,null);
    insert into public.meal_entry_notes values ('${A}','${uid(B,1)}','OWN_A_bad_reference');
    insert into public.workout_entry_notes values ('${A}','${uid(B,6)}','OWN_A_bad_workout_reference');
  `);
  await db.exec(migration);
  await db.exec('alter table public.user_profiles add column exercise_visual_sex text, add column profile_intro_status text, add column profile_intro_activation_at timestamptz');
  await db.exec(`update public.user_profiles set exercise_visual_sex=case when id_user='${A}' then 'female' else 'male' end, profile_intro_status=case when id_user='${A}' then 'completed' else 'skipped' end, profile_intro_activation_at=now()`);
  const patch=await readFile(new URL('../../supabase/migration_drafts/20261223_profile_intro_export_patch.sql',import.meta.url),'utf8');
  await db.exec(patch); await db.exec(patch);
  await setRole(db,'authenticated',A,SA);
  const a=await read(db);
  assert.equal(a.ownerId,A);
  assert.equal(a.sections.profile.rows[0].exercise_visual_sex,'female');
  assert.equal(a.sections.profile.rows[0].profile_intro_status,'completed');
  assert.equal('profile_intro_activation_at' in a.sections.profile.rows[0],false);
  assert.equal(a.status,'ready',JSON.stringify(Object.entries(a.sections).filter(([,v])=>v.status!=='ready')));
  assert.equal(Object.keys(a.sections).length,28);
  assert.ok(Object.values(a.sections).every(s=>s.rows.length>0));
  const content=JSON.stringify(a.sections);
  assert.match(content,/OWN_A_profile/); assert.doesNotMatch(content,/OTHER_B|SECRET_FIELD|SECRET_MEDIA|is_admin|owner_id|user_id|session_id/);
  assert.ok(!content.includes(B) && !content.includes(uid(B,1)) && !content.includes(uid(B,3)) && !content.includes(uid(B,6)));
  assert.equal(a.sections.future_diary.rows[0].amount,5);
  assert.equal(a.sections.day_water_and_notes.rows[0].value,'OWN_A_new');
  assert.equal(a.sections.workout_entries.rows.find(x=>x.id===uid(A,12)).exercise_name,null);
  assert.equal(a.sections.recipe_ingredients.rows.find(x=>x.amount_g===55).food_name,null);
  assert.equal(a.sections.favorite_recipes.rows.filter(x=>x.reference_available===false).length,1);
  assert.equal(a.sections.food_entry_notes.rows.find(x=>x.text==='OWN_A_bad_reference').meal_entry_id,null);
  assert.equal(a.sections.workout_entry_notes.rows.find(x=>x.text==='OWN_A_bad_workout_reference').workout_entry_id,null);
  await assert.rejects(db.query("select potok_private_data_export.collect_section_v1('"+B+"','select 1')"),/permission denied/);
  await assert.rejects(db.query("select public.export_own_free_data_v1('"+B+"'::uuid)"),/does not exist/);
  await setRole(db,'authenticated',B,SB);
  const b=await read(db);
  assert.equal(b.sections.profile.rows[0].exercise_visual_sex,'male');
  assert.equal(b.sections.profile.rows[0].profile_intro_status,'skipped');
  assert.match(JSON.stringify(b.sections),/OTHER_B_profile/);
  assert.doesNotMatch(JSON.stringify(b.sections),/OWN_A|SECRET_FIELD|SECRET_MEDIA/);
  await setRole(db,'authenticated',A,SB);
  await assert.rejects(read(db),/export_auth_required/);
  await setRole(db,'authenticated',A,null);
  await assert.rejects(read(db),/export_auth_required/);
  await setRole(db,'anon',null,null);
  await assert.rejects(read(db),/permission denied/);
  await setRole(db,'service_role',A,SA);
  await assert.rejects(read(db),/permission denied/);
  await db.exec('reset role; alter table public.user_profiles rename column id_user to user_id; drop table public.recipe_notes');
  await setRole(db,'authenticated',A,SA);
  const partial=await read(db);
  assert.equal(partial.status,'partial'); assert.equal(partial.sections.recipe_notes.status,'unavailable');
  assert.equal(partial.sections.profile.rows[0].first_name,'OWN_A_profile');
  await db.exec(`reset role; insert into public.habits select gen_random_uuid(),'${A}','bulk' from generate_series(1,5001)`);
  await setRole(db,'authenticated',A,SA);
  const bounded=await read(db);
  assert.equal(bounded.sections.habits.status,'limit'); assert.deepEqual(bounded.sections.habits.rows,[]);
  await db.exec(`reset role; delete from auth.sessions where id='${SA}'`);
  await setRole(db,'authenticated',A,SA);
  await assert.rejects(read(db),/export_auth_required/);
 } finally {await db.close();}
});
