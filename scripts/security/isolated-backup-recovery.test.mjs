import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import { createSyntheticBackupManifest, createSyntheticClosureLedger, verifySyntheticRecovery, readSyntheticRecoveryDirectory } from './isolated-backup-recovery.mjs';
const A='11000000-0000-4000-8000-000000000001',B='22000000-0000-4000-8000-000000000002',R='33000000-0000-4000-8000-000000000003';
const PGlite=process.env.POTOK_PGLITE_MODULE?(await import(process.env.POTOK_PGLITE_MODULE)).PGlite:null;
const objects=[
 {bucket:'measurements-photos',path:'user/'+A+'/measurements/2026-12-21/v2/main_1_'+A+'.jpg',ownerId:A,bytes:Buffer.from('synthetic A media')},
 {bucket:'recipe-photos',path:'user/'+B+'/recipes/'+R+'/cover.jpg',ownerId:B,bytes:Buffer.from('synthetic B media')},
];
const dbBytes=Buffer.from('synthetic');
const fixtureManifest=createSyntheticBackupManifest({databaseBytes:dbBytes,objects});
const fixtureLedger=createSyntheticClosureLedger([A],{backupDigest:fixtureManifest.digest});
const fixtureArgs={databaseBytes:dbBytes,manifest:fixtureManifest.manifest,trustedManifestDigest:fixtureManifest.digest,ledger:fixtureLedger.ledger,trustedLedgerDigest:fixtureLedger.digest,restoredMetadata:[objects[1]],restoredObjects:[objects[1]],controlChecks:[async()=>true]};
test('backup verifier rejects changed database, manifest, and closure ledger separately',async()=>{
 await assert.rejects(verifySyntheticRecovery({...fixtureArgs,databaseBytes:Buffer.from('changed')}),/fingerprint mismatch/);
 await assert.rejects(verifySyntheticRecovery({...fixtureArgs,manifest:{...fixtureManifest.manifest,objects:[]}}),/fingerprint mismatch/);
 await assert.rejects(verifySyntheticRecovery({...fixtureArgs,ledger:createSyntheticClosureLedger([],{backupDigest:fixtureManifest.digest}).ledger}),/Closure ledger fingerprint mismatch/);
 await assert.rejects(verifySyntheticRecovery({...fixtureArgs,trustedLedgerDigest:undefined}),/Closure ledger fingerprint mismatch/);
});
test('backup verifier rejects extra, missing or tampered storage independently of metadata',async()=>{
 for(const delta of [
  {restoredObjects:[]},{restoredMetadata:[]},{restoredObjects:objects},{restoredObjects:[{...objects[1],bytes:Buffer.from('wrong')}]},{restoredMetadata:objects},
 ])await assert.rejects(verifySyntheticRecovery({...fixtureArgs,...delta}),/Storage recovery mismatch/);
});
test('ambiguous owner/path, unsupported bucket and duplicate names fail closed',()=>{
 for(const invalid of [{...objects[0],ownerId:B},{...objects[0],path:A+'/../unsafe'},{...objects[0],bucket:'public'},{...objects[1],path:'user/'+B+'/other.jpg'}])
  assert.throws(()=>createSyntheticBackupManifest({databaseBytes:dbBytes,objects:[invalid]}));
 assert.throws(()=>createSyntheticBackupManifest({databaseBytes:dbBytes,objects:[objects[0],objects[0]]}),/Duplicate/);
});
test('disposable PostgreSQL snapshot and physical synthetic media: erased owner stays absent, retained owner unchanged',{skip:!PGlite},async()=>{
 const source=new PGlite();let restored;
 try{
  await source.exec(`
   create schema auth;create schema storage;
   create table auth.users(id uuid primary key);
   create table public.user_profiles(user_id uuid primary key references auth.users(id),name text);
   create table public.food_diary_entries(id int primary key,user_id uuid references auth.users(id),calories int);
   create table storage.objects(id int primary key,bucket_id text,name text,owner_id text,owner uuid);
   create table storage.buckets(id text primary key,public boolean);
   insert into storage.buckets values ('measurements-photos',false),('recipe-photos',false),('user-exercise-media',false);
   create table public.measurement_photo_assets(user_id uuid,storage_path text,thumb_path text);
   create table public.measurement_photo_retirements(user_id uuid,object_path text);
   create table public.recipes(id uuid,user_id uuid,image text);
   insert into auth.users values ('${A}'),('${B}');
   insert into public.user_profiles values ('${A}','Synthetic A'),('${B}','Synthetic B');
   insert into public.food_diary_entries values (1,'${A}',120),(2,'${B}',250);
  `);
  for(let i=0;i<objects.length;i++){const o=objects[i];await source.query('insert into storage.objects(id,bucket_id,name,owner_id) values ($1,$2,$3,$4)',[i+1,o.bucket,o.path,o.ownerId]);}
  const snapshot=await source.dumpDataDir('gzip');const databaseBytes=new Uint8Array(await snapshot.arrayBuffer());
  const {manifest,digest}=createSyntheticBackupManifest({databaseBytes,objects});
  // Journal is created after the backup, not recovered from it.
  const {ledger,digest:ledgerDigest}=createSyntheticClosureLedger([A],{backupDigest:digest});
  restored=new PGlite({loadDataDir:snapshot});
  const metadata=async()=>(await restored.query('select bucket_id as bucket,name as path,owner_id as "ownerId" from storage.objects')).rows;
  const controlChecks=[async db=>{
   const p=(await db.query('select name from public.user_profiles where user_id=$1',[B])).rows;
   const d=(await db.query('select calories from public.food_diary_entries where user_id=$1',[B])).rows;
   return p.length===1&&p[0].name==='Synthetic B'&&d.length===1&&d[0].calories===250;
  }];
  const args={db:restored,databaseBytes,manifest,trustedManifestDigest:digest,ledger,trustedLedgerDigest:ledgerDigest,controlChecks};
  await assert.rejects(verifySyntheticRecovery({...args,restoredMetadata:await metadata(),restoredObjects:objects}),/Storage recovery mismatch/);
  await restored.query('delete from storage.objects where owner_id=$1',[A]);
  await assert.rejects(verifySyntheticRecovery({...args,restoredMetadata:await metadata(),restoredObjects:[objects[1]]}),/Removed account reappeared/);
  // Only test-local erasure. Never treat this SQL as the production erase plan.
  await restored.query('delete from public.food_diary_entries where user_id=$1',[A]);
  await restored.query('delete from public.user_profiles where user_id=$1',[A]);
  await restored.query('delete from auth.users where id=$1',[A]);
  const result=await verifySyntheticRecovery({...args,restoredMetadata:await metadata(),restoredObjects:[objects[1]]});
  assert.deepEqual(result,{scope:'synthetic-only',databaseBackupIntegrity:true,storageObjectsVerified:1,deletedObjectsChecked:0,closedAccountsChecked:1,retainedAccountChecks:1,providerRestoreVerified:false,fullErasureVerified:false});
  assert.equal((await source.query('select count(*)::int as n from auth.users')).rows[0].n,2);
  assert.equal((await source.query('select count(*)::int as n from storage.objects')).rows[0].n,2);
  await restored.query('update public.food_diary_entries set calories=999 where user_id=$1',[B]);
  await assert.rejects(verifySyntheticRecovery({...args,restoredMetadata:await metadata(),restoredObjects:[objects[1]]}),/Retained-account verification failed/);
 }finally{await restored?.close();await source.close();}
});

