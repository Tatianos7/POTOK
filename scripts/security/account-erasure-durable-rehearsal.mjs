/** Disposable synthetic rehearsal only. Never imported by POTOK runtime.
 * Durable intent is committed before an irreversible step; no real provider
 * credentials, hosted adapters or user-supplied SQL are accepted.
 */
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { manifest, compareClosureSchema } from './account-erasure-schema-coverage.mjs';
import { planAccountStorage, processSyntheticErasureStorage } from './account-erasure-storage.mjs';
import { createSyntheticClosureLedger } from './isolated-backup-recovery.mjs';
import { assessRefreshFence } from './account-erasure-auth-evidence.mjs';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const hex=/^[a-f0-9]{64}$/;
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const check=(condition,code)=>{if(!condition)throw Error(code);};
const phases=['freeze','backup','storage','rows','auth','verify'];
const scope='local-disposable-synthetic-v1';
const stagingManifest=JSON.parse(readFileSync(new URL('./account-erasure-staging-manifest.json',import.meta.url),'utf8'));
const productionRestrict=[
 'potok_control.access_attestations','potok_nutrition.adaptive_nutrition_generation_requests_v2',
 'potok_nutrition.adaptive_nutrition_goal_targets_v1','potok_nutrition.nutrition_authority_heads_v1',
 'potok_nutrition.nutrition_preference_snapshots_v1','potok_nutrition.nutrition_safety_snapshots_v1',
 'public.adaptive_nutrition_operations'];
export const authRestrictReview=Object.freeze({production:Object.freeze(productionRestrict),staging:Object.freeze([...productionRestrict,
 'potok_closure.accounts_v1','potok_closure.registration_permits_v1','potok_closure.registration_records_v1',
 'potok_food_evidence.review_events_v1','potok_food_evidence.review_requests_v1',
 'potok_food_evidence.exact_events_v2','potok_food_evidence.exact_requests_v2',
 'potok_nonfood.events_v1','potok_nonfood.receipts_v1','potok_recipe_review.decisions_v1'])
});
/** Named unresolved review categories cannot be elided by Auth cascade or SET NULL. */
export function assessHostedClosureActivation(environment){
 check(Object.hasOwn(authRestrictReview,environment),'unrecognized_environment');
 const observed=environment==='production'?manifest.relations:stagingManifest.relations;
 return {environment,activationAllowed:false,completedErasure:false,restrictRelations:authRestrictReview[environment], observedRelations:observed.length,
 unresolvedRelations:observed.filter(x=>environment==='staging'||!['direct_owner_candidate','linked_owner_candidate'].includes(x.classification)).map(x=>x.name),
 blockers:['environment_specific_manifest_and_all_write_fence','canonical_closure_registration','personal_foods_and_exercise_linked_history',
 'catalog_attribution_and_other_account_snapshots','support_audit_billing_provider_log_retention','raw_search_events_and_legacy_identifiers',
 'physical_provider_storage_and_url_readback','auth_admin_session_revoke_and_delete','independent_restore_ledger_and_actual_restore','concurrent_runtime_rehearsal']};
}
/** Metadata-only reviewed environment comparison. A match never authorizes
 * closure; Stage has its own exact column fingerprints and no inherited
 * production classification. */
