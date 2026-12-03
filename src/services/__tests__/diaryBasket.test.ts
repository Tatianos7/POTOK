import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDiaryBasket,
  type CreateDiaryEntryRequest,
  type DiaryEntryRecord,
  type DiaryFoodRecord,
  type DiaryInsertPayload,
} from '../diaryCreateService';

const user = 'diary-owner';
const date = '2026-12-03';
const foodId = (index: number) => `food-${index}`;
const request = (index: number): CreateDiaryEntryRequest => ({
  user_id: user, date, meal_type: 'breakfast',
  product_name: `Food ${index}`, weight_g: index === 1 ? 62.125 : 150,
  idempotency_key: `${date}:breakfast:${foodId(index)}`,
  resolver: { status: 'resolved', canonical_food_id: foodId(index), matched_by: 'manual_choice' },
  display_amount: index === 1 ? 0.062125 : 150, display_unit: index === 1 ? 'кг' : 'г',
  calories: 1, protein: 1, fat: 1, carbs: 1, // Untrusted UI values must not be used.
});

function setup() {
  const foods = new Map<string, DiaryFoodRecord>([1, 2].map((i) => [foodId(i), {
    id: foodId(i), canonical_food_id: foodId(i), source: 'core', created_by_user_id: null,
    calories: 200, protein: 20, fat: 4, carbs: 21, fiber: i === 1 ? null : 8,
  }]));
  const data = new Map<string, DiaryEntryRecord>();
  const writes: DiaryInsertPayload[][] = [];
  const options = { failBeforeCommit: false, loseResponse: false, loseReadback: false };
  const makeRecord = (payload: DiaryInsertPayload): DiaryEntryRecord => ({
    ...payload, id: `row-${payload.canonical_food_id}`, created_at: 'today',
    weight: Math.round(payload.weight * 100) / 100,
  });
  const deps = {
    diaryRepo: {
      findByKeys: async (owner: string, keys: string[]) => {
        if (options.loseReadback && writes.length > 0) throw new Error('network offline');
        return [...data.values()].filter((row) => row.user_id === owner && keys.includes(row.idempotency_key!));
      },
      insertAll: async (payloads: DiaryInsertPayload[]) => {
        writes.push(payloads);
        if (options.failBeforeCommit) throw new Error('second row rejected');
        if (payloads.some((p) => data.has(p.idempotency_key!))) throw { code: '23505' };
        const rows = payloads.map(makeRecord);
        rows.forEach((row) => data.set(row.idempotency_key!, row));
        if (options.loseResponse) throw new Error('network offline');
        return rows.slice().reverse(); // Database order is not part of the API contract.
      },
    },
    foodsRepo: { findById: async (id: string) => foods.get(id) ?? null },
  };
  return { deps, options, writes, data, foods, makeRecord };
}

test('basket calculates immutable snapshots, keeps unknown fiber and writes all products once', async () => {
  const f = setup();
  const inputs = [request(1), request(2)];
  const rows = await createDiaryBasket(user, inputs, f.deps);
  assert.deepEqual(f.writes.map((batch) => batch.length), [2]);
  assert.deepEqual(rows.map(({ entry }) => [entry.calories, entry.protein, entry.fat, entry.carbs, entry.fiber]), [
    [124.25, 12.43, 2.49, 13.05, null], [300, 30, 6, 31.5, 12],
  ]);
  assert.equal(rows[0].entry.display_unit, 'кг');
  f.foods.get(foodId(1))!.calories = 900;
  const replay = await createDiaryBasket(user, inputs, f.deps);
  assert.equal(f.writes.length, 1);
  assert.equal(replay.every((r) => r.idempotent_replay), true);
  assert.deepEqual(replay.map((r) => r.entry), rows.map((r) => r.entry));
});

test('a rejected row does not lead to partial writes or another write within that save', async () => {
  const f = setup();
  f.options.failBeforeCommit = true;
  await assert.rejects(createDiaryBasket(user, [request(1), request(2)], f.deps), /second row rejected/);
  assert.equal(f.data.size, 0);
  assert.equal(f.writes.length, 1);
  f.options.failBeforeCommit = false;
  await createDiaryBasket(user, [request(1), request(2)], f.deps);
  assert.equal(f.data.size, 2);
});

test('lost response is recovered, or the next explicit retry confirms both rows if readback was also lost', async () => {
  for (const loseReadback of [false, true]) {
    const f = setup();
    f.options.loseResponse = true;
    f.options.loseReadback = loseReadback;
    const inputs = [request(1), request(2)];
    const save = createDiaryBasket(user, inputs, f.deps);
    if (loseReadback) await assert.rejects(save, /network offline/);
    else assert.equal((await save).every((r) => r.idempotent_replay), true);
    f.options.loseReadback = false;
    assert.equal((await createDiaryBasket(user, inputs, f.deps)).every((r) => r.idempotent_replay), true);
    assert.equal(f.data.size, 2);
    assert.equal(f.writes.length, 1);
  }
});

test('two simultaneous identical saves yield just two rows and matching receipts', async () => {
  const f = setup();
  const inputs = [request(1), request(2)];
  const [a, b] = await Promise.all([
    createDiaryBasket(user, inputs, f.deps),
    createDiaryBasket(user, inputs, f.deps),
  ]);
  assert.equal(f.data.size, 2);
  assert.deepEqual(a.map((r) => r.entry.id), b.map((r) => r.entry.id));
});

test('prior individually saved rows stay unchanged; mismatched portion or unit blocks the whole basket', async () => {
  const f = setup();
  const original = [request(1)];
  await createDiaryBasket(user, original, f.deps);
  for (const patch of [{ display_unit: 'г' }, { display_amount: 0.07 }, { weight_g: 70 }]) {
    await assert.rejects(createDiaryBasket(user, [{ ...original[0], ...patch }, request(2)], f.deps),
      { code: 'idempotency_conflict_payload_mismatch' });
  }
  assert.equal(f.writes.length, 1);
  const completed = await createDiaryBasket(user, [...original, request(2)], f.deps);
  assert.deepEqual(completed.map((r) => r.idempotent_replay), [true, false]);
  assert.deepEqual(f.writes.map((batch) => batch.length), [1, 1]);
});

test('missing/invisible food, invalid portions and keys, wrong scope and unresolved entries cannot write', async () => {
  const f = setup();
  const a = request(1);
  const b = request(2);
  const cases: [CreateDiaryEntryRequest, string][] = [
    [{ ...b, user_id: 'other-user' }, 'unauthorized_user_scope'],
    [{ ...b, meal_type: 'dinner' }, 'invalid_basket'],
    [{ ...b, idempotency_key: a.idempotency_key }, 'invalid_basket'],
    [{ ...b, weight_g: 0.001 }, 'invalid_basket'],
    [{ ...b, display_amount: Infinity }, 'invalid_basket'],
    [{ ...b, resolver: { status: 'ambiguous' } }, 'resolver_ambiguous'],
    [{ ...b, resolver: { status: 'unresolved' } }, 'resolver_unresolved'],
    [{ ...b, resolver: { status: 'resolved', canonical_food_id: 'missing', matched_by: 'manual_choice' } }, 'canonical_food_not_found'],
  ];
  for (const [invalid, code] of cases) await assert.rejects(createDiaryBasket(user, [a, invalid], f.deps), { code });
  f.foods.set(foodId(2), { ...f.foods.get(foodId(2))!, source: 'user', created_by_user_id: 'other-user' });
  await assert.rejects(createDiaryBasket(user, [a, b], f.deps), { code: 'canonical_food_not_visible' });
  assert.equal(f.writes.length, 0);
});
