import test from 'node:test';
import assert from 'node:assert/strict';
import {createRecipeMediaHandler,createStagingRecipeMediaPorts} from './handler.mjs';
const owner='11111111-1111-4111-8111-111111111111',recipe='22222222-2222-4222-8222-222222222222';
const session='33333333-3333-4333-8333-333333333333',other='44444444-4444-4444-8444-444444444444';
const token='abcdefghijklmnopqrst.abcdefghijklmnop.abcdefghijklmnop';
const image=Uint8Array.of(255,216,255,1,2);
const grant={bucket:'recipe-photos',path:`user/${owner}/recipes/${recipe}/cover.jpg`,objectId:other,version:'v',updatedAt:'now',bytes:5,etag:'a'.repeat(32),mime:'image/jpeg'};
function fixture(options={}){
 let claims={role:'authenticated',sub:owner,session_id:session,exp:9999999999};
 let approved=[grant,grant],blob=new Blob([image],{type:'image/jpeg'}),reads=0;
 const handler=createRecipeMediaHandler({verifyClaims:async()=>claims,authorize:async(args)=>{assert.equal(args.owner,owner);assert.equal(args.session,session);return approved.shift()??null;},readTrustedObject:async(g,t)=>{assert.equal(t,token);reads++;return blob;}},options);
 const request=(body={recipeId:recipe},headers={},url='https://example.test/recipe')=>new Request(url,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json',...headers},body:JSON.stringify(body)});
 return {handler,request,reads:()=>reads,claims:c=>{claims=c},approved:a=>{approved=a},blob:b=>{blob=b}};
}
test('own JPEG response is bounded and noncacheable; no signed URL',async()=>{
 const f=fixture(),r=await f.handler(f.request());
 assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, no-store, max-age=0, must-revalidate');
 assert.equal(r.headers.get('etag'),'"'+grant.etag+'"');assert.deepEqual(new Uint8Array(await r.arrayBuffer()),image);assert.equal(f.reads(),1);
});
test('strict request shape forbids caller path, owner, extra fields, queries and ranges',async()=>{
 const f=fixture();
 for(const r of [f.request({recipeId:recipe,owner}),f.request({path:grant.path}),f.request({recipeId:recipe},{range:'bytes=0-4'}),f.request({recipeId:recipe},{},'https://example.test/recipe?x=1')]) {
  const x=await f.handler(r);assert.equal(x.status,400);assert.equal(await x.text(),'');
 }
 assert.equal(f.reads(),0);
});
test('old session, foreign/path substitution, revoked or replaced mid-read fail closed',async()=>{
 let f=fixture();f.approved([null]);assert.equal((await f.handler(f.request())).status,403);assert.equal(f.reads(),0);
 f=fixture();f.approved([{...grant,path:grant.path.replace(owner,other)}]);assert.equal((await f.handler(f.request())).status,403);assert.equal(f.reads(),0);
 f=fixture();f.approved([grant,null]);assert.equal((await f.handler(f.request())).status,403);assert.equal(f.reads(),1);
 f=fixture();f.approved([grant,{...grant,version:'new'}]);assert.equal((await f.handler(f.request())).status,403);
 f=fixture();f.claims({role:'authenticated',sub:owner,session_id:session,exp:1});assert.equal((await f.handler(f.request())).status,401);
});
test('PNG and WebP support, spoofed raster header and MIME rejected',async()=>{
 for(const [mime,bytes] of [['image/png',[137,80,78,71,13,10,26,10]],['image/webp',[82,73,70,70,0,0,0,0,87,69,66,80]]]){
  const f=fixture(),g={...grant,mime,bytes:bytes.length};f.approved([g,g]);f.blob(new Blob([Uint8Array.from(bytes)],{type:mime}));assert.equal((await f.handler(f.request())).status,200);
 }
 const f=fixture();f.blob(new Blob([Uint8Array.of(1,2,3,4,5)],{type:'image/jpeg'}));assert.equal((await f.handler(f.request())).status,502);
});
test('S3 uses fixed Stage host and verified JWT with exact IfMatch, rejects mismatches',async()=>{
 const sent=[];
 class S3Client{constructor(config){this.config=config;assert.equal(config.endpoint,'https://ozidryfvhkcbtpnulakq.storage.supabase.co/storage/v1/s3');assert.equal(config.credentials.sessionToken,token);}
 async send(c){sent.push(c.input);return {$metadata:{httpStatusCode:200},ETag:'"'+grant.etag+'"',ContentLength:5,ContentType:'image/jpeg',Body:{transformToWebStream:()=>new Blob([image]).stream()}};}
 destroy(){}}
 class GetObjectCommand{constructor(input){this.input=input;}}
 const ports=createStagingRecipeMediaPorts({origin:'https://ozidryfvhkcbtpnulakq.supabase.co',serviceKey:'other',anonKey:'eyLegacy',userAuth:{},service:{},S3Client,GetObjectCommand});
 assert.equal((await ports.readTrustedObject(grant,token)).size,5);assert.deepEqual(sent,[{Bucket:'recipe-photos',Key:grant.path,IfMatch:'"'+grant.etag+'"'}]);
 await assert.rejects(ports.readTrustedObject({...grant,path:'other/path'},token),/invalid_recipe_media_binding/);
});

test('versioned path read is explicitly opt-in and still bound to exact owner and recipe',async()=>{
 const v={...grant,path:`user/${owner}/recipes/${recipe}/cover_${other}.jpg`};
 let f=fixture();f.approved([v,v]);assert.equal((await f.handler(f.request())).status,403);assert.equal(f.reads(),0);
 f=fixture({allowVersionedPaths:true});f.approved([v,v]);assert.equal((await f.handler(f.request())).status,200);assert.equal(f.reads(),1);
 for(const path of [v.path.replace(owner,other),v.path.replace(recipe,other),v.path.replace(other,'../x'),v.path.replace('.jpg','.png'),v.path+'?x=1']){
  f=fixture({allowVersionedPaths:true});f.approved([{...v,path}]);assert.equal((await f.handler(f.request())).status,403);assert.equal(f.reads(),0);
 }
 f=fixture({allowVersionedPaths:true});f.approved([v,grant]);assert.equal((await f.handler(f.request())).status,403);
});
