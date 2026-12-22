/** Local synthetic-only independent deletion journal. Not an app database,
 * production backup service, cleanup worker, or authorization grant.
 * A protected operator must hold the latest committed head independently of
 * both this ledger file and the restored app DB. Lost witness => no release. */
import {DatabaseSync} from 'node:sqlite';
import {createHash,randomUUID} from 'node:crypto';
import {openSync,closeSync,lstatSync,readFileSync,writeFileSync,fsyncSync,renameSync,unlinkSync} from 'node:fs';
import {dirname} from 'node:path';
import {createSyntheticClosureLedger,verifySyntheticRecovery,readSyntheticRecoveryDirectory} from './isolated-backup-recovery.mjs';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const hex=/^[a-f0-9]{64}$/;
const scope='local-disposable-synthetic-v1';
const fail=(ok,message)=>{if(!ok)throw Error(message);};
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('|')===[...keys].sort().join('|');
const objectKey=x=>x.bucket+'\0'+x.path;
function binding(x,receipt=false){
 const keys=['closureKey','accountId','planDigest','ledgerDigest','authorizationDigest',...(receipt?['receiptDigest']:[])];
 fail(exact(x,keys)&&uuid.test(x.closureKey)&&uuid.test(x.accountId)&&hex.test(x.planDigest)&&hex.test(x.ledgerDigest)&&hex.test(x.authorizationDigest)&&(!receipt||hex.test(x.receiptDigest)),'invalid_closure_binding');
 return Object.fromEntries(keys.map(k=>[k,x[k]]));
}
function media(x,receipt=false){
 fail(exact(x,['operationKey','accountId','objects',...(receipt?['receiptDigest']:[])])&&uuid.test(x.operationKey)&&uuid.test(x.accountId)&&(!receipt||hex.test(x.receiptDigest))&&Array.isArray(x.objects)&&x.objects.length>0&&x.objects.every(o=>o.ownerId===x.accountId),'invalid_photo_deletion');
 const {ledger}=createSyntheticClosureLedger([],{backupDigest:'0'.repeat(64),deletedObjects:x.objects});
 return {operationKey:x.operationKey,accountId:x.accountId,objects:ledger.deletedObjects,...(receipt?{receiptDigest:x.receiptDigest}:{})};
}
function archive(x,receipt=false){
 fail(exact(x,['operationKey','accountId','archiveId','sourceRevision','byteDigest',...(receipt?['receiptDigest']:[])])
 &&uuid.test(x.operationKey)&&uuid.test(x.accountId)&&uuid.test(x.archiveId)
 &&hex.test(x.sourceRevision)&&hex.test(x.byteDigest)&&(!receipt||hex.test(x.receiptDigest)),'invalid_archive_deletion');
 return Object.fromEntries(['operationKey','accountId','archiveId','sourceRevision','byteDigest',...(receipt?['receiptDigest']:[])].map(k=>[k,x[k]]));
}
function canonical(kind,data){
 switch(kind){case 'closure_intent':return binding(data);case 'closure_receipt':return binding(data,true);case 'photo_intent':return media(data);case 'photo_deletion':return media(data,true);case 'archive_intent':return archive(data);case 'archive_deletion':return archive(data,true);default:throw Error('unknown_ledger_event');}
}
function bindEvent(ledgerId,seq,previous,kind,data){return hash({scope,ledgerId,seq,previous,kind,data});}
const sameHead=(x,y)=>exact(x,['ledgerId','sequence','digest'])&&x.ledgerId===y.ledgerId&&x.sequence===y.sequence&&x.digest===y.digest;
const validHead=x=>exact(x,['ledgerId','sequence','digest'])&&uuid.test(x.ledgerId)&&Number.isSafeInteger(x.sequence)&&x.sequence>=0&&hex.test(x.digest);
function witnessPath(filename){fail(typeof filename==='string'&&filename.endsWith('.synthetic-deletions.head'),'independent_synthetic_witness_required');}
export function readSyntheticDeletionWitness(filename){
 witnessPath(filename);const info=lstatSync(filename);fail(info.isFile()&&(info.mode&0o077)===0,'synthetic_witness_not_private');
 const value=JSON.parse(readFileSync(filename,'utf8'));fail(validHead(value),'synthetic_witness_invalid');return value;
}
function writeAndSync(filename,value){const fd=openSync(filename,'wx',0o600);try{writeFileSync(fd,JSON.stringify(value));fsyncSync(fd);}finally{closeSync(fd);}}
function syncDir(filename){const fd=openSync(dirname(filename),'r');try{fsyncSync(fd);}finally{closeSync(fd);}}
/** Synthetic operator witness lives separately from both app data and ledger
 * backups. This local file is not a trusted external provider: if it too is
 * restored from old data, freshness can no longer be demonstrated. */
