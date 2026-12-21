/**
 * Isolated operator-side Storage closure contract. NOT an API, CLI or active
 * deletion worker. It may be connected only after a trusted durable support
 * authorization and complete server write fence have been implemented/reviewed.
 * Deletion uses an exact object key through the Storage API, never SQL rows.
 */
import {createHash} from 'node:crypto';
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const uuid=String.raw`[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}`;
const buckets=['measurements-photos','recipe-photos','user-exercise-media'];
const pathPatterns={
 'measurements-photos': new RegExp(String.raw`^user/(${uuid})/measurements/\d{4}-\d{2}-\d{2}/(?:v2/(?:thumb_)?(?:main|extra)_[1-3]_${uuid}|(?:thumb_)?(?:main|extra)_[1-3])\.jpg$`),
 'recipe-photos':new RegExp(String.raw`^user/(${uuid})/recipes/${uuid}/cover\.jpg$`),
 'user-exercise-media':new RegExp(String.raw`^(${uuid})/${uuid}/${uuid}\.(?:jpg|jpeg|png|webp|mp4|mov)$`),
};
const hex=/^[a-f0-9]{64}$/;
function exactUuid(value){if(typeof value!=='string'||!UUID.test(value))throw Error('erasure_identity_invalid');return value;}
function key(row){return row.bucket+'\0'+row.name;}
function hash(value){return createHash('sha256').update(JSON.stringify(value)).digest('hex');}
function exactOwners(row){return [row.owner,row.owner_id].filter(v=>v!==null&&v!==undefined);}
function belongsByPrefix(row,account){
 const p=typeof row.name==='string'?row.name.toLowerCase().split('/'):[];
 return p[0]===account||(p[0]==='user'&&p[1]===account);
}
/** Trusted DB inventory supplies the union of owner fields and BOTH path layouts;
 * rows with a null/mismatched owner or unknown legacy path ALWAYS need review.
 * Returns actionable exact keys only if every matching candidate is verified.
 * Internal result carries paths, never log it or expose it to customer UI. */
export function planAccountStorage(accountId, rows) {
 const account=exactUuid(accountId);
 if(!Array.isArray(rows)) throw Error('erasure_inventory_invalid');
 const seen=new Set(), items=[],blocked=[];
 for(const row of rows){
  if(!row||typeof row.bucket!=='string'||typeof row.name!=='string')throw Error('erasure_inventory_invalid');
  const owners=exactOwners(row);
  const related=belongsByPrefix(row,account)||owners.some(owner=>typeof owner==='string'&&owner.toLowerCase()===account);
  if(!related)continue;
  const k=key(row);
  if(seen.has(k))throw Error('erasure_inventory_duplicate');
  seen.add(k);
  let reason;
  if(!buckets.includes(row.bucket))reason='unknown_bucket';
  else if(pathPatterns[row.bucket].exec(row.name)?.[1]!==account)reason='unreviewed_path';
  else if(!owners.length||owners.some(owner=>owner!==account))reason='owner_unverified_or_conflict';
  else if(typeof row.id!=='string'||!UUID.test(row.id)||typeof row.version!=='string'||!Number.isFinite(Date.parse(row.version))||new Date(row.version).toISOString()!==row.version)reason='object_identity_unverified';
  if(reason){blocked.push(reason);continue;}
  items.push({bucket:row.bucket,name:row.name,id:row.id,version:row.version});
 }
 items.sort((a,b)=>key(a)<key(b)?-1:key(a)>key(b)?1:0);
 return {items,blocked,planDigest:hash({account,items}),ready:!blocked.length};
}
function requireClosure(closure, keyValue) {
 if(!closure||closure.closureKey!==keyValue||closure.state!=='CLOSING'||closure.supportOwnerVerified!==true||
    closure.explicitDeletionConfirmed!==true||closure.sessionsRevoked!==true||
    closure.completeWriteFenceVerified!==true||closure.syntheticOnly!==true||
    !hex.test(closure.reviewedPlanDigest??'')||!UUID.test(closure.supportCaseId??'')||
    typeof closure.revision!=='string'||!/^\d+$/.test(closure.revision))
  throw Error('erasure_authorization_or_fence_incomplete');
 exactUuid(closure.accountId);
 return closure;
}
function sameClosure(a,b){
 return a.accountId===b.accountId&&a.closureKey===b.closureKey&&a.revision===b.revision&&a.supportCaseId===b.supportCaseId&&a.reviewedPlanDigest===b.reviewedPlanDigest;
}
/** Processes a single synthetic account's Storage step. Only a trusted operator
 * port can supply the durable approved closure, full immutable manifest, fence
 * and cursor. The exact plan is bound to the reviewed SHA; request input is the
 * closure key only. No account erase-complete status is ever returned.
 *
 * Port contracts: inventory and inspectObject are trusted DB/API reads (not the
 * end-user's RLS-filtered listing); inspectObject returns exact IDs/versions, or
 * explicit absent. captureProbe durably records an immediately-before-delete
 * signed URL capability (do not return its value), verifyPersistedProbe reads
 * that probe and proves the OLD URL unavailable with a definitive not-found,
 * never token-expiration/unauthorized alone. storeProbe records before remove.
 * readClosure must re-check the live fence, revocation and support authorization.
 */
