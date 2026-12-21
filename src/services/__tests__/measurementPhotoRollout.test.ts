import test from 'node:test';
import assert from 'node:assert/strict';
import {resolvePhotoMutationMode} from '../measurementPhotoRollout';
const missing = {data:null,error:{code:'PGRST202',message:'Could not find function public.measurement_photo_retirement_enabled_v1 in schema cache'}};
test('pre-cutover website keeps legacy writes only when exact capability is missing',()=>{
  assert.equal(resolvePhotoMutationMode(missing,false),'legacy');
  assert.equal(resolvePhotoMutationMode({data:true,error:null},false),'retirement');
});
test('migration ready is monotonic; missing capability cannot downgrade activated client',()=>{
  assert.equal(resolvePhotoMutationMode(missing,true),'paused');
  assert.equal(resolvePhotoMutationMode({data:false,error:null},true),'paused');
});
test('network or unexpected errors and bogus data fail closed',()=>{
  for(const response of [{data:null,error:{code:'500',message:'network'}},{data:null,error:{code:'PGRST202',message:'other function'}},{data:null,error:null},{data:'true',error:null}])assert.equal(resolvePhotoMutationMode(response,false),'paused');
});