export function initializeSyntheticDeletionWitness(filename,head){
 witnessPath(filename);fail(validHead(head)&&head.sequence===0,'witness_genesis_required');writeAndSync(filename,head);syncDir(filename);
}
export function advanceSyntheticDeletionWitness(filename,previous,next){
 witnessPath(filename);fail(validHead(previous)&&validHead(next)&&next.ledgerId===previous.ledgerId&&next.sequence===previous.sequence+1,'witness_sequence_invalid');
 const lock=filename+'.lock',temp=filename+'.'+randomUUID()+'.tmp';closeSync(openSync(lock,'wx',0o600));
 try{
  fail(sameHead(readSyntheticDeletionWitness(filename),previous),'witness_checkpoint_conflict');
  writeAndSync(temp,next);renameSync(temp,filename);syncDir(filename);
 }finally{try{unlinkSync(temp);}catch(e){if(e.code!=='ENOENT')throw e;}unlinkSync(lock);syncDir(filename);}
}
function validateFilename(filename){fail(typeof filename==='string'&&filename.endsWith('.synthetic-deletions.sqlite')&&filename!==':memory:','independent_synthetic_file_required');}
function openExisting(filename){
 validateFilename(filename);const info=lstatSync(filename);fail(info.isFile()&&(info.mode&0o077)===0,'synthetic_ledger_file_not_private');
 return new DatabaseSync(filename);
}
function handle(db){
 db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA busy_timeout=1000');
 function scan(anchor=null){
  const meta=db.prepare('select ledger_id from metadata').all();fail(meta.length===1&&uuid.test(meta[0].ledger_id),'ledger_identity_invalid');
  const ledgerId=meta[0].ledger_id;let digest=hash({scope,ledgerId,genesis:true}),sequence=0;
  let anchorPresent=anchor!==null&&anchor.ledgerId===ledgerId&&anchor.sequence===0&&anchor.digest===digest;
  const closures=new Map(),ownerClosures=new Map(),photos=new Map(),archives=new Map();
  for(const row of db.prepare('select seq,previous,kind,data,digest from events order by seq').all()){
   let data;try{data=canonical(row.kind,JSON.parse(row.data));}catch{throw Error('ledger_event_invalid');}
   fail(row.seq===sequence+1&&row.previous===digest&&row.data===JSON.stringify(data)&&row.digest===bindEvent(ledgerId,row.seq,digest,row.kind,data),'ledger_chain_corrupt');
   if(row.kind==='closure_intent'){
    fail(!closures.has(data.closureKey)&&!ownerClosures.has(data.accountId),'duplicate_closure_binding');
    closures.set(data.closureKey,{intent:data,intentDigest:row.digest,receipt:null});ownerClosures.set(data.accountId,data.closureKey);
   }else if(row.kind==='closure_receipt'){
    const c=closures.get(data.closureKey);const {receiptDigest,...claim}=data;
    fail(c&&!c.receipt&&JSON.stringify(c.intent)===JSON.stringify(claim),'closure_receipt_mismatch');c.receipt=data;
   }else if(row.kind==='photo_intent'){
    fail(!photos.has(data.operationKey)&&!archives.has(data.operationKey),'duplicate_photo_operation');photos.set(data.operationKey,{intent:data,receipt:null});
   }else if(row.kind==='photo_deletion'){
    const p=photos.get(data.operationKey);const {receiptDigest,...claim}=data;
    fail(p&&!p.receipt&&JSON.stringify(p.intent)===JSON.stringify(claim),'photo_receipt_mismatch');p.receipt=data;
   }else if(row.kind==='archive_intent'){
    fail(!archives.has(data.operationKey)&&!photos.has(data.operationKey),'duplicate_archive_operation');
    archives.set(data.operationKey,{intent:data,receipt:null});
   }else{
    const p=archives.get(data.operationKey);const {receiptDigest,...claim}=data;
    fail(p&&!p.receipt&&JSON.stringify(p.intent)===JSON.stringify(claim),'archive_receipt_mismatch');p.receipt=data;
   }
   sequence=row.seq;digest=row.digest;
   if(anchor!==null&&anchor.ledgerId===ledgerId&&anchor.sequence===sequence&&anchor.digest===digest)anchorPresent=true;
  }
  if(anchor!==null)fail(anchorPresent,'independent_minimum_checkpoint_missing');
  return {head:{ledgerId,sequence,digest},closures,photos,archives};
 }
 function checkHead(trustedHead){const found=scan();fail(sameHead(trustedHead,found.head),'independent_ledger_head_missing_or_stale');return found;}
 function append(kind,input,expectedHead){
  const data=canonical(kind,input);db.exec('begin immediate');
  try{
   const {head,closures,photos,archives}=checkHead(expectedHead);
   const c=closures.get(data.closureKey);
   const old=kind==='closure_intent'?c?.intent:kind==='closure_receipt'?c?.receipt:kind==='photo_intent'?photos.get(data.operationKey)?.intent:kind==='photo_deletion'?photos.get(data.operationKey)?.receipt:kind==='archive_intent'?archives.get(data.operationKey)?.intent:archives.get(data.operationKey)?.receipt;
   if(old){fail(JSON.stringify(old)===JSON.stringify(data),'ledger_replay_binding_conflict');db.exec('commit');return head;}
   const sequence=head.sequence+1,digest=bindEvent(head.ledgerId,sequence,head.digest,kind,data);
   db.prepare('insert into events values(?,?,?,?,?)').run(sequence,head.digest,kind,JSON.stringify(data),digest);
   const next=scan().head;db.exec('commit');return next;
  }catch(e){db.exec('rollback');throw e;}
 }
 return {
  appendClosureIntent:(event,head)=>append('closure_intent',event,head),
  appendClosureReceipt:(event,head)=>append('closure_receipt',event,head),
  appendPhotoIntent:(event,head)=>append('photo_intent',event,head),
  appendPhotoDeletion:(event,head)=>append('photo_deletion',event,head),
  appendArchiveIntent:(event,head)=>append('archive_intent',event,head),
  appendArchiveDeletion:(event,head)=>append('archive_deletion',event,head),
  // Only for the independently authenticated operator, never customer output.
  readVerified:checkHead,
  readVerifiedCheckpoint:(trustedHead,minimumHead)=>{
   fail(validHead(minimumHead),'independent_minimum_checkpoint_invalid');
   const found=scan(minimumHead);fail(sameHead(trustedHead,found.head),'independent_ledger_head_missing_or_stale');return found;
  },
  close:()=>db.close()
 };
}
/** Explicit creation only; never recreate a missing ledger while validating a restore. */
export function initializeSyntheticDeletionLedger(filename){
 validateFilename(filename);closeSync(openSync(filename,'wx',0o600));const db=openExisting(filename);
 try{
  const ledgerId=randomUUID();db.exec(`create table metadata(ledger_id text primary key) strict;
    create table events(seq integer primary key,previous text not null,kind text not null,data text not null,digest text not null unique) strict;
    create trigger events_no_update before update on events begin select raise(abort,'append_only'); end;
    create trigger events_no_delete before delete on events begin select raise(abort,'append_only'); end;
    create trigger meta_no_update before update on metadata begin select raise(abort,'immutable'); end;
    create trigger meta_no_delete before delete on metadata begin select raise(abort,'immutable'); end;`);
  db.prepare('insert into metadata values(?)').run(ledgerId);
  return {journal:handle(db),head:{ledgerId,sequence:0,digest:hash({scope,ledgerId,genesis:true})}};
 }catch(e){db.close();throw e;}
}
export function openSyntheticDeletionLedger(filename){return handle(openExisting(filename));}
/** Project only exact object versions from trusted events into a given backup.
 * Any unfinished closure blocks release; a matching mutable key with changed
 * bytes is ambiguous and requires reconciliation, never guessed resurrection. */
