/** Synthetic-only backup recovery verifier. Never connects to a hosted DB,
 * copies production data, performs deletion or claims managed restore. */
import { createHash } from 'node:crypto';
import { readdir, readFile, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { inspectAccountLifecycle } from './account-lifecycle-inventory.mjs';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const HEX = /^[0-9a-f]{64}$/;
const BUCKETS = new Set(['measurements-photos','recipe-photos','user-exercise-media']);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const fingerprint = value => sha(JSON.stringify(value));
function requireId(id) { if(typeof id!=='string'||!UUID.test(id)) throw Error('Invalid synthetic owner.'); return id; }
const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const paths = {
 'measurements-photos': new RegExp(`^user/(${uuid})/measurements/[0-9]{4}-[0-9]{2}-[0-9]{2}/(?:v2/(?:thumb_)?(?:main|extra)_[1-3]_${uuid}|(?:thumb_)?(?:main|extra)_[1-3])[.]jpg$`),
 'recipe-photos': new RegExp(`^user/(${uuid})/recipes/${uuid}/cover(?:_${uuid})?[.]jpg$`),
 'user-exercise-media': new RegExp(`^(${uuid})/${uuid}/${uuid}[.](?:jpg|jpeg|png|webp|mp4|mov)$`),
};
function scope(row) {
 if(!row||!BUCKETS.has(row.bucket)||typeof row.path!=='string')throw Error('Ambiguous storage scope.');
 const owner=requireId(row.ownerId);
 if(paths[row.bucket].exec(row.path)?.[1]!==owner)throw Error('Storage owner/path mismatch.');
 return {bucket:row.bucket,path:row.path,ownerId:owner};
}
/** Enumerate the actual isolated file tree, including unexpected objects.
 * Call only on a fresh synthetic directory created by the local rehearsal. */
export async function readSyntheticRecoveryDirectory(root){
 if(!(await lstat(root)).isDirectory())throw Error('Invalid synthetic recovery directory.');
 const found=[];
 async function walk(parts){
  for(const e of await readdir(join(root,...parts),{withFileTypes:true})){
   const next=[...parts,e.name];
   if(e.isDirectory())await walk(next);
   else if(e.isFile()){
    const [bucket,...pieces]=next,path=pieces.join('/');
    const ownerId=paths[bucket]?.exec(path)?.[1];
    found.push({...scope({bucket,path,ownerId}),bytes:await readFile(join(root,...next))});
   }else throw Error('Unsupported file in synthetic recovery directory.');
  }
 }
 await walk([]);return sortedUnique(found);
}
function bytesOf(x){if(!(x instanceof Uint8Array))throw Error('Missing object bytes.');return x;}
function objectDigest(row) {const s=scope(row);const bytes=bytesOf(row.bytes);return {...s,size:bytes.byteLength,sha256:sha(bytes)};}
function key(row){return row.bucket+'\0'+row.path;}
function sortedUnique(rows){
 const sorted=[...rows].sort((a,b)=>key(a)<key(b)?-1:key(a)>key(b)?1:0);
 if(new Set(sorted.map(key)).size!==sorted.length)throw Error('Duplicate storage object.');
 return sorted;
}
function validatedManifest(manifest){
 if(manifest?.version!==1||manifest.scope!=='synthetic-only'||!HEX.test(manifest.databaseSha256??'')||!Array.isArray(manifest.objects))throw Error('Invalid backup manifest.');
 const objects=sortedUnique(manifest.objects.map(o=>{
   const s=scope(o);
   if(!Number.isSafeInteger(o.size)||o.size<0||!HEX.test(o.sha256??''))throw Error('Invalid object fingerprint.');
   return {...s,size:o.size,sha256:o.sha256};
 }));
 return {version:1,scope:'synthetic-only',databaseSha256:manifest.databaseSha256,objects};
}
export function createSyntheticBackupManifest({databaseBytes,objects}){
 const manifest=validatedManifest({version:1,scope:'synthetic-only',databaseSha256:sha(bytesOf(databaseBytes)),objects:objects.map(objectDigest)});
 return {manifest,digest:fingerprint(manifest)};
}
/** Exact tombstones for a particular backup. Include removals by still-active
 * accounts: an account-only ledger silently resurrects their deleted photos.
 * Digest must be stored outside the backup. No operational journal implied. */
export function createSyntheticClosureLedger(erasedOwnerIds,{backupDigest,deletedObjects=[]}={}){
 if(!HEX.test(backupDigest??'')||!Array.isArray(erasedOwnerIds)||!Array.isArray(deletedObjects))throw Error('Independent backup-bound deletion ledger required.');
 const ids=[...new Set(erasedOwnerIds.map(requireId))].sort();
 const deletions=sortedUnique(deletedObjects.map(o=>{
  const s=scope(o);
  if(!HEX.test(o.sha256??''))throw Error('Invalid deletion fingerprint.');
  return {...s,sha256:o.sha256};
 }));
 const ledger={version:2,scope:'synthetic-only',backupDigest,erasedOwnerIds:ids,deletedObjects:deletions};
 return {ledger,digest:fingerprint(ledger)};
}
async function verifyDatabaseMedia(db,expected){
 // Read back independently from the recovered database, not the caller's
 // manifest or RLS-filtered listing. Unknown or absent owner is a blocker.
 const actual=(await db.query('select bucket_id as bucket,name as path,owner_id::text as "ownerId",owner::text as "legacyOwner" from storage.objects')).rows.map(row=>{
  const ownerId=row.ownerId??row.legacyOwner;
  if((row.ownerId!=null&&row.ownerId!==ownerId)||(row.legacyOwner!=null&&row.legacyOwner!==ownerId))throw Error('Storage metadata owner conflict.');
  return scope({...row,ownerId});
 });
 if(fingerprint(sortedUnique(actual))!==fingerprint(expected.map(scope)))throw Error('Database Storage metadata mismatch.');
 const buckets=(await db.query('select id,public from storage.buckets order by id')).rows;
 if(buckets.length!==BUCKETS.size||buckets.some(b=>!BUCKETS.has(b.id)||b.public!==false))throw Error('Private Storage bucket coverage mismatch.');
 const byKey=new Map(expected.map(o=>[key(o),o]));
 // Every active progress reference (including the thumbnail) must point to
 // the recovered object owned by that account. Legacy null thumbnails allowed.
 const assets=(await db.query('select user_id::text as "ownerId",storage_path,thumb_path from public.measurement_photo_assets')).rows;
 const check=(bucket,path,ownerId)=>{
  const ref=scope({bucket,path,ownerId});
  if(byKey.get(key(ref))?.ownerId!==ownerId)throw Error('Missing or foreign active media reference.');
 };
 for(const a of assets){check('measurements-photos',a.storage_path,a.ownerId);if(a.thumb_path!=null)check('measurements-photos',a.thumb_path,a.ownerId);}
 const recipes=(await db.query(`select id::text,user_id::text as "ownerId",image from public.recipes where image is not null and image<>''`)).rows;
 for(const r of recipes){
  // Inline legacy images are separate DB content; require a distinct
  // retention review instead of claiming this file manifest covers them.
  const prefix=`user/${r.ownerId}/recipes/${r.id}/cover`;
  if(r.image!==prefix+'.jpg'&&!(r.image.startsWith(prefix+'_')&&r.image.endsWith('.jpg')&&UUID.test(r.image.slice(prefix.length+1,-4))))throw Error('Unreviewed recipe media reference.');
  check('recipe-photos',r.image,r.ownerId);
 }
 // An old retirement task may be replayed against a restored asset. A live
 // asset and retired path must never coexist. This is not a deletion worker.
 const retirements=(await db.query('select user_id::text as "ownerId",object_path from public.measurement_photo_retirements')).rows;
 const active=new Set(assets.flatMap(a=>[a.storage_path,a.thumb_path]));
 for(const r of retirements){scope({bucket:'measurements-photos',path:r.object_path,ownerId:r.ownerId});if(active.has(r.object_path))throw Error('Active media already retired.');}
}
/** Compare a recovered isolated copy with independently trusted manifests.
 * An operator must provide the closure ledger from OUTSIDE the old backup.
 * Metadata and actual bytes are separate inputs. No paths/content in result. */
export async function verifySyntheticRecovery({db,databaseBytes,manifest,trustedManifestDigest,ledger,trustedLedgerDigest,restoredMetadata,restoredObjects,controlChecks,approvedClosureMarkers=null}){
 const m=validatedManifest(manifest);
 if(!HEX.test(trustedManifestDigest??'')||fingerprint(m)!==trustedManifestDigest||sha(bytesOf(databaseBytes))!==m.databaseSha256)
  throw Error('Database backup fingerprint mismatch.');
 if(ledger?.version!==2||ledger.scope!=='synthetic-only'||!Array.isArray(ledger.erasedOwnerIds)||!Array.isArray(ledger.deletedObjects)||ledger.backupDigest!==trustedManifestDigest)throw Error('Independent closure ledger required for this backup.');
 const l=createSyntheticClosureLedger(ledger.erasedOwnerIds,{backupDigest:ledger.backupDigest,deletedObjects:ledger.deletedObjects});
 if(!HEX.test(trustedLedgerDigest??'')||l.digest!==trustedLedgerDigest)throw Error('Closure ledger fingerprint mismatch.');
 const erased=new Set(l.ledger.erasedOwnerIds);
 const removed=new Map(l.ledger.deletedObjects.map(o=>[key(o),o]));
 const backupObjects=new Map(m.objects.map(o=>[key(o),o]));
 for(const [k,d] of removed){const saved=backupObjects.get(k);if(saved?.ownerId!==d.ownerId||saved.sha256!==d.sha256)throw Error('Deletion ledger object not in this backup.');}
 for(const d of removed.values())if(d.bucket==='measurements-photos'&&d.path.includes('/v2/')){
  const counterpart=d.path.includes('/v2/thumb_')?d.path.replace('/v2/thumb_','/v2/'):d.path.replace('/v2/','/v2/thumb_');
  const k=key({...d,path:counterpart});
  if(backupObjects.has(k)&&!removed.has(k)&&!erased.has(d.ownerId))throw Error('Incomplete progress photo pair deletion ledger.');
 }
 const expected=m.objects.filter(o=>!erased.has(o.ownerId)&&!removed.has(key(o)));
 const actual=sortedUnique(restoredObjects.map(objectDigest));
 const metadata=sortedUnique(restoredMetadata.map(scope));
 if(fingerprint(actual)!==fingerprint(expected)||fingerprint(metadata)!==fingerprint(expected.map(scope)))throw Error('Storage recovery mismatch.');
 // Only the independently reviewed terminal fence may retain an account ID.
 // No arbitrary table/column exceptions: every marker must exactly bind the
 // external ledger's owner, closure, plan, backup and terminal receipt.
 const markerRelation='potok_closure.retirement_fences_v1';
 const markerOwners=new Set();
 if(approvedClosureMarkers!==null){
  if(!Array.isArray(approvedClosureMarkers)||approvedClosureMarkers.length!==erased.size)throw Error('Independent retirement marker coverage mismatch.');
  await db.query('begin isolation level repeatable read read only');
  try{
   await db.query('set local row_security=off');
   const rows=(await db.query('select account_id::text as "accountId",closure_key::text as "closureKey",plan_digest as "planDigest",backup_ledger_digest as "ledgerDigest",authorization_digest as "authorizationDigest",closure_receipt_digest as "receiptDigest",state,revision from potok_closure.retirement_fences_v1')).rows;
   if(rows.length!==erased.size)throw Error('Independent retirement marker coverage mismatch.');
   for(const expected of approvedClosureMarkers){
    const found=rows.find(r=>r.accountId===expected.accountId);
    if(!erased.has(expected.accountId)||markerOwners.has(expected.accountId)||found?.state!=='VERIFIED'||!(Number(found.revision)>=1)||['closureKey','planDigest','ledgerDigest','authorizationDigest','receiptDigest'].some(k=>found[k]!==expected[k]))throw Error('Independent retirement marker binding mismatch.');
    markerOwners.add(expected.accountId);
   }
  }finally{await db.query('rollback');}
 }
 for(const owner of erased){
  const inv=await inspectAccountLifecycle(db,owner);
  const exception=markerOwners.has(owner)?1:0;
  if(inv.coverageIncomplete||inv.totals.directMatches!==exception||inv.totals.linkedOnlyMatches!==0||
    inv.relations.some(r=>r.directMatches!==((exception&&r.relation===markerRelation)?1:0)||r.linkedOnlyMatches!==0))throw Error('Removed account reappeared or inspection is incomplete.');
 }
 await db.query('begin isolation level repeatable read read only');
 try{await db.query('set local row_security=off');await verifyDatabaseMedia(db,expected);}finally{await db.query('rollback');}
 if(!Array.isArray(controlChecks)||controlChecks.length===0)throw Error('Independent retained-account checks required.');
 for(const verify of controlChecks)if(await verify(db)!==true)throw Error('Retained-account verification failed.');
 return {scope:'synthetic-only',databaseBackupIntegrity:true,storageObjectsVerified:actual.length,deletedObjectsChecked:removed.size,closedAccountsChecked:erased.size,retainedAccountChecks:controlChecks.length,providerRestoreVerified:false,fullErasureVerified:false};
}