export function compareHostedClosureInventory(environment,actual){
 const base=assessHostedClosureActivation(environment);
 if(environment==='production')return {...base,schemaReview:compareClosureSchema(actual)};
 const seen=new Set(), expected=new Map(stagingManifest.relations.map(x=>[x.name,x]));
 const added=[],changed=[];
 for(const x of actual){
  check(typeof x.name==='string'&&typeof x.kind==='string'&&Array.isArray(x.columns)&&!seen.has(x.name),'invalid_stage_metadata');seen.add(x.name);
  const old=expected.get(x.name);
  if(!old)added.push(x.name);else if(old.kind!==x.kind||old.columnsDigest!==hash(x.columns))changed.push(x.name);
 }
 const missing=[...expected.keys()].filter(x=>!seen.has(x));
 return {...base,schemaReview:{status:added.length||missing.length||changed.length?'schema_drift_blocked':'schema_inventory_matches_review_needed',added,missing,changed,completeWriteFenceVerified:false}};
}
export function verifyCatalogScopeReceipt(expectedDigest,receipt){
 check(hex.test(expectedDigest??'')&&receipt?.status==='catalog_scope_verified'&&receipt.planDigest===expectedDigest&&receipt.completedErasure===false,'catalog_scope_receipt_missing_or_changed');
 return true;
}
function bindPlan(p, c){
 check(p?.scope===scope&&c?.scope===scope,'synthetic_only');
 for(const k of ['closureKey','accountId','supportCaseId'])check(uuid.test(p[k]??'')&&p[k]===c[k],'confirmation_identity_mismatch');
 check(c.ownerConfirmed===true&&c.supportReviewed===true&&c.liveOwnerSessionVerified===true&&c.explicitDeletionConfirmed===true,'confirmation_required');
 check(hex.test(p.schemaFingerprint??'')&&p.schemaFingerprint===p.reviewedSchemaFingerprint&&p.unclassifiedRelations?.length===0&&p.unresolvedRetention?.length===0,
 'schema_or_retention_review_required');
 check(Array.isArray(p.relations)&&p.relations.length>0&&new Set(p.relations.map(x=>x.name)).size===p.relations.length,'invalid_relation_manifest');
 for(const r of p.relations)check(typeof r.name==='string'&&['owner_only_remove','authorized_retention','preserve_other_owner'].includes(r.disposition)&&hex.test(r.evidenceDigest??''),'unreviewed_relation');
 if(p.relations.some(r=>['public.foods','public.food_aliases'].includes(r.name))) check(hex.test(p.catalogPlanDigest??''),'catalog_scope_plan_required');
 if(p.catalogPlanDigest!==undefined) check(hex.test(p.catalogPlanDigest),'catalog_scope_plan_invalid');
 check(Array.isArray(p.restrictRelations)&&new Set(p.restrictRelations).size===p.restrictRelations.length&&p.restrictRelations.every(x=>p.relations.some(r=>r.name===x&&r.disposition==='owner_only_remove')),
 'auth_fk_cleanup_unreviewed');
 check(Array.isArray(p.storageRows)&&hex.test(p.backupDigest??'')&&Array.isArray(p.backupDeletedObjects),'backup_or_storage_manifest_missing');
 const storage=planAccountStorage(p.accountId,p.storageRows);
 check(storage.ready&&storage.items.length===p.storageRows.length,'storage_manifest_scope_mismatch');
 const {digest:ledgerDigest}=createSyntheticClosureLedger([p.accountId],{backupDigest:p.backupDigest,deletedObjects:p.backupDeletedObjects});
 check(c.planDigest===hash(p),'plan_not_confirmed');
 return {plan:p,planDigest:c.planDigest,storageDigest:storage.planDigest,storageCount:storage.items.length,ledgerDigest};
}
/** A single local SQLite journal stores only immutable manifest hashes, phase,
 * attempt count and opaque proof digests. Plan is reloaded and compared from
 * a trusted synthetic port each time; no URLs, photos, names or row contents.
 * File is independently persisted before provider-facing effects.
 */
