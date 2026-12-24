import test from 'node:test';
import assert from 'node:assert/strict';
import {barcodeCameraConstraints,isFrontBarcodeCamera,isRearBarcodeCamera,rearBarcodeCameraCandidates,requestContinuousBarcodeFocus,validProductBarcode} from '../productBarcode';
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

test('live barcode requests rear-only HD and never probes known front or unsafe generic cameras', () => {
  const ideal = {width:{ideal:1280},height:{ideal:1280},aspectRatio:{ideal:1}};
  assert.deepEqual(barcodeCameraConstraints(),{...ideal,facingMode:{exact:'environment'}});
  assert.deepEqual(barcodeCameraConstraints('rear-b'),{...ideal,deviceId:{exact:'rear-b'}});
  assert.deepEqual(barcodeCameraConstraints('generic',true),{...ideal,deviceId:{exact:'generic'},facingMode:{exact:'environment'}});
  const cameras = [
    {kind:'videoinput',deviceId:'front',label:'Front Camera'},
    {kind:'videoinput',deviceId:'rear-a',label:'camera2 0 facing back'},
    {kind:'videoinput',deviceId:'rear-b',label:'camera2 2 facing back'},
    {kind:'videoinput',deviceId:'rear-a',label:'Duplicate rear'},
    {kind:'videoinput',deviceId:'generic',label:'Camera 3'},
    {kind:'videoinput',deviceId:'ambiguous',label:'Camera 4'},
    {kind:'videoinput',deviceId:'ambiguous',label:'Front Camera'},
    {kind:'videoinput',deviceId:'default',label:''},
    {kind:'audioinput',deviceId:'mic',label:'Microphone'},
  ] satisfies Pick<MediaDeviceInfo, 'kind' | 'deviceId' | 'label'>[];
  const known=[{id:'rear-a',requireRear:false},{id:'rear-b',requireRear:false}];
  assert.deepEqual(rearBarcodeCameraCandidates(cameras,false),known);
  assert.deepEqual(rearBarcodeCameraCandidates(cameras,true),[...known,{id:'generic',requireRear:true}]);
  assert.equal(isFrontBarcodeCamera('Camera 3','user'),true);
  assert.equal(isFrontBarcodeCamera('Фронтальная камера','environment'),true);
  assert.equal(isRearBarcodeCamera('Camera 3'),false);
  assert.equal(isRearBarcodeCamera('Camera 3','environment'),true);
  assert.equal(isRearBarcodeCamera('front','environment'),false);
});

test('camera requests continuous autofocus only when supported and preserves all previous capture constraints', async()=>{
  const applied: MediaTrackConstraints[]=[];
  const old = {...barcodeCameraConstraints('rear-b'),frameRate:{ideal:24},
    focusMode:{ideal:'manual'},advanced:[{focusMode:'manual',torch:true},{zoom:1.2},{focusMode:'single-shot'}]};
  const base={
    getCapabilities:()=>({focusMode:['manual','continuous']} as MediaTrackCapabilities),
    getConstraints:()=>old as unknown as MediaTrackConstraints,
    getSettings:()=>({}),
    applyConstraints:async(value:MediaTrackConstraints)=>{applied.push(value);},
  };
  assert.equal(await requestContinuousBarcodeFocus(base),true);
  assert.deepEqual(applied,[{...barcodeCameraConstraints('rear-b'),frameRate:{ideal:24},
    advanced:[{torch:true},{zoom:1.2}],focusMode:{exact:'continuous'}}]);
  assert.equal(old.advanced[0].focusMode,'manual');
  for(const modes of [undefined,[],['manual'],['single-shot']]){
    assert.equal(await requestContinuousBarcodeFocus({...base,getCapabilities:()=>({focusMode:modes} as MediaTrackCapabilities)}),false);
  }
  assert.equal(await requestContinuousBarcodeFocus({...base,getSettings:()=>({focusMode:'continuous'} as MediaTrackSettings)}),true);
  assert.equal(applied.length,1);
  assert.equal(await requestContinuousBarcodeFocus({...base,getSettings:()=>({focusMode:'manual'} as MediaTrackSettings)}),false);
  assert.equal(applied.length,2);
  assert.equal(await requestContinuousBarcodeFocus({...base,applyConstraints:async()=>{throw Error('NotSupportedError');}}),false);
  assert.equal(await requestContinuousBarcodeFocus({...base,getCapabilities:()=>{throw Error('closed');}}),false);
});
