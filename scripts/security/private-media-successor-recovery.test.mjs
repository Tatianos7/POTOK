import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,readFile,copyFile,rm} from 'node:fs/promises';
import {join,dirname} from 'node:path';import {tmpdir} from 'node:os';
import {syntheticSuccessorManifest,sealSyntheticSuccessorCheckpoint,openSyntheticSuccessorCheckpoint,verifySyntheticSuccessorRestore,rehearseSyntheticSuccessorCopies} from './private-media-successor-recovery.mjs';
import {initializeSyntheticDeletionLedger,openSyntheticDeletionLedger,initializeSyntheticDeletionWitness,advanceSyntheticDeletionWitness,readSyntheticDeletionWitness} from './independent-deletion-ledger.mjs';
const PGlite=process.env.POTOK_PGLITE_MODULE?(await import(process.env.POTOK_PGLITE_MODULE)).PGlite:null;
const id=n=>'61000000-0000-4000-8000-'+String(n).padStart(12,'0');
const A=id(1),B=id(2),recipe=id(10),exercise=id(11),entry=id(12),day=id(13),archive=id(14);
const sha=x=>createHash('sha256').update(x).digest('hex');
const jpg=Buffer.from([255,216,255,1,2,3]),png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=','base64');
const dataURL=(type,b)=>'data:image/'+type+';base64,'+b.toString('base64');
const scope=async(db)=>{
 await db.exec(`create schema auth;create schema storage;create schema potok_closure;
 create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid);
 create table storage.objects(id uuid primary key,bucket_id text,name text,owner uuid,owner_id text,version text,unique(bucket_id,name));
 create table public.measurement_photo_assets(id uuid primary key,user_id uuid,storage_path text,thumb_path text);
 create table public.recipes(id uuid primary key,user_id uuid,image text);
 create table public.workout_days(id uuid primary key,user_id uuid);
 create table public.workout_entries(id uuid primary key,workout_day_id uuid,exercise_id uuid);
 create table public.user_exercise_media(id uuid primary key,user_id uuid,exercise_id uuid,workout_entry_id uuid,file_path text);
 create table public.user_measurements(user_id uuid primary key,photos jsonb,additional_photos jsonb);
 create table public.measurement_history(user_id uuid,photos jsonb,additional_photos jsonb,date text);
 create table public.measurement_photo_history(user_id uuid,photos jsonb,additional_photos jsonb,date text);
 create table potok_closure.undated_progress_archive_v1(id uuid primary key,account_id uuid,slot text,mime text,original_bytes bytea,source_revision text,byte_digest text,source_retired bool);
 create table public.food_diary_entries(id int primary key,user_id uuid,calories numeric);
 insert into auth.users values ('${A}'),('${B}');insert into auth.sessions values ('${id(100)}','${A}'),('${id(101)}','${B}');
 insert into public.food_diary_entries values (1,'${A}',120),(2,'${B}',250);
 insert into public.workout_days values('${day}','${B}');insert into public.workout_entries values('${entry}','${day}','${exercise}');`);
};
async function materialize(root,list){await mkdir(root,{recursive:true});for(const o of list){const f=join(root,sha(o.bucket+'\0'+o.path));await writeFile(f,o.bytes);}}
async function readPhysical(root,list){return await Promise.all(list.map(async o=>({...o,bytes:await readFile(join(root,sha(o.bucket+'\0'+o.path)))})));}
const noReal=()=>{const d=process.env.POTOK_PGLITE_MODULE;return !!d;};
test('real disposable database snapshot and encrypted independent file copy preserve 35 linked, 24 unlinked, original bytes and legacy date representation',{skip:!noReal(),timeout:120000},async()=>{
 const source=new PGlite(),dir=await mkdtemp(join(tmpdir(),'potok-private-media-recovery-'));let restored,journal,oldJournal;
 try{
  await scope(source);
  const objects=[];let counter=1000;
  async function add(bucket,path,owner,raw=jpg){
   const o={bucket,path,bytes:Buffer.from(raw)};objects.push(o);
   await source.query('insert into storage.objects values($1,$2,$3,$4,$5,$6)',[id(counter++),bucket,path,owner,owner,'v1']);
   return path;
  }
  for(let n=0;n<8;n++){
   const owner=n<4?A:B,p='user/'+owner+'/measurements/2026-12-'+String(n+1).padStart(2,'0')+'/';
   const orig=await add('measurements-photos',p+'main_1.jpg',owner),thumb=await add('measurements-photos',p+'thumb_main_1.jpg',owner);
   await source.query('insert into public.measurement_photo_assets values($1,$2,$3,$4)',[id(200+n),owner,orig,thumb]);
  }
  for(let n=0;n<3;n++){const r=id(300+n);const path=await add('recipe-photos','user/'+B+'/recipes/'+r+'/cover.jpg',B,png);await source.query('insert into public.recipes values($1,$2,$3)',[r,B,path]);}
  for(let n=0;n<16;n++){const r=id(400+n);const path=await add('user-exercise-media',B+'/'+exercise+'/'+r+'.jpg',B);await source.query('insert into public.user_exercise_media values($1,$2,$3,$4,$5)',[r,B,exercise,n===0?null:entry,path]);}
  // Preserve all unlinked bytes exactly, including owner missing and the
  // 23 orphan exercise files. Never create a new link from their names.
  await add('measurements-photos','user/'+A+'/measurements/2026-11-30/main_1.jpg',null,png);
  for(let n=0;n<23;n++)await add('user-exercise-media',B+'/'+exercise+'/'+id(500+n)+'.jpg',B);
  const dated=dataURL('jpeg',jpg),undated=dataURL('png',png);
  await source.query('insert into public.user_measurements values($1,$2,$3),($4,$5,$6)',[A,JSON.stringify([dated]),'[]',B,JSON.stringify([undated]),'[]']);
  for(const table of ['measurement_history','measurement_photo_history'])await source.query('insert into public.'+table+' values($1,$2,$3,$4)',[A,JSON.stringify([dated]),'[]','24.02.2026']);
  await materialize(join(dir,'source-objects'),objects);
  const dump=await source.dumpDataDir('gzip'),databaseBytes=new Uint8Array(await dump.arrayBuffer());
  const manifest=await syntheticSuccessorManifest({db:source,databaseBytes,objects:await readPhysical(join(dir,'source-objects'),objects)});
  assert.equal(manifest.references.length,35);assert.equal(manifest.records.filter(x=>!x.linked).length,24);assert.equal(manifest.references.filter(x=>!x.binding).length,1);assert.equal(manifest.inline.length,4);
  const backupKey=randomBytes(32),sealed=sealSyntheticSuccessorCheckpoint({manifest,databaseBytes,objects,keyBytes:backupKey});
  await writeFile(join(dir,'backup.enc'),JSON.stringify(sealed.envelope),{mode:0o600});assert(!JSON.stringify(sealed.envelope).includes(dataURL('png',png)));
  assert.throws(()=>openSyntheticSuccessorCheckpoint(sealed.envelope,randomBytes(32),sealed.digest));
  const corrupted={...sealed.envelope,tag:'0'.repeat(32)};assert.throws(()=>openSyntheticSuccessorCheckpoint(corrupted,backupKey,sealed.digest));
  const recovered=openSyntheticSuccessorCheckpoint(JSON.parse(await readFile(join(dir,'backup.enc'),'utf8')),backupKey,sealed.digest);
  const copyDir=join(dir,'copies');await mkdir(copyDir);
  const target=e=>join(copyDir,sha(e.bucket+'\0'+e.path));
  let created=0,failOnce=true;
  const copyArgs={manifest, trustedDigest:sealed.digest,sourceObjects:await readPhysical(join(dir,'source-objects'),objects),
    readCopy:async e=>readFile(target(e)).catch(err=>{if(err.code==='ENOENT')return null;throw err;}),
    writeExclusive:async(e,data)=>{await writeFile(target(e),data,{flag:'wx'});created++;if(failOnce&&created===5)throw Error('interrupted_after_copy');}};
  await assert.rejects(rehearseSyntheticSuccessorCopies(copyArgs),/interrupted_after_copy/);failOnce=false;
  const copies=await rehearseSyntheticSuccessorCopies(copyArgs);
  assert.equal(copies.copiesVerified,34);assert.equal(copies.originalsRetained,59);assert.equal(copies.unlinkedPreserved,24);assert.equal(copies.unboundReferences,1);assert.equal(copies.metadataSwitched,false);
  assert.equal(created,34);
  assert.equal((await rehearseSyntheticSuccessorCopies(copyArgs)).copiesVerified,34);assert.equal(created,34);
  await writeFile(target(copies.plan[0]),Buffer.from('tampered'));
  await assert.rejects(rehearseSyntheticSuccessorCopies(copyArgs),/copy_target_changed/);
  assert.equal((await source.query('select count(*)::int n from storage.objects')).rows[0].n,59);

  restored=new PGlite({loadDataDir:new Blob([recovered.databaseBytes])});
  await materialize(join(dir,'restored-objects'),recovered.objects);
  const outside=join(dir,'independent');await mkdir(outside);
  const jp=join(outside,'journal.synthetic-deletions.sqlite'),hp=join(outside,'witness.synthetic-deletions.head');
  let {journal:j,head}=initializeSyntheticDeletionLedger(jp);journal=j;initializeSyntheticDeletionWitness(hp,head);
  const verify=async(extra={})=>verifySyntheticSuccessorRestore({db:restored,databaseBytes:recovered.databaseBytes,manifest,trustedDigest:sealed.digest,objects:await readPhysical(join(dir,'restored-objects'),objects),journal,trustedHead:readSyntheticDeletionWitness(hp),completeReconciliation:true,...extra});
  // Old sessions are not safe to reactivate following a restore.
  await assert.rejects(verify(),/recovered_inventory_mismatch/);
  await restored.exec('delete from auth.sessions');
  const result=await verify();assert.equal(result.linkedObjects,35);assert.equal(result.unlinkedPreserved,24);assert.equal(result.unboundReferences,1);assert.equal(result.hostedActivationAllowed,false);
  await assert.rejects(verify({completeReconciliation:false}),/post_snapshot_reconciliation_unverified/);
  const path=join(dir,'restored-objects',sha(objects.at(-1).bucket+'\0'+objects.at(-1).path));
  await writeFile(path,Buffer.from('bad orphan copy'));await assert.rejects(verify(),/recovered_inventory_mismatch/);await copyFile(join(dir,'source-objects',sha(objects.at(-1).bucket+'\0'+objects.at(-1).path)),path);await verify();
  // Post-checkpoint deletion of formerly undated inline source: this old
  // checkpoint can't recreate it; it needs the later verified checkpoint.
  const stalePath=join(outside,'stale.synthetic-deletions.sqlite');journal.close();await copyFile(jp,stalePath);journal=openSyntheticDeletionLedger(jp);
  const e={operationKey:id(900),accountId:B,archiveId:archive,sourceRevision:sha(undated),byteDigest:sha(png)};
  const h1=journal.appendArchiveIntent(e,head);advanceSyntheticDeletionWitness(hp,head,h1);head=h1;
  await assert.rejects(verify(),/unfinished_deletion/);
  const h2=journal.appendArchiveDeletion({...e,receiptDigest:sha('confirmed')},head);advanceSyntheticDeletionWitness(hp,head,h2);head=h2;
  await assert.rejects(verify(),/old_inline_would_resurrect_deleted_archive/);
  oldJournal=openSyntheticDeletionLedger(stalePath);assert.throws(()=>oldJournal.readVerified(readSyntheticDeletionWitness(hp)),/head_missing_or_stale/);
  assert.equal((await source.query('select count(*)::int n from storage.objects')).rows[0].n,59);
  assert.equal((await source.query('select count(*)::int n from auth.sessions')).rows[0].n,2);
 }finally{journal?.close();oldJournal?.close();await restored?.close();await source.close();await rm(dir,{recursive:true,force:true});}
});
test('post-cutover restore: deleted archive and replaced recipe cover cannot resurrect, retained cover stays unchanged',{skip:!noReal(),timeout:120000},async()=>{
 const source=new PGlite(),dir=await mkdtemp(join(tmpdir(),'potok-post-cutover-recovery-'));let restored,journal;
 try{
  await scope(source);
  const old={bucket:'recipe-photos',path:'user/'+A+'/recipes/'+recipe+'/cover_'+id(31)+'.jpg',bytes:jpg};
  const keep={bucket:'recipe-photos',path:'user/'+B+'/recipes/'+id(32)+'/cover_'+id(33)+'.jpg',bytes:png};
  const objects=[old,keep];
  for(const [n,o,owner,r] of [[1,old,A,recipe],[2,keep,B,id(32)]]){
   await source.query('insert into storage.objects values($1,$2,$3,$4,$5,$6)',[id(100+n),o.bucket,o.path,owner,owner,'v2']);
   await source.query('insert into public.recipes values($1,$2,$3)',[r,owner,o.path]);
  }
  const src=sha(dataURL('png',png));
  await source.query('insert into potok_closure.undated_progress_archive_v1 values($1,$2,$3,$4,$5,$6,$7,true)',[archive,A,'main_1','image/png',png,src,sha(png)]);
  const snapshot=await source.dumpDataDir('gzip'),dbBytes=new Uint8Array(await snapshot.arrayBuffer());
  const manifest=await syntheticSuccessorManifest({db:source,databaseBytes:dbBytes,objects}),sealed=sealSyntheticSuccessorCheckpoint({manifest,databaseBytes:dbBytes,objects,keyBytes:randomBytes(32)});
  const jp=join(dir,'journal.synthetic-deletions.sqlite'),hp=join(dir,'witness.synthetic-deletions.head');let {journal:j,head}=initializeSyntheticDeletionLedger(jp);journal=j;initializeSyntheticDeletionWitness(hp,head);
  const ph={operationKey:id(91),accountId:A,objects:[{bucket:old.bucket,path:old.path,ownerId:A,sha256:sha(jpg)}]};
  const ar={operationKey:id(92),accountId:A,archiveId:archive,sourceRevision:src,byteDigest:sha(png)};
  for(const [fn,e] of [['appendPhotoIntent',ph],['appendPhotoDeletion',{...ph,receiptDigest:sha('photo')}],['appendArchiveIntent',ar],['appendArchiveDeletion',{...ar,receiptDigest:sha('archive')}]]){
   const next=journal[fn](e,head);advanceSyntheticDeletionWitness(hp,head,next);head=next;
  }
  restored=new PGlite({loadDataDir:snapshot});await restored.exec('delete from auth.sessions');
  const args={db:restored,databaseBytes:dbBytes,manifest,trustedDigest:sealed.digest,objects,journal,trustedHead:head,completeReconciliation:true};
  await assert.rejects(verifySyntheticSuccessorRestore(args),/recovered_inventory_mismatch/);
  await restored.query('update public.recipes set image=null where id=$1',[recipe]);await restored.query('delete from storage.objects where name=$1',[old.path]);
  await assert.rejects(verifySyntheticSuccessorRestore({...args,objects:[keep]}),/recovered_inventory_mismatch/);
  await restored.query('delete from potok_closure.undated_progress_archive_v1 where id=$1',[archive]);
  const result=await verifySyntheticSuccessorRestore({...args,objects:[keep]});assert.equal(result.removedObjects,1);assert.equal(result.removedArchives,1);assert.equal(result.linkedObjects,1);
  // A stale journal or retained record corruption must fail independently.
  await restored.query('update public.food_diary_entries set calories=999 where user_id=$1',[B]);await assert.rejects(verifySyntheticSuccessorRestore({...args,objects:[keep]}),/recovered_inventory_mismatch/);
  assert.equal((await source.query('select count(*)::int n from potok_closure.undated_progress_archive_v1')).rows[0].n,1);
 }finally{journal?.close();await restored?.close();await source.close();await rm(dir,{recursive:true,force:true});}
});
