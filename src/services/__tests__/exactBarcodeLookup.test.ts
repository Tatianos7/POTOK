import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveExactBarcode } from '../exactBarcodeLookup';

const barcode = '4601234567893';
type TestFood = { id: string; barcode: string; source: string; created_by_user_id: string | null; calories: number };
const privateFood: TestFood = { id: 'personal', barcode, source: 'user', created_by_user_id: 'author', calories: 390 };
const approved: TestFood = { id: 'catalog', barcode, source: 'brand', created_by_user_id: null, calories: 390 };

test('author recovery and shared publication are independent, with fresh clients', async () => {
  let publication: typeof approved | null = null;
  const reader = (uid: string) => ({
    sessionUserId: async () => uid,
    findOwned: async (code: string, owner: string) =>
      owner === uid && uid === 'author' && code === barcode ? [privateFood] : [],
    findShared: async () => publication ? [publication] : [],
  });
  assert.deepEqual(await resolveExactBarcode(barcode, 'author', reader('author')), privateFood);
  assert.equal(await resolveExactBarcode(barcode, 'second', reader('second')), null);
  publication = approved;
  assert.deepEqual(await resolveExactBarcode(barcode, 'second', reader('second')), approved);
  assert.deepEqual(await resolveExactBarcode(barcode, 'author', reader('author')), privateFood);
});

test('rejects a stale session and filters unrelated results without selecting a duplicate', async () => {
  const reader = {
    sessionUserId: async () => 'second',
    findOwned: async () => [privateFood],
    findShared: async () => [privateFood, { ...approved, barcode: 'wrong' }],
  };
  await assert.rejects(resolveExactBarcode(barcode, 'author', reader), /barcode_session_changed/);
  assert.equal(await resolveExactBarcode(barcode, 'second', reader), null);
  await assert.rejects(resolveExactBarcode(barcode, 'second', {
    ...reader, findShared: async () => [approved, { ...approved, id: 'other' }],
  }), /barcode_ambiguous/);
});

test('database failure is not presented as a definite product miss', async () => {
  await assert.rejects(resolveExactBarcode(barcode, 'author', {
    sessionUserId: async () => 'author',
    findOwned: async () => { throw new Error('offline'); },
    findShared: async () => { throw new Error('must not fall through'); },
  }), /offline/);
});
