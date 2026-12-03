import test from 'node:test';
import assert from 'node:assert/strict';
import {
  copyDiaryEntries, type DiaryEntryRecord, type DiaryFoodRecord, type DiaryInsertPayload,
} from '../diaryCreateService';

const owner = 'owner';
const yesterday = '2026-12-02';
const today = '2026-12-03';
const target = { date: today, meal: 'breakfast', today } as const;
const sourceRow = (n: number): DiaryEntryRecord => ({
  id: `source-${n}`, user_id: owner, date: yesterday, meal_type: 'breakfast',
  canonical_food_id: `food-${n}`, product_name: `Продукт ${n}`,
  weight: n * 50, calories: n * 45, protein: n * 3, fat: n * 2, carbs: n * 4, fiber: n === 1 ? null : 2,
  base_unit: 'г', display_unit: n === 1 ? 'г' : 'кг', display_amount: n === 1 ? 50 : (n * 50 / 1000),
  idempotency_key: `old-${n}`, created_at: yesterday,
});

function setup() {
  const source = { date: yesterday, meal: 'breakfast' as const, ids: ['source-2', 'source-1'], rows: [sourceRow(1), sourceRow(2), sourceRow(3)] };
  const existing: DiaryEntryRecord[] = [];
  const writes: DiaryInsertPayload[][] = [];
  const options = { reject: false, loseResponse: false, loseReadback: false };
  const foodsRepo = {
    findById: async (id: string): Promise<DiaryFoodRecord> => ({
      id, canonical_food_id: id, source: 'core', created_by_user_id: null,
      // Current catalog values deliberately disagree with the old diary snapshot.
      calories: 777, protein: 99, fat: 77, carbs: 88, fiber: 20,
    }),
  };
  const diaryRepo = {
    findByKeys: async (userId: string, keys: string[]) => {
      if (options.loseReadback && writes.length) throw new Error('offline');
      return existing.filter((row) => row.user_id === userId && keys.includes(row.idempotency_key!));
    },
    insertAll: async (payloads: DiaryInsertPayload[]) => {
      writes.push(payloads);
      if (options.reject) throw new Error('Rejected a row');
      if (payloads.some((payload) => existing.some((r) => r.idempotency_key === payload.idempotency_key))) {
        throw new Error('duplicate key');
      }
      const saved = payloads.map((p, index): DiaryEntryRecord => ({ ...p, id: `copy-${index}`, created_at: today }));
      existing.push(...saved);
      if (options.loseResponse) throw new Error('offline after commit');
      return saved.reverse();
    },
  };
  return { source, existing, writes, options, deps: { foodsRepo, diaryRepo } };
}

test('copy writes only chosen entries together, preserves original portions and snapshots, and never alters source', async () => {
  const f = setup();
  const original = structuredClone(f.source.rows);
  const receipts = await copyDiaryEntries(owner, f.source, target, f.deps);
  assert.deepEqual(f.source.rows, original);
  assert.deepEqual(receipts.map(({ entry }) => entry.canonical_food_id), ['food-2', 'food-1']);
  assert.deepEqual(f.writes.map((batch) => batch.length), [2]);
  assert.deepEqual(receipts.map(({ entry: e }) => [e.date, e.weight, e.display_unit, e.display_amount, e.calories, e.protein, e.fat, e.carbs, e.fiber]),
    [[today, 100, 'кг', 0.1, 90, 6, 4, 8, 2], [today, 50, 'г', 50, 45, 3, 2, 4, null]]);
});

test('second-row rejection rolls back the copy; a lost response and retry never duplicate destination rows', async () => {
  const f = setup();
  f.options.reject = true;
  await assert.rejects(copyDiaryEntries(owner, f.source, target, f.deps), /Rejected/);
  assert.equal(f.existing.length, 0);
  f.options.reject = false;
  f.options.loseResponse = true;
  const receipts = await copyDiaryEntries(owner, f.source, target, f.deps);
  assert.equal(receipts.every((r) => r.idempotent_replay), true);
  assert.deepEqual(await copyDiaryEntries(owner, f.source, target, f.deps), receipts);
  assert.deepEqual(f.writes.map((batch) => batch.length), [2, 2]);
  assert.equal(f.existing.length, 2);
});

test('an existing destination entry with different portion or nutrients is not overwritten or partially copied', async () => {
  const f = setup();
  const product = sourceRow(2);
  f.existing.push({ ...product, date: today, idempotency_key: `${today}:breakfast:food-2`, calories: 123 });
  const original = structuredClone(f.existing);
  await assert.rejects(copyDiaryEntries(owner, f.source, target, f.deps), { code: 'idempotency_conflict_payload_mismatch' });
  assert.equal(f.writes.length, 0);
  assert.deepEqual(f.existing, original);
});

test('missing, foreign, invalid or planned source cannot silently become an eaten entry', async () => {
  const f = setup();
  for (const patch of [{ user_id: 'other' }, { date: '2026-11-02' }, { planned: true }]) {
    const source = { ...f.source, rows: [f.source.rows[0], { ...f.source.rows[1], ...patch }] };
    await assert.rejects(copyDiaryEntries(owner, source, target, f.deps), { code: 'copy_source_changed' });
  }
  await assert.rejects(copyDiaryEntries(owner, { ...f.source, ids: ['stale'] }, target, f.deps), { code: 'copy_source_changed' });
  await assert.rejects(copyDiaryEntries(owner, f.source, { ...target, date: yesterday }, f.deps), { code: 'copy_same_meal' });
  await assert.rejects(copyDiaryEntries(owner, { ...f.source, rows: [{ ...sourceRow(1), calories: NaN }, sourceRow(2)] }, target, f.deps), { code: 'invalid_food_macros' });
  assert.equal(f.writes.length, 0);
});

test('future copies are plans only on a supporting schema; otherwise no write occurs', async () => {
  const f = setup();
  const future = { ...target, date: '2026-12-04' };
  await assert.rejects(copyDiaryEntries(owner, f.source, future, f.deps), { code: 'copy_plan_unavailable' });
  assert.equal(f.writes.length, 0);
  f.source.rows.forEach((row) => { row.planned = false; });
  await copyDiaryEntries(owner, f.source, future, f.deps);
  assert.equal(f.writes[0].every((row) => row.planned === true), true);
});
