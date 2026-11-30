import assert from 'node:assert/strict';
import test from 'node:test';
import {createGenerationBackgroundDispatcherV1} from '../../supabase/functions/adaptive-nutrition-generate-v2/worker-dispatch.ts';

const id='93020000-0000-4000-8000-000000000060';
test('only a valid database request schedules one attempt and closes both restricted pools',async()=>{
  const calls:string[]=[];let task:Promise<void>|undefined;
  const dispatch=createGenerationBackgroundDispatcherV1({
    async createRuntime(){calls.push('open');return {
      async continue(x){calls.push(x);},async close(){calls.push('close');},
    };},
    waitUntil(p){task=p;},
  });
  assert.throws(()=>dispatch('bad'),/INVALID_GENERATION_REQUEST_ID/);
  assert.equal(task,undefined);
  dispatch(id);await task;
  assert.deepEqual(calls,['open',id,'close']);
});

test('failure to register background work never starts a privileged connection',async()=>{
  let opened=0;
  const dispatch=createGenerationBackgroundDispatcherV1({
    async createRuntime(){opened++;throw Error('private');},
    waitUntil(){throw Error('scheduler_unavailable');},
  });
  assert.throws(()=>dispatch(id),/scheduler_unavailable/);
  await Promise.resolve();await Promise.resolve();
  assert.equal(opened,0);
});

test('worker failure does not reveal details and still closes the runtime',async()=>{
  let closed=0,task:Promise<void>|undefined;
  const dispatch=createGenerationBackgroundDispatcherV1({
    async createRuntime(){return {async continue(){throw Error('sensitive connection data');},
      async close(){closed++;}};},
    waitUntil(p){task=p;},
  });
  dispatch(id);await assert.doesNotReject(task!);
  assert.equal(closed,1);
});

test('same request is not started twice in one live isolate',async()=>{
  let open=0,finish!:()=>void,task:Promise<void>|undefined;
  const pending=new Promise<void>(resolve=>{finish=resolve;});
  const dispatch=createGenerationBackgroundDispatcherV1({
    async createRuntime(){open++;return {async continue(){await pending;},async close(){}};},
    waitUntil(p){task=p;},
  });
  dispatch(id);dispatch(id);await Promise.resolve();
  assert.equal(open,1);
  finish();await task;
});
