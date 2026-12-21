import test from 'node:test';
import assert from 'node:assert/strict';
import {planAccountStorage,processSyntheticErasureStorage,createLocalSyntheticStorageOps} from './account-erasure-storage.mjs';
const A='11000000-0000-4000-8000-000000000001', B='22000000-0000-4000-8000-000000000002', R='33000000-0000-4000-8000-000000000003', K='44000000-0000-4000-8000-000000000004';
const version='2026-12-21T10:00:00.000Z';
const items=[
 {bucket:'measurements-photos',name:`user/${A}/measurements/2026-12-21/v2/main_1_${R}.jpg`,id:'55000000-0000-4000-8000-000000000005'},
 {bucket:'measurements-photos',name:`user/${A}/measurements/2026-12-21/v2/thumb_main_1_${R}.jpg`,id:'66000000-0000-4000-8000-000000000006'},
 {bucket:'recipe-photos',name:`user/${A}/recipes/${R}/cover.jpg`,id:'77000000-0000-4000-8000-000000000007'},
 {bucket:'user-exercise-media',name:`${A}/${R}/${R}.mp4`,id:'88000000-0000-4000-8000-000000000008'},
].map(x=>({...x,owner_id:A,owner:null,version}));
const other={...items[2],name:items[2].name.replace(A,B),owner_id:B,id:'99000000-0000-4000-8000-000000000009'};
const itemKey=x=>x.bucket+':'+x.name;
function fixture(){
 const plan=planAccountStorage(A,items);
 const closure={closureKey:K,state:'CLOSING',accountId:A,supportCaseId:R,supportOwnerVerified:true,explicitDeletionConfirmed:true,
  sessionsRevoked:true,completeWriteFenceVerified:true,syntheticOnly:true,revision:'2',reviewedPlanDigest:plan.planDigest};
 const present=new Map([...items,other].map(x=>[itemKey(x),{...x}])),probes=new Set(),receipts=new Set(),removed=[];
 const port={
  async readClosure(){return {...closure};},async readReviewedManifest(){return items.map(x=>({...x}));},
  async inventory(){return [...present.values()].map(x=>({...x}));},
  async inspectObject(x){const r=present.get(itemKey(x));return r?{status:'present',id:r.id,version:r.version}:{status:'absent'};},
  async hasPersistedProbe(_,x){return probes.has(itemKey(x));},
  async captureAndPersistProbe(_,x){probes.add(itemKey(x));return true;},
  async removeObject(x){removed.push(itemKey(x));present.delete(itemKey(x));},
  async verifyPersistedProbe(_,x){return probes.has(itemKey(x))&&!present.has(itemKey(x));},
  async recordVerifiedRemoval(_,x){receipts.add(itemKey(x));return true;},
 };
 return {plan,closure,present,probes,receipts,removed,port};
}
test('exact canonical storage paths across all buckets; neighboring owner is never selected',()=>{
 const plan=planAccountStorage(A,[...items,other]);assert.equal(plan.ready,true);assert.equal(plan.items.length,4);
 assert.ok(plan.items.every(x=>x.name.includes(A)));assert.equal(planAccountStorage(A,[other]).items.length,0);
 assert.equal(plan.planDigest,planAccountStorage(A,[...items].reverse()).planDigest);
});
test('unknown bucket, legacy or malformed path, null/conflicting ownership, wildcard and owner prefix mistakes block',()=>{
 const defects=[
 {...items[0],bucket:'unexpected-private-bucket'},
 {...items[0],name:`${A}/progress/old.jpeg`},
 {...items[0],name:items[0].name.replace(A,B)},
 {...items[0],owner_id:null},
 {...items[0],owner:B},
 {...items[0],name:items[0].name.replace(A,A+'suffix')},
 {...items[0],name:items[0].name.replace('v2/','../')},
 {...items[0],name:items[0].name.replace('main_1','*')},
 {...items[0],version:null},
 ];
 for(const item of defects){const p=planAccountStorage(A,[item]);assert.equal(p.ready,false,JSON.stringify(item));assert.equal(p.items.length,0);}
 assert.throws(()=>planAccountStorage(A,[items[0],items[0]]),/duplicate/);
});
test('verified synthetic closure removes exact four items using port, proves absence, keeps B unchanged',async()=>{
 const f=fixture(),r=await processSyntheticErasureStorage(f.port,K);
 assert.deepEqual(r,{status:'synthetic_storage_cleanup_verified',verifiedObjects:4,completedErasure:false});
 assert.deepEqual([...f.present.values()],[other]);assert.equal(f.removed.length,4);assert.equal(f.receipts.size,4);
 assert.equal((await processSyntheticErasureStorage(f.port,K)).verifiedObjects,4);
 assert.equal(f.removed.length,4,'retry never removes absent objects again');
});
test('unverified, stale, unconfirmed, non-synthetic or incomplete fence must never delete',async()=>{
 for(const patch of [{supportOwnerVerified:false},{explicitDeletionConfirmed:false},{sessionsRevoked:false},{completeWriteFenceVerified:false},{state:'ACTIVE'},{syntheticOnly:false},{reviewedPlanDigest:'bad'}]){
  const f=fixture();Object.assign(f.closure,patch);
  await assert.rejects(processSyntheticErasureStorage(f.port,K),/authorization_or_fence/);
  assert.equal(f.removed.length,0);assert.equal(f.present.size,5);
 }
 const f=fixture();await assert.rejects(processSyntheticErasureStorage(f.port,R),/authorization_or_fence/);assert.equal(f.removed.length,0);
});
test('changed manifest, object revision, and new/unverified object block before deletion',async()=>{
 for(const change of [
  f=>f.port.readReviewedManifest=async()=>items.slice(1),
  f=>f.present.set(itemKey(items[0]),{...items[0],version:'new'}),
  f=>f.present.set(itemKey(items[0]),{...items[0],owner_id:B}),
  f=>f.present.set(itemKey(items[3])+':new',{...items[3],name:`${A}/${R}/${K}.mp4`}),
 ]){
  const f=fixture();change(f);await assert.rejects(processSyntheticErasureStorage(f.port,K));assert.equal(f.removed.length,0);
 }
});
test('fence revoked between probe and removal, or replaced object, never deletes',async()=>{
 const f=fixture();f.port.captureAndPersistProbe=async()=>{f.closure.sessionsRevoked=false;return true;};
 await assert.rejects(processSyntheticErasureStorage(f.port,K),/authorization_or_fence/);assert.equal(f.removed.length,0);
 const replaced=fixture();replaced.port.captureAndPersistProbe=async(_,x)=>{replaced.present.set(itemKey(x),{...x,id:K});return true;};
 await assert.rejects(processSyntheticErasureStorage(replaced.port,K),/object_changed/);assert.equal(replaced.removed.length,0);
});
test('lost response after delete retries with durable probe rather than new deletion; B survives',async()=>{
 const f=fixture(),remove=f.port.removeObject;
 f.port.removeObject=async x=>{await remove(x);throw Error('network unknown');};
 await assert.rejects(processSyntheticErasureStorage(f.port,K),/network unknown/);assert.equal(f.removed.length,1);assert.equal(f.receipts.size,0);
 f.port.removeObject=remove;
 assert.equal((await processSyntheticErasureStorage(f.port,K)).verifiedObjects,4);assert.equal(f.removed.length,4);assert.deepEqual([...f.present.values()],[other]);
});
test('absence alone, failed probe, false signed URL verification or failed receipt cannot claim completion',async()=>{
 const disappeared=fixture();disappeared.present.delete(itemKey(items[0]));
 await assert.rejects(processSyntheticErasureStorage(disappeared.port,K),/readback_inconclusive/);
 assert.equal(disappeared.removed.length,0);
 const noProbe=fixture();noProbe.port.captureAndPersistProbe=async()=>false;
 await assert.rejects(processSyntheticErasureStorage(noProbe.port,K),/probe_not_recorded/);assert.equal(noProbe.removed.length,0);
 const f=fixture();f.port.verifyPersistedProbe=async()=>false;
 await assert.rejects(processSyntheticErasureStorage(f.port,K),/readback_inconclusive/);assert.equal(f.receipts.size,0);
 const noReceipt=fixture();noReceipt.port.recordVerifiedRemoval=async()=>false;
 await assert.rejects(processSyntheticErasureStorage(noReceipt.port,K),/receipt_failed/);assert.equal(noReceipt.receipts.size,0);
});
test('Storage API adapter calls exact one-key remove and verifies working old capability; fails closed outside local',async()=>{
 const host='http://127.0.0.1:54321',object=items[0],probeUrl=host+'/storage/v1/object/sign/'+object.bucket+'/'+object.name+'?token=fixture';
 const suffix=object.name.split('/').at(-1);let present=true,now=1000,status=404;const calls=[];
 const client={supabaseUrl:host,storage:{from(bucket){assert.equal(bucket,object.bucket);return {
  async list(folder,opts){calls.push(['list',folder,opts]);return {data:present?[{name:suffix,id:object.id,updated_at:version},{name:suffix+'-other',id:R,updated_at:version}]:[],error:null};},
  async remove(paths){calls.push(['remove',paths]);present=false;return {data:[{}],error:null};},
  async createSignedUrl(name,ttl){calls.push(['sign',name,ttl]);return {data:{signedUrl:probeUrl},error:null};},
 };}}};
 const fetchImpl=async (u,opts)=>{assert.equal(String(u),probeUrl);assert.equal(opts.method,'HEAD');assert.equal(opts.redirect,'error');return {ok:present,status:present?200:status};};
 const ops=createLocalSyntheticStorageOps({client,origin:host,fetchImpl,now:()=>now});
 assert.throws(()=>createLocalSyntheticStorageOps({origin:'https://dtsdnhbcwpbfrhcazqkb.supabase.co',client}),/local_only/);
 assert.deepEqual(await ops.inspectObject(object),{status:'present',id:object.id,version});
 const probe=await ops.captureProbe(object);
 await ops.removeObject(object);assert.deepEqual(calls.find(x=>x[0]==='remove'),['remove',[object.name]]);
 assert.deepEqual(await ops.inspectObject(object),{status:'absent'});assert.equal(await ops.verifyProbe(probe,object),true);assert.equal(await ops.verifyProbe({...probe,url:probe.url.replace(object.name,items[1].name)},object),false);assert.equal(await ops.verifyProbe(probe,items[1]),false);
 status=403;assert.equal(await ops.verifyProbe(probe,object),false);status=404;now=probe.expiresAt;assert.equal(await ops.verifyProbe(probe,object),false);
});