export function createSyntheticClosureJournal(filename){
 check(typeof filename==='string'&&filename!==':memory:'&&filename.endsWith('.synthetic-closure.sqlite'),'durable_synthetic_journal_required');
 const db=new DatabaseSync(filename);
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=1000;
 create table if not exists jobs(
 key text primary key,owner text not null unique,binding text not null,phase integer not null check(phase>=0 and phase<=6),
 intent integer not null check(intent in(0,1)),attempts integer not null,proofs text not null
 ) STRICT;`);
 function get(k){const r=db.prepare('select * from jobs where key=?').get(k);return r&&{...r,proofs:JSON.parse(r.proofs)};}
 function tx(fn){db.exec('begin immediate');try{const result=fn();db.exec('commit');return result;}catch(e){db.exec('rollback');throw e;}}
 return {
  get,
  prepare(k,owner,binding){return tx(()=>{
   db.prepare('insert into jobs values(?,?,?,0,0,0,?) on conflict(key) do nothing').run(k,owner,binding,'{}');
   const r=get(k);check(r.owner===owner&&r.binding===binding,'immutable_job_binding_mismatch');return r;
  });},
  recordIntent(k,phase){return tx(()=>{
   const r=get(k);check(r?.phase===phase,'job_phase_changed');
   db.prepare('update jobs set intent=1,attempts=attempts+1 where key=?').run(k);return get(k);
  });},
  async exclusiveStep(k,phase,fn){
   // First transaction already persisted intent. Local DB write lock prevents
   // concurrent worker execution; a process crash releases this lock while the
   // committed intent remains. Do not copy this DB lock over network calls in production.
   db.exec('begin immediate');
   try{
    const r=get(k);check(r?.phase===phase&&r.intent===1,'job_phase_changed');
    const proof=await fn(r);
    if(proof){const proofs={...r.proofs,[phases[phase]]:proof};db.prepare('update jobs set phase=phase+1,intent=0,proofs=? where key=?').run(JSON.stringify(proofs),k);}
    db.exec('commit');return get(k);
   }catch(e){db.exec('rollback');throw e;}
  },
  close(){db.close();}
 };
}
function proofDigest(step,receipt,b){
 check(receipt?.scope===scope&&receipt.phase===step&&receipt.closureKey===b.plan.closureKey&&receipt.accountId===b.plan.accountId&&receipt.planDigest===b.planDigest&&receipt.verified===true,'proof_identity_or_scope_mismatch');
 const need={
  freeze:['fenceActive','sessionsRevoked','oldSessionDenied','workerDenied','otherOwnerUnchanged'],
  backup:['independentJournalPersisted','backupLedgerBound','replayBlocked'],
  storage:['allExactObjectsRemoved','oldUrlsDefinitivelyUnavailable','storageInventoryEmpty','otherOwnerUnchanged'],
  rows:['exactOwnerRowsRemoved','indirectRowsRemoved','allAuthRestrictRowsResolved','noPrivateSetNullOrphans','otherOwnerUnchanged','sharedHistoryUnchanged'],
  auth:['identityAbsent','sessionsAbsent','oldSessionDenied','otherOwnerUnchanged'],
  verify:['freshInventoryEmpty','oldSessionDenied','objectsAbsent','oldUrlsDefinitivelyUnavailable','sharedHistoryUnchanged','otherOwnerUnchanged','backupReplayBlocked']
 }[step];
 check(need.every(k=>receipt[k]===true),'phase_evidence_incomplete');
 if(step==='freeze')check(assessRefreshFence({...receipt.authFence,expectedAccountId:b.plan.accountId}),'refresh_fence_evidence_incomplete');
 if(step==='backup')check(receipt.ledgerDigest===b.ledgerDigest,'backup_ledger_mismatch');
 if(step==='rows'&&b.plan.catalogPlanDigest!==undefined)verifyCatalogScopeReceipt(b.plan.catalogPlanDigest,receipt.catalogScope);
 if(step==='storage')check(receipt.storageDigest===b.storageDigest&&receipt.verifiedObjects===b.storageCount,'storage_receipt_mismatch');
 return hash(receipt);
}
/** Only explicit synthetic support confirmation is accepted. A real request
 * submitted in Profile -> Support remains a support request; no UI wiring.
 * The trusted fixture adapter must supply authoritative readbacks and idempotent
 * operations, not user-provided JSON. No actual hosted adapter exists.
 */
export async function rehearseSyntheticClosure({journal,port,closureKey}){
 check(uuid.test(closureKey??'')&&port?.scope===scope,'synthetic_only');
 const b=bindPlan(await port.readPlan(closureKey),await port.readConfirmation(closureKey));
 check(b.plan.closureKey===closureKey,'closure_key_mismatch');
 const binding=hash([b.planDigest,b.storageDigest,b.ledgerDigest]);
 const current=journal.prepare(closureKey,b.plan.accountId,binding);
 async function live(phase){
  const fresh=bindPlan(await port.readPlan(closureKey),await port.readConfirmation(closureKey));
  check(hash([fresh.planDigest,fresh.storageDigest,fresh.ledgerDigest])===binding,'immutable_job_binding_mismatch');
  const observed=await port.readSchema(closureKey);
  check(observed?.fingerprint===b.plan.schemaFingerprint&&Array.isArray(observed.unclassifiedRelations)&&observed.unclassifiedRelations.length===0,'schema_drift_blocked');
  if(phase>0){
   check(await port.verifyLiveFence(closureKey,b.plan.accountId)===true,'live_fence_lost');
   check(assessRefreshFence({...await port.readLiveAuthFence(closureKey,b.plan.accountId),expectedAccountId:b.plan.accountId}),'live_auth_fence_evidence_incomplete');
  }
 }
 await live(current.phase);
 if(current.phase===phases.length){
  check(await port.verifyFinalReadback(closureKey,b.plan.accountId)===true,'final_readback_changed');
  return {status:'synthetic_rehearsal_verified',phase:'done',completedErasure:false,hostedActivationAllowed:false};
 }
 const step=phases[current.phase];
 journal.recordIntent(closureKey,current.phase);
 try{
  const result=await journal.exclusiveStep(closureKey,current.phase,async state=>{
   await live(state.phase);
   const opKey=hash([closureKey,binding,step]); // immutable idempotency key
   let read=await port.readPhase(step,opKey);
   if(read?.status==='verified')return proofDigest(step,read.receipt,b);
   // Never repeat an unknown destructive call. Only definitive no-effect or
   // adapter's explicitly idempotent resume from verified partial receipts.
   if(!['not_started','retry_safe'].includes(read?.status))return null;
   // Auth is last: fresh prior assertions include RESTRICT/SET NULL paths,
   // owner-only relational inventory, physical objects and support confirmation.
   if(step==='auth'){
    check(await port.verifyBeforeAuth(closureKey,b.plan.accountId)===true,'auth_cleanup_precondition_failed');
   }
   if(step==='storage'){
    const s=await processSyntheticErasureStorage(port.storagePort,closureKey);
    check(s.status==='synthetic_storage_cleanup_verified'&&s.verifiedObjects===b.storageCount,'storage_cleanup_incomplete');
    await port.recordStorageStep(opKey,s);
   }else await port.performPhase(step,{opKey,closureKey,planDigest:b.planDigest,ledgerDigest:b.ledgerDigest});
   await live(state.phase);
   read=await port.readPhase(step,opKey);
   return read?.status==='verified'?proofDigest(step,read.receipt,b):null;
  });
  return {status:result.phase===phases.length?'synthetic_rehearsal_verified':result.phase===current.phase?'reconciliation_required':'step_verified',phase:phases[result.phase]??'done',completedErasure:false,hostedActivationAllowed:false};
 }catch(e){return {status:'reconciliation_required',phase:step,reason:e instanceof Error?e.message:'unknown',completedErasure:false,hostedActivationAllowed:false};}
}

/** Read-only, local synthetic completion-evidence gate. Revalidates every
 * exact phase receipt, immutable binding, schema, live fence and final
 * inventory. Does not advance a job, sign an act, or authorize hosted use.
 * The fixture port must remain trusted; an external protected proof journal
 * and legal retention policy are separate deployment prerequisites. */
export async function readVerifiedSyntheticClosureEvidence({journal,port,closureKey}){
 check(uuid.test(closureKey??'')&&port?.scope===scope,'synthetic_only');
 const state=journal.get(closureKey);
 check(state?.phase===phases.length&&state.intent===0,'synthetic_closure_not_complete');
 const readBound=async()=>{
  const b=bindPlan(await port.readPlan(closureKey),await port.readConfirmation(closureKey));
  check(b.plan.closureKey===closureKey&&state.owner===b.plan.accountId,'evidence_owner_mismatch');
  const binding=hash([b.planDigest,b.storageDigest,b.ledgerDigest]);
  check(state.binding===binding,'immutable_job_binding_mismatch');
  const observed=await port.readSchema(closureKey);
  check(observed?.fingerprint===b.plan.schemaFingerprint&&Array.isArray(observed.unclassifiedRelations)&&observed.unclassifiedRelations.length===0,'schema_drift_blocked');
  check(await port.verifyLiveFence(closureKey,b.plan.accountId)===true,'live_fence_lost');
  check(assessRefreshFence({...await port.readLiveAuthFence(closureKey,b.plan.accountId),expectedAccountId:b.plan.accountId}),'live_auth_fence_evidence_incomplete');
  check(await port.verifyFinalReadback(closureKey,b.plan.accountId)===true,'final_readback_changed');
  return b;
 };
 const b=await readBound();
 check(state.proofs&&Object.keys(state.proofs).length===phases.length&&phases.every(p=>hex.test(state.proofs[p]??'')),'incomplete_phase_proofs');
 let observedAt;
 for(const phase of phases){
  const read=await port.readPhase(phase,hash([closureKey,state.binding,phase]));
  check(read?.status==='verified','phase_evidence_unavailable');
  check(proofDigest(phase,read.receipt,b)===state.proofs[phase],'phase_proof_changed');
  if(phase==='verify')observedAt=read.receipt.observedAt;
 }
 // A completion date is not invented from the time of this read. Older
 // rehearsal receipts without a verified observation timestamp must block.
 const observedDate=new Date(observedAt??NaN);
 check(typeof observedAt==='string'&&Number.isFinite(observedDate.getTime())&&observedDate.toISOString()===observedAt,'completion_observation_missing');
 await readBound();
 const current=journal.get(closureKey);
 check(current?.phase===phases.length&&current.intent===0&&current.binding===state.binding&&
  current.owner===state.owner&&hash(current.proofs)===hash(state.proofs),'completion_proofs_changed');
 return {
  scope,closureKey,accountId:b.plan.accountId,observedAt,
  // Descriptive metadata only. Never return raw phase receipts, paths, URLs,
  // business records, or support-case content to the proof-drafting layer.
  erasedRelations:b.plan.relations.filter(r=>r.disposition==='owner_only_remove').map(r=>r.name).sort(),
  removedMediaCount:b.storageCount,
  evidenceDigest:hash([state.binding,state.proofs]),
  syntheticEvidenceVerified:true,completedErasure:false,hostedActivationAllowed:false
 };
}
