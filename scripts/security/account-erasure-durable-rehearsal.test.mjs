import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,existsSync,unlinkSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {assessHostedClosureActivation,compareHostedClosureInventory,createSyntheticClosureJournal,rehearseSyntheticClosure} from './account-erasure-durable-rehearsal.mjs';
import {planAccountStorage} from './account-erasure-storage.mjs';
const id=n=>'12000000-0000-4000-8000-'+String(n).padStart(12,'0');
const A=id(1),B=id(2),K=id(3),C=id(4),R=id(5),SA=id(6),SB=id(7);
const scope='local-disposable-synthetic-v1',digest='a'.repeat(64),version='2026-12-21T10:00:00.000Z';
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
function fixture(){
 const root=mkdtempSync(join(tmpdir(),'potok-closure-rehearsal-')), db=new DatabaseSync(join(root,'provider.sqlite'));
 db.exec(`pragma foreign_keys=on;create table accounts(id text primary key,state text);
 create table auth_users(id text primary key);create table sessions(id text primary key,owner text references auth_users(id) on delete restrict);
 create table restrict_links(id text primary key,owner text references auth_users(id) on delete restrict);
 create table support(id text primary key,owner text,confirmed int default 0);
 create table records(id text primary key,owner text,kind text,body text);
 create table probes(id text primary key);create table removals(id text primary key);
 create table effects(op text primary key,receipt text);
 insert into accounts values('${A}','ACTIVE'),('${B}','ACTIVE');
 insert into auth_users values('${A}'),('${B}');
 insert into restrict_links values('a-restrict','${A}'),('b-restrict','${B}');
 insert into sessions values('${SA}','${A}'),('${SB}','${B}');
 insert into support(id,owner) values('${C}','${A}');
 insert into records values('a1','${A}','diary','private A'),('a2','${A}','linked','private A'),
 ('a3','${A}','restrict','private A'),('a4','${A}','legacy','private A'),('b1','${B}','diary','B references shared'),
 ('shared','${A}','catalog','shared snapshot');`);
 const items=[
  {bucket:'measurements-photos',name:`user/${A}/measurements/2026-12-21/v2/main_1_${R}.jpg`,id:id(8)},
  {bucket:'measurements-photos',name:`user/${A}/measurements/2026-12-21/v2/thumb_main_1_${R}.jpg`,id:id(9)},
  {bucket:'recipe-photos',name:`user/${B}/recipes/${R}/cover.jpg`,id:id(10)},
 ].map((x,i)=>({...x,owner_id:i===2?B:A,version}));
 const own=items.slice(0,2);
 const file=x=>join(root,'objects',x.bucket,x.name);
 for(const x of items){mkdirSync(dirname(file(x)),{recursive:true});writeFileSync(file(x),'synthetic media');}
 const plan={scope,closureKey:K,accountId:A,supportCaseId:C,schemaFingerprint:digest,reviewedSchemaFingerprint:digest,
  unclassifiedRelations:[],unresolvedRetention:[],catalogPlanDigest:digest,relations:[
   {name:'fixture.diary',disposition:'owner_only_remove',evidenceDigest:digest},
   {name:'fixture.linked',disposition:'owner_only_remove',evidenceDigest:digest},
   {name:'fixture.restrict',disposition:'owner_only_remove',evidenceDigest:digest},
   {name:'fixture.legacy',disposition:'owner_only_remove',evidenceDigest:digest},
   {name:'fixture.catalog',disposition:'authorized_retention',evidenceDigest:digest},
  ],restrictRelations:['fixture.restrict'],storageRows:own,backupDigest:digest,backupDeletedObjects:[]};
 const confirmation={scope,closureKey:K,accountId:A,supportCaseId:C,ownerConfirmed:true,supportReviewed:true,liveOwnerSessionVerified:true,explicitDeletionConfirmed:true,planDigest:hash(plan)};
 const authPresent=owner=>!!db.prepare('select id from auth_users where id=?').get(owner);
 const state=owner=>db.prepare('select state from accounts where id=?').get(owner)?.state;
 const session=(owner,sid)=>state(owner)==='ACTIVE'&&!!db.prepare('select id from sessions where id=? and owner=?').get(sid,owner);
 const intact=()=>state(B)==='ACTIVE'&&authPresent(B)&&session(B,SB)&&existsSync(file(items[2]))&&!!db.prepare("select id from records where id='b1'").get();
 const shared=()=>db.prepare("select body from records where id='shared'").get()?.body==='shared snapshot';
 const rowsAbsent=()=>!db.prepare("select id from records where owner=? and kind<>'catalog'").get(A)&&!db.prepare('select id from restrict_links where owner=?').get(A);
 const storageAbsent=()=>own.every(x=>!existsSync(file(x))&&!!db.prepare('select id from probes where id=?').get(x.id)&&!!db.prepare('select id from removals where id=?').get(x.id));
 const fenced=()=>['CLOSING','TEST_CLOSED'].includes(state(A))&&!session(A,SA);
 const calls=[],fault={};
 // The synthetic support case is bound to the current live owner, not a
 // display name, supplied email or staff role.
 function confirm(owner,sid){
  if(!session(owner,sid)||!db.prepare('select id from support where id=? and owner=?').get(C,owner))throw Error('CASE_OWNER_MISMATCH');
  db.prepare('update support set confirmed=1 where id=?').run(C);
 }
 const receipt=(phase,extra={})=>({scope,phase,closureKey:K,accountId:A,planDigest:hash(plan),verified:true,...extra});
 function put(op,r){db.prepare('insert into effects values(?,?) on conflict(op) do nothing').run(op,JSON.stringify(r));}
 const port={scope,
  readPlan:async()=>structuredClone(plan),
  readConfirmation:async()=>({...confirmation,ownerConfirmed:!!db.prepare('select confirmed from support where id=?').get(C).confirmed}),
  readSchema:async()=>({fingerprint:fault.drift?'bad':digest,unclassifiedRelations:[]}),
  verifyLiveFence:async()=>fenced(),
  verifyBeforeAuth:async()=>rowsAbsent()&&storageAbsent()&&fenced()&&shared()&&intact(),
  verifyFinalReadback:async()=>state(A)==='TEST_CLOSED'&&!authPresent(A)&&rowsAbsent()&&storageAbsent()&&fenced()&&shared()&&intact(),
  async readPhase(phase,op){
   const r=db.prepare('select receipt from effects where op=?').get(op);
   if(r)return {status:'verified',receipt:JSON.parse(r.receipt)};
   if(fault.unknown===phase)return {status:'unknown'};
   if(phase==='storage'&&own.some(x=>!existsSync(file(x))))return {status:'retry_safe'};
   return {status:'not_started'};
  },
  async performPhase(phase,{opKey,ledgerDigest}){
   calls.push(phase);
   if(phase==='freeze'){
    db.exec('begin immediate');
    try{db.prepare("update accounts set state='CLOSING' where id=?").run(A);db.prepare('delete from sessions where owner=?').run(A);db.exec('commit');}catch(e){db.exec('rollback');throw e;}
    put(opKey,receipt(phase,{fenceActive:fenced(),sessionsRevoked:!session(A,SA),oldSessionDenied:!session(A,SA),workerDenied:fenced(),otherOwnerUnchanged:intact()}));
   }else if(phase==='backup'){
    // Persist independent digest before removing any media or DB rows.
    writeFileSync(join(root,'independent-ledger.sha256'),ledgerDigest,{flag:'wx'});
    put(opKey,receipt(phase,{ledgerDigest,independentJournalPersisted:true,backupLedgerBound:true,replayBlocked:true}));
   }else if(phase==='rows'){
    if(fault.foreignReference)throw Error('foreign_reference_review_required');
    if(!storageAbsent())throw Error('storage_not_verified');
    db.exec('begin immediate');
    try{db.prepare("delete from records where owner=? and kind in ('diary','linked','restrict','legacy')").run(A);db.prepare('delete from restrict_links where owner=?').run(A);db.exec('commit');}catch(e){db.exec('rollback');throw e;}
    put(opKey,receipt(phase,{catalogScope:{status:'catalog_scope_verified',planDigest:fault.catalogProofMismatch?'b'.repeat(64):digest,completedErasure:false},exactOwnerRowsRemoved:rowsAbsent(),indirectRowsRemoved:rowsAbsent(),allAuthRestrictRowsResolved:rowsAbsent(),noPrivateSetNullOrphans:rowsAbsent(),otherOwnerUnchanged:intact(),sharedHistoryUnchanged:shared()}));
   }else if(phase==='auth'){
    if(!await port.verifyBeforeAuth())throw Error('auth_cleanup_precondition_failed');
    db.exec('begin immediate');
    try{db.prepare('delete from auth_users where id=?').run(A);db.prepare("update accounts set state='TEST_CLOSED' where id=?").run(A);db.exec('commit');}catch(e){db.exec('rollback');throw e;}
    put(opKey,receipt(phase,{identityAbsent:!authPresent(A),sessionsAbsent:!session(A,SA),oldSessionDenied:!session(A,SA),otherOwnerUnchanged:intact()}));
   }else if(phase==='verify')put(opKey,receipt(phase,{freshInventoryEmpty:rowsAbsent(),oldSessionDenied:!session(A,SA),objectsAbsent:storageAbsent(),oldUrlsDefinitivelyUnavailable:storageAbsent(),sharedHistoryUnchanged:shared(),otherOwnerUnchanged:intact(),backupReplayBlocked:existsSync(join(root,'independent-ledger.sha256'))}));
   if(fault.lost===phase){fault.lost=null;throw Error('lost_response_after_effect');}
  },
  async recordStorageStep(op,s){put(op,receipt('storage',{storageDigest:planAccountStorage(A,own).planDigest,verifiedObjects:s.verifiedObjects,allExactObjectsRemoved:storageAbsent(),oldUrlsDefinitivelyUnavailable:storageAbsent(),storageInventoryEmpty:storageAbsent(),otherOwnerUnchanged:intact()}));},
  storagePort:{
   readClosure:async()=>({closureKey:K,state:state(A),accountId:A,supportCaseId:C,supportOwnerVerified:true,explicitDeletionConfirmed:true,sessionsRevoked:!session(A,SA),completeWriteFenceVerified:fenced(),syntheticOnly:true,revision:'2',reviewedPlanDigest:planAccountStorage(A,own).planDigest}),
   readReviewedManifest:async()=>own,
   inventory:async()=>items.filter(x=>existsSync(file(x))),
   inspectObject:async x=>existsSync(file(x))?{status:'present',id:x.id,version:x.version}:{status:'absent'},
   hasPersistedProbe:async(_,x)=>!!db.prepare('select id from probes where id=?').get(x.id),
   captureAndPersistProbe:async(_,x)=>{if(!existsSync(file(x)))return false;db.prepare('insert into probes values(?) on conflict do nothing').run(x.id);return true;},
   removeObject:async x=>{assert.equal(x.name.includes(A),true);calls.push('remove:'+x.id);unlinkSync(file(x));if(fault.lostStorage){fault.lostStorage=false;throw Error('lost_storage_response');}},
   verifyPersistedProbe:async(_,x)=>!fault.expiredProbe&&!existsSync(file(x)),
   recordVerifiedRemoval:async(_,x)=>{db.prepare('insert into removals values(?) on conflict do nothing').run(x.id);return true;},
  }
 };
 const journalPath=join(root,'job.synthetic-closure.sqlite');let journal=createSyntheticClosureJournal(journalPath);
 return {db,authPresent,plan,confirmation,port,calls,fault,confirm,state,session,intact,shared,storageAbsent,rowsAbsent,
  run:()=>rehearseSyntheticClosure({journal,port,closureKey:K}),reopen(){journal.close();journal=createSyntheticClosureJournal(journalPath);},
  job:()=>journal.get(K),close(){journal.close();db.close();rmSync(root,{recursive:true,force:true});}}
}
test('support-mediated synthetic closure: durable intent, physical local fixture objects, retry, Auth last, B/shared preserved',async()=>{
 const f=fixture();try{
  assert.throws(()=>f.confirm(B,SB),/CASE_OWNER_MISMATCH/);await assert.rejects(f.run(),/confirmation_required/);
  f.confirm(A,SA);assert.throws(()=>f.db.prepare('delete from auth_users where id=?').run(A),/FOREIGN KEY/);assert.equal((await f.run()).phase,'backup');assert.equal(f.session(A,SA),false);assert.equal(f.intact(),true);
  assert.equal((await f.run()).phase,'storage');f.fault.lostStorage=true;
  assert.equal((await f.run()).status,'reconciliation_required');assert.equal(f.job().intent,1);f.reopen();
  assert.equal((await f.run()).phase,'rows');assert.equal(f.storageAbsent(),true);assert.equal(f.calls.filter(x=>x.startsWith('remove:')).length,2);
  assert.equal((await f.run()).phase,'auth');assert.equal(f.rowsAbsent(),true);
  f.fault.lost='auth';assert.equal((await f.run()).status,'reconciliation_required');f.reopen();
  assert.equal((await f.run()).phase,'verify');assert.equal(f.calls.filter(x=>x==='auth').length,1);
  const end=await f.run();assert.equal(end.status,'synthetic_rehearsal_verified');assert.equal(end.completedErasure,false);assert.equal(end.hostedActivationAllowed,false);
  assert.equal(f.intact(),true);assert.equal(f.shared(),true);assert.equal(f.session(A,SA),false);assert.equal(f.state(A),'TEST_CLOSED');assert.equal(f.authPresent(A),false);assert.equal(f.authPresent(B),true);assert.equal(Object.keys(f.job().proofs).length,6);
  assert.equal((await f.run()).status,'synthetic_rehearsal_verified');
  f.db.prepare("insert into records values('late',?,'diary','resurrected')").run(A);await assert.rejects(f.run(),/final_readback_changed/);
 }finally{f.close();}
});
test('drift, unreviewed retention, ambiguous owner, unknown provider and foreign links never advance to Auth',async()=>{
 const f=fixture();try{
  f.confirm(A,SA);f.fault.drift=true;await assert.rejects(f.run(),/schema_drift_blocked/);assert.equal(f.calls.length,0);
  f.fault.drift=false;await f.run();await f.run();f.fault.expiredProbe=true;assert.equal((await f.run()).status,'reconciliation_required');assert.ok(!f.calls.includes('rows'));
  f.fault.expiredProbe=false;await f.run();f.fault.foreignReference=true;assert.equal((await f.run()).status,'reconciliation_required');assert.ok(!f.calls.includes('auth'));
  f.fault.foreignReference=false;await f.run();f.fault.unknown='auth';
  assert.equal((await f.run()).status,'reconciliation_required');assert.ok(!f.calls.includes('auth'));assert.equal(f.state(A),'CLOSING');assert.equal(f.intact(),true);
 }finally{f.close();}
});
test('environment-specific release gate is disabled; plan modification/unknown relation is rejected before effects',async()=>{
 const p=assessHostedClosureActivation('production'),s=assessHostedClosureActivation('staging');
 assert.equal(p.observedRelations,177);assert.equal(s.observedRelations,144);assert.equal(s.restrictRelations.length,17);
 const sample={name:'storage.migrations',kind:'r',columns:['id:int4','name:varchar','hash:varchar','executed_at:timestamp']};
 const good=compareHostedClosureInventory('staging',[sample]);assert.equal(good.schemaReview.missing.length,143);assert.deepEqual(good.schemaReview.changed,[]);
 const wrong=compareHostedClosureInventory('staging',[{...sample,columns:['id:int4']}]);assert.deepEqual(wrong.schemaReview.changed,['storage.migrations']);
 assert.equal(p.activationAllowed,false);assert.equal(s.activationAllowed,false);assert.ok(p.restrictRelations.includes('potok_control.access_attestations'));assert.ok(s.restrictRelations.includes('potok_closure.accounts_v1'));
 const f=fixture();try{f.confirm(A,SA);f.plan.unresolvedRetention.push('billing');await assert.rejects(f.run(),/schema_or_retention_review_required/);assert.equal(f.calls.length,0);}finally{f.close();}
});

test('rows phase cannot advance to Auth on mismatched catalog receipt',async()=>{
 const f=fixture();try{
  f.confirm(A,SA);await f.run();await f.run();await f.run();f.fault.catalogProofMismatch=true;
  const r=await f.run();assert.equal(r.status,'reconciliation_required');assert.match(r.reason,/catalog_scope_receipt/);assert.ok(!f.calls.includes('auth'));assert.equal(f.authPresent(A),true);
 }finally{f.close();}
});
