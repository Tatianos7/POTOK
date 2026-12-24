import test from 'node:test';
import assert from 'node:assert/strict';
import { FREE_EXPORT_SECTIONS, saveOwnFreeDataToNativeDocument } from '../freeDataExportService';
const A='a0000000-0000-4000-8000-000000000001', B='b0000000-0000-4000-8000-000000000002';
const token='e0000000-0000-4000-8000-000000000001';
const envelope=(owner=A)=>({version:1,ownerId:owner,generatedAt:'2026-12-22T00:00:00Z',status:'ready',
 sections:Object.fromEntries(FREE_EXPORT_SECTIONS.map(k=>[k,{status:'ready',rows:[]}]))});
function deferred<T>() { let resolve!:(value:T)=>void; const promise=new Promise<T>(res=>{resolve=res}); return {promise,resolve}; }
const tick=()=>new Promise(res=>setTimeout(res,0));
function setup() {
 let owner:string|null=A, watcher:((owner:string|null)=>void)|undefined;
 let readCalls=0,writeCalls=0,discardCalls=0,verifyCalls=0,chooseCalls=0;
 const choose=deferred<unknown>(), read=deferred<unknown>();
 const transport={
  currentOwner:async()=>owner,verifyOwner:async()=>{verifyCalls++;return owner;},
  observeOwnerChange(cb:(next:string|null)=>void){watcher=cb;return()=>{watcher=undefined;}},
  async read(_signal:AbortSignal){readCalls++;return read.promise;},
 };
 const target={
  choose:()=>{chooseCalls++;return choose.promise;},
  async write(input:{token:string,text:string}){writeCalls++;assert.equal(input.token,token);
    assert.ok(!input.text.includes(A));return {status:'saved',bytes:new TextEncoder().encode(input.text).length};},
  async discard(input:{token:string}){discardCalls++;assert.equal(input.token,token);},
 };
 const controller=new AbortController();
 return {choose,read,transport,target,controller,switchOwner(next:string|null){owner=next;watcher?.(next);},
  count:()=>({readCalls,writeCalls,discardCalls,verifyCalls,chooseCalls}),observing:()=>Boolean(watcher)};
}
const chosen={status:'chosen',token};
const run=(f:ReturnType<typeof setup>)=>saveOwnFreeDataToNativeDocument(A,f.transport,f.target,f.controller.signal,()=>true);

