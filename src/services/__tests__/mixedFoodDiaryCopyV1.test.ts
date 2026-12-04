import test from 'node:test';
import assert from 'node:assert/strict';
import type { MealEntry } from '../../types';
import type { NativeManualDiaryRowV1, NativeManualDiaryTransportV1 } from '../nativeManualFoodDiaryV1';
import { copyMixedFoodDiaryV1, mixedGramKey, mixedNativeKey } from '../mixedFoodDiaryCopyV1';

const id = '11111111-2222-4333-8444-555555555555';
const owner = '01111111-2222-4333-8444-555555555555';
const grams = {id,weight:150.25, calories:203, fat:10.1} as MealEntry;
const native = {id,date:'2025-01-15',mealType:'lunch',snapshot:{ownerId:owner,amount:'200.000'}} as NativeManualDiaryRowV1;
const input = {sourceDate:'2025-01-15',sourceMeal:'lunch',targetDate:'2025-01-15',targetMeal:'dinner',
  selectedKeys:[mixedGramKey(id),mixedNativeKey(id)],gramEntries:[grams],nativeEntries:[native]} as const;

test('namespaced IDs can coincide and a mixed copy uses one RPC carrying only source IDs and quantities', async () => {
  const calls: unknown[]=[];
  const rpc:NativeManualDiaryTransportV1['rpc']=async (name,args)=>{calls.push([name,args]);return {data:2,error:null};};
  await copyMixedFoodDiaryV1({rpc},owner,input);
  assert.deepEqual(calls, [['copy_mixed_food_diary_v1',{
    p_source_day:input.sourceDate,p_source_meal_type:'lunch',p_target_day:input.targetDate,p_target_meal_type:'dinner',
    p_gram_source_ids:[id],p_gram_expected_amounts:['150.25'],p_native_source_ids:[id],p_native_expected_amounts:['200.000'],
    p_time_zone:Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  }]]);
});

test('selection can contain only one type from an otherwise mixed source', async () => {
  await copyMixedFoodDiaryV1({rpc:async(_,args)=>{
    assert.deepEqual(args.p_gram_source_ids,[]);assert.deepEqual(args.p_native_source_ids,[id]);
    return {data:1,error:null};
  }},owner,{...input,selectedKeys:[mixedNativeKey(id)]});
});

test('bad dates, foreign native records and unknown IDs cannot reach the server', async () => {
  let touched=0; const transport={rpc:async()=>{touched++;return {data:2,error:null};}};
  await assert.rejects(copyMixedFoodDiaryV1(transport,owner,{...input,targetDate:'2999-01-01'}), {code:'invalid'});
  await assert.rejects(copyMixedFoodDiaryV1(transport,owner,{...input,selectedKeys:['bad']}), {code:'source_changed'});
  await assert.rejects(copyMixedFoodDiaryV1(transport,owner,{...input,nativeEntries:[{...native,snapshot:{...native.snapshot,ownerId:id}}]}), {code:'source_changed'});
  assert.equal(touched,0);
});

test('a short response cannot report success; conflicts and unsupported source are actionable', async () => {
  const pairs=[['P0002','source_changed'],['22023','invalid'],['PM002','unsupported_source'],['23505','destination_conflict']];
  for (const [sqlstate,code] of pairs) await assert.rejects(copyMixedFoodDiaryV1({rpc:async()=>({data:null,error:{code:sqlstate}})},owner,input),{code});
  await assert.rejects(copyMixedFoodDiaryV1({rpc:async()=>({data:1,error:null})},owner,input),{code:'unavailable'});
});
