import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {privateMediaStageCohortPlan,privateMediaStageEdgeCandidates} from './private-media-stage-cohort-plan.mjs';
const PGlite=process.env.POTOK_PGLITE_MODULE?(await import(process.env.POTOK_PGLITE_MODULE)).PGlite:null;
const filename=n=>new URL('../../supabase/migration_drafts/20261222_'+n+'.sql',import.meta.url);
const sql=n=>readFileSync(filename(n),'utf8');
const uuid=n=>'99100000-0000-4000-8000-'+String(n).padStart(12,'0');
const [trial,a,b,c,sa,sb,sc,aid,bid,cid,oa,ot,ob,oc,ex,rec,vid]=Array.from({length:17},(_,i)=>uuid(i+1));
const old='user/'+a+'/measurements/2026-12-22/main_1.jpg',thumb='user/'+a+'/measurements/2026-12-22/thumb_main_1.jpg';
const modern='user/'+b+'/measurements/2026-12-22/v2/main_1_'+uuid(99)+'.jpg',legacy='user/'+c+'/measurements/2026-12-22/main_1.jpg';
const meta=JSON.stringify({size:73,mimetype:'image/jpeg',eTag:'a'.repeat(32)});
test('actual PostgreSQL whole cohort: legacy-format files preserved, enrollment fail-closed, old APK denied only in cohort, stale security-definer writes blocked',{skip:!PGlite},async()=>{
 const db=new PGlite();
 try{
 await db.exec(`
 create role anon; create role authenticated; create role service_role bypassrls;
 create schema auth;create schema storage;create schema potok_closure;
 create table auth.users(id uuid primary key,is_anonymous boolean not null,banned_until timestamptz,deleted_at timestamptz,created_at timestamptz not null default now(),email text,email_confirmed_at timestamptz,raw_app_meta_data jsonb);
 create table auth.sessions(id uuid primary key,user_id uuid not null,not_after timestamptz);
 create table potok_closure.accounts_v1(account_id uuid primary key,state text not null);
 create function auth.jwt() returns jsonb language sql stable as $$select nullif(current_setting('fixture.claims',true),'')::jsonb$$;
 create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
 create function storage.allow_only_operation(op text) returns boolean language sql stable as $$select current_setting('fixture.operation',true)=op$$;
 create function storage.allow_any_operation(ops text[]) returns boolean language sql stable as $$select current_setting('fixture.operation',true)=any(ops)$$;
 create table public.measurement_photo_album_revisions(user_id uuid,day date,revision uuid,primary key(user_id,day));
 create table public.measurement_photo_assets(id uuid primary key,user_id uuid,day date,slot text,storage_path text,thumb_path text);
 create table public.measurement_photo_deletions(id uuid primary key,user_id uuid,day date);
 create table public.measurement_photo_retirements(id uuid primary key,user_id uuid,object_path text);
 create table public.measurement_photo_history(id uuid primary key,user_id uuid,day date,photos jsonb,additional_photos jsonb);
 create table public.measurement_history(id uuid primary key,user_id uuid,photos jsonb,additional_photos jsonb);
 create table public.user_measurements(user_id uuid primary key,photos jsonb,additional_photos jsonb);
 create table public.recipes(id uuid primary key,user_id uuid,name text,image text);
 create table public.workout_days(id uuid primary key,user_id uuid);
 create table public.workout_entries(id uuid primary key,workout_day_id uuid,exercise_id uuid);
 create table public.user_exercise_media(id uuid primary key,user_id uuid,exercise_id uuid,workout_entry_id uuid,file_type text,file_path text);
 create table storage.objects(id uuid primary key,bucket_id text,name text,owner uuid,owner_id text,metadata jsonb,version text,updated_at timestamptz,archived_at timestamptz,is_delete_marker boolean);
 grant usage on schema auth,storage,potok_closure to authenticated,anon,service_role;
 grant select,insert,update,delete on storage.objects to authenticated,service_role;
 alter table storage.objects enable row level security;
 create policy own_storage on storage.objects to authenticated using((case when bucket_id='user-exercise-media' then split_part(name,'/',1) else split_part(name,'/',2) end)=auth.uid()::text) with check((case when bucket_id='user-exercise-media' then split_part(name,'/',1) else split_part(name,'/',2) end)=auth.uid()::text);
 grant select on public.workout_days,public.workout_entries to authenticated;
 `);
 const tables=['measurement_photo_album_revisions','measurement_photo_assets','measurement_photo_deletions','measurement_photo_retirements','measurement_photo_history','measurement_history','user_measurements','recipes','user_exercise_media'];
 for(const t of tables)await db.exec('alter table public.'+t+' enable row level security; grant select,insert,update,delete on public.'+t+' to authenticated; create policy own_'+t+' on public.'+t+' to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());');
 // Existing security-definer operation mimics the actual Stage write bypass.
 await db.exec('create function public.fixture_definer_delete(p uuid) returns void language sql security definer set search_path=pg_catalog as $$ delete from public.measurement_photo_assets where id=p and user_id=auth.uid() $$;grant execute on function public.fixture_definer_delete(uuid) to authenticated;');
 await db.exec('create function public.fixture_definer_noop(p_day date,p_revision uuid) returns void language sql security definer set search_path=pg_catalog as $$ insert into public.measurement_photo_album_revisions values(auth.uid(),p_day,p_revision) on conflict(user_id,day) do update set revision=excluded.revision $$;grant execute on function public.fixture_definer_noop(date,uuid) to authenticated;');
 for(const [id,side] of [[a,'A'],[b,'B'],[c,'C']]){
  await db.query('insert into auth.users(id,is_anonymous,email,email_confirmed_at,raw_app_meta_data) values($1,false,$2,now(),$3)',[id,'potok-media-trial-'+trial.replaceAll('-','')+'-'+side.toLowerCase()+'@example.com',JSON.stringify({potok_private_media_trial:trial,potok_trial_side:side})]);
  await db.query("insert into potok_closure.accounts_v1 values($1,'ACTIVE')",[id]);
 }
 await db.query("insert into auth.sessions values($1,$2,null)",[sc,c]);
 await db.query("insert into public.measurement_photo_assets values($1,$2,'2026-12-22','main_1',$3,$4),($5,$6,'2026-12-22','main_1',$7,null),($8,$9,'2026-12-22','main_1',$10,null)",[aid,a,old,thumb,bid,b,modern,cid,c,legacy]);
 for(const [id,owner,path] of [[oa,a,old],[ot,a,thumb],[ob,b,modern],[oc,c,legacy]])await db.query("insert into storage.objects values($1,'measurements-photos',$2,$3::uuid,$3::text,$4,'v1',now(),null,false)",[id,path,owner,meta]);
 const before=(await db.query("select id,owner,name,version from storage.objects order by id")).rows;
 // exact reviewed sequence, no writes beyond new candidate schema.
 const plan=privateMediaStageCohortPlan({projectId:'ozidryfvhkcbtpnulakq'});
 await db.exec(plan.setup);await db.exec(plan.rollback);await db.exec(plan.setup);
 const enroll=()=>db.query("select potok_closure.private_media_stage_enroll_trial_v1($1,$2,$3,now()-interval '10 minutes')",[trial,a,b]);
 const members=async()=>Number((await db.query('select count(*) n from potok_closure.private_media_stage_cohort_v1')).rows[0].n);
 // Legacy inline content, malformed metadata, active sessions and an unrelated identity block the whole atomic enrollment.
 await db.query('insert into public.user_measurements values($1,$2,$3)',[a,'["synthetic legacy inline"]','[]']);
 await assert.rejects(enroll(),/UNRECONCILED_INLINE_PHOTOS/);assert.equal(await members(),0);
 await db.query("update public.user_measurements set photos='[\"\",\"\",\"\"]' where user_id=$1",[a]);
 await db.query("update storage.objects set metadata='{}' where id=$1",[ot]);
 await assert.rejects(enroll(),/MEDIA_NOT_READY/);assert.equal(await members(),0);
 await db.query('update storage.objects set metadata=$2 where id=$1',[ot,meta]);
 await db.query('insert into auth.sessions values($1,$2,null)',[sa,a]);
 await assert.rejects(enroll(),/SESSIONS_NOT_QUIESCED/);assert.equal(await members(),0);
 await db.query('delete from auth.sessions where user_id=$1',[a]);
 await assert.rejects(db.query("select potok_closure.private_media_stage_enroll_trial_v1($1,$2,$3,now()-interval '10 minutes')",[trial,a,c]),/IDENTITY_UNVERIFIED/);assert.equal(await members(),0);
 await enroll();assert.equal(await members(),2);
 await assert.rejects(db.exec(plan.rollback),/NEVER_REOPEN_ENROLLED_LEGACY_ACCESS/);await db.exec('rollback;');assert.equal(await members(),2);
 assert.deepEqual((await db.query('select id,owner,name,version from storage.objects order by id')).rows,before);
 await db.query("insert into auth.sessions values($1,$2,null),($3,$4,null)",[sa,a,sb,b]);
 const bind=async(owner,sid,op)=>{await db.exec('reset role');await db.query("select set_config('fixture.claims',$1,false),set_config('fixture.operation',$2,false)",[JSON.stringify({sub:owner,session_id:sid,role:'authenticated',exp:4102444800}),op]);await db.exec('set role authenticated')};
 const count=async()=>Number((await db.query("select count(*) n from storage.objects where bucket_id='measurements-photos'")).rows[0].n);
 const allowed=async()=>(await db.query('select public.private_media_stage_preview_allowed_v1() ok')).rows[0].ok;
 const grant=async(owner,sid,id,variant)=>(await db.query('select public.measurement_private_media_read_grant_v1($1,$2,$3,$4,$5) g',[owner,sid,4102444800,id,variant])).rows[0].g;
 await db.exec('set role service_role');assert.equal((await grant(a,sa,aid,'original')).path,old);assert.equal((await grant(a,sa,aid,'thumbnail')).path,thumb);assert.equal((await grant(b,sb,bid,'original')).path,modern);assert.equal(await grant(c,sc,cid,'original'),null);assert.equal(await grant(a,sa,bid,'original'),null);
 await bind(c,sc,'storage.object.get_authenticated');assert.equal(await allowed(),false);assert.equal(await count(),1); // ordinary old client untouched
 await bind(a,sa,'storage.object.get_authenticated');assert.equal(await allowed(),true);assert.equal(await count(),0);
 await bind(a,sa,'storage.object.sign');assert.equal(await count(),0);
 await bind(a,sa,'storage.s3.object.get');assert.equal(await count(),2);
 await db.query('select public.fixture_definer_noop($1,$2)',['2026-12-22',uuid(45)]);
 const recipePath='user/'+a+'/recipes/'+rec+'/cover.jpg';
 await bind(a,sa,'storage.object.upload');await db.query("insert into public.recipes values($1,$2,'synthetic',null)",[rec,a]);
 await db.query("insert into storage.objects values($1,'recipe-photos',$2,$3::uuid,$3::text,$4,'v1',now(),null,false)",[uuid(30),recipePath,a,meta]);
 await db.query('update public.recipes set image=$2 where id=$1',[rec,recipePath]);
 await bind(a,sa,'storage.object.upload_update');assert.equal((await db.query("update storage.objects set version='v2' where id=$1 returning id",[uuid(30)])).rows.length,1);
 await bind(a,sa,'storage.s3.object.get');assert.equal(Number((await db.query("select count(*) n from storage.objects where bucket_id='recipe-photos'")).rows[0].n),1);
 await bind(a,sa,'storage.object.sign');assert.equal(Number((await db.query("select count(*) n from storage.objects where bucket_id='recipe-photos'")).rows[0].n),0);
 await db.exec('reset role');await db.exec('set role service_role');assert.equal((await db.query('select public.recipe_private_media_read_grant_v1($1,$2,$3,$4) g',[a,sa,4102444800,rec])).rows[0].g.version,'v2');
 await bind(a,sa,'storage.s3.object.get');
 await assert.rejects(db.query("update public.user_measurements set photos='[\"synthetic wrong\"]' where user_id=$1",[a]),/INLINE_WRITE_DENIED|row-level security/);
 await db.exec('reset role');await db.query('delete from auth.sessions where user_id=$1',[a]);
 await bind(a,sa,'storage.object.get_authenticated');assert.equal(await allowed(),false);assert.equal(await count(),0);assert.equal((await db.query('select potok_closure.private_media_stage_self_enrolled_v1() e')).rows[0].e,true);
 await bind(a,sa,'storage.s3.object.get');assert.equal(await count(),0);assert.equal(Number((await db.query("select count(*) n from storage.objects where bucket_id='recipe-photos'")).rows[0].n),0);assert.equal(Number((await db.query('select count(*) n from public.recipes')).rows[0].n),0);
 await assert.rejects(db.query('select public.fixture_definer_delete($1)',[aid]),/STAGE_MEDIA_SESSION_REQUIRED/);
 await assert.rejects(db.query('select public.fixture_definer_noop($1,$2)',['2026-12-22',uuid(46)]),/STAGE_MEDIA_SESSION_REQUIRED/);
 assert.equal(Number((await db.query('select count(*) n from public.measurement_photo_album_revisions')).rows[0].n),0);
 await bind(b,sb,'storage.s3.object.get');assert.equal(await count(),1);assert.equal(await allowed(),true);
 await bind(c,sc,'storage.object.get_authenticated');assert.equal(await count(),1);
 await db.query('select public.fixture_definer_noop($1,$2)',['2026-12-22',uuid(47)]);
 await db.exec('reset role');assert.equal((await db.query('select revision::text from public.measurement_photo_album_revisions where user_id=$1',[a])).rows[0].revision,uuid(45));assert.equal(Number((await db.query('select count(*) n from public.measurement_photo_assets')).rows[0].n),3);
 await db.exec('set role authenticated');await assert.rejects(db.query('select * from potok_closure.private_media_stage_cohort_v1'),/permission denied/);
 }finally{await db.close()}
});

