import assert from 'node:assert/strict';
import test from 'node:test';
import { FREE_PRODUCTION_BACKEND as production, FREE_STAGING_BACKEND as staging,
  isAndroidFreeParityEnabled, isNutritionLabelPhotoEnabled, supportReleaseAccess } from '../androidFreeParity';

test('Android parity requires the matching explicit release, mobile mode and native Android', () => {
  const valid = { mode: 'mobile', release: 'staging', backend: staging, native: true, platform: 'android' };
  assert.equal(isAndroidFreeParityEnabled(valid), true);
  assert.equal(isAndroidFreeParityEnabled({...valid, release: 'production', backend: production}), true);
  for (const bad of [{release: undefined},{release:'true'},{backend: production},{backend: staging+'/'},
    {backend: staging+'.example'},{native:false},{platform:'ios'},{platform:'web'},{mode:'production'},{mode:'staging-preview'}]) {
    assert.equal(isAndroidFreeParityEnabled({...valid,...bad}),false,JSON.stringify(bad));
  }
});
test('existing web OCR release is preserved, Android OCR never comes on via a web flag', () => {
  const web={mode:'production',stagingPreview:'false',staging:'false',web:'true',backend:production,native:false,androidParity:false};
  assert.equal(isNutritionLabelPhotoEnabled(web),true);
  assert.equal(isNutritionLabelPhotoEnabled({...web,backend:staging}),false);
  assert.equal(isNutritionLabelPhotoEnabled({...web,native:true}),false);
  assert.equal(isNutritionLabelPhotoEnabled({...web,mode:'staging-preview',stagingPreview:'true',staging:'true',backend:staging}),true);
  assert.equal(isNutritionLabelPhotoEnabled({...web,mode:'mobile',native:true}),false);
  assert.equal(isNutritionLabelPhotoEnabled({...web,mode:'mobile',native:true,androidParity:true}),true);
});
test('support parity never releases native staff operations', () => {
  assert.deepEqual(supportReleaseAccess({web:'true',native:false,androidParity:false}),{personal:true,staff:true});
  assert.deepEqual(supportReleaseAccess({web:'true',native:true,androidParity:false}),{personal:false,staff:false});
  assert.deepEqual(supportReleaseAccess({web:'false',native:true,androidParity:true}),{personal:true,staff:false});
  assert.deepEqual(supportReleaseAccess({web:'true',native:true,androidParity:true}),{personal:true,staff:false});
});
