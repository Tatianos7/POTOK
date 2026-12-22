import test from 'node:test';
import assert from 'node:assert/strict';
import {createStagingMeasurementS3Ports} from './measurement-private-media-s3-candidate.mjs';
import {createMeasurementMediaCandidate} from './measurement-private-media-gateway-candidate.mjs';
import {makeMeasurementGatewayProbePackage} from './staging-measurement-gateway-probe-package.mjs';
const id=n=>'b9910000-0000-4000-8000-'+String(n).padStart(12,'0');
const A=id(1),SA=id(2),asset=id(3),file=id(4),token='header.claims.signature',anonKey='eySyntheticAnonKey',serviceKey='syntheticServiceKey';
const jpeg=new Uint8Array([255,216,255,217]),path='user/'+A+'/measurements/2026-12-22/v2/main_1_'+file+'.jpg';
const grant={bucket:'measurements-photos',path,objectId:file,version:'v1',updatedAt:'2026-12-22T00:00:00Z',bytes:4,etag:'a'.repeat(32)};
const now=()=>Date.parse('2026-12-22T05:00:00Z');
function fixture({revoked=false,during=false,wrongTag=false,oversize=false}={}){
 let checks=0,reads=0,closes=0;
 class GetObjectCommand{constructor(input){this.input=input;}}
 class S3Client{constructor(cfg){
  assert.equal(cfg.endpoint,'https://ozidryfvhkcbtpnulakq.storage.supabase.co/storage/v1/s3');assert.equal(cfg.region,'eu-west-1');assert.equal(cfg.maxAttempts,1);assert.deepEqual(cfg.credentials,{accessKeyId:'ozidryfvhkcbtpnulakq',secretAccessKey:anonKey,sessionToken:token});
 }async send(cmd){reads++;assert.deepEqual(cmd.input,{Bucket:'measurements-photos',Key:path,IfMatch:'"'+grant.etag+'"'});return {$metadata:{httpStatusCode:200},ETag:wrongTag?'wrong':'"'+grant.etag+'"',ContentLength:4,ContentType:'image/jpeg',Body:{transformToWebStream:()=>new Blob([oversize?new Uint8Array(5):jpeg]).stream()}}}destroy(){closes++;}}
 const cfg={origin:'https://ozidryfvhkcbtpnulakq.supabase.co',serviceKey,anonKey,S3Client,GetObjectCommand,userAuth:{getClaims:async t=>{assert.equal(t,token);return {data:{claims:{role:'authenticated',sub:A,session_id:SA,exp:4102444800}}}}},service:{rpc:async()=>({data:!revoked&&!(during&&checks++>0)?grant:null})}};
 const handler=createMeasurementMediaCandidate(createStagingMeasurementS3Ports(cfg),{now});
 const request=new Request('https://staging.invalid/api',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({assetId:asset,variant:'original'})});
 return {handler,request,counts:()=>({reads,closes}),cfg};
}
test('S3 gateway uses only fixed uncached endpoint and verified caller session, never server secret for object bytes',async()=>{
 const x=fixture();const r=await x.handler(x.request);assert.equal(r.status,200);assert.deepEqual(new Uint8Array(await r.arrayBuffer()),jpeg);assert.match(r.headers.get('cache-control'),/no-store/);assert.deepEqual(x.counts(),{reads:1,closes:1});
 assert.throws(()=>createStagingMeasurementS3Ports({...x.cfg,origin:'https://dtsdnhbcwpbfrhcazqkb.supabase.co'}),/invalid_s3/);
});
test('revoked or changed session cannot receive bytes; mismatched S3 metadata or oversized stream fails closed',async()=>{
 for(const option of [{revoked:true},{during:true},{wrongTag:true},{oversize:true}]){
  const x=fixture(option),r=await x.handler(x.request);assert.ok([403,503].includes(r.status));assert.equal((await r.arrayBuffer()).byteLength,0);assert.equal(x.counts().reads,option.revoked?0:1);assert.equal(x.counts().closes,x.counts().reads);
 }
});
test('S3 pilot package includes only S3 GET operation, preserves exact test scope and no secrets',async()=>{
 let i=1;const bundle=await makeMeasurementGatewayProbePackage({now:now(),idFactory:()=>id(i++),tokenFactory:()=>('a'.repeat(64)),s3Diagnostic:true});
 assert.equal(bundle.metadata.action,'auth-s3');assert.match(bundle.deployment.name,/potok-erasure-s3-probe/);assert.match(bundle.plan.sql,/storage.s3.object.get/);assert.doesNotMatch(bundle.plan.sql,/storage.s3.object.put/);assert.ok(bundle.deployment.files.some(f=>f.content.includes('npm:@aws-sdk/client-s3@3.1194.0')));assert.ok(bundle.deployment.files.every(f=>!f.content.includes(bundle.operatorToken)));
});