export function projectSyntheticLedger(journal,trustedHead,manifest,manifestDigest){
 const {closures,photos,archives}=journal.readVerified(trustedHead);
 fail(archives.size===0,'archive_aware_recovery_required');
 fail([...closures.values()].every(c=>c.receipt),'unfinished_closure_requires_reconciliation');
 fail([...photos.values()].every(p=>p.receipt),'unfinished_photo_deletion_requires_reconciliation');
 const erasedOwnerIds=[...closures.values()].map(c=>c.intent.accountId);
 const byKey=new Map(manifest.objects.map(x=>[objectKey(x),x]));const deleted=new Map();
 for(const event of photos.values())for(const object of event.receipt.objects){
  const old=byKey.get(objectKey(object));if(!old)continue;
  fail(old.ownerId===object.ownerId&&old.sha256===object.sha256,'photo_version_requires_reconciliation');
  deleted.set(objectKey(object),object);
 }
 const projected=createSyntheticClosureLedger(erasedOwnerIds,{backupDigest:manifestDigest,deletedObjects:[...deleted.values()]});
 return {...projected,approvedClosureMarkers:[...closures.values()].map(c=>({ ...c.intent,receiptDigest:c.receipt.receiptDigest}))};
}
/** Single fail-closed local restore gate. It never mutates the restored DB.
 * Caller must keep the target isolated until the current independent witness
 * is reconciled; a stale witness from the same backup cannot be used. */
export async function verifyIndependentSyntheticRecovery({journal,trustedHead,restoredDirectory,...args}){
 const projected=projectSyntheticLedger(journal,trustedHead,args.manifest,args.trustedManifestDigest);
 const {ledger,digest,approvedClosureMarkers}=projected;
 const result=await verifySyntheticRecovery({...args,ledger,trustedLedgerDigest:digest,approvedClosureMarkers,restoredObjects:await readSyntheticRecoveryDirectory(restoredDirectory)});
 journal.readVerified(trustedHead); // Concurrent append invalidates this release check.
 return {...result,independentDeletionLedgerVerified:true,hostedActivationAllowed:false};
}
