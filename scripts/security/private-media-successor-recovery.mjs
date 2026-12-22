/** Synthetic-only successor recovery verification. A database backup contains
 * metadata and inline/archive bytes, NOT Storage object bytes. Keep encrypted
 * snapshot plus separately witnessed deletion ledger outside the source DB.
 * No hosted connection, credentials, actual migration or release authorization. */
import {createHash,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const HEX=/^[0-9a-f]{64}$/;
const buckets=new Set(['measurements-photos','recipe-photos','user-exercise-media']);
const sha=x=>createHash('sha256').update(x).digest('hex');
const fingerprint=x=>sha(JSON.stringify(x));
const ensure=(ok,code)=>{if(!ok)throw Error(code);};
const key=x=>x.bucket+'\0'+x.path;
const sorted=(rows,k)=>[...rows].sort((a,b)=>k(a).localeCompare(k(b)));
function unique(rows,k,code){ensure(new Set(rows.map(k)).size===rows.length,code);return sorted(rows,k);}
const bytes=x=>{ensure(x instanceof Uint8Array,'missing_bytes');return Buffer.from(x);};
function pathValid(bucket,path){return buckets.has(bucket)&&typeof path==='string'&&path.length>0&&path.length<=512&&path.split('/').every(x=>x&&x!=='.'&&x!=='..'&&!/[\\\x00-\x1f]/.test(x));}
function linkPath(r){
 if(!UUID.test(r.owner)||!pathValid(r.bucket,r.path))return false;
 if(r.bucket==='measurements-photos')return r.path.startsWith('user/'+r.owner+'/measurements/')&&/\/\d{4}-\d{2}-\d{2}\/(?:v2\/)?(?:thumb_)?(?:main|extra)_[1-3](?:_[0-9a-f-]{36})?\.jpg$/.test(r.path);
 if(r.bucket==='recipe-photos'){const p='user/'+r.owner+'/recipes/'+r.rowId+'/cover';return UUID.test(r.rowId)&&(r.path===p+'.jpg'||(r.path.startsWith(p+'_')&&r.path.endsWith('.jpg')&&UUID.test(r.path.slice(p.length+1,-4))));}
 const p=r.path.split('/');return p.length===3&&p[0]===r.owner&&p[1]===r.exerciseId&&UUID.test(p[2].split('.')[0])&&/\.(jpg|jpeg|png|webp|mp4|mov)$/.test(p[2]);
}
async function inspect(db,objects){
 const metadata=(await db.query("select id::text,bucket_id bucket,name path,owner::text owner,owner_id,version from storage.objects where bucket_id in ('measurements-photos','recipe-photos','user-exercise-media') order by bucket_id,name")).rows;
 const refs=(await db.query(`select id::text "rowId",user_id::text owner,'measurements-photos' bucket,storage_path path,'original' kind,null::text "exerciseId",null::text "workoutEntryId",true binding from public.measurement_photo_assets
 union all select id::text,user_id::text,'measurements-photos',thumb_path,'thumb',null,null,true from public.measurement_photo_assets where thumb_path is not null
 union all select id::text,user_id::text,'recipe-photos',image,'recipe',null,null,true from public.recipes where image is not null and image<>''
 union all select m.id::text,m.user_id::text,'user-exercise-media',m.file_path,'exercise',m.exercise_id::text,m.workout_entry_id::text,(d.user_id=m.user_id and e.exercise_id=m.exercise_id) is true from public.user_exercise_media m left join public.workout_entries e on e.id=m.workout_entry_id left join public.workout_days d on d.id=e.workout_day_id`)).rows;
 const references=unique(refs,key,'duplicate_reference');
 const refMap=new Map(references.map(r=>[key(r),r]));
 const all=unique(objects.map(o=>{ensure(pathValid(o.bucket,o.path),'unknown_storage_key');return {bucket:o.bucket,path:o.path,size:bytes(o.bytes).length,sha256:sha(bytes(o.bytes))};}),key,'duplicate_bytes');
 const byKey=new Map(all.map(x=>[key(x),x]));
 const records=unique(metadata.map(m=>{
  ensure(pathValid(m.bucket,m.path)&&UUID.test(m.id)&&typeof m.version==='string'&&m.version,'invalid_metadata');
  const o=byKey.get(key(m)),r=refMap.get(key(m));ensure(o,'metadata_without_bytes');
  if(r)ensure(linkPath(r)&&(m.owner===null||m.owner===r.owner)&&(m.owner_id===null||m.owner_id===r.owner)&&(m.owner!==null||m.owner_id!==null),'linked_owner_mismatch');
  return {...o,id:m.id,version:m.version,owner:m.owner,ownerId:m.owner_id,linked:!!r,binding:r?.binding??false};
 }),key,'duplicate_metadata');
 ensure(records.length===all.length,'bytes_without_metadata');
 for(const r of references)ensure(byKey.has(key(r)),'reference_without_bytes');
 const archiveRows=(await db.query("select id::text,account_id::text owner,slot,mime,encode(original_bytes,'hex') as bytes,source_revision,byte_digest,source_retired from potok_closure.undated_progress_archive_v1")).rows;
 const archives=unique(archiveRows.map(a=>{
  const raw=Buffer.from(a.bytes,'hex');
  ensure(UUID.test(a.id)&&UUID.test(a.owner)&&/^(main|extra)_[1-3]$/.test(a.slot)&&HEX.test(a.source_revision)&&HEX.test(a.byte_digest)&&sha(raw)===a.byte_digest,'archive_bytes_mismatch');
  return {id:a.id,owner:a.owner,slot:a.slot,mime:a.mime,sourceRevision:a.source_revision,sha256:a.byte_digest,size:raw.length,sourceRetired:a.source_retired,day:null};
 }),x=>x.id,'duplicate_archive');
 const inline=(await db.query(`select 'current' src,user_id::text owner,photos,additional_photos,null::text as "day" from public.user_measurements union all select 'history',user_id::text,photos,additional_photos,date::text from public.measurement_history union all select 'photo_history',user_id::text,photos,additional_photos,date::text from public.measurement_photo_history`)).rows.flatMap(row=>['photos','additional_photos'].flatMap(kind=>{ensure(Array.isArray(row[kind]),'invalid_inline_array');return row[kind].flatMap((value,i)=>value?[{src:row.src,owner:row.owner,day:row.day,slot:kind+':'+i,sha256:sha(String(value)),byteDigest:typeof value==='string'&&/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)?sha(Buffer.from(value.split(',')[1],'base64')):null}]:[]);}));
 const users=(await db.query('select id::text from auth.users order by id')).rows.map(x=>x.id);
 const sessions=(await db.query('select id::text,user_id::text from auth.sessions order by id')).rows;
 // Independent control data: verify retained nutrition records too.
 const diary=(await db.query('select id::text,user_id::text owner,calories::text from public.food_diary_entries order by id')).rows;
 return {records,references,archives,inline:sorted(inline,x=>JSON.stringify(x)),users,sessions,diary};
}
export async function syntheticSuccessorManifest({db,databaseBytes,objects}){
 const inventory=await inspect(db,objects);
 return {scope:'synthetic-successor-recovery-v2',databaseSha256:sha(bytes(databaseBytes)),...inventory};
}
export function sealSyntheticSuccessorCheckpoint({manifest,databaseBytes,objects,keyBytes}){
 const secret=bytes(keyBytes);ensure(secret.length===32,'invalid_backup_key');
 const digest=fingerprint(manifest);ensure(manifest.scope==='synthetic-successor-recovery-v2'&&sha(bytes(databaseBytes))===manifest.databaseSha256,'manifest_binding');
 const serialized=JSON.stringify({manifest,database:bytes(databaseBytes).toString('base64'),objects:objects.map(o=>({bucket:o.bucket,path:o.path,data:bytes(o.bytes).toString('base64')}))});
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',secret,iv);cipher.setAAD(Buffer.from(digest));
 const encrypted=Buffer.concat([cipher.update(serialized,'utf8'),cipher.final()]);
 return {digest,envelope:{iv:iv.toString('hex'),tag:cipher.getAuthTag().toString('hex'),ciphertext:encrypted.toString('base64')}};
}
export function openSyntheticSuccessorCheckpoint(envelope,keyBytes,trustedDigest){
 ensure(HEX.test(trustedDigest),'independent_manifest_required');
 const decipher=createDecipheriv('aes-256-gcm',bytes(keyBytes),Buffer.from(envelope.iv,'hex'));decipher.setAAD(Buffer.from(trustedDigest));decipher.setAuthTag(Buffer.from(envelope.tag,'hex'));
 const result=JSON.parse(Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext,'base64')),decipher.final()]).toString('utf8'));
 ensure(fingerprint(result.manifest)===trustedDigest&&result.manifest.scope==='synthetic-successor-recovery-v2','manifest_binding');
 const databaseBytes=Buffer.from(result.database,'base64');ensure(sha(databaseBytes)===result.manifest.databaseSha256,'database_bytes_mismatch');
 const objects=result.objects.map(o=>({bucket:o.bucket,path:o.path,bytes:Buffer.from(o.data,'base64')}));
 const digests=unique(objects.map(o=>({bucket:o.bucket,path:o.path,size:o.bytes.length,sha256:sha(o.bytes)})),key,'duplicate_bytes');
 ensure(fingerprint(digests)===fingerprint(result.manifest.records.map(({bucket,path,size,sha256})=>({bucket,path,size,sha256}))),'checkpoint_object_bytes_mismatch');
 return {manifest:result.manifest,databaseBytes,objects};
}
/** A stale backup must never silently resurrect a deleted original/thumbnail,
 * versioned recipe or undated archive. Independent journal's latest head is
 * required. Call only while target isolated; any unrecorded post-snapshot
 * write needs a fresh checkpoint or complete replay, not an optimistic restore.
 */
