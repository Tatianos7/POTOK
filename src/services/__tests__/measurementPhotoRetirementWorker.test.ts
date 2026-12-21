import assert from 'node:assert/strict';
import test from 'node:test';
import { processRetirementBatch, retirementHttpHandler } from '../../../supabase/functions/measurement-photo-retirement/worker';
const a='92ec3197-0c07-4256-95a1-7723aeaca7a7';
const p=(slot:string)=>`user/${a}/measurements/2026-12-21/${slot}.jpg`;
test('worker only acknowledges successful Storage deletion, leaves failures for retry, ignores invalid paths',async()=>{
  const removed:string[]=[], ack:string[]=[];
  const result=await processRetirementBatch({
    batch:async()=>['main_1','main_2','main_3'].map(slot=>({user_id:a,object_path:p(slot)})).concat({user_id:a,object_path:'other/private.jpg'}),
    remove:async path=>{removed.push(path);return path!==p('main_2');},
    acknowledge:async item=>{ack.push(item.object_path);return item.object_path!==p('main_3');}
  });
  assert.deepEqual(result,{checked:4,removed:1,pending:3});
  assert.deepEqual(removed,[p('main_1'),p('main_2'),p('main_3')]);
  assert.deepEqual(ack,[p('main_1'),p('main_3')]);
});
test('HTTP handler fails closed without job secret and never accepts request-body paths',async()=>{
  const secret='x'.repeat(40);
  let calls=0;
  const makePort=()=>({batch:async()=>{calls++;return[];},remove:async()=>false,acknowledge:async()=>false});
  const handler=retirementHttpHandler(secret,makePort);
  const request=(s?:string)=>new Request('https://localhost',{method:'POST',headers:s?{'x-potok-cleanup-secret':s}:{},body:JSON.stringify({object_path:'evil/path'})});
  assert.equal((await handler(request())).status,401);
  assert.equal((await handler(request('wrong'))).status,401);
  assert.equal((await retirementHttpHandler(undefined,makePort)(request(secret))).status,503);
  assert.equal(calls,0);
  assert.equal((await handler(request(secret))).status,200);
  assert.equal(calls,1);
});
