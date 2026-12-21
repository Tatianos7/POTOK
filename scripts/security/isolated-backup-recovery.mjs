/** Synthetic-only backup recovery verifier. Never connects to a hosted DB,
 * copies production data, performs deletion or claims managed restore. */
import { createHash } from 'node:crypto';
import { inspectAccountLifecycle } from './account-lifecycle-inventory.mjs';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const HEX = /^[0-9a-f]{64}$/;
const BUCKETS = new Set(['measurements-photos','recipe-photos','user-exercise-media']);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const fingerprint = value => sha(JSON.stringify(value));
function requireId(id) { if(typeof id!=='string'||!UUID.test(id)) throw Error('Invalid synthetic owner.'); return id; }
function scope(row) {
  if(!BUCKETS.has(row.bucket)||typeof row.path!=='string'||row.path.length>1024||row.path.includes('\\')||row.path.includes('%')||/[\u0000-\u001f]/.test(row.path)) throw Error('Ambiguous storage scope.');
  const pieces=row.path.split('/');
  if(pieces.some(p=>!p||p==='.'||p==='..'))throw Error('Ambiguous storage scope.');
  const owner=requireId(row.ownerId);
  const embedded = row.bucket==='recipe-photos' && pieces[0]==='user' ? pieces[1] : pieces[0];
  if(embedded!==owner || pieces.length<2)throw Error('Storage owner/path mismatch.');
  if(row.bucket==='recipe-photos' && !/^user\/[0-9a-f-]{36}\/recipes\/[0-9a-f-]{36}\/cover\.jpg$/.test(row.path))throw Error('Unsupported recipe path.');
  return {bucket:row.bucket,path:row.path,ownerId:owner};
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
export function createSyntheticClosureLedger(erasedOwnerIds){
 const ids=[...new Set(erasedOwnerIds.map(requireId))].sort();
 const ledger={version:1,scope:'synthetic-only',erasedOwnerIds:ids};
 return {ledger,digest:fingerprint(ledger)};
}
/** Compare a recovered isolated copy with independently trusted manifests.
 * An operator must provide the closure ledger from OUTSIDE the old backup.
 * Metadata and actual bytes are separate inputs. No paths/content in result. */
export async function verifySyntheticRecovery({db,databaseBytes,manifest,trustedManifestDigest,ledger,trustedLedgerDigest,restoredMetadata,restoredObjects,controlChecks}){
 const m=validatedManifest(manifest);
 if(!HEX.test(trustedManifestDigest??'')||fingerprint(m)!==trustedManifestDigest||sha(bytesOf(databaseBytes))!==m.databaseSha256)
  throw Error('Database backup fingerprint mismatch.');
 if(ledger?.version!==1||ledger.scope!=='synthetic-only'||!Array.isArray(ledger.erasedOwnerIds))throw Error('Independent closure ledger required.');
 const l=createSyntheticClosureLedger(ledger.erasedOwnerIds);
 if(!HEX.test(trustedLedgerDigest??'')||l.digest!==trustedLedgerDigest)throw Error('Closure ledger fingerprint mismatch.');
 const erased=new Set(l.ledger.erasedOwnerIds);
 const expected=m.objects.filter(o=>!erased.has(o.ownerId));
 const actual=sortedUnique(restoredObjects.map(objectDigest));
 const metadata=sortedUnique(restoredMetadata.map(scope));
 if(fingerprint(actual)!==fingerprint(expected)||fingerprint(metadata)!==fingerprint(expected.map(scope)))throw Error('Storage recovery mismatch.');
 for(const owner of erased){
  const inv=await inspectAccountLifecycle(db,owner);
  if(inv.coverageIncomplete||inv.status!=='no_matches_in_inspected_sql_scope'||inv.totals.directMatches!==0||inv.totals.linkedOnlyMatches!==0)throw Error('Removed account reappeared or inspection is incomplete.');
 }
 if(!Array.isArray(controlChecks)||controlChecks.length===0)throw Error('Independent retained-account checks required.');
 for(const verify of controlChecks)if(await verify(db)!==true)throw Error('Retained-account verification failed.');
 return {scope:'synthetic-only',databaseBackupIntegrity:true,storageObjectsVerified:actual.length,closedAccountsChecked:erased.size,retainedAccountChecks:controlChecks.length,providerRestoreVerified:false,fullErasureVerified:false};
}