export async function verifySyntheticSuccessorRestore({db,databaseBytes,manifest,trustedDigest,objects,journal,trustedHead,completeReconciliation=false}){
 ensure(fingerprint(manifest)===trustedDigest&&sha(bytes(databaseBytes))===manifest.databaseSha256,'independent_checkpoint_mismatch');
 const events=journal.readVerified(trustedHead);
 ensure([...events.closures.values()].every(x=>x.receipt)&&[...events.photos.values()].every(x=>x.receipt)&&[...events.archives.values()].every(x=>x.receipt),'unfinished_deletion');
 const erased=new Set([...events.closures.values()].map(x=>x.intent.accountId));
 const removed=new Set();
 for(const event of events.photos.values())for(const o of event.receipt.objects){
  const m=manifest.records.find(x=>key(x)===key(o));
  if(!m)continue;
  ensure((m.ownerId??m.owner)===o.ownerId&&m.sha256===o.sha256,'object_version_ambiguous');removed.add(key(m));
 }
 const deletedArchives=new Set();
 for(const a of events.archives.values()){
  const m=manifest.archives.find(x=>x.id===a.receipt.archiveId);
  if(!m){ensure(!manifest.inline.some(x=>x.owner===a.receipt.accountId&&(x.sha256===a.receipt.sourceRevision||x.byteDigest===a.receipt.byteDigest)),'old_inline_would_resurrect_deleted_archive');continue;}
  ensure(m.owner===a.receipt.accountId&&m.sourceRevision===a.receipt.sourceRevision&&m.sha256===a.receipt.byteDigest,'archive_version_ambiguous');
  deletedArchives.add(m.id);
 }
 for(const r of manifest.references.filter(x=>x.bucket==='measurements-photos'&&removed.has(key(x)))){
  for(const other of manifest.references.filter(x=>x.rowId===r.rowId&&x.bucket===r.bucket))
   ensure(removed.has(key(other))||erased.has(other.owner),'incomplete_measurement_pair');
 }
 const expected={
  records:manifest.records.filter(x=>!erased.has(x.ownerId??x.owner)&&!removed.has(key(x))),
  references:manifest.references.filter(x=>!erased.has(x.owner)&&!removed.has(key(x))),
  archives:manifest.archives.filter(x=>!erased.has(x.owner)&&!deletedArchives.has(x.id)),
  inline:manifest.inline.filter(x=>!erased.has(x.owner)),
  users:manifest.users.filter(x=>!erased.has(x)),
  // All restored sessions must be invalidated in isolated target; do not
  // restore previously valid access/refresh tokens to live app.
  sessions:[],diary:manifest.diary.filter(x=>!erased.has(x.owner))
 };
 const actual=await inspect(db,objects);
 ensure(fingerprint(actual)===fingerprint(expected),'recovered_inventory_mismatch');
 journal.readVerified(trustedHead);
 ensure(completeReconciliation===true,'post_snapshot_reconciliation_unverified');
 const unlinked=actual.records.filter(x=>!x.linked);
 const unbound=actual.references.filter(x=>!x.binding);
 return {scope:manifest.scope,linkedObjects:actual.references.length,unlinkedPreserved:unlinked.length,unboundReferences:unbound.length,undatedArchives:actual.archives.length,removedObjects:removed.size,removedArchives:deletedArchives.size,providerBackupVerified:false,hostedActivationAllowed:false};
}

