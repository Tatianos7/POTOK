import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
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
 await db.exec(readFileSync(new URL('./private-media-release-mode-candidate.sql',import.meta.url),'utf8'));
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
 // Unmatched legacy PNG is copied byte-for-byte, not assigned a date.
 await db.exec(readFileSync(new URL('./private-media-undated-archive-candidate.sql',import.meta.url),'utf8'));
 const originalPng=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=','base64');
 const dig=x=>createHash('sha256').update(x).digest('hex');
 const dataUrl='data:image/png;base64,'+originalPng.toString('base64');
 const archiveId=uuid(90);
 await db.query('update public.user_measurements set photos=$2 where user_id=$1',[a,JSON.stringify([dataUrl])]);
 const copy=async(owner,id,source=dig(dataUrl),bytes=dig(originalPng))=>(await db.query('select potok_closure.copy_undated_progress_draft_v1($1,$2,$3,$4,$5) result',[owner,id,'main_1',source,bytes])).rows[0].result;
 await assert.rejects(copy(a,archiveId,'a'.repeat(64)),/UNDATED_SOURCE_CHANGED/);
 await assert.rejects(copy(a,archiveId,dig(dataUrl),'a'.repeat(64)),/UNDATED_BYTES_CHANGED/);
 assert.equal(await copy(a,archiveId),'copied_source_retained');
 assert.equal(await copy(a,archiveId),'already_copied');
 assert.equal((await db.query('select photos from public.user_measurements where user_id=$1',[a])).rows[0].photos[0],dataUrl);
 assert.equal((await db.query('select byte_digest,source_retired from potok_closure.undated_progress_archive_v1 where id=$1',[archiveId])).rows[0].byte_digest,dig(originalPng));
 await assert.rejects(enroll(),/UNRECONCILED_INLINE_PHOTOS/);
 // Explicit isolated atomic cutover. Source drift cannot erase a newer value.
 const retire=async()=>(await db.query('select potok_closure.retire_undated_progress_source_draft_v1($1,$2,$3,$4) result',[a,archiveId,dig(dataUrl),dig(originalPng)])).rows[0].result;
 await db.query('update public.user_measurements set photos=$2 where user_id=$1',[a,JSON.stringify(['changed'])]);
 await assert.rejects(retire(),/UNDATED_SOURCE_CHANGED/);
 await db.query('update public.user_measurements set photos=$2 where user_id=$1',[a,JSON.stringify([dataUrl])]);
 assert.equal(await retire(),'retired_archive_verified');assert.equal(await retire(),'already_retired');
 assert.deepEqual((await db.query('select photos from public.user_measurements where user_id=$1',[a])).rows[0].photos,['']);
 await enroll();assert.equal(await members(),2);
 await assert.rejects(db.exec(plan.rollback),/NEVER_REOPEN_ENROLLED_LEGACY_ACCESS/);await db.exec('rollback;');assert.equal(await members(),2);
 assert.deepEqual((await db.query('select id,owner,name,version from storage.objects order by id')).rows,before);
 await db.query("insert into auth.sessions values($1,$2,null),($3,$4,null)",[sa,a,sb,b]);
 const bind=async(owner,sid,op)=>{await db.exec('reset role');await db.query("select set_config('fixture.claims',$1,false),set_config('fixture.operation',$2,false)",[JSON.stringify({sub:owner,session_id:sid,role:'authenticated',exp:4102444800}),op]);await db.exec('set role authenticated')};
 const count=async()=>Number((await db.query("select count(*) n from storage.objects where bucket_id='measurements-photos'")).rows[0].n);
 const allowed=async()=>(await db.query('select public.private_media_stage_preview_allowed_v1() ok')).rows[0].ok;
 const releaseMode=async()=>(await db.query('select public.private_media_release_mode_v1() mode')).rows[0].mode;
 const grant=async(owner,sid,id,variant)=>(await db.query('select public.measurement_private_media_read_grant_v1($1,$2,$3,$4,$5) g',[owner,sid,4102444800,id,variant])).rows[0].g;
 await db.exec('set role service_role');assert.equal((await grant(a,sa,aid,'original')).path,old);assert.equal((await grant(a,sa,aid,'thumbnail')).path,thumb);assert.equal((await grant(b,sb,bid,'original')).path,modern);assert.equal(await grant(c,sc,cid,'original'),null);assert.equal(await grant(a,sa,bid,'original'),null);
 await bind(c,sc,'storage.object.get_authenticated');assert.equal(await allowed(),false);assert.equal(await count(),1);assert.equal(await releaseMode(),'legacy'); // ordinary old client untouched
 await bind(a,sa,'storage.object.get_authenticated');assert.equal(await allowed(),true);assert.equal(await count(),0);assert.equal(await releaseMode(),'protected');

 const undated=(await db.query('select * from public.undated_progress_list_v1()')).rows;
 assert.deepEqual(undated,[{id:archiveId,slot:'main_1',mime:'image/png',bytes:originalPng.length}]);
 const original=(await db.query('select * from public.undated_progress_read_v1($1)',[archiveId])).rows[0];
 assert.deepEqual(Buffer.from(original.original_base64,'base64'),originalPng);
 // Real Stage does not give authenticated USAGE on private schema.
 await db.exec('reset role');await db.exec('revoke usage on schema potok_closure from authenticated,anon');
 await bind(a,sa,'storage.object.get_authenticated');
 assert.equal(await releaseMode(),'protected');
 assert.equal((await db.query('select * from public.undated_progress_list_v1()')).rows.length,1);
 assert.equal((await db.query('select * from public.undated_progress_read_v1($1)',[archiveId])).rows.length,1);
 await assert.rejects(db.query('select * from potok_closure.undated_progress_archive_v1'),/permission denied/);
 await bind(b,sb,'storage.object.get_authenticated');
 assert.equal((await db.query('select * from public.undated_progress_read_v1($1)',[archiveId])).rows.length,0);
 await db.exec('reset role');await db.exec('grant usage on schema potok_closure to authenticated,anon');await bind(a,sa,'storage.object.get_authenticated');
 await assert.rejects(db.query('delete from potok_closure.undated_progress_archive_v1 where id=$1',[archiveId]),/permission denied/);
 await assert.rejects(copy(a,archiveId),/permission denied/);await assert.rejects(retire(),/permission denied/);
 await bind(b,sb,'storage.object.get_authenticated');
 assert.equal((await db.query('select * from public.undated_progress_read_v1($1)',[archiveId])).rows.length,0);
 await bind(c,sc,'storage.object.get_authenticated');
 assert.equal((await db.query('select * from public.undated_progress_list_v1()')).rows.length,0);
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
 // Local-only rehearsal: old path remains until confirmed retirement; read grant
 // accepts precisely the newly linked versioned path, not unlinked old bytes.
 await db.exec('reset role');
 await db.exec(readFileSync(new URL('./private-media-recipe-versioned-read-candidate.sql',import.meta.url),'utf8'));
 const versioned='user/'+a+'/recipes/'+rec+'/cover_'+uuid(51)+'.jpg';
 await db.query("insert into storage.objects values($1,'recipe-photos',$2,$3::uuid,$3::text,$4,'v3',now(),null,false)",[uuid(52),versioned,a,meta]);
 await db.query('update public.recipes set image=$2 where id=$1 and image=$3',[rec,versioned,recipePath]);
 await db.exec('set role service_role');const versionGrant=await db.query('select public.recipe_private_media_read_grant_v1($1,$2,$3,$4) g',[a,sa,4102444800,rec]);assert.equal(versionGrant.rows[0].g.path,versioned);
 assert.equal((await db.query('select public.recipe_private_media_read_grant_v1($1,$2,$3,$4) g',[b,sb,4102444800,rec])).rows[0].g,null);
 await bind(a,sa,'storage.s3.object.get');assert.equal(Number((await db.query("select count(*) n from storage.objects where bucket_id='recipe-photos'")).rows[0].n),1);
 await bind(a,sa,'storage.object.sign');assert.equal(Number((await db.query("select count(*) n from storage.objects where bucket_id='recipe-photos'")).rows[0].n),0);
 await db.exec('reset role');assert.equal(Number((await db.query("select count(*) n from storage.objects where bucket_id='recipe-photos'")).rows[0].n),2);
 // Production-equivalent restrictive guard originally only permits fixed paths.
 await db.exec("create policy potok_recipe_photo_owner_guard_v1 on storage.objects as restrictive for all to authenticated using(bucket_id<>'recipe-photos' or (auth.uid() is not null and name ~ ('^user/'||auth.uid()::text||'/recipes/[0-9a-f-]{36}/cover[.]jpg$'))) with check(bucket_id<>'recipe-photos' or (auth.uid() is not null and name ~ ('^user/'||auth.uid()::text||'/recipes/[0-9a-f-]{36}/cover[.]jpg$')))");
 // New writer is an isolated successor, never applied to the live cohort.
 await db.exec(readFileSync(new URL('./private-media-recipe-versioned-write-candidate.sql',import.meta.url),'utf8'));
 const op=uuid(54);const newVersion='user/'+a+'/recipes/'+rec+'/cover_'+op+'.jpg';
 await bind(b,sb,'storage.object.upload');
 await assert.rejects(db.query("insert into storage.objects values($1,'recipe-photos',$2,$3::uuid,$3::text,$4,'v4',now(),null,false)",[uuid(55),newVersion,a,meta]),/row-level security/);
 await bind(a,sa,'storage.object.upload');
 assert.equal((await db.query('select public.recipe_cover_reserve_v1($1,$2,$3) path',[op,rec,versioned])).rows[0].path,newVersion);
 assert.equal((await db.query('select public.recipe_cover_reserve_v1($1,$2,$3) path',[op,rec,versioned])).rows[0].path,newVersion);
 await db.query("insert into storage.objects values($1,'recipe-photos',$2,$3::uuid,$3::text,$4,'v4',now(),null,false)",[uuid(55),newVersion,a,meta]);
 await assert.rejects(db.query('update public.recipes set image=$2 where id=$1',[rec,newVersion]),/RECIPE_COVER_RECEIPT_REQUIRED/);
 await assert.rejects(db.query('select public.recipe_cover_link_v1($1,$2,$3,$4)',[op,rec,recipePath,newVersion]),/RECIPE_COVER_POINTER_CHANGED/);
 const link=async()=>(await db.query('select public.recipe_cover_link_v1($1,$2,$3,$4) result',[op,rec,versioned,newVersion])).rows[0].result;
 assert.equal(await link(),'linked');assert.equal(await link(),'already_linked');
 await bind(a,sa,'storage.object.upload_update');
 assert.equal((await db.query("update storage.objects set version='overwrite' where id=$1 returning id",[uuid(55)])).rows.length,0);
 await bind(a,sa,'storage.object.delete_many');
 assert.equal((await db.query("delete from storage.objects where id=$1 returning id",[uuid(55)])).rows.length,0);
 await db.exec('reset role');
 assert.equal((await db.query('select path,object_version from potok_closure.recipe_cover_retirements_v1')).rows[0].path,versioned);
 assert.equal((await db.query('select path,object_version from potok_closure.recipe_cover_retirements_v1')).rows[0].object_version,'v3');
 assert.equal(Number((await db.query("select count(*) n from storage.objects where bucket_id='recipe-photos'")).rows[0].n),3);
 await db.exec('set role service_role');assert.equal((await db.query('select public.recipe_private_media_read_grant_v1($1,$2,$3,$4) g',[a,sa,4102444800,rec])).rows[0].g.path,newVersion);
 // The worker never abandons a linked/current cover. Expired unlinked upload
 // is marked permanently abandoned before its exact object is queued.
 await bind(a,sa,'storage.object.upload');
 const abandoned=uuid(56),abandonedPath='user/'+a+'/recipes/'+rec+'/cover_'+abandoned+'.jpg';
 await db.query('select public.recipe_cover_reserve_v1($1,$2,$3)',[abandoned,rec,newVersion]);
 await db.query("insert into storage.objects values($1,'recipe-photos',$2,$3::uuid,$3::text,$4,'orphan',now(),null,false)",[uuid(57),abandonedPath,a,meta]);
 await db.exec('reset role');await db.query("update potok_closure.recipe_cover_reservations_v1 set created_at=now()-interval '2 hours' where operation_id=$1",[abandoned]);
 await db.exec('set role service_role');
 assert.equal((await db.query('select potok_closure.collect_recipe_cover_reservation_v1($1) result',[op])).rows[0].result,'linked');
 assert.equal((await db.query('select potok_closure.collect_recipe_cover_reservation_v1($1) result',[abandoned])).rows[0].result,'queued');
 const retirement=(await db.query('select potok_closure.claim_recipe_cover_retirement_v1($1) result',[abandonedPath])).rows[0].result;
 assert.equal(retirement.objectId,uuid(57));assert.equal(retirement.version,'orphan');
 assert.equal((await db.query('select potok_closure.confirm_recipe_cover_retirement_v1($1,$2,$3) result',[abandonedPath,uuid(57),'orphan'])).rows[0].result,false);
 assert.equal((await db.query('select potok_closure.claim_recipe_cover_retirement_v1($1) result',[newVersion])).rows[0].result,null);
 await bind(a,sa,'storage.object.upload');
 await assert.rejects(db.query('select potok_closure.claim_recipe_cover_retirement_v1($1)',[abandonedPath]),/permission denied/);
 await assert.rejects(db.query('select public.recipe_cover_link_v1($1,$2,$3,$4)',[abandoned,rec,newVersion,abandonedPath]),/RECIPE_COVER_RESERVATION_REQUIRED/);
 // Archive deletion must be owner-scoped, physical in the live DB and replayable.
 await bind(b,sb,'storage.object.get_authenticated');
 await assert.rejects(db.query('select public.undated_progress_delete_v1($1)',[archiveId]),/UNDATED_NOT_FOUND/);
 await bind(a,sa,'storage.object.get_authenticated');
 assert.equal((await db.query('select public.undated_progress_delete_v1($1) result',[archiveId])).rows[0].result,'deleted');
 assert.equal((await db.query('select public.undated_progress_delete_v1($1) result',[archiveId])).rows[0].result,'already_deleted');
 assert.equal((await db.query('select * from public.undated_progress_read_v1($1)',[archiveId])).rows.length,0);
 await db.exec('reset role');
 assert.equal(Number((await db.query('select count(*) n from potok_closure.undated_progress_archive_v1')).rows[0].n),0);
 assert.equal(Number((await db.query('select count(*) n from potok_closure.undated_progress_deletions_v1')).rows[0].n),1);
 await assert.rejects(db.query("insert into potok_closure.undated_progress_archive_v1(id,account_id,slot,mime,original_bytes,source_revision,source_retired) values($1,$2,'main_1','image/png',decode($3,'base64'),$4,true)",[uuid(91),a,originalPng.toString('base64'),dig(dataUrl)]),/UNDATED_SOURCE_ALREADY_DELETED/);
 await bind(a,sa,'storage.s3.object.get');
 await assert.rejects(db.query("update public.user_measurements set photos='[\"synthetic wrong\"]' where user_id=$1",[a]),/INLINE_WRITE_DENIED|row-level security/);
 await db.exec('reset role');await db.query('delete from auth.sessions where user_id=$1',[a]);
 await bind(a,sa,'storage.object.get_authenticated');assert.equal(await allowed(),false);assert.equal(await count(),0);assert.equal(await releaseMode(),'unavailable');assert.equal((await db.query('select * from public.undated_progress_read_v1($1)',[archiveId])).rows.length,0);await assert.rejects(db.query('select public.undated_progress_delete_v1($1)',[archiveId]),/UNDATED_SESSION_REQUIRED/);assert.equal((await db.query('select potok_closure.private_media_stage_self_enrolled_v1() e')).rows[0].e,true);
 await bind(a,sa,'storage.s3.object.get');assert.equal(await count(),0);assert.equal(Number((await db.query("select count(*) n from storage.objects where bucket_id='recipe-photos'")).rows[0].n),0);assert.equal(Number((await db.query('select count(*) n from public.recipes')).rows[0].n),0);
 await assert.rejects(db.query('select public.fixture_definer_delete($1)',[aid]),/STAGE_MEDIA_SESSION_REQUIRED/);
 await assert.rejects(db.query('select public.fixture_definer_noop($1,$2)',['2026-12-22',uuid(46)]),/STAGE_MEDIA_SESSION_REQUIRED/);
 assert.equal(Number((await db.query('select count(*) n from public.measurement_photo_album_revisions')).rows[0].n),0);
 await bind(b,sb,'storage.s3.object.get');assert.equal(await count(),1);assert.equal(await allowed(),true);assert.equal(await releaseMode(),'protected');
 await bind(c,sc,'storage.object.get_authenticated');assert.equal(await count(),1);
 await db.query('select public.fixture_definer_noop($1,$2)',['2026-12-22',uuid(47)]);
 await db.exec('reset role');assert.equal((await db.query('select revision::text from public.measurement_photo_album_revisions where user_id=$1',[a])).rows[0].revision,uuid(45));assert.equal(Number((await db.query('select count(*) n from public.measurement_photo_assets')).rows[0].n),3);
 await db.exec('set role authenticated');await assert.rejects(db.query('select * from potok_closure.private_media_stage_cohort_v1'),/permission denied/);await db.exec('reset role');await db.exec('set role anon');await assert.rejects(db.query('select public.private_media_release_mode_v1()'),/permission denied/);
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
