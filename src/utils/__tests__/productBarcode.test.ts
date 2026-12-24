import test from 'node:test';
import assert from 'node:assert/strict';
import {requestContinuousBarcodeFocus,validProductBarcode} from '../productBarcode';
import {resolveExactBarcode} from '../../services/exactBarcodeLookup';
import {saveManualFoodDiaryPortion} from '../manualFoodFlow';

test('local GTIN validation preserves the leading zero, rejects checksum and QR text',()=>{
  assert.equal(validProductBarcode(' 0123456789012 '),'0123456789012');
  assert.equal(validProductBarcode('4006381333931'),'4006381333931');
  for(const bad of ['4006381333932','https://example.test/abc','123','0123456789012x',123456789012]) assert.equal(validProductBarcode(bad),null);
});

test('unknown scan -> cancel (no write) -> save private gram product -> exact scan again',async()=>{
  const barcode='0123456789012', owner='test-a';
  type Row={id:string; barcode:string; source:string; created_by_user_id:string; name:string; calories:number; protein:number; fat:number; carbs:number};
  const foods:Row[]=[];
  const reader=(uid:string)=>({sessionUserId:async()=>uid,findOwned:async(code:string, id:string)=>foods.filter(row=>row.created_by_user_id===id&&row.barcode===code),findShared:async()=>[]});
  assert.equal(await resolveExactBarcode(barcode,owner,reader(owner)),null);
  assert.equal(foods.length,0);
  const input={requestId:'synthetic-1',userId:owner,grams:100,date:'2026-12-24',mealType:'lunch' as const,
    foodData:{name:'Тест',barcode,brand:null,photo:null,fiber:null,unit:'g',calories:100,protein:5,fat:4,carbs:10}};
  const deps={create:async(user:string,data:typeof input.foodData,requestId:string)=>{
    const prior=foods.find(row=>row.id===requestId);
    const food=prior??{...data,id:requestId,source:'user',created_by_user_id:user};
    if(!prior)foods.push(food);
    return food as any;
  },add:async()=>{}};
  await saveManualFoodDiaryPortion(input,deps as any);
  await saveManualFoodDiaryPortion(input,deps as any);
  assert.equal(foods.length,1);
  assert.equal((await resolveExactBarcode(barcode,owner,reader(owner)))?.barcode, barcode);
  assert.equal(await resolveExactBarcode(barcode,'test-b',reader('test-b')),null);
});

test('camera requests continuous autofocus only when supported and never breaks a scan', async()=>{
  const applied: MediaTrackConstraints[]=[];
  const base={getRunningTrackCapabilities:()=>({focusMode:['manual','continuous']} as MediaTrackCapabilities),applyVideoConstraints:async(value:MediaTrackConstraints)=>{applied.push(value);}};
  assert.equal(await requestContinuousBarcodeFocus(base),true);
  assert.deepEqual(applied,[{advanced:[{focusMode:'continuous'}]}]);
  for(const modes of [undefined,[],['manual'],['single-shot']]){
    assert.equal(await requestContinuousBarcodeFocus({...base,getRunningTrackCapabilities:()=>({focusMode:modes} as MediaTrackCapabilities)}),false);
  }
  assert.equal(applied.length,1);
  assert.equal(await requestContinuousBarcodeFocus({...base,applyVideoConstraints:async()=>{throw Error('NotSupportedError');}}),false);
  assert.equal(await requestContinuousBarcodeFocus({...base,getRunningTrackCapabilities:()=>{throw Error('closed');}}),false);
});
