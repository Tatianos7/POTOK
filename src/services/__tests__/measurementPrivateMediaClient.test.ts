import test from 'node:test';
import assert from 'node:assert/strict';
import {measurementGatewayEnabled,readMeasurementPrivateMedia} from '../measurementPrivateMediaClient';
const owner='11111111-2222-4333-8444-555555555555';
const asset='11111111-2222-4333-8444-555555555556';
const other='11111111-2222-4333-8444-555555555557';
const photo=new Uint8Array([255,216,255,217]);
const session={user:{id:owner},access_token:'synthetic'};
const response=()=>new Response(photo,{status:200,headers:{'Content-Type':'image/jpeg','Content-Length':'4','Cache-Control':'private, no-store'}});
test('flag restricted to explicitly configured Stage preview, never prod or APK',()=>{
 const env={MODE:'staging-preview',VITE_SUPABASE_URL:'https://ozidryfvhkcbtpnulakq.supabase.co',VITE_POTOK_PRIVATE_MEASUREMENT_GATEWAY:'true',VITE_POTOK_STAGING_PREVIEW:'true'};
 assert.equal(measurementGatewayEnabled(env),true);
 for(const x of [{MODE:'production'},{MODE:'mobile'},{VITE_POTOK_PRIVATE_MEASUREMENT_GATEWAY:'false'},{VITE_SUPABASE_URL:'https://dtsdnhbcwpbfrhcazqkb.supabase.co'}])assert.equal(measurementGatewayEnabled({...env,...x}),false);
});
test('one protected request binds ID and variant, returns JPEG bytes only',async()=>{
 let count=0;
 const b=await readMeasurementPrivateMedia({session:async()=>session,ownerAllowed:()=>true,anonKey:'synthetic-public',fetch:async(url,init)=>{count++;assert.match(String(url),/\/functions\/v1\/measurement-private-media-v1$/);assert.equal(init?.cache,'no-store');assert.equal(init?.redirect,'error');assert.deepEqual(JSON.parse(String(init?.body)),{assetId:asset,variant:'thumbnail'});return response();}},owner,asset,'thumbnail');
 assert.equal(count,1);assert.deepEqual(new Uint8Array(await b!.arrayBuffer()),photo);
});
test('server denies, cached HTTP, malformed response or changed session all fail closed',async()=>{
 const base={session:async()=>session,ownerAllowed:()=>true,anonKey:'synthetic-public',fetch:async()=>response()};
 for(const fetch of [async()=>new Response(null,{status:403}),async()=>new Response(photo,{headers:{'Content-Type':'image/jpeg','Content-Length':'4'}}),async()=>new Response(photo,{headers:{'Content-Type':'image/jpeg','Content-Length':'3','Cache-Control':'no-store'}}),async()=>new Response('html',{headers:{'Content-Type':'image/jpeg','Content-Length':'4','Cache-Control':'no-store'}})])assert.equal(await readMeasurementPrivateMedia({...base,fetch},owner,asset,'original'),null);
 let n=0;assert.equal(await readMeasurementPrivateMedia({...base,session:async()=>++n===1?session:{user:{id:other},access_token:'changed'}},owner,asset,'original'),null);
 assert.equal(await readMeasurementPrivateMedia({...base,session:async()=>null,fetch:async()=>{throw Error('must not fetch')}},owner,asset,'original'),null);
});
