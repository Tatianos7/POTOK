import test from 'node:test';
import assert from 'node:assert/strict';
import { PrivatePhotoPreviewCache } from '../privatePhotoPreviewCache';

const a = 'account-a';
const b = 'account-b';
const p = (owner: string, file: string) => `user/${owner}/measurements/2026-12-21/${file}.jpg`;
function fixture() {
  let index = 0;
  const revoked: string[] = [];
  const cache = new PrivatePhotoPreviewCache(() => `blob:test-${++index}`, url => revoked.push(url));
  const image = async () => new Blob(['synthetic'], { type: 'image/jpeg' });
  return { cache, revoked, image };
}

test('preview is session-local and a different account cannot read another path', async () => {
  const {cache, revoked, image} = fixture();
  cache.bind(a);
  const own = await cache.read(a, p(a,'one'), '1', image);
  assert.equal(own,'blob:test-1');
  assert.equal(await cache.read(a, p(a,'one'), '1', image),own);
  assert.equal(await cache.read(a, p(b,'one'), '1', image),null);
  cache.bind(b);
  assert.deepEqual(revoked,[own]);
  assert.equal(await cache.read(a, p(a,'one'), '1', image),null);
  assert.equal(await cache.read(b,p(b,'one'),'1',image),'blob:test-2');
  cache.bind(null);
  assert.deepEqual(revoked,['blob:test-1','blob:test-2']);
});

test('one retired file is revoked without changing a sibling preview', async () => {
  const {cache,revoked,image}=fixture();
  cache.bind(a);
  const one=await cache.read(a,p(a,'one'),'1',image);
  const two=await cache.read(a,p(a,'two'),'1',image);
  cache.retire(a,[p(a,'one')]);
  assert.deepEqual(revoked,[one]);
  assert.equal(await cache.read(a,p(a,'two'),'1',image),two);
});

test('logout and retirement invalidate an in-flight download', async () => {
  const {cache,revoked}=fixture();
  cache.bind(a);
  let resolve!: (value: Blob) => void;
  const slow=new Promise<Blob>(r => resolve=r);
  const first=cache.read(a,p(a,'one'),'1',()=>slow);
  cache.bind(b); cache.bind(a);
  resolve(new Blob(['synthetic']));
  assert.equal(await first,null);
  let finish!: (value: Blob) => void;
  const second=cache.read(a,p(a,'two'),'1',()=>new Promise<Blob>(r => finish=r));
  cache.retire(a,[p(a,'two')]);
  finish(new Blob(['synthetic']));
  assert.equal(await second,null);
  assert.deepEqual(revoked,[]);
});

test('protected cached preview must reauthorize and revoked read removes prior blob', async () => {
  const {cache,revoked,image}=fixture();cache.bind(a);
  const own=await cache.read(a,p(a,'one'),'1',image,true);
  let asked=0;
  assert.equal(await cache.read(a,p(a,'one'),'1',async()=>{asked++;return null},true),null);
  assert.equal(asked,1); assert.deepEqual(revoked,[own]);
  assert.notEqual(await cache.read(a,p(a,'one'),'1',image,true),own);
});