export async function processSyntheticErasureStorage(port, closureKey){
 exactUuid(closureKey);
 const original=requireClosure(await port.readClosure(closureKey),closureKey);
 const expected=await port.readReviewedManifest(closureKey);
 if(!Array.isArray(expected))throw Error('erasure_manifest_missing');
 const approved=planAccountStorage(original.accountId,expected);
 if(!approved.ready||approved.planDigest!==original.reviewedPlanDigest||
    approved.items.length!==expected.length)throw Error('erasure_manifest_changed_or_unverified');
 const assertFence=async()=>{
  const latest=requireClosure(await port.readClosure(closureKey),closureKey);
  if(!sameClosure(original,latest))throw Error('erasure_closure_changed');
 };
 const pre=planAccountStorage(original.accountId,await port.inventory(original.accountId));
 const approvedByKey=new Map(approved.items.map(x=>[key(x),x]));
 if(!pre.ready||pre.items.some(x=>JSON.stringify(x)!==JSON.stringify(approvedByKey.get(key(x)))))
  throw Error('erasure_inventory_changed_or_unverified');
 let verified=0;
 for(const item of approved.items){
  await assertFence();
  const actual=await port.inspectObject(item);
  if(actual?.status==='present'){
   if(actual.id!==item.id||actual.version!==item.version)throw Error('erasure_object_replaced');
   if(!(await port.hasPersistedProbe(closureKey,item))){
    if(!(await port.captureAndPersistProbe(closureKey,item)))throw Error('erasure_probe_not_recorded');
   }
   await assertFence();
   const checked=await port.inspectObject(item);
   if(checked?.status!=='present'||checked.id!==item.id||checked.version!==item.version)throw Error('erasure_object_changed_before_remove');
   // Exact one-key deletion within an already verified owner prefix. Do not SQL
   // DELETE storage.objects or operate on a whole bucket/folder.
   await port.removeObject(item);
  } else if(actual?.status!=='absent')throw Error('erasure_storage_readback_inconclusive');
  // Retry may see already absent, but cannot claim success without a durable
  // signed URL probe from before the deletion.
  const after=await port.inspectObject(item);
  if(after?.status!=='absent'||!(await port.hasPersistedProbe(closureKey,item))||
    !(await port.verifyPersistedProbe(closureKey,item)))throw Error('erasure_storage_readback_inconclusive');
  await assertFence();
  if(!(await port.recordVerifiedRemoval(closureKey,item)))throw Error('erasure_removal_receipt_failed');
  verified++;
 }
 await assertFence();
 const remaining=planAccountStorage(original.accountId,await port.inventory(original.accountId));
 if(!remaining.ready||remaining.items.length)throw Error('erasure_inventory_not_empty');
 return {status:'synthetic_storage_cleanup_verified',verifiedObjects:verified,completedErasure:false};
}

