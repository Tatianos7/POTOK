import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,mkdir,writeFile,readFile,copyFile,chmod} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {initializeSyntheticDeletionLedger,openSyntheticDeletionLedger,projectSyntheticLedger,verifyIndependentSyntheticRecovery,initializeSyntheticDeletionWitness,advanceSyntheticDeletionWitness,readSyntheticDeletionWitness} from './independent-deletion-ledger.mjs';
import {createSyntheticBackupManifest} from './isolated-backup-recovery.mjs';
import {generateKeyPairSync,sign} from 'node:crypto';
import {verifyFreshIndependentSyntheticRecovery,syntheticWitnessKeyFingerprint,syntheticWitnessSigningBytes} from './fresh-recovery-witness.mjs';
const id=n=>`12000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const [A,B,K,P,Q]=[1,2,3,4,5].map(id),digest='a'.repeat(64),planDigest='b'.repeat(64),receiptDigest='c'.repeat(64);
const intent={closureKey:K,accountId:A,planDigest,ledgerDigest:digest,authorizationDigest:'e'.repeat(64)};
const receipt={...intent,receiptDigest};
const photo=(owner,slot,file,thumb=false)=>({bucket:'measurements-photos',path:`user/${owner}/measurements/2026-12-21/v2/${thumb?'thumb_':''}${slot}_${file}.jpg`,ownerId:owner,bytes:Buffer.from(`${owner}:${slot}:${thumb}`)});
const all=[photo(A,'main_1',A),photo(A,'main_1',A,true),photo(B,'main_1',B),photo(B,'main_1',B,true),photo(B,'main_2',P),photo(B,'main_2',P,true)];
const snapshot=createSyntheticBackupManifest({databaseBytes:Buffer.from('synthetic'),objects:all});
const photoIntent={operationKey:Q,accountId:B,objects:snapshot.manifest.objects.filter(x=>all.slice(4).some(o=>o.path===x.path))};
const photoEvent={...photoIntent,receiptDigest};
async function fixture(){const dir=await mkdtemp(join(tmpdir(),'potok-independent-synthetic-'));const path=join(dir,'journal.synthetic-deletions.sqlite');const copy=join(dir,'old.synthetic-deletions.sqlite');return {dir,path,copy,...initializeSyntheticDeletionLedger(path)};}
test('append-only chain, exact owner binding, durable reopen, stale or missing witness and rollback reject',async()=>{
 const f=await fixture();let j=f.journal;try{
  const witness=join(f.dir,'witness.synthetic-deletions.head');initializeSyntheticDeletionWitness(witness,f.head);
  const h0=f.head,h1=j.appendClosureIntent(intent,h0);assert.equal(h1.sequence,1);
  assert.throws(()=>j.readVerified(readSyntheticDeletionWitness(witness)),/head_missing_or_stale/);
  advanceSyntheticDeletionWitness(witness,h0,h1);assert.deepEqual(readSyntheticDeletionWitness(witness),h1);
  assert.throws(()=>advanceSyntheticDeletionWitness(witness,h0,h1),/conflict/);
  assert.deepEqual(j.appendClosureIntent(intent,h1),h1);
  assert.throws(()=>j.appendClosureIntent({...intent,accountId:B},h1),/conflict/);
  assert.throws(()=>j.appendClosureReceipt({...receipt,accountId:B},h1),/mismatch/);
  assert.throws(()=>projectSyntheticLedger(j,h1,snapshot.manifest,snapshot.digest),/unfinished/);
  j.close();await copyFile(f.path,f.copy);await chmod(f.copy,0o600);j=openSyntheticDeletionLedger(f.path);
  const h2=j.appendClosureReceipt(receipt,h1);advanceSyntheticDeletionWitness(witness,h1,h2);
  assert.throws(()=>j.appendPhotoDeletion(photoEvent,h2),/photo_receipt_mismatch/);
  const hp=j.appendPhotoIntent(photoIntent,h2);advanceSyntheticDeletionWitness(witness,h2,hp);assert.throws(()=>projectSyntheticLedger(j,hp,snapshot.manifest,snapshot.digest),/unfinished_photo/);
  const h3=j.appendPhotoDeletion(photoEvent,hp);advanceSyntheticDeletionWitness(witness,hp,h3);assert.deepEqual(readSyntheticDeletionWitness(witness),h3);
  assert.equal(h3.sequence,4);assert.deepEqual(j.appendPhotoDeletion(photoEvent,h3),h3);
  assert.throws(()=>j.readVerified(h2),/head_missing_or_stale/);assert.throws(()=>j.readVerified(undefined),/head_missing_or_stale/);
  assert.throws(()=>j.appendPhotoDeletion({...photoEvent,accountId:A},h3),/invalid_photo_deletion/);
  const old=openSyntheticDeletionLedger(f.copy);try{assert.throws(()=>old.readVerified(h3),/head_missing_or_stale/);}finally{old.close();}
  const projected=projectSyntheticLedger(j,h3,snapshot.manifest,snapshot.digest);assert.deepEqual(projected.ledger.erasedOwnerIds,[A]);assert.equal(projected.ledger.deletedObjects.length,2);
  const wrong=createSyntheticBackupManifest({databaseBytes:Buffer.from('other'),objects:all.map(o=>o===all[4]?{...o,bytes:Buffer.from('new version')}:o)});
  assert.throws(()=>projectSyntheticLedger(j,h3,wrong.manifest,wrong.digest),/version_requires_reconciliation/);
  j.close();const raw=new DatabaseSync(f.path);try{assert.throws(()=>raw.exec('delete from events where seq=3'),/append_only/);raw.exec('drop trigger events_no_update;update events set digest=\''+'d'.repeat(64)+'\' where seq=3');}finally{raw.close();}
  j=openSyntheticDeletionLedger(f.path);assert.throws(()=>j.readVerified(h3),/chain_corrupt/);
 }finally{try{j.close();}catch{}await rm(f.dir,{recursive:true,force:true});}
});
test('a lost ledger file never silently creates a new ledger',async()=>{const f=await fixture();try{f.journal.close();await rm(f.path);assert.throws(()=>openSyntheticDeletionLedger(f.path),/ENOENT/);const replacement=initializeSyntheticDeletionLedger(f.path);try{assert.throws(()=>replacement.journal.readVerified(f.head),/head_missing_or_stale/);}finally{replacement.journal.close();}}finally{await rm(f.dir,{recursive:true,force:true});}});
const PGlite=process.env.POTOK_PGLITE_MODULE?(await import(process.env.POTOK_PGLITE_MODULE)).PGlite:null;
test('actual PostgreSQL snapshot and files: stale restore cannot resurrect account, photos, attribution or registration; B unchanged',{skip:!PGlite},async()=>{
 const f=await fixture();let restored;const source=new PGlite();let j=f.journal;try{
  await source.exec(`create schema auth;create schema storage;create schema potok_closure;
   create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id) on delete cascade);
   create table potok_closure.registration_records_v1(account_id uuid references auth.users(id) on delete restrict,record text);
   create table potok_closure.retirement_fences_v1(account_id uuid primary key,closure_key uuid,plan_digest text,backup_ledger_digest text,authorization_digest text,state text,revision int,closure_receipt_digest text);
   create table public.user_profiles(user_id uuid references auth.users(id) on delete cascade,name text);
   create table public.foods(id uuid primary key,created_by_user_id uuid,source text,name text);
   create table public.food_diary_entries(id uuid primary key,user_id uuid references auth.users(id) on delete cascade,food_id uuid references public.foods(id),calories int);
   create table storage.buckets(id text primary key,public bool);insert into storage.buckets values ('measurements-photos',false),('recipe-photos',false),('user-exercise-media',false);
   create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,owner_id text,owner uuid);
   create table public.measurement_photo_assets(user_id uuid,storage_path text,thumb_path text);
   create table public.measurement_photo_retirements(user_id uuid,object_path text);
   create table public.recipes(id uuid,user_id uuid,image text);
   insert into auth.users values('${A}'),('${B}');insert into auth.sessions values('${A}','${A}'),('${B}','${B}');
   insert into potok_closure.registration_records_v1 values('${A}','A registration'),('${B}','B registration');
   insert into public.user_profiles values('${A}','A private'),('${B}','B private');
   insert into public.foods values('${P}','${A}','shared','Approved card'),('${Q}','${A}','personal','A private food');
   insert into public.food_diary_entries values('${A}','${A}','${Q}',100),('${B}','${B}','${P}',200);`);
  for(const [a,t] of [[all[0],all[1]],[all[2],all[3]],[all[4],all[5]]])await source.query('insert into public.measurement_photo_assets values($1,$2,$3)',[a.ownerId,a.path,t.path]);
  for(const o of all){await source.query('insert into storage.objects(bucket_id,name,owner_id,owner) values($1,$2,$3,$4)',[o.bucket,o.path,o.ownerId,o.ownerId]);const p=join(f.dir,'backup',o.bucket,o.path);await mkdir(dirname(p),{recursive:true});await writeFile(p,o.bytes);}
  const dump=await source.dumpDataDir('gzip'),databaseBytes=new Uint8Array(await dump.arrayBuffer());const {manifest,digest:manifestDigest}=createSyntheticBackupManifest({databaseBytes,objects:all});
  await copyFile(f.path,f.copy);await chmod(f.copy,0o600);
  let head=j.appendClosureIntent(intent,f.head);head=j.appendClosureReceipt(receipt,head);head=j.appendPhotoIntent(photoIntent,head);head=j.appendPhotoDeletion(photoEvent,head);
  j.close();j=openSyntheticDeletionLedger(f.path);assert.equal(j.readVerified(head).head.sequence,4);
  restored=new PGlite({loadDataDir:dump});const restoredDirectory=join(f.dir,'restored');
  for(const o of all){const p=join(restoredDirectory,o.bucket,o.path);await mkdir(dirname(p),{recursive:true});await writeFile(p,await readFile(join(f.dir,'backup',o.bucket,o.path)));}
  const args={journal:j,trustedHead:head,restoredDirectory,db:restored,databaseBytes,manifest,trustedManifestDigest:manifestDigest,controlChecks:[async db=>{
   const b=(await db.query('select d.calories,f.name,f.created_by_user_id from public.food_diary_entries d join public.foods f on f.id=d.food_id where d.user_id=$1',[B])).rows;
   return b.length===1&&b[0].calories===200&&b[0].name==='Approved card'&&b[0].created_by_user_id===null&&(await db.query('select record from potok_closure.registration_records_v1 where account_id=$1',[B])).rows[0]?.record==='B registration';
  }]};
  const verify=async(overrides={})=>verifyIndependentSyntheticRecovery({...args,restoredMetadata:(await restored.query('select bucket_id as bucket,name as path,owner_id as "ownerId" from storage.objects')).rows,...overrides});
  await assert.rejects(verify(),/Storage recovery mismatch/);await assert.rejects(verify({trustedHead:f.head}),/head_missing_or_stale/);
  // Synthetic replay only, explicitly owner scoped. No hosted deletion code.
  for(const o of [...all.slice(0,2),...all.slice(4)]){await rm(join(restoredDirectory,o.bucket,o.path));await restored.query('delete from storage.objects where name=$1',[o.path]);}
  await restored.query('delete from public.measurement_photo_assets where user_id=$1 or storage_path=$2',[A,all[4].path]);
  await assert.rejects(verify(),/retirement marker coverage mismatch/);
  await restored.query('insert into potok_closure.retirement_fences_v1 values($1,$2,$3,$4,$5,\'VERIFIED\',3,$6)',[A,K,planDigest,digest,'e'.repeat(64),receiptDigest]);
  await assert.rejects(verify(),/Removed account reappeared/);
  await restored.query('delete from public.food_diary_entries where user_id=$1',[A]);await restored.query("delete from public.foods where created_by_user_id=$1 and source='personal'",[A]);
  await restored.query('delete from potok_closure.registration_records_v1 where account_id=$1',[A]);await restored.query('delete from auth.users where id=$1',[A]);
  await assert.rejects(verify(),/Removed account reappeared/);
  await restored.query("update public.foods set created_by_user_id=null where created_by_user_id=$1 and source='shared'",[A]);
  const result=await verify();assert.equal(result.independentDeletionLedgerVerified,true);assert.equal(result.hostedActivationAllowed,false);assert.equal(result.fullErasureVerified,false);assert.deepEqual(await verify(),result);
  // Actual restored DB/file fixture now passes only with the separately pinned,
  // challenge-bound fresh witness. A restored old local witness cannot sign.
  const keys=generateKeyPairSync('ed25519'),otherKeys=generateKeyPairSync('ed25519');
  const trust={publicKey:keys.publicKey,keyFingerprint:syntheticWitnessKeyFingerprint(keys.publicKey),ledgerId:head.ledgerId,minimumHead:head};
  const binding={runId:id(21),source:'synthetic-'+id(22),target:'synthetic-'+id(23),manifestDigest};
  const leaseId=id(24),fenceDigest='f'.repeat(64),expiry=Date.now()+60_000;
  function signed(challenge,overrides={},privateKey=keys.privateKey){
   const payload={challenge,head,leaseId,fenceDigest,issuedAt:Date.now(),expiresAt:expiry,writesFenced:true,...overrides};
   return {payload,signature:sign(null,syntheticWitnessSigningBytes(payload),privateKey).toString('hex')};
  }
  const freshArgs=async(getWitness,extra={})=>{
   const {trustedHead,...withoutHead}=args;
   return verifyFreshIndependentSyntheticRecovery({...withoutHead,restoredMetadata:(await restored.query('select bucket_id as bucket,name as path,owner_id as "ownerId" from storage.objects')).rows,trust,binding,getWitness,...extra});
  };
  let challenges=[];const fresh=await freshArgs(async c=>{challenges.push(c);return signed(c);});
  assert.equal(fresh.freshIndependentWitnessVerified,true);assert.equal(fresh.hostedActivationAllowed,false);assert.equal(fresh.providerRestoreVerified,false);
  assert.deepEqual(challenges.map(c=>c.phase),['before','after']);assert.notEqual(challenges[0].nonce,challenges[1].nonce);assert.match(challenges[1].verificationDigest,/^[a-f0-9]{64}$/);
  await assert.rejects(freshArgs(async c=>signed(c),{trust:{...trust,keyFingerprint:'0'.repeat(64)}}),/key_mismatch/);
  await assert.rejects(freshArgs(async c=>signed(c,{},otherKeys.privateKey)),/signature_invalid/);
  await assert.rejects(freshArgs(async c=>signed(c,{challenge:{...c,target:'synthetic-'+id(25)}})),/challenge_mismatch/);
  await assert.rejects(freshArgs(async c=>signed(c,{issuedAt:c.requestedAt-1000})),/stale_or_lease_expired/);
  await assert.rejects(freshArgs(async c=>signed(c,{expiresAt:Date.now()-1})),/stale_or_lease_expired/);
  await assert.rejects(freshArgs(async c=>signed(c,{head:f.head})),/head_missing_or_stale/);
  let replay; await assert.rejects(freshArgs(async c=>replay??(replay=signed(c))),/challenge_mismatch/);
  await assert.rejects(freshArgs(async c=>signed(c,c.phase==='after'?{fenceDigest:'9'.repeat(64)}:{})),/changed_during_recovery/);
  await assert.rejects(freshArgs(async c=>signed(c,c.phase==='after'?{head:{...head,sequence:head.sequence+1,digest:'9'.repeat(64)}}:{})),/changed_during_recovery/);
  await assert.rejects(freshArgs(async()=>{throw Error('offline');}),/unreachable/);
  await assert.rejects(freshArgs(async c=>signed(c),{binding:{...binding,target:binding.source}}),/challenge/);
  // Independent anchor is retained outside restored files: an older fresh
  // signature and old ledger together still cannot satisfy the newer anchor.
  const old=openSyntheticDeletionLedger(f.copy);
  try{
   assert.equal(old.readVerified(f.head).head.ledgerId,head.ledgerId);
   assert.throws(()=>old.readVerifiedCheckpoint(f.head,head),/minimum_checkpoint_missing/);
   await assert.rejects(freshArgs(async c=>signed(c,{head:f.head}),{journal:old}),/minimum_checkpoint_missing/);
  }finally{old.close();}
  await assert.rejects(freshArgs(async c=>signed(c),{trust:{...trust,minimumHead:{...head,digest:'8'.repeat(64)}}}),/minimum_checkpoint_missing/);
  const genesisAnchored=await freshArgs(async c=>signed(c),{trust:{...trust,minimumHead:f.head}});assert.equal(genesisAnchored.freshIndependentWitnessVerified,true);

  // Unknown owner-bearing relation is not silently allowed by the marker exception.
  await restored.exec('create table public.new_private_data(unknown_account_id uuid)');await restored.query('insert into public.new_private_data values($1)',[A]);await assert.rejects(verify(),/Removed account reappeared or inspection is incomplete/);await restored.exec('drop table public.new_private_data');
  await restored.query('update potok_closure.retirement_fences_v1 set closure_receipt_digest=$1',[digest]);await assert.rejects(verify(),/retirement marker binding mismatch/);
  assert.equal((await source.query('select count(*)::int n from auth.users')).rows[0].n,2);assert.equal((await source.query('select created_by_user_id from public.foods where id=$1',[P])).rows[0].created_by_user_id,A);
  for(const o of all)assert.deepEqual(await readFile(join(f.dir,'backup',o.bucket,o.path)),o.bytes);
  await restored.query('update potok_closure.retirement_fences_v1 set closure_receipt_digest=$1',[receiptDigest]);
  let newer;
  await assert.rejects(freshArgs(async c=>{
   if(c.phase==='after')newer=j.appendPhotoIntent({operationKey:id(26),accountId:B,objects:[snapshot.manifest.objects.find(x=>x.path===all[2].path)]},head);
   return signed(c);
  }),/head_missing_or_stale/);
  assert.equal(newer.sequence,head.sequence+1);
  assert.throws(()=>projectSyntheticLedger(j,newer,manifest,manifestDigest),/unfinished_photo/);

 }finally{try{j.close();}catch{}await restored?.close();await source.close();await rm(f.dir,{recursive:true,force:true});}
});
