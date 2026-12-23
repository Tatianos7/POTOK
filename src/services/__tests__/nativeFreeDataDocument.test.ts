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
 let readCalls=0,writeCalls=0,discardCalls=0,verifyCalls=0;
 const choose=deferred<unknown>(), read=deferred<unknown>();
 const transport={
  currentOwner:async()=>owner,verifyOwner:async()=>{verifyCalls++;return owner;},
  observeOwnerChange(cb:(next:string|null)=>void){watcher=cb;return()=>{watcher=undefined;}},
  async read(_signal:AbortSignal){readCalls++;return read.promise;},
 };
 const target={
  choose:()=>choose.promise,
  async write(input:{token:string,text:string}){writeCalls++;assert.equal(input.token,token);
    assert.ok(!input.text.includes(A));return {status:'saved',bytes:new TextEncoder().encode(input.text).length};},
  async discard(input:{token:string}){discardCalls++;assert.equal(input.token,token);},
 };
 const controller=new AbortController();
 return {choose,read,transport,target,controller,switchOwner(next:string|null){owner=next;watcher?.(next);},
  count:()=>({readCalls,writeCalls,discardCalls,verifyCalls}),observing:()=>Boolean(watcher)};
}
const chosen={status:'chosen',token};
const run=(f:ReturnType<typeof setup>)=>saveOwnFreeDataToNativeDocument(A,f.transport,f.target,f.controller.signal,()=>true);

test('user chooses destination before any export collection; previously verified owner reverified before one-shot write',async()=>{
 const f=setup(), result=run(f);await tick();assert.equal(f.count().readCalls,0);assert.equal(f.count().verifyCalls,0);
 f.choose.resolve(chosen);await tick();assert.equal(f.count().readCalls,1);assert.equal(f.count().verifyCalls,1);
 f.read.resolve(envelope());assert.equal(await result,'ready');
 assert.deepEqual(f.count(),{readCalls:1,writeCalls:1,discardCalls:1,verifyCalls:2});assert.equal(f.observing(),false);
});
test('picker cancellation or malformed token does not read or write data',async()=>{
 const f=setup(), result=run(f);f.choose.resolve({status:'cancelled'});assert.equal(await result,'cancelled');
 assert.deepEqual(f.count(),{readCalls:0,writeCalls:0,discardCalls:0,verifyCalls:0});
 const g=setup(), bad=run(g);g.choose.resolve({status:'chosen',token:'content://external'});
 await assert.rejects(bad,/export_picker_invalid/);assert.equal(g.count().readCalls,0);
});
test('A to B to A while picker is open permanently invalidates export',async()=>{
 const f=setup(), result=run(f);await tick();f.switchOwner(B);f.switchOwner(A);f.choose.resolve(chosen);
 await assert.rejects(result,/export_session_changed/);
 assert.equal(f.count().readCalls,0);assert.equal(f.count().writeCalls,0);assert.equal(f.count().discardCalls,1);
});
test('owner changes or signal aborts while reading; no native write',async()=>{
 for(const method of ['switch','abort']){
  const f=setup(), result=run(f);f.choose.resolve(chosen);await tick();
  if(method==='switch'){f.switchOwner(B);f.switchOwner(A);}else f.controller.abort();
  f.read.resolve(envelope());await assert.rejects(result,/export_session_changed/);
  assert.equal(f.count().writeCalls,0);assert.equal(f.count().discardCalls,1);
 }
});
test('foreign response stops before writing, and failed or partial native confirmation never becomes success',async()=>{
 const f=setup(), result=run(f);f.choose.resolve(chosen);f.read.resolve(envelope(B));
 await assert.rejects(result,/invalid_export_response/);assert.equal(f.count().writeCalls,0);
 const g=setup();const badTarget={...g.target,write:async()=>({status:'saved',bytes:1})};
 const p=saveOwnFreeDataToNativeDocument(A,g.transport,badTarget,g.controller.signal,()=>true);
 g.choose.resolve(chosen);g.read.resolve(envelope());await assert.rejects(p,/export_write_unconfirmed/);
 assert.equal(g.count().discardCalls,1);
});
test('screen leaves while picker is open or native writer rejects, no fallback download',async()=>{
 const f=setup();let current=true;
 const result=saveOwnFreeDataToNativeDocument(A,f.transport,f.target,f.controller.signal,()=>current);
 await tick();current=false;f.choose.resolve(chosen);
 await assert.rejects(result,/export_session_changed/);assert.equal(f.count().readCalls,0);
 const g=setup();
 const failed=saveOwnFreeDataToNativeDocument(A,g.transport,{...g.target,write:async()=>{throw new Error('device_write_failed');}},g.controller.signal,()=>true);
 g.choose.resolve(chosen);g.read.resolve(envelope());await assert.rejects(failed,/device_write_failed/);
 assert.equal(g.count().discardCalls,1);
});