/** Actual Supabase Storage API operations for a dedicated local synthetic
 * harness. No hosted URL is accepted; no credentials/config loaded here.
 * The durable closure port supplies these operations and owns all fencing,
 * receipts and encrypted/short-lived probe storage. No API app integration. */
export function createLocalSyntheticStorageOps({client,origin,fetchImpl=globalThis.fetch,now=()=>Date.now()}){
 const base=new URL(origin);
 if(!['http:','https:'].includes(base.protocol)||!['localhost','127.0.0.1','[::1]'].includes(base.hostname)||
    base.username||base.password||base.pathname!=='/'||base.search||base.hash||
    !client||client.supabaseUrl?.replace(/\/$/,'')!==base.origin)throw Error('erasure_storage_local_only');
 function check(item){
  if(!item||!buckets.includes(item.bucket)||!pathPatterns[item.bucket].test(item.name)||!UUID.test(item.id)||!item.version)throw Error('erasure_storage_item_invalid');
 }
 const bucket=item=>client.storage.from(item.bucket);
 function isProbeUrl(url,item){
  try{return url.origin===base.origin&&decodeURIComponent(url.pathname)==='/storage/v1/object/sign/'+item.bucket+'/'+item.name&&Boolean(url.searchParams.get('token'));}
  catch{return false;}
 }
 return {
  async inspectObject(item){
   check(item);
   const split=item.name.lastIndexOf('/'), folder=item.name.slice(0,split), name=item.name.slice(split+1);
   const found=[];
   for(let offset=0;offset<1000;offset+=100){
    const {data,error}=await bucket(item).list(folder,{search:name,limit:100,offset,sortBy:{column:'name',order:'asc'}});
    if(error||!Array.isArray(data)||data.length>100)throw Error('erasure_storage_listing_failed');
    found.push(...data.filter(x=>x.name===name));
    if(data.length<100){
     if(found.length>1)throw Error('erasure_storage_listing_duplicate');
     if(!found.length)return {status:'absent'};
     const row=found[0];
     if(!UUID.test(row.id)||typeof row.updated_at!=='string'||!Number.isFinite(Date.parse(row.updated_at)))throw Error('erasure_storage_listing_id_unverified');
     return {status:'present',id:row.id,version:new Date(row.updated_at).toISOString()};
    }
   }
   throw Error('erasure_storage_listing_incomplete');
  },
  async removeObject(item){
   check(item);
   const {error}=await bucket(item).remove([item.name]);
   if(error)throw Error('erasure_storage_remove_failed');
  },
  async captureProbe(item){
   check(item);
   const ttl=300, started=now();
   const {data,error}=await bucket(item).createSignedUrl(item.name,ttl);
   if(error||!data?.signedUrl)throw Error('erasure_storage_sign_failed');
   const url=new URL(data.signedUrl);
   if(!isProbeUrl(url,item))throw Error('erasure_storage_probe_url_invalid');
   // Verify that this probe actually worked while the object was available.
   // Return capability ONLY to the caller's private durable probe store.
   const resp=await fetchImpl(url,{method:'HEAD',redirect:'error',cache:'no-store'});
   if(!resp.ok)throw Error('erasure_storage_probe_initial_failure');
   return {url:url.href,expiresAt:started+ttl*1000,id:item.id,version:item.version};
  },
  async verifyProbe(probe,item){
   check(item);
   if(!probe?.url||probe.id!==item.id||probe.version!==item.version||!Number.isSafeInteger(probe.expiresAt)||now()>=probe.expiresAt)return false;
   const url=new URL(probe.url);
   if(!isProbeUrl(url,item))return false;
   try{
    const response=await fetchImpl(url,{method:'HEAD',redirect:'error',cache:'no-store'});
    // Do not mistake revoked/expired URL (401/403) or transport errors for
    // absence. If Supabase version returns ambiguous 400, stay incomplete.
    return (response.status===404||response.status===410)&&now()<probe.expiresAt;
   }catch{return false;}
  },
 };
}
