/**
 * Candidate, isolated rehearsal only. No Supabase credentials, network,
 * production migration, or authorization. The future operator must supply
 * an owner-bound, complete and quiesced inventory plus independently checked
 * hashes of actual bytes. No object is erased or relinked by this planner.
 */
import {createHash} from 'node:crypto';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const HEX=/^[0-9a-f]{64}$/;
const SLOT=/^(main|extra)_[1-3]$/;
const BUCKETS=new Set(['measurements-photos','recipe-photos','user-exercise-media']);
const SHA=v=>createHash('sha256').update(v).digest('hex');
const isUuid=v=>typeof v==='string'&&UUID.test(v);
const hash=v=>typeof v==='string'&&HEX.test(v);
const key=(bucket,path)=>bucket+'\0'+path;
const slotKey=(day,slot)=>day+'\0'+slot;
const exact=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const stable=v=>JSON.stringify(v);
export function strictLegacyDay(day,date){
 const parse=v=>{
  if(v===null||v===undefined||v==='')return null;
  if(typeof v!=='string')throw Error('invalid_legacy_date');
  const ru=/^(\d{2})\.(\d{2})\.(\d{4})$/.exec(v);
  const x=ru?ru[3]+'-'+ru[2]+'-'+ru[1]:v;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(x))throw Error('invalid_legacy_date');
  const t=new Date(x+'T00:00:00.000Z');
  if(!Number.isFinite(t.getTime())||t.toISOString().slice(0,10)!==x)throw Error('invalid_legacy_date');
  return x;
 };
 const a=parse(day),b=parse(date);
 if(a&&b&&a!==b)throw Error('conflicting_legacy_date');
 return a??b;
}
function versionId(run,material){
 const h=SHA(run+'\0'+material);
 return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20,32);
}
function enumOwner(path,bucket){
 const p=typeof path==='string'?path.split('/'):[];
 return bucket==='user-exercise-media'?p[0]:(p[0]==='user'?p[1]:null);
}
function matchesPath(r){
 if(r.bucket==='measurements-photos'){
  if(!SLOT.test(r.slot??'')||!r.day||strictLegacyDay(r.day,null)!==r.day||!['original','thumb'].includes(r.variant))return false;
  const prefix='user/'+r.owner+'/measurements/'+r.day+'/',slot=(r.variant==='thumb'?'thumb_':'')+r.slot;
  if(r.path===prefix+slot+'.jpg')return true;
  return r.path.startsWith(prefix+'v2/'+slot+'_')&&r.path.endsWith('.jpg')&&isUuid(r.path.slice((prefix+'v2/'+slot+'_').length,-4));
 }
 if(r.bucket==='recipe-photos')return isUuid(r.recipeId)&&r.path==='user/'+r.owner+'/recipes/'+r.recipeId+'/cover.jpg';
 if(r.bucket==='user-exercise-media'){
  if(!isUuid(r.exerciseId)||!isUuid(r.workoutEntryId)||!r.workoutBindingVerified)return false;
  const p=r.path.split('/'),m=/^([0-9a-f-]+)\.(jpg|jpeg|png|webp|mp4|mov)$/.exec(p[2]??'');
  return p.length===3&&p[0]===r.owner&&p[1]===r.exerciseId&&!!m&&isUuid(m[1])&&
    (r.fileType==='image'?['jpg','jpeg','png','webp'].includes(m[2]):r.fileType==='video'&&['mp4','mov'].includes(m[2]));
 }
 return false;
}
function validObject(o,owner){
 return o&&isUuid(o.id)&&typeof o.version==='string'&&o.version.length>0&&
  (o.owner===owner||o.ownerId===owner)&&(o.owner===null||o.owner===undefined||o.owner===owner)&&(o.ownerId===null||o.ownerId===undefined||o.ownerId===owner)&&!o.archived&&!o.deleteMarker&&
  hash(o.sha256)&&Number.isSafeInteger(o.bytes)&&o.bytes>=4&&o.bytes<=52428800&&typeof o.mime==='string';
}
function mimeAgrees(r,o){
 if(r.bucket==='measurements-photos')return o.mime==='image/jpeg'&&o.bytes<=10485760;
 if(r.bucket==='recipe-photos')return ['image/jpeg','image/png','image/webp'].includes(o.mime)&&o.bytes<=5242880;
 const ext=r.path.split('.').at(-1);
 return ({jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',mp4:'video/mp4',mov:'video/quicktime'})[ext]===o.mime&&o.bytes<=(r.fileType==='image'?10485760:52428800);
}
function destination(r,run,o){
 const id=versionId(run,r.bucket+'\0'+r.path+'\0'+o.id+'\0'+o.version+'\0'+o.sha256);
 if(r.bucket==='measurements-photos')return 'user/'+r.owner+'/measurements/'+r.day+'/v2/'+(r.variant==='thumb'?'thumb_':'')+r.slot+'_'+id+'.jpg';
 // Proposed versioned recipe format is NOT yet supported by the live client or policies.
 if(r.bucket==='recipe-photos')return 'user/'+r.owner+'/recipes/'+r.recipeId+'/cover_'+id+'.jpg';
 return r.owner+'/'+r.exerciseId+'/'+id+'.'+r.path.split('.').at(-1);
}
export function planPrivateMediaCutover(input){
 const {owner,run,legacy=[],references=[],objects=[],deletions=[],inventoryComplete=false}=input;
 if(!isUuid(owner)||!isUuid(run)||owner===run||![legacy,references,objects,deletions].every(Array.isArray))throw Error('cutover_scope_invalid');
 const blockers=[],moves=[],legacyMoves=[],undatedMoves=[],preserve=[],ownObjects=new Map(),claimed=new Set();
 const block=(code,ref)=>blockers.push({code,ref:String(ref??'')});
 if(!inventoryComplete)block('inventory_not_complete');
 for(const o of objects){
  if(o.owner!==owner&&o.ownerId!==owner&&enumOwner(o.path,o.bucket)!==owner)continue;
  const k=key(o.bucket,o.path);
  if(ownObjects.has(k)){block('object_key_duplicate',k);continue;}
  ownObjects.set(k,o);
  if(!BUCKETS.has(o.bucket)||enumOwner(o.path,o.bucket)!==owner||!validObject(o,owner)){
   block('object_owner_or_bytes_unverified',k);preserve.push(k);
  }
 }
 const canonical=new Map();
 for(const r of references){
  if(r.owner!==owner&&enumOwner(r.path,r.bucket)!==owner)continue;
  const k=key(r.bucket,r.path);
  let layout=false;try{layout=matchesPath(r);}catch{}
  if(r.owner!==owner||!isUuid(r.id)||!r.path||!layout){block('reference_owner_or_layout_unverified',k);preserve.push(k);continue;}
  if(claimed.has(k)){block('reference_duplicate',k);preserve.push(k);continue;}
  claimed.add(k);
  const o=ownObjects.get(k);
  if(!validObject(o,owner)||!mimeAgrees(r,o)){block('reference_bytes_unverified',k);preserve.push(k);continue;}
  if(r.bucket==='measurements-photos'){
   const sk=slotKey(r.day,r.slot);
   const p=canonical.get(sk)??{id:r.id};
   if(p.id!==r.id)block('canonical_album_row_conflict',sk);
   if(p[r.variant])block('canonical_slot_duplicate',sk);
   p[r.variant]=o.sha256;canonical.set(sk,p);
  }
  const to=destination(r,run,o);
  if(to===r.path||ownObjects.has(key(r.bucket,to))){block('destination_collision',k);preserve.push(k);continue;}
  moves.push({referenceId:r.id,pointer:r.bucket==='measurements-photos'?(r.variant==='thumb'?'thumb_path':'storage_path'):r.bucket==='recipe-photos'?'image':'file_path',bucket:r.bucket,owner,from:r.path,to,objectId:o.id,version:o.version,sha256:o.sha256,bytes:o.bytes,mime:o.mime,requiresVersionedRecipeSupport:r.bucket==='recipe-photos'});
 }
 for(const [k,v] of canonical)if(!v.original||!v.thumb)block('canonical_album_pair_incomplete',k);
 for(const [k,o] of ownObjects)if(!claimed.has(k)){block('unlinked_storage_preserve',k);preserve.push(k);}
 // No inference from timestamps, filename or similar images. A current row
 // without a date may only use a unique identical dated source for this owner/slot.
 const normalized=[];
 for(const l of legacy){
  if(l.owner!==owner)continue;
  if(!['user_measurements','measurement_history','measurement_photo_history'].includes(l.source)||
    typeof l.rowId!=='string'||!l.rowId||!SLOT.test(l.slot??'')||!hash(l.sha256)||!hash(l.sourceRevision)||
    !['image/jpeg','image/png','image/webp'].includes(l.mime)){
   block('legacy_source_unverified',l.rowId);continue;
  }
  let day;try{day=strictLegacyDay(l.day,l.date);}catch{block('legacy_date_invalid',l.rowId);continue;}
  if(l.source==='user_measurements'&&day){block('current_date_not_authoritative',l.rowId);continue;}
  normalized.push({...l,day});
 }
 for(const l of normalized.filter(x=>!x.day)){
  if(l.source!=='user_measurements'){block('legacy_history_missing_date',l.rowId);continue;}
  const dates=[...new Set(normalized.filter(x=>x.day&&x.slot===l.slot&&x.sha256===l.sha256&&x.mime===l.mime).map(x=>x.day))];
  if(dates.length===0){
   // An owner-approved separate undated archive, not a calendar entry.
   // Preserve only a single unambiguous current slot. Deletion evidence or
   // competing source data is not allowed to be silently resurrected.
   if(!hash(l.sourceValueSha256)){block('legacy_undated_source_value_unverified',l.rowId);continue;}
   if(normalized.filter(x=>x.source==='user_measurements'&&x.slot===l.slot).length!==1
     ||deletions.some(d=>d.owner===owner&&(d.slot===undefined||d.slot===l.slot))){
    block('legacy_undated_source_or_deletion_conflict',l.rowId);continue;
   }
   undatedMoves.push({archiveId:versionId(run,owner+'\0undated\0'+l.slot+'\0'+l.sha256),
    owner,day:null,slot:l.slot,label:'Без даты',sha256:l.sha256,mime:l.mime,
    source:{source:l.source,rowId:l.rowId,sourceRevision:l.sourceRevision,sourceValueSha256:l.sourceValueSha256,slot:l.slot},
    needsLosslessArchive:true});
   continue;
  }
  if(dates.length!==1){block('legacy_date_ambiguous',l.rowId);continue;}
  l.day=dates[0];
 }
 const groups=new Map();
 for(const l of normalized.filter(x=>x.day)){
  const k=slotKey(l.day,l.slot);const a=groups.get(k)??[];a.push(l);groups.set(k,a);
 }
 for(const [k,rows] of groups){
  const first=rows[0];
  if(rows.some(x=>x.sha256!==first.sha256||x.mime!==first.mime)){block('legacy_slot_conflict',k);continue;}
  if(deletions.some(d=>d.owner===owner&&d.day===first.day&&(d.slot===undefined||d.slot===first.slot))){block('legacy_deleted_slot_preserve_no_resurrection',k);continue;}
  const c=canonical.get(k);
  if(c&&c.original!==first.sha256){block('legacy_canonical_conflict',k);continue;}
  if(!c&&first.mime!=='image/jpeg'){block('legacy_format_requires_lossless_support',k);continue;}
  if(c&&c.original===first.sha256&&!c.thumb){block('canonical_thumbnail_unverified',k);continue;}
  legacyMoves.push({day:first.day,slot:first.slot,sha256:first.sha256,mime:first.mime,alreadyCanonical:!!c,
    sources:rows.map(x=>({source:x.source,rowId:x.rowId,sourceRevision:x.sourceRevision,slot:x.slot})).sort((a,b)=>stable(a).localeCompare(stable(b))),
    needsVerifiedThumbnail:!c});
 }
 moves.sort((a,b)=>stable(a).localeCompare(stable(b)));legacyMoves.sort((a,b)=>stable(a).localeCompare(stable(b)));
 blockers.sort((a,b)=>stable(a).localeCompare(stable(b)));
 undatedMoves.sort((a,b)=>stable(a).localeCompare(stable(b)));
 const manifest={owner,run,moves,legacyMoves,undatedMoves,blockers,preserve:[...new Set(preserve)].sort()};
 return {...manifest,digest:SHA(stable(manifest)),readyForRehearsal:blockers.length===0,productionAllowed:false};
}
/** A release gate, not permission to deploy. No version string supplied by the
 * client is proof. No fallback on unknown/revoked enrollment, and no global
 * activation of the Stage-only flags. */
export function privateMediaReleaseGate({plan,proof,serverState}){
 const gaps=[];
 if(!plan?.readyForRehearsal||plan.blockers.length)gaps.push('inventory_unresolved');
 if(!proof||proof.owner!==plan?.owner||proof.manifestDigest!==plan?.digest)gaps.push('proof_not_bound');
 for(const field of ['canonicalAccountStateInstalled','allCopiesByteVerified','metadataCASVerified','legacyInlineReconciled','ownerWriteFenceVerified','oldAccessInvalidated','newClientActualDeviceVerified','oldClientUpgradePathVerified','versionedRecipeSupportVerified','productionRecoveryVerified','serverEnrollmentReviewed']){
  if(proof?.[field]!==true)gaps.push(field);
 }
 if(plan?.undatedMoves?.length){
  for(const field of ['undatedArchiveLosslessAndVisibleVerified','undatedArchiveErasureAndRecoveryVerified'])if(proof?.[field]!==true)gaps.push(field);
 }
 if(plan?.moves?.some(m=>m.requiresVersionedRecipeSupport)&&proof?.recipePhysicalRetirementVerified!==true)gaps.push('recipePhysicalRetirementVerified');
 if(serverState!=='eligible')gaps.push('server_state_not_eligible');
 return {eligible:gaps.length===0,gaps,productionAllowed:false};
}
export function choosePrivateMediaMode(state){
 if(state==='legacy')return 'legacy'; // only explicit living server state before enrollment
 if(state==='protected')return 'protected';
 return 'unavailable'; // missing, revoked, inconsistent or network failure never fallback
}
/** Exact immutable source identity before copy and CAS, no destructive action.
 * Durable adapter must persist copy receipt and transactionally compare the
 * prior source version + owner binding before linking. Retire only afterward
 * with separate approvals, independently tested old-URL invalidation and
 * managed backup/restore. Local rehearsal can exercise this with actual bytes. */
async function requireSwitchFence(port,plan){
 const f=await port.readSwitchFence?.(plan.digest);
 if(!f||f.owner!==plan.owner||f.digest!==plan.digest||f.state!=='QUIESCED'||
   f.oldClientTransitionVerified!==true||f.newReadsPrepared!==true||f.writesFenced!==true)
  throw Error('cutover_switch_fence_missing');
}
export async function rehearseMediaMove(port,plan,move){
 if(move?.bucket==='measurements-photos')throw Error('cutover_measurement_pair_required');
 if(!plan?.readyForRehearsal||!plan.moves.some(x=>exact(x,move))||!hash(plan.digest)||port?.syntheticOnly!==true)throw Error('cutover_rehearsal_only');
 const before=await port.readLink(move.referenceId,move.from);
 const old=await port.inspect(move.bucket,move.from);
 const verified=o=>o&&o.owner===move.owner&&o.id===move.objectId&&o.version===move.version&&o.sha256===move.sha256&&o.bytes===move.bytes&&o.mime===move.mime;
 const goodCopy=o=>o&&o.owner===move.owner&&isUuid(o.id)&&o.id!==move.objectId&&typeof o.version==='string'&&o.version.length>0&&o.sha256===move.sha256&&o.bytes===move.bytes&&o.mime===move.mime;
 if(!verified(old))throw Error('cutover_source_drift');
 let receipt=await port.readReceipt(plan.digest,move);
 if(receipt&&receipt.target!==move.to)throw Error('cutover_receipt_drift');
 if(!receipt){
  if(!before||before.owner!==move.owner||before.path!==move.from)throw Error('cutover_reference_drift');
  if(await port.inspect(move.bucket,move.to))throw Error('cutover_unreviewed_target_exists');
  await port.reserve(plan.digest,move); // durable reservation before copy
  receipt=await port.readReceipt(plan.digest,move);
 }
 let target=await port.inspect(move.bucket,move.to);
 if(!target){if(receipt.stage!=='reserved')throw Error('cutover_verified_copy_missing');await port.copyExclusive(move);target=await port.inspect(move.bucket,move.to);}
 if(receipt.stage!=='reserved'&&(receipt.targetId!==target.id||receipt.targetVersion!==target.version))throw Error('cutover_target_identity_changed');
 if(!goodCopy(target)||!verified(await port.inspect(move.bucket,move.from)))throw Error('cutover_copy_or_source_drift');
 await port.recordVerifiedCopy(plan.digest,move,target);
 const current=await port.readLink(move.referenceId,move.from);
 if(!current||current.owner!==move.owner)throw Error('cutover_reference_drift');
 if(current.path!==move.to){
  await requireSwitchFence(port,plan);
  if(current.path!==move.from||!await port.swapCAS(plan.digest,move,target))throw Error('cutover_compare_and_swap_failed');
 }
 const final=await port.readLink(move.referenceId,move.to),finalObject=await port.inspect(move.bucket,move.to);
 if(!final||final.owner!==move.owner||final.path!==move.to||!goodCopy(finalObject)||finalObject.id!==target.id||finalObject.version!==target.version)throw Error('cutover_readback_failed');
 await port.recordLinked(plan.digest,move);
 return {status:'synthetic_copy_and_link_verified',oldRetained:true,productionAllowed:false};
}

/** One measurement asset row has two pointers. The pair is never switched by
 * individual calls. Actual CAS must check both source objects and both old
 * pointers, under the same owner-bound transaction/album revision. */
export async function rehearseMeasurementPair(port,plan,referenceId){
 if(!plan?.readyForRehearsal||!isUuid(referenceId)||port?.syntheticOnly!==true)throw Error('cutover_pair_rehearsal_only');
 const moves=plan.moves.filter(m=>m.referenceId===referenceId&&m.bucket==='measurements-photos');
 const orig=moves.find(m=>m.pointer==='storage_path'),thumb=moves.find(m=>m.pointer==='thumb_path');
 if(moves.length!==2||!orig||!thumb||orig.owner!==thumb.owner||orig.from===thumb.from||orig.to===thumb.to)throw Error('cutover_pair_scope_invalid');
 const pair=[orig,thumb],good=(o,m)=>o&&o.owner===m.owner&&o.sha256===m.sha256&&o.bytes===m.bytes&&o.mime===m.mime&&isUuid(o.id)&&typeof o.version==='string'&&o.version.length>0;
 const sourceGood=(o,m)=>good(o,m)&&o.id===m.objectId&&o.version===m.version;
 const oldPair=row=>row?.owner===orig.owner&&row.storage_path===orig.from&&row.thumb_path===thumb.from;
 const newPair=row=>row?.owner===orig.owner&&row.storage_path===orig.to&&row.thumb_path===thumb.to;
 const start=await port.readPair(referenceId);
 if(!oldPair(start)&&!newPair(start))throw Error('cutover_pair_metadata_conflict');
 const targets=[];
 for(const m of pair){
  if(!sourceGood(await port.inspect(m.bucket,m.from),m))throw Error('cutover_pair_source_drift');
  let rec=await port.readReceipt(plan.digest,m);
  if(!rec){
   if(!oldPair(start)||await port.inspect(m.bucket,m.to))throw Error('cutover_pair_unreserved_target');
   await port.reserve(plan.digest,m);rec=await port.readReceipt(plan.digest,m);
  }
  if(rec.target!==m.to)throw Error('cutover_pair_receipt_conflict');
  let target=await port.inspect(m.bucket,m.to);
  if(!target){if(rec.stage!=='reserved')throw Error('cutover_pair_target_missing');await port.copyExclusive(m);target=await port.inspect(m.bucket,m.to);}
  if(!good(target,m)||target.id===m.objectId||rec.stage!=='reserved'&&(rec.targetId!==target.id||rec.targetVersion!==target.version))throw Error('cutover_pair_target_drift');
  await port.recordVerifiedCopy(plan.digest,m,target);targets.push(target);
 }
 for(const m of pair)if(!sourceGood(await port.inspect(m.bucket,m.from),m))throw Error('cutover_pair_source_drift');
 const current=await port.readPair(referenceId);
 if(!newPair(current)){
  await requireSwitchFence(port,plan);
  if(!oldPair(current)||current.revision!==start.revision||!await port.swapPairCAS(plan.digest,pair,targets,current.revision))throw Error('cutover_pair_compare_and_swap_failed');
 }
 if(!newPair(await port.readPair(referenceId)))throw Error('cutover_pair_readback_failed');
 for(let i=0;i<2;i++){
  const m=pair[i],actual=await port.inspect(m.bucket,m.to);
  if(!good(actual,m)||actual.id!==targets[i].id||actual.version!==targets[i].version)throw Error('cutover_pair_target_changed');
  await port.recordLinked(plan.digest,m);
 }
 return {status:'synthetic_pair_copy_and_link_verified',oldRetained:true,productionAllowed:false};
}
