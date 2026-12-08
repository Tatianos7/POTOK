import { test } from 'node:test';
import assert from 'node:assert/strict';
import { saveWithDiaryAddIntent } from '../diaryAddIntent';

const identity = { owner: 'first', day:'2026-12-08', meal:'lunch', foodId:'apple', unit:'г', amount:100 };
const createStorage = () => {
  const data = new Map<string,string>();
  return { getItem:(key: string) => data.get(key) ?? null, setItem:(key: string, value: string) => { data.set(key, value); }, removeItem:(key: string) => { data.delete(key); } };
};
test('lost response reuses the saved ID; the next identical portion counts as a new add', async () => {
  const storage = createStorage();
  const ledger = new Map<string, number>();
  const save = async (id: string, loseReply = false) => {
    ledger.set(id, identity.amount);
    if (loseReply) throw new Error('lost response');
    return id;
  };
  await assert.rejects(saveWithDiaryAddIntent(identity,id => save(id, true),storage), /lost response/);
  const retryId = await saveWithDiaryAddIntent(identity,save,storage);
  assert.equal(ledger.size, 1);
  const nextId = await saveWithDiaryAddIntent(identity,save,storage);
  assert.notEqual(nextId, retryId);
  assert.equal([...ledger.values()].reduce((a,b) => a+b, 0), 200);
});
test('unconfirmed attempts never share IDs across owners, dates, meals or portions', async () => {
  const storage = createStorage();
  const ids = new Set<string>();
  for (const change of [{}, {owner:'other'}, {day:'2026-12-09'}, {meal:'dinner'}, {amount:50}]) {
    await assert.rejects(saveWithDiaryAddIntent({...identity,...change}, async id => {
      ids.add(id); throw new Error('retry');
    }, storage), /retry/);
  }
  assert.equal(ids.size,5);
});
