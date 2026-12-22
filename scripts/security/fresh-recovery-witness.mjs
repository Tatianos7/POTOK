/** Synthetic recovery trust protocol. The signer is a separate operator authority;
 * it must keep the monotonic latest journal head and an effective writer fence
 * independently of both restored database and objects. A signature is evidence
 * about the authority's claim, not proof this service has been provisioned.
 * This module cannot activate a restored deployment. */
import {createHash, createPublicKey, randomBytes, verify} from 'node:crypto';
import {verifyIndependentSyntheticRecovery} from './independent-deletion-ledger.mjs';
const SCOPE='potok-synthetic-recovery-witness-v1';
const MAX_RESPONSE_MS=30_000, MAX_LEASE_MS=120_000;
const HEX=/^[0-9a-f]{64}$/, UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const SYNTHETIC=/^synthetic-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('|')===[...keys].sort().join('|');
const requireThat=(condition,error)=>{if(!condition)throw Error(error);};
const sha=x=>createHash('sha256').update(x).digest('hex');
const digest=x=>sha(JSON.stringify(x));
const same=(a,b)=>a.ledgerId===b.ledgerId&&a.sequence===b.sequence&&a.digest===b.digest;
const headValid=h=>exact(h,['ledgerId','sequence','digest'])&&UUID.test(h.ledgerId)&&Number.isSafeInteger(h.sequence)&&h.sequence>=0&&HEX.test(h.digest);
const validTime=t=>Number.isSafeInteger(t)&&t>0;
const fields=['scope','runId','source','target','manifestDigest','ledgerId','phase','nonce','requestedAt','verificationDigest'];
function challengeValid(c){
 return exact(c,fields)&&c.scope===SCOPE&&UUID.test(c.runId)&&SYNTHETIC.test(c.source)&&SYNTHETIC.test(c.target)&&c.source!==c.target&&HEX.test(c.manifestDigest)&&UUID.test(c.ledgerId)&&['before','after'].includes(c.phase)&&HEX.test(c.nonce)&&validTime(c.requestedAt)&&(c.phase==='before'?c.verificationDigest===null:HEX.test(c.verificationDigest));
}
function makeChallenge(binding,phase,verificationDigest=null){
 const c=Object.freeze({scope:SCOPE,...binding,phase,nonce:randomBytes(32).toString('hex'),requestedAt:Date.now(),verificationDigest});
 requireThat(challengeValid(c),'invalid_synthetic_recovery_challenge'); return c;
}
function payloadValid(p){
 return exact(p,['challenge','head','leaseId','fenceDigest','issuedAt','expiresAt','writesFenced'])&&challengeValid(p.challenge)&&headValid(p.head)&&p.head.ledgerId===p.challenge.ledgerId&&UUID.test(p.leaseId)&&HEX.test(p.fenceDigest)&&validTime(p.issuedAt)&&validTime(p.expiresAt)&&p.writesFenced===true;
}
/** Canonical signed bytes; also used by a separate synthetic test signer. */
export function syntheticWitnessSigningBytes(p){
 requireThat(payloadValid(p),'invalid_synthetic_witness_payload');
 return Buffer.from(JSON.stringify([SCOPE,fields.map(k=>p.challenge[k]),[p.head.ledgerId,p.head.sequence,p.head.digest],p.leaseId,p.fenceDigest,p.issuedAt,p.expiresAt,p.writesFenced]));
}
export function syntheticWitnessKeyFingerprint(key){
 const publicKey=key?.type==='public'?key:createPublicKey(key);
 requireThat(publicKey.asymmetricKeyType==='ed25519','ed25519_witness_required');
 return sha(publicKey.export({type:'spki',format:'der'}));
}
function checkedTrust(trust){
 requireThat(exact(trust,['publicKey','keyFingerprint','ledgerId','minimumHead'])&&HEX.test(trust.keyFingerprint)&&UUID.test(trust.ledgerId)&&headValid(trust.minimumHead)&&trust.minimumHead.ledgerId===trust.ledgerId,'independent_trust_configuration_required');
 const key=trust.publicKey?.type==='public'?trust.publicKey:createPublicKey(trust.publicKey);
 requireThat(syntheticWitnessKeyFingerprint(key)===trust.keyFingerprint,'independent_witness_key_mismatch');return key;
}
async function request(getWitness,key,c){
 let response;
 try{response=await getWitness(c);}catch{throw Error('independent_witness_unreachable');}
 requireThat(exact(response,['payload','signature'])&&typeof response.signature==='string'&&/^[0-9a-f]{128}$/.test(response.signature),'independent_witness_missing');
 // Reconstruct from JSON once, so subsequent caller mutation cannot alter verified claims.
 const p=JSON.parse(JSON.stringify(response.payload));
 const bytes=syntheticWitnessSigningBytes(p);
 requireThat(verify(null,bytes,key,Buffer.from(response.signature,'hex')),'independent_witness_signature_invalid');
 requireThat(fields.every(k=>p.challenge[k]===c[k]),'independent_witness_challenge_mismatch');
 const now=Date.now();
 requireThat(p.issuedAt>=c.requestedAt&&p.issuedAt<=now&&now-c.requestedAt<=MAX_RESPONSE_MS&&p.expiresAt>now&&p.expiresAt-p.issuedAt<=MAX_LEASE_MS,'independent_witness_stale_or_lease_expired');
 return p;
}
/** Only synthetic fixture recovery. The caller must supply independently
 * configured pinned key and ledger identity, plus a separate challenge responder.
 * The responder must assert a continuously held writer fence for the entire
 * recovery check; same lease/fence/head are required before and after the
 * real DB/file verification. Stale or missing external proof => no success. */
export async function verifyFreshIndependentSyntheticRecovery({trust,binding,getWitness,...recovery}){
 const key=checkedTrust(trust);
 requireThat(exact(binding,['runId','source','target','manifestDigest'])&&binding.manifestDigest===recovery.trustedManifestDigest&&typeof getWitness==='function'&&!('trustedHead' in recovery),'invalid_independent_recovery_binding');
 const b=Object.freeze({...binding,ledgerId:trust.ledgerId});
 const minimumHead=Object.freeze({...trust.minimumHead});
 const before=await request(getWitness,key,makeChallenge(b,'before'));
 recovery.journal.readVerifiedCheckpoint(before.head,minimumHead);
 const checked=await verifyIndependentSyntheticRecovery({...recovery,trustedHead:before.head});
 requireThat(before.expiresAt>Date.now(),'independent_witness_lease_expired_during_recovery');
 const after=await request(getWitness,key,makeChallenge(b,'after',digest(checked)));
 requireThat(same(before.head,after.head)&&before.leaseId===after.leaseId&&before.fenceDigest===after.fenceDigest&&before.expiresAt===after.expiresAt,'independent_witness_changed_during_recovery');
 recovery.journal.readVerifiedCheckpoint(after.head,minimumHead);
 requireThat(after.expiresAt>Date.now(),'independent_witness_lease_expired_during_recovery');
 return {...checked,freshIndependentWitnessVerified:true,hostedActivationAllowed:false};
}
