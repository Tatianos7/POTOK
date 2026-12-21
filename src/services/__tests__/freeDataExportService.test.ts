import test from 'node:test';
import assert from 'node:assert/strict';
import { collectOwnFreeData, FREE_EXPORT_SECTIONS, parseOwnFreeDataExport } from '../freeDataExportService';

const A='a0000000-0000-4000-8000-000000000001', B='b0000000-0000-4000-8000-000000000002';
const envelope = (owner=A) => ({
  version:1, ownerId:owner, generatedAt:'2026-12-21T11:00:00Z',status:'ready',
  sections:Object.fromEntries(FREE_EXPORT_SECTIONS.map(k=>[k,{status:'ready',rows:[]}])) as Record<string,{status:string; rows:Record<string,unknown>[]}>,
});
function fixture() {
  let owner:string|null=A;
  let callback:((owner:string|null)=>void)|undefined;
  let release:((value:unknown)=>void)|undefined;
  const response = new Promise(resolve=>{ release=resolve; });
  let readCount=0, unsubscribed=false;
  return {
    transport:{
      verifyOwner: async()=>owner,
      currentOwner: async()=>owner,
      observeOwnerChange(cb:(owner:string|null)=>void){callback=cb;return ()=>{unsubscribed=true;callback=undefined;};},
      read: async()=> {readCount++;return response;},
    },
    switchOwner(next:string|null){owner=next;callback?.(next);},
    release:(v:unknown)=>release?.(v),
    readCount:()=>readCount, unsubscribed:()=>unsubscribed,
  };
}
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));

test('only the current authenticated owner can receive export: transport identity stripped from document',async()=>{
 const f=fixture(), signal=new AbortController().signal;
 const promise=collectOwnFreeData(A,f.transport,signal);
 f.release(envelope());
 const result=await promise;
 assert.equal(result.scope,'supported_free_server_records');
 assert.equal(result.status,'ready');
 assert.ok(!JSON.stringify(result).includes(A));
 assert.ok(result.exclusions.some(x=>x.includes('фото')));
 assert.equal(f.readCount(),1);
 assert.equal(f.unsubscribed(),true);
});
test('foreign response, unexpected sections, internal or signed fields fail closed',()=>{
 assert.throws(()=>parseOwnFreeDataExport(envelope(B),A),/invalid_export_response/);
 const x=envelope(); delete x.sections.profile; x.sections.unknown={status:'ready',rows:[]};
 assert.throws(()=>parseOwnFreeDataExport(x,A),/invalid_export_response/);
 const y=envelope(); y.sections.profile.rows=[{avatar_url:'SECRET'}];
 assert.throws(()=>parseOwnFreeDataExport(y,A),/invalid_export_response/);
 const z=envelope(); z.sections.recipes.rows=[{ingredients:[{signed_url:'SECRET'}]}];
 assert.throws(()=>parseOwnFreeDataExport(z,A),/invalid_export_response/);
});
test('partial export is explicitly labelled; inconsistent, silent or truncated statuses rejected',()=>{
 const x=envelope(); x.status='partial'; x.sections.workout_days.status='limit';
 const d=parseOwnFreeDataExport(x,A);
 assert.equal(d.status,'partial'); assert.equal(d.sections.workout_days.status,'limit');
 x.status='ready'; assert.throws(()=>parseOwnFreeDataExport(x,A));
 x.status='partial'; x.sections.workout_days.rows=[{date:'2026-01-01'}]; assert.throws(()=>parseOwnFreeDataExport(x,A));
});
test('account switch while waiting, including switch back, prevents stale download',async()=>{
 const f=fixture(), promise=collectOwnFreeData(A,f.transport,new AbortController().signal);
 await tick(); assert.equal(f.readCount(),1);
 f.switchOwner(B); f.switchOwner(A); f.release(envelope());
 await assert.rejects(promise,/export_session_changed/);
 assert.equal(f.unsubscribed(),true);
});
test('logged out before start prevents RPC; aborted in-flight request discarded',async()=>{
 const f=fixture();f.switchOwner(null);
 await assert.rejects(collectOwnFreeData(A,f.transport,new AbortController().signal),/export_session_changed/);
 assert.equal(f.readCount(),0);
 const g=fixture(), controller=new AbortController(), promise=collectOwnFreeData(A,g.transport,controller.signal);
 await tick(); controller.abort();g.release(envelope());
 await assert.rejects(promise,/export_session_changed/);
 assert.equal(g.unsubscribed(),true);
});
test('server error does not become an empty successful export',async()=>{
 const f=fixture();
 const transport={...f.transport,read:async()=>{throw new Error('test server unavailable');}};
 await assert.rejects(collectOwnFreeData(A,transport,new AbortController().signal),/test server unavailable/);
 assert.equal(f.unsubscribed(),true);
});
