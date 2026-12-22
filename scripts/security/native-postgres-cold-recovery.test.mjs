/** Native PostgreSQL 17 offline physical backup/restore, synthetic only.
 * No pg_ctl, sockets, network, hosted connection or real account data.
 * Run with POTOK_NATIVE_PG_BIN=/absolute/pg/bin and optional
 * POTOK_NATIVE_PG_SHARE=/absolute/pg/share; requires tar and PostgreSQL 17.
 * Native engine is actually started in single-user mode for assertions.
 * This is neither a logical pg_dump nor managed Supabase recovery proof.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdir,mkdtemp,writeFile,readFile,copyFile,chmod,rm} from 'node:fs/promises';
import {join,dirname,isAbsolute} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {createSyntheticBackupManifest,readSyntheticRecoveryDirectory} from './isolated-backup-recovery.mjs';
import {initializeSyntheticDeletionLedger,openSyntheticDeletionLedger,initializeSyntheticDeletionWitness,advanceSyntheticDeletionWitness,readSyntheticDeletionWitness,projectSyntheticLedger} from './independent-deletion-ledger.mjs';

const bin=process.env.POTOK_NATIVE_PG_BIN, share=process.env.POTOK_NATIVE_PG_SHARE;
const id=n=>`26000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const [A,B,C,K,Q,R]=[1,2,3,4,5,6].map(id), digest=c=>c.repeat(64);
const photo=(owner,slot,file,thumb=false)=>({bucket:'measurements-photos',path:`user/${owner}/measurements/2026-12-21/v2/${thumb?'thumb_':''}${slot}_${file}.jpg`,ownerId:owner,bytes:Buffer.from(`synthetic:${owner}:${slot}:${thumb}`)});
const objects=[photo(A,'main_1',A),photo(A,'main_1',A,true),photo(B,'main_1',B),photo(B,'main_1',B,true),photo(B,'main_2',C),photo(B,'main_2',C,true)];
const retained=objects.slice(2,4);
const owner='potok_restore_rehearsal';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const fingerprint=o=>({bucket:o.bucket,path:o.path,ownerId:o.ownerId,size:o.bytes.byteLength,sha256:sha(o.bytes)});
const order=(a,b)=>(a.bucket+'\0'+a.path).localeCompare(b.bucket+'\0'+b.path);

test('native PostgreSQL clean-shutdown physical archive + physical objects: stale restore cannot pass witnessed reconciliation',{skip:!bin,timeout:180000},async()=>{
 assert.ok(isAbsolute(bin));assert.ok(!share||isAbsolute(share));
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^PG/i.test(k)));
 const command=(cmd,args)=>execFileSync(join(bin,cmd),args,{env,timeout:120000,encoding:'utf8',stdio:['ignore','pipe','pipe']});
 assert.match(command('postgres',['--version']),/PostgreSQL\) 17\./);
 const root=await mkdtemp(join(tmpdir(),'potok-native-cold-'));
 const outside=await mkdtemp(join(tmpdir(),'potok-native-independent-'));
 const source=join(root,'source'),restore=join(root,'restore'),target=join(restore,'source');
 const backup=join(root,'backup'),archive=join(backup,'cluster.tar'),originals=join(backup,'objects'),files=join(restore,'objects');
 let journal,old;
 // Each SQL invocation owns a stopped local cluster directory. No socket,
 // no concurrent writer, no environment DB URL. Check SQL error diagnostics
 // even on zero subprocess exit status and require explicit proof markers.
 function sql(data,statement){
  const r=spawnSync(join(bin,'postgres'),['--single','-D',data,'-c','exit_on_error=on','postgres'],{env,input:statement.replaceAll('\n',' ')+'\n',timeout:120000,encoding:'utf8',maxBuffer:2**20});
  const out=(r.stdout??'')+'\n'+(r.stderr??'');
  assert.equal(r.status,0,out);assert.doesNotMatch(out,/\b(?:ERROR|FATAL|PANIC):/);return out;
 }
 function proof(data,predicate,label){
   assert.match(sql(data,`select case when (${predicate}) then '${label}' else 'FAIL' end as proof;`),new RegExp(`proof = "${label}"`));
 }
 function clean(data){assert.match(command('pg_controldata',[data]),/Database cluster state:\s+shut down\s*$/m);}
 const backupSql=`create schema auth;create schema storage;create schema potok_closure;
 create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id) on delete cascade);
 create table potok_closure.registration_records_v1(account_id uuid references auth.users(id) on delete restrict,record text);
 create table potok_closure.retirement_fences_v1(account_id uuid primary key,closure_key uuid,plan_digest text,backup_ledger_digest text,authorization_digest text,state text,revision int,closure_receipt_digest text);
 create table public.user_profiles(user_id uuid references auth.users(id) on delete cascade,name text);
 create table public.foods(id uuid primary key,created_by_user_id uuid,source text,name text);
 create table public.food_diary_entries(id uuid primary key,user_id uuid references auth.users(id) on delete cascade,food_id uuid references public.foods(id),calories int);
 create table storage.buckets(id text primary key,public bool);
 insert into storage.buckets values ('measurements-photos',false),('recipe-photos',false),('user-exercise-media',false);
 create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,owner_id text,owner uuid);
 create table public.measurement_photo_assets(user_id uuid,storage_path text,thumb_path text);
 insert into auth.users values('${A}'),('${B}');insert into auth.sessions values('${A}','${A}'),('${B}','${B}');
 insert into potok_closure.registration_records_v1 values('${A}','A registration'),('${B}','B registration');
 insert into public.user_profiles values('${A}','A private'),('${B}','B private');
 insert into public.foods values('${C}','${A}','shared','Approved card'),('${Q}','${A}','personal','A private food');
 insert into public.food_diary_entries values('${A}','${A}','${Q}',100),('${B}','${B}','${C}',200);
 ${[[objects[0],objects[1]],[objects[2],objects[3]],[objects[4],objects[5]]].map(([a,t])=>`insert into public.measurement_photo_assets values('${a.ownerId}','${a.path}','${t.path}');`).join('')}
 ${objects.map(o=>`insert into storage.objects(bucket_id,name,owner_id,owner) values('${o.bucket}','${o.path}','${o.ownerId}','${o.ownerId}');`).join('')}`;
 try{
  await mkdir(backup,{mode:0o700});await mkdir(restore,{mode:0o700});
  command('initdb',['-D',source,'--username',owner,'--auth=trust','--no-locale','--encoding=UTF8',...(share?['-L',share]:[])]);
  sql(source,backupSql);
  proof(source,'(select count(*) from auth.users)=2 and (select count(*) from storage.objects)=6','SOURCE_READY');clean(source);
  for(const o of objects){const p=join(originals,o.bucket,o.path);await mkdir(dirname(p),{recursive:true});await writeFile(p,o.bytes);}
  // Clean physical backup of entire local data directory; no live writes.
  execFileSync('tar',['-cf',archive,'-C',root,'source'],{env,timeout:120000});await chmod(archive,0o600);
  const bytes=await readFile(archive),{manifest,digest:manifestDigest}=createSyntheticBackupManifest({databaseBytes:bytes,objects:await readSyntheticRecoveryDirectory(originals)});
  assert.equal(manifest.databaseSha256,sha(bytes));
  const jp=join(outside,'journal.synthetic-deletions.sqlite'),hp=join(outside,'operator.synthetic-deletions.head');
  let {journal:j,head}=initializeSyntheticDeletionLedger(jp);journal=j;initializeSyntheticDeletionWitness(hp,head);
  const oldPath=join(backup,'old.synthetic-deletions.sqlite');await copyFile(jp,oldPath);await chmod(oldPath,0o600);
  const closure={closureKey:K,accountId:A,planDigest:digest('a'),ledgerDigest:manifestDigest,authorizationDigest:digest('b')};
  function witness(next){advanceSyntheticDeletionWitness(hp,head,next);head=next;}
  witness(journal.appendClosureIntent(closure,head));
  assert.throws(()=>projectSyntheticLedger(journal,readSyntheticDeletionWitness(hp),manifest,manifestDigest),/unfinished/);
  witness(journal.appendClosureReceipt({...closure,receiptDigest:digest('c')},head));
  const deletion={operationKey:R,accountId:B,objects:manifest.objects.filter(o=>objects.slice(4).some(p=>p.path===o.path))};
  witness(journal.appendPhotoIntent(deletion,head));witness(journal.appendPhotoDeletion({...deletion,receiptDigest:digest('d')},head));
  journal.close();journal=openSyntheticDeletionLedger(jp);
  const trusted=readSyntheticDeletionWitness(hp);assert.equal(trusted.sequence,4);
  old=openSyntheticDeletionLedger(oldPath);assert.throws(()=>old.readVerified(trusted),/head_missing_or_stale/);old.close();old=null;
  const {ledger,approvedClosureMarkers}=projectSyntheticLedger(journal,trusted,manifest,manifestDigest);
  assert.deepEqual(ledger.erasedOwnerIds,[A]);assert.equal(ledger.deletedObjects.length,2);
  assert.equal(approvedClosureMarkers[0].receiptDigest,digest('c'));
  execFileSync('tar',['-xf',archive,'-C',restore],{env,timeout:120000});clean(target);
  for(const o of objects){const p=join(files,o.bucket,o.path);await mkdir(dirname(p),{recursive:true});await copyFile(join(originals,o.bucket,o.path),p);}
  const expected=retained.map(fingerprint).sort(order);
  const objectCheck=async()=>assert.deepEqual((await readSyntheticRecoveryDirectory(files)).map(fingerprint).sort(order),expected);
  const dbPredicate=`not exists(select 1 from auth.users where id='${A}')
 and not exists(select 1 from auth.sessions where user_id='${A}')
 and not exists(select 1 from potok_closure.registration_records_v1 where account_id='${A}')
 and not exists(select 1 from public.user_profiles where user_id='${A}')
 and not exists(select 1 from public.food_diary_entries where user_id='${A}')
 and not exists(select 1 from public.foods where created_by_user_id='${A}')
 and (select count(*) from storage.objects)=2
 and (select count(*) from storage.objects where owner='${B}' and owner_id='${B}' and bucket_id='measurements-photos' and name in ('${retained[0].path}','${retained[1].path}'))=2
 and not exists(select 1 from storage.buckets where public)
 and (select count(*) from storage.buckets)=3
 and (select count(*) from public.measurement_photo_assets where user_id='${B}' and storage_path='${retained[0].path}' and thumb_path='${retained[1].path}')=1
 and (select count(*) from public.measurement_photo_assets)=1
 and (select count(*) from auth.users where id='${B}')=1
 and (select count(*) from auth.sessions where user_id='${B}')=1
 and (select count(*) from potok_closure.registration_records_v1 where account_id='${B}' and record='B registration')=1
 and (select count(*) from public.user_profiles where user_id='${B}' and name='B private')=1
 and (select count(*) from public.food_diary_entries where user_id='${B}' and calories=200 and food_id='${C}')=1
 and (select count(*) from public.foods where id='${C}' and name='Approved card' and created_by_user_id is null)=1
 and (select count(*) from potok_closure.retirement_fences_v1 where account_id='${A}' and closure_key='${K}' and plan_digest='${closure.planDigest}' and backup_ledger_digest='${manifestDigest}' and authorization_digest='${closure.authorizationDigest}' and state='VERIFIED' and closure_receipt_digest='${digest('c')}')=1`;
  // Gate: both separately restored files and actual native DB must match.
  await assert.rejects(objectCheck());assert.throws(()=>proof(target,dbPredicate,'RECONCILED'));
  for(const o of [...objects.slice(0,2),...objects.slice(4)])await rm(join(files,o.bucket,o.path));
  await objectCheck();assert.throws(()=>proof(target,dbPredicate,'RECONCILED'));
  // Explicit synthetic cleanup matching the independent ledger. This is not
  // a generic or production erasure script.
  sql(target,`delete from storage.objects where owner='${A}' or name in ('${objects[4].path}','${objects[5].path}');
 delete from public.measurement_photo_assets where user_id='${A}' or storage_path='${objects[4].path}';
 delete from public.food_diary_entries where user_id='${A}';delete from public.foods where created_by_user_id='${A}' and source='personal';
 delete from potok_closure.registration_records_v1 where account_id='${A}';delete from auth.users where id='${A}';
 update public.foods set created_by_user_id=null where created_by_user_id='${A}' and source='shared';
 insert into potok_closure.retirement_fences_v1 values('${A}','${K}','${closure.planDigest}','${manifestDigest}','${closure.authorizationDigest}','VERIFIED',3,'${digest('c')}');`);
  await objectCheck();proof(target,dbPredicate,'RECONCILED');clean(target);
  // Negative controls independently falsify SQL and file checks.
  await writeFile(join(files,retained[0].bucket,retained[0].path),Buffer.from('corrupt'));await assert.rejects(objectCheck());
  await copyFile(join(originals,retained[0].bucket,retained[0].path),join(files,retained[0].bucket,retained[0].path));await objectCheck();
  sql(target,`update public.food_diary_entries set calories=999 where user_id='${B}';`);
  assert.throws(()=>proof(target,dbPredicate,'RECONCILED'));
  proof(source,'(select count(*) from auth.users)=2 and (select count(*) from storage.objects)=6','SOURCE_UNCHANGED');
  journal.readVerified(readSyntheticDeletionWitness(hp));assert.equal(sha(await readFile(archive)),manifest.databaseSha256);
  for(const o of objects)assert.deepEqual(await readFile(join(originals,o.bucket,o.path)),o.bytes);
 }finally{old?.close();journal?.close();await rm(root,{recursive:true,force:true});await rm(outside,{recursive:true,force:true});}
});
