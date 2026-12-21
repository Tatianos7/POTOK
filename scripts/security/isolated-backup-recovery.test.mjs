import test from 'node:test';
import assert from 'node:assert/strict';
import { createSyntheticBackupManifest, createSyntheticClosureLedger, verifySyntheticRecovery } from './isolated-backup-recovery.mjs';
const A='11000000-0000-4000-8000-000000000001',B='22000000-0000-4000-8000-000000000002',R='33000000-0000-4000-8000-000000000003';
const PGlite=process.env.POTOK_PGLITE_MODULE?(await import(process.env.POTOK_PGLITE_MODULE)).PGlite:null;
const objects=[
 {bucket:'measurements-photos',path:A+'/progress/original.jpg',ownerId:A,bytes:Buffer.from('synthetic A media')},
 {bucket:'recipe-photos',path:'user/'+B+'/recipes/'+R+'/cover.jpg',ownerId:B,bytes:Buffer.from('synthetic B media')},
];
const dbBytes=Buffer.from('synthetic');
const fixtureManifest=createSyntheticBackupManifest({databaseBytes:dbBytes,objects});
const fixtureLedger=createSyntheticClosureLedger([A]);
const fixtureArgs={databaseBytes:dbBytes,manifest:fixtureManifest.manifest,trustedManifestDigest:fixtureManifest.digest,ledger:fixtureLedger.ledger,trustedLedgerDigest:fixtureLedger.digest,restoredMetadata:[objects[1]],restoredObjects:[objects[1]],controlChecks:[async()=>true]};
test('backup verifier rejects changed database, manifest, and closure ledger separately',async()=>{
 await assert.rejects(verifySyntheticRecovery({...fixtureArgs,databaseBytes:Buffer.from('changed')}),/fingerprint mismatch/);
 await assert.rejects(verifySyntheticRecovery({...fixtureArgs,manifest:{...fixtureManifest.manifest,objects:[]}}),/fingerprint mismatch/);
 await assert.rejects(verifySyntheticRecovery({...fixtureArgs,ledger:createSyntheticClosureLedger([]).ledger}),/Closure ledger fingerprint mismatch/);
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
   create table storage.objects(id int primary key,bucket_id text,name text,owner_id text);
   insert into auth.users values ('${A}'),('${B}');
   insert into public.user_profiles values ('${A}','Synthetic A'),('${B}','Synthetic B');
   insert into public.food_diary_entries values (1,'${A}',120),(2,'${B}',250);
  `);
  for(let i=0;i<objects.length;i++){const o=objects[i];await source.query('insert into storage.objects values ($1,$2,$3,$4)',[i+1,o.bucket,o.path,o.ownerId]);}
  const snapshot=await source.dumpDataDir('gzip');const databaseBytes=new Uint8Array(await snapshot.arrayBuffer());
  const {manifest,digest}=createSyntheticBackupManifest({databaseBytes,objects});
  // Journal is created after the backup, not recovered from it.
  const {ledger,digest:ledgerDigest}=createSyntheticClosureLedger([A]);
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
  assert.deepEqual(result,{scope:'synthetic-only',databaseBackupIntegrity:true,storageObjectsVerified:1,closedAccountsChecked:1,retainedAccountChecks:1,providerRestoreVerified:false,fullErasureVerified:false});
  assert.equal((await source.query('select count(*)::int as n from auth.users')).rows[0].n,2);
  assert.equal((await source.query('select count(*)::int as n from storage.objects')).rows[0].n,2);
  await restored.query('update public.food_diary_entries set calories=999 where user_id=$1',[B]);
  await assert.rejects(verifySyntheticRecovery({...args,restoredMetadata:await metadata(),restoredObjects:[objects[1]]}),/Retained-account verification failed/);
 }finally{await restored?.close();await source.close();}
});
