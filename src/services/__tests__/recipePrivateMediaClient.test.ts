import test from 'node:test';
import assert from 'node:assert/strict';
import { RecipePrivateMediaClient,RECIPE_PRIVATE_MEDIA_PREVIEW } from '../recipePrivateMediaClient';
const owner='11111111-1111-4111-8111-111111111111', recipe='22222222-2222-4222-8222-222222222222';
const second='33333333-3333-4333-8333-333333333333';
const bytes=Uint8Array.of(255,216,255,1,2);
const response=(etag='a'.repeat(32))=>new Response(bytes,{headers:{
 'content-type':'image/jpeg','content-length':'5','cache-control':'private, no-store','etag':'"'+etag+'"'
}});
function fixture(){
 let session:{userId:string;token:string}|null={userId:owner,token:'a'};
 let allowed=true, calls=0;let load=async()=>response();
 const revoked:string[]=[];let serial=0;
 const client=new RecipePrivateMediaClient({session:async()=>session,allowed:()=>allowed,request:async()=>{calls++;return load();},
 create:()=>`blob:${++serial}`,revoke:url=>{revoked.push(url)}});
 return {client,revoked,calls:()=>calls,session:(next:typeof session)=>{session=next},allow:(v:boolean)=>{allowed=v},load:(x:typeof load)=>{load=x}};
}
test('candidate inactive in normal build',()=>assert.equal(RECIPE_PRIVATE_MEDIA_PREVIEW,false));
test('every successful online read reauthorizes; only after success may reuse local URL',async()=>{
 const f=fixture();assert.equal(await f.client.read(owner,recipe),'blob:1');
 assert.equal(await f.client.read(owner,recipe),'blob:1');assert.equal(f.calls(),2);
 f.load(async()=>new Response(null,{status:403}));assert.equal(await f.client.read(owner,recipe),null);
 assert.deepEqual(f.revoked,['blob:1']);
});
test('account switch/logout and same-owner replacement during request reject delayed bytes',async()=>{
 const f=fixture();let done!:(r:Response)=>void;let entered!:()=>void;
 const wait=new Promise<void>(r=>entered=r);
 f.load(()=>new Promise(r=>{done=r;entered()}));
 const reading=f.client.read(owner,recipe);await wait;
 f.client.clear();f.session(null);done(response());assert.equal(await reading,null);
 f.session({userId:owner,token:'a'});f.load(async()=>response());assert.equal(await f.client.read(owner,recipe),'blob:1');
 f.load(async()=>response('b'.repeat(32)));assert.equal(await f.client.read(owner,recipe),'blob:2');assert.deepEqual(f.revoked,['blob:1']);
});
test('a different recipe failure does not invalidate unrelated in-flight album item',async()=>{
 const f=fixture();const p=f.client.read(owner,recipe);
 f.client.retire(owner,second);
 assert.equal(await p,'blob:1');
});
test('rejects mismatched owner, invalid response, no-store absent and oversized streamed response',async()=>{
 const f=fixture();assert.equal(await f.client.read(second,recipe),null);assert.equal(f.calls(),0);
 f.load(async()=>new Response(bytes,{headers:{'content-type':'image/jpeg','content-length':'5','etag':'"'+'a'.repeat(32)+'"'}}));
 assert.equal(await f.client.read(owner,recipe),null);
 f.load(async()=>new Response(bytes,{headers:{'cache-control':'no-store','content-type':'image/jpeg','content-length':'4','etag':'"'+'a'.repeat(32)+'"'}}));
 assert.equal(await f.client.read(owner,recipe),null);
});