test('planning only rejects production, secret roles, wildcard origins and bundles exact three Stage functions',()=>{
 const b=o=>Buffer.from(JSON.stringify(o)).toString('base64url');const key=b({alg:'HS256',typ:'JWT'})+'.'+b({iss:'supabase',ref:'ozidryfvhkcbtpnulakq',role:'anon',exp:4102444800})+'.synthetic';
 assert.throws(()=>privateMediaStageCohortPlan({projectId:'dtsdnhbcwpbfrhcazqkb'}),/stage_only/);
 const base={projectId:'ozidryfvhkcbtpnulakq',previewOrigin:'https://potok-staging-test-example.vercel.app',publicLegacyAnonKey:key,androidTrial:true};
 const candidates=privateMediaStageEdgeCandidates(base);assert.deepEqual(candidates.map(x=>x.name),['measurement-private-media-v1','recipe-private-media','exercise-private-media-v1']);
 assert.ok(candidates.every(x=>x.verify_jwt&&x.project_id===base.projectId&&x.files[0].content.includes('https://localhost')&&x.files[0].content.includes(base.previewOrigin)));
 assert.throws(()=>privateMediaStageEdgeCandidates({...base,previewOrigin:'https://example.com'}),/exact_stage/);
 assert.throws(()=>privateMediaStageEdgeCandidates({...base,publicLegacyAnonKey:key.replace(key.split('.')[1],b({iss:'supabase',ref:base.projectId,role:'service_role',exp:4102444800}))}),/public_key/);
 assert.throws(()=>privateMediaStageEdgeCandidates({...base,projectId:'dtsdnhbcwpbfrhcazqkb'}),/stage_only/);
});
