import test from 'node:test';
import assert from 'node:assert/strict';
import { lookupNativeBarcodeV2 } from '../nativeBarcodeV2';
import { isNativeBarcodeV2Enabled } from '../nativeManualFoodStaging';

const barcode='0123456789012';
const label={id:'11111111-1111-4111-8111-111111111111',name:'Напиток',brand:null,basis:'PER_100_ML',unit:'ml',barcode,
  per_basis:{calories:'80',protein:'2',fat:'3',carbs:'4',fiber:null}};
test('exact opt-in gate matches runtime and backend; defaults and spoofed hosts closed',()=>{
  const stage='https://ozidryfvhkcbtpnulakq.supabase.co', prod='https://dtsdnhbcwpbfrhcazqkb.supabase.co';
  assert.equal(isNativeBarcodeV2Enabled('staging',stage,'staging-preview',false,'web'),true);
  assert.equal(isNativeBarcodeV2Enabled('production',prod,'mobile',true,'android'),true);
  assert.equal(isNativeBarcodeV2Enabled('production',prod,'production',false,'web'),true);
  assert.equal(isNativeBarcodeV2Enabled(undefined,prod,'mobile',true,'android'),false);
  assert.equal(isNativeBarcodeV2Enabled('production',stage,'mobile',true,'android'),false);
  assert.equal(isNativeBarcodeV2Enabled('production',prod+'/','mobile',true,'android'),false);
  assert.equal(isNativeBarcodeV2Enabled('production',prod,'mobile',true,'ios'),false);
  assert.equal(isNativeBarcodeV2Enabled('staging',stage,'mobile',false,'web'),false);
});
test('lookup matches exact barcode, returns native units, fails closed except explicit none',async()=>{
  let data:unknown={status:'native',label};
  let error: {code:string}|null=null;
  let calls=0;
  const rpc=async (name:string,args:Record<string,unknown>)=>{
    assert.equal(name,'lookup_native_manual_food_barcode_v2');assert.deepEqual(args,{p_barcode:barcode});calls++;
    return {data,error};
  };
  assert.equal((await lookupNativeBarcodeV2({rpc},barcode))?.unit,'ml');
  data={status:'native',label:{...label,basis:'PER_PORTION',unit:'portion'}};
  assert.equal((await lookupNativeBarcodeV2({rpc},barcode))?.unit,'portion');
  data={status:'none'};
  assert.equal(await lookupNativeBarcodeV2({rpc},barcode),null);
  data={status:'ambiguous'};
  await assert.rejects(lookupNativeBarcodeV2({rpc},barcode),/barcode_ambiguous/);
  data={status:'native',label:{...label,barcode:'4006381333931'}};
  await assert.rejects(lookupNativeBarcodeV2({rpc},barcode),/invalid_response/);
  error={code:'42501'};
  await assert.rejects(lookupNativeBarcodeV2({rpc},barcode),/lookup_failed/);
  await assert.rejects(lookupNativeBarcodeV2({rpc},'0123456789013'),/barcode_invalid/);
  assert.equal(calls,6);
});