test('current progress-photo migrations survive snapshot restore; individual deleted original+thumbnail cannot reappear',{skip:!PGlite},async()=>{
 const source=new PGlite();let restored;
 const base=await mkdtemp(join(tmpdir(),'potok-synthetic-recovery-'));
 try{
  await source.exec(`create role authenticated nologin;create role anon nologin;create schema auth;create schema storage;
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   grant usage on schema auth,storage to authenticated,anon;
   create table auth.users(id uuid primary key);insert into auth.users values ('${A}'),('${B}');
   create table public.recipes(id uuid primary key,user_id uuid references auth.users(id) on delete cascade);
   alter table public.recipes enable row level security;
   create policy recipes_own on public.recipes for select to authenticated using(auth.uid()=user_id);
   create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
   insert into storage.buckets values ('user-exercise-media','user-exercise-media',false,null,null);
   create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,owner_id text,owner uuid,unique(bucket_id,name));
   alter table storage.objects enable row level security;`);
  for(const path of ['supabase/user_profiles_schema.sql','supabase/user_measurements_schema.sql','supabase/migrations/20260224_measurements_photo_assets.sql','supabase/migrations/20260224_measurements_photo_assets_thumb_path.sql','supabase/migration_drafts/20261221_free_private_storage_hardening_v1.sql']){
   const sql=await readFile(new URL('../../'+path,import.meta.url),'utf8');await source.exec(sql.replaceAll('create extension if not exists pgcrypto;',''));
  }
  const retirement=await readFile(new URL('../../docs/security/measurement-photo-retirement/production-cutover-review.sql',import.meta.url),'utf8');
  await source.exec(retirement.slice(retirement.indexOf('create table public.measurement_photo_retirements'),retirement.indexOf('create function public.replace_measurement_photo_assets_v2')));
  await source.exec(`grant select on public.user_profiles,public.user_measurements,public.measurement_photo_assets,public.recipes,storage.objects to authenticated,anon;
   insert into public.user_profiles(user_id,first_name) values ('${A}','Synthetic A'),('${B}','Synthetic B');
   insert into public.user_measurements(user_id,measurements) values ('${A}','[{"value":"80"}]'),('${B}','[{"value":"70"}]');`);
  const progress=(owner,slot,id,thumb=false)=>({bucket:'measurements-photos',path:`user/${owner}/measurements/2026-12-21/v2/${thumb?'thumb_':''}${slot}_${id}.jpg`,ownerId:owner,bytes:Buffer.from(`synthetic ${owner} ${slot} ${thumb}`)});
  const all=[progress(A,'main_1',A),progress(A,'main_1',A,true),progress(B,'main_1',B),progress(B,'main_1',B,true),progress(B,'main_2',R),progress(B,'main_2',R,true)];
  const retained=all.slice(2,4);
  for(const [a,t] of [[all[0],all[1]],[all[2],all[3]],[all[4],all[5]]])await source.query('insert into public.measurement_photo_assets(user_id,day,slot,storage_path,thumb_path) values ($1,$2,$3,$4,$5)',[a.ownerId,'2026-12-21',a.path.includes('main_2')?'main_2':'main_1',a.path,t.path]);
  for(const o of all){await source.query('insert into storage.objects(bucket_id,name,owner_id,owner) values ($1,$2,$3,$4)',[o.bucket,o.path,o.ownerId,o.ownerId]);const p=join(base,'backup',o.bucket,o.path);await mkdir(dirname(p),{recursive:true});await writeFile(p,o.bytes);}
  const snapshot=await source.dumpDataDir('gzip'),databaseBytes=new Uint8Array(await snapshot.arrayBuffer());
  const {manifest,digest}=createSyntheticBackupManifest({databaseBytes,objects:all});
  const deletedObjects=manifest.objects.filter(o=>all.slice(4).some(p=>p.path===o.path));
  const {ledger,digest:ledgerDigest}=createSyntheticClosureLedger([A],{backupDigest:digest,deletedObjects});
  const partial=createSyntheticClosureLedger([A],{backupDigest:digest,deletedObjects:deletedObjects.slice(0,1)});
  await assert.rejects(verifySyntheticRecovery({databaseBytes,manifest,trustedManifestDigest:digest,ledger:partial.ledger,trustedLedgerDigest:partial.digest}),/Incomplete progress photo pair/);
  const wrong=createSyntheticClosureLedger([A],{backupDigest:digest,deletedObjects:[{...deletedObjects[0],sha256:'f'.repeat(64)}]});
  await assert.rejects(verifySyntheticRecovery({databaseBytes,manifest,trustedManifestDigest:digest,ledger:wrong.ledger,trustedLedgerDigest:wrong.digest}),/Deletion ledger object not in this backup/);
  restored=new PGlite({loadDataDir:snapshot});
  for(const o of all){const p=join(base,'restore',o.bucket,o.path);await mkdir(dirname(p),{recursive:true});await writeFile(p,await readFile(join(base,'backup',o.bucket,o.path)));}
  const readPhysical=async()=>readSyntheticRecoveryDirectory(join(base,'restore'));
  const metadata=async()=>(await restored.query('select bucket_id as bucket,name as path,owner_id as "ownerId" from storage.objects')).rows;
  const args={db:restored,databaseBytes,manifest,trustedManifestDigest:digest,ledger,trustedLedgerDigest:ledgerDigest,controlChecks:[async db=>{
   const profile=(await db.query('select first_name from public.user_profiles where user_id=$1',[B])).rows;
   const m=(await db.query('select measurements from public.user_measurements where user_id=$1',[B])).rows;
   if(profile[0]?.first_name!=='Synthetic B'||m[0]?.measurements[0].value!=='70')return false;
   try{for(const [role,id,n] of [['authenticated',B,2],['authenticated',A,0],['anon','',0]]){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role '+role);if((await db.query('select count(*)::int as n from storage.objects')).rows[0].n!==n)return false;}return true;}finally{await db.exec('reset role');}
  }]};
  await assert.rejects(verifySyntheticRecovery({...args,restoredMetadata:await metadata(),restoredObjects:await readPhysical(all)}),/Storage recovery mismatch/);
  for(const o of [...all.slice(0,2),...all.slice(4)])await rm(join(base,'restore',o.bucket,o.path));
  await restored.query('delete from auth.users where id=$1',[A]);await restored.query('delete from public.measurement_photo_assets where user_id=$1',[A]);
  await restored.query('delete from storage.objects where owner_id=$1',[A]);
  // Caller claims removed objects absent; database proves otherwise.
  await assert.rejects(verifySyntheticRecovery({...args,restoredMetadata:retained,restoredObjects:await readPhysical(retained)}),/Database Storage metadata mismatch/);
  for(const o of all.slice(4))await restored.query('delete from storage.objects where name=$1',[o.path]);
  await assert.rejects(verifySyntheticRecovery({...args,restoredMetadata:retained,restoredObjects:await readPhysical(retained)}),/Missing or foreign active media reference/);
  await restored.query("delete from public.measurement_photo_assets where user_id=$1 and slot='main_2'",[B]);
  const verify=async()=>verifySyntheticRecovery({...args,restoredMetadata:await metadata(),restoredObjects:await readPhysical(retained)});
  const result=await verify();assert.equal(result.deletedObjectsChecked,2);assert.equal(result.storageObjectsVerified,2);assert.deepEqual(await verify(),result);
  await writeFile(join(base,'restore',all[2].bucket,all[2].path.replace('main_1','extra_1')),Buffer.from('unexpected'));await assert.rejects(verify(),/Storage recovery mismatch/);await rm(join(base,'restore',all[2].bucket,all[2].path.replace('main_1','extra_1')));
  await restored.query('update storage.buckets set public=true where id=$1',['recipe-photos']);await assert.rejects(verify(),/Private Storage bucket coverage mismatch/);
  await restored.query('update storage.buckets set public=false');await restored.query('update public.user_measurements set measurements=$1 where user_id=$2',[JSON.stringify([{value:'999'}]),B]);await assert.rejects(verify(),/Retained-account verification failed/);
  assert.equal((await source.query('select count(*)::int as n from auth.users')).rows[0].n,2);
  assert.equal((await source.query('select count(*)::int as n from storage.objects')).rows[0].n,6);
  for(const o of all)assert.deepEqual(await readFile(join(base,'backup',o.bucket,o.path)),o.bytes);
 }finally{await restored?.close();await source.close();await rm(base,{recursive:true,force:true});}
});