test('prepares and validates owner snapshot before picker creates a document, then verifies before write',async()=>{
 const f=setup(), phases:string[]=[];
 const result=saveOwnFreeDataToNativeDocument(A,f.transport,f.target,f.controller.signal,()=>true,p=>phases.push(p));
 await tick();assert.equal(f.count().readCalls,1);assert.equal(f.count().chooseCalls,0);
 f.read.resolve(envelope());await tick();assert.equal(f.count().chooseCalls,1);assert.equal(f.count().verifyCalls,2);
 f.choose.resolve(chosen);assert.equal(await result,'ready');await tick();
 assert.deepEqual(phases,['preparing','selecting','saving']);
 assert.deepEqual(f.count(),{readCalls:1,writeCalls:1,discardCalls:1,verifyCalls:3,chooseCalls:1});assert.equal(f.observing(),false);
});
test('cancelled or malformed picker does not write data',async()=>{
 const f=setup(), result=run(f);f.read.resolve(envelope());f.choose.resolve({status:'cancelled'});assert.equal(await result,'cancelled');
 assert.equal(f.count().writeCalls,0);assert.equal(f.count().discardCalls,0);
 const g=setup(), bad=run(g);g.read.resolve(envelope());g.choose.resolve({status:'chosen',token:'content://external'});
 await assert.rejects(bad,/export_picker_invalid/);assert.equal(g.count().writeCalls,0);
});
test('A to B to A while picker is open permanently invalidates export; late token discarded',async()=>{
 const f=setup(), result=run(f);f.read.resolve(envelope());await tick();assert.equal(f.count().chooseCalls,1);
 f.switchOwner(B);f.switchOwner(A);await assert.rejects(result,/export_session_changed/);f.choose.resolve(chosen);await tick();
 assert.equal(f.count().writeCalls,0);assert.equal(f.count().discardCalls,1);
});
test('owner changes or signal aborts while reading; no picker or native write',async()=>{
 for(const method of ['switch','abort']){
  const f=setup(), result=run(f);await tick();
  if(method==='switch'){f.switchOwner(B);f.switchOwner(A);}else f.controller.abort();
  await assert.rejects(result,/export_session_changed/);f.read.resolve(envelope());await tick();
  assert.equal(f.count().chooseCalls,0);assert.equal(f.count().writeCalls,0);assert.equal(f.count().discardCalls,0);
 }
});
test('foreign response stops before picker, failed or partial native confirmation never becomes success',async()=>{
 const f=setup(), result=run(f);f.read.resolve(envelope(B));
 await assert.rejects(result,/invalid_export_response/);assert.equal(f.count().chooseCalls,0);assert.equal(f.count().writeCalls,0);
 const g=setup();const badTarget={...g.target,write:async()=>({status:'saved',bytes:1})};
 const p=saveOwnFreeDataToNativeDocument(A,g.transport,badTarget,g.controller.signal,()=>true);
 g.choose.resolve(chosen);g.read.resolve(envelope());await assert.rejects(p,/export_write_unconfirmed/);await tick();
 assert.equal(g.count().discardCalls,1);
});
test('screen leaves while picker is open or native writer rejects, no fallback download',async()=>{
 const f=setup();let current=true;
 const result=saveOwnFreeDataToNativeDocument(A,f.transport,f.target,f.controller.signal,()=>current);
 f.read.resolve(envelope());await tick();current=false;f.choose.resolve(chosen);
 await assert.rejects(result,/export_session_changed/);await tick();assert.equal(f.count().writeCalls,0);assert.equal(f.count().discardCalls,1);
 const g=setup();
 const failed=saveOwnFreeDataToNativeDocument(A,g.transport,{...g.target,write:async()=>{throw new Error('device_write_failed');}},g.controller.signal,()=>true);
 g.choose.resolve(chosen);g.read.resolve(envelope());await assert.rejects(failed,/device_write_failed/);await tick();
 assert.equal(g.count().discardCalls,1);
});
const timeouts={preparing:50,selecting:50,saving:50};
test('stalled authentication or RPC times out before a document exists',async()=>{
 for(const method of ['currentOwner','verifyOwner','read'] as const){
  const f=setup();const transport={...f.transport,[method]:()=>new Promise(()=>{})};
  await assert.rejects(saveOwnFreeDataToNativeDocument(A,transport,f.target,f.controller.signal,()=>true,()=>{},timeouts),/export_timeout/);
  assert.equal(f.count().chooseCalls,0);assert.equal(f.count().writeCalls,0);assert.equal(f.observing(),false);
 }
});
test('picker timeout disposes late selection; stalled native write/discard cannot leave loading indefinitely',async()=>{
 const f=setup();f.read.resolve(envelope());
 await assert.rejects(saveOwnFreeDataToNativeDocument(A,f.transport,f.target,f.controller.signal,()=>true,()=>{},timeouts),/export_timeout/);
 f.choose.resolve(chosen);await tick();assert.equal(f.count().discardCalls,1);assert.equal(f.count().writeCalls,0);
 const g=setup();g.read.resolve(envelope());g.choose.resolve(chosen);
 const target={...g.target,write:()=>new Promise(()=>{}),discard:()=>new Promise<void>(()=>{})};
 await assert.rejects(saveOwnFreeDataToNativeDocument(A,g.transport,target,g.controller.signal,()=>true,()=>{},timeouts),/export_timeout/);
 assert.equal(g.observing(),false);
});
