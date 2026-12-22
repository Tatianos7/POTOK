import test from 'node:test';
import assert from 'node:assert/strict';
import { ExercisePrivateMediaCandidate, EXERCISE_PRIVATE_MEDIA_CHUNK_BYTES as CHUNK } from '../exercisePrivateMediaCandidate';
const owner='10000000-0000-4000-8000-000000000001',sessionId='10000000-0000-4000-8000-000000000003',mediaId='10000000-0000-4000-8000-000000000004';
const size=50*1024*1024;
function fixture(total=size) {
  let session:{owner:string;sessionId:string;accessToken:string}|null={owner,sessionId,accessToken:'token'};
  const offsets:number[]=[],revoked:string[]=[],created:Blob[]=[];
  const opts={origin:'https://ozidryfvhkcbtpnulakq.supabase.co',publicKey:'public',getSession:async()=>session,
    create:(blob:Blob)=>{created.push(blob);return 'blob:selection-'+created.length},revoke:(url:string)=>revoked.push(url),
    fetchImpl:async(_input:RequestInfo|URL,init?:RequestInit)=>{
      const body=JSON.parse(String(init?.body));offsets.push(body.offset);
      assert.equal(init?.cache,'no-store');assert.equal(body.mediaId,mediaId);
      assert.equal(body.offset===0?null:'a'.repeat(64),body.revision);
      const n=Math.min(CHUNK,total-body.offset);
      return new Response(new Uint8Array(n),{headers:{'Cache-Control':'private, no-store','Content-Type':'video/mp4','Content-Length':String(n),'X-Potok-Media-Offset':String(body.offset),'X-Potok-Media-Size':String(total),'X-Potok-Media-Revision':'a'.repeat(64)}});
    }};
  return {opts,offsets,revoked,created,setSession:(s:typeof session)=>{session=s}};
}
test('loads exactly 50 MB from 13 sequential bounded requests and cleans selected blob',async()=>{
  const f=fixture(),loader=new ExercisePrivateMediaCandidate(f.opts);
  assert.equal(await loader.open(owner,mediaId,'video'),'blob:selection-1');
  assert.equal(f.created[0].size,size);assert.equal(f.offsets.length,13);
  loader.clear();assert.deepEqual(f.revoked,['blob:selection-1']);
});
test('session revoked between chunks never reveals partial file',async()=>{
  const f=fixture(),base=f.opts.fetchImpl;
  f.opts.fetchImpl=async(...args)=>{const response=await base(...args);f.setSession(null);return response};
  const loader=new ExercisePrivateMediaCandidate(f.opts);
  await assert.rejects(loader.open(owner,mediaId,'video'),/private_media_session/);
  assert.equal(f.created.length,0);assert.equal(f.offsets.length,1);
});
test('does not trust replacement content or stale account selection',async()=>{
  let f=fixture(),base=f.opts.fetchImpl;
  f.opts.fetchImpl=async(...args)=>{const r=await base(...args);if(f.offsets.length===2)r.headers.set('X-Potok-Media-Revision','b'.repeat(64));return r};
  const loader=new ExercisePrivateMediaCandidate(f.opts);
  await assert.rejects(loader.open(owner,mediaId,'video'),/private_media_revision/);assert.equal(f.created.length,0);
});
test('rejects oversized response before allocating the blob',async()=>{
  const f=fixture(51*1024*1024),loader=new ExercisePrivateMediaCandidate(f.opts);
  await assert.rejects(loader.open(owner,mediaId,'video'),/private_media_revision/);assert.equal(f.created.length,0);
});
test('clear while request pending invalidates its eventual response',async()=>{
 const f=fixture(),base=f.opts.fetchImpl;let release!:()=>void;const hold=new Promise<void>(r=>{release=r});
 f.opts.fetchImpl=async(...args)=>{await hold;return base(...args)};
 const loader=new ExercisePrivateMediaCandidate(f.opts);const pending=loader.open(owner,mediaId,'video');
 await new Promise(r=>setTimeout(r,10));loader.clear();release();
 await assert.rejects(pending,/private_media_cancelled/);assert.equal(f.created.length,0);
});