/** Prepare copies but do NOT switch references or erase originals. This
 * exercises the byte-preserving portion even when unlinked or unbound records
 * block enrollment. An independently verified storage backup and owner fence
 * must gate any later actual switch. Opaque keys are used for local filenames;
 * no input path is interpreted as a filesystem path. */
export async function rehearseSyntheticSuccessorCopies({manifest,trustedDigest,sourceObjects,writeExclusive,readCopy}){
 ensure(fingerprint(manifest)===trustedDigest&&manifest.scope==='synthetic-successor-recovery-v2','independent_checkpoint_mismatch');
 const source=new Map(sourceObjects.map(o=>[key(o),o]));
 ensure(source.size===manifest.records.length&&sourceObjects.length===source.size,'copy_inventory_incomplete');
 for(const m of manifest.records){const o=source.get(key(m));ensure(o&&sha(bytes(o.bytes))===m.sha256&&bytes(o.bytes).length===m.size,'copy_source_changed');}
 const ids=x=>{const h=sha(x);return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20,32);};
 const entries=[];
 for(const r of manifest.references){
  if(!r.binding)continue; // preserve unbound workout bytes, do not invent entry
  const m=manifest.records.find(o=>key(o)===key(r));
  const version=ids(trustedDigest+'\0'+r.bucket+'\0'+r.owner+'\0'+r.rowId);
  let target;
  if(r.bucket==='measurements-photos'){
   const parts=r.path.split('/'),slot=parts.at(-1).match(/^(thumb_)?(main|extra)_[1-3]/)?.[0];
   ensure(slot,'copy_slot_unknown');
   target='user/'+r.owner+'/measurements/'+parts[3]+'/v2/'+slot+'_'+version+'.jpg';
  }else if(r.bucket==='recipe-photos')target='user/'+r.owner+'/recipes/'+r.rowId+'/cover_'+version+'.jpg';
  else target=r.owner+'/'+r.exerciseId+'/'+version+'.'+r.path.split('.').at(-1);
  ensure(target!==r.path&&!source.has(r.bucket+'\0'+target),'copy_target_collision');
  entries.push({bucket:r.bucket,path:target,owner:r.owner,oldPath:r.path,sha256:m.sha256,size:m.size});
 }
 const plan=unique(entries,key,'copy_plan_collision');
 for(const e of plan){
  const original=source.get(e.bucket+'\0'+e.oldPath);
  let actual=await readCopy(e);
  if(actual===null){
   await writeExclusive(e,bytes(original.bytes));
   actual=await readCopy(e);
  }
  ensure(actual!==null&&sha(bytes(actual))===e.sha256&&bytes(actual).length===e.size,'copy_target_changed');
 }
 // Verify originals again after all copies. A caller must still check a real
 // Storage version fence at the later, separately approved pointer switch.
 for(const m of manifest.records)ensure(sha(bytes(source.get(key(m)).bytes))===m.sha256,'copy_source_changed');
 return {plan,manifestDigest:trustedDigest,copiesVerified:plan.length,originalsRetained:manifest.records.length,unlinkedPreserved:manifest.records.filter(x=>!x.linked).length,unboundReferences:manifest.references.filter(x=>!x.binding).length,metadataSwitched:false,hostedActivationAllowed:false};
}
