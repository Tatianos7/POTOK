import assert from 'node:assert/strict';
import test from 'node:test';
import { getLocalDayKey } from '../../utils/dayKey';
import { createNativeManualFoodSnapshotV1 } from '../../utils/nativeManualFoodSnapshotV1';
import { copyNativeManualFoodDiaryV1 } from '../nativeManualFoodCopyV1';
import type { NativeManualDiaryRowV1, NativeManualDiaryTransportV1 } from '../nativeManualFoodDiaryV1';

const owner = '10f8d2b5-360e-4e51-9032-3f5a0b7a855a';
const otherOwner = '20f8d2b5-360e-4e51-9032-3f5a0b7a855a';
const today = getLocalDayKey();
const previous = new Date();
previous.setDate(previous.getDate() - 1);
const yesterday = getLocalDayKey(previous);
const next = new Date();
next.setDate(next.getDate() + 1);
const tomorrow = getLocalDayKey(next);

function fixtureRow(
  id: string, basis: 'PER_100_ML' | 'PER_PORTION', ownerId = owner,
): NativeManualDiaryRowV1 {
  const snapshot = createNativeManualFoodSnapshotV1({
    ownerId, foodId: '30f8d2b5-360e-4e51-9032-3f5a0b7a855a', basis,
    perBasis: { calories: '75.5', protein: '2', fat: '2.349', carbs: '9.401', fiber: null },
  }, basis === 'PER_100_ML' ? { unit: 'ml', amount: '200' } : { unit: 'portion', amount: '0.5' });
  assert.ok(snapshot);
  return { id, date: yesterday, mealType: 'lunch', name: 'Test source', brand: null, createdAt: new Date().toISOString(), snapshot };
}

const input = {
  sourceDate: yesterday, sourceMealType: 'lunch', targetDate: today, targetMealType: 'dinner',
  rows: [
    fixtureRow('40f8d2b5-360e-4e51-9032-3f5a0b7a855a', 'PER_100_ML'),
    fixtureRow('60f8d2b5-360e-4e51-9032-3f5a0b7a855a', 'PER_PORTION'),
  ],
} as const;

test('native copy sends exactly one atomic RPC with row IDs/amount expectations and no client macros or authority', async () => {
  const calls: unknown[] = [];
  const transport: NativeManualDiaryTransportV1 = {
    async rpc(name, args) { calls.push([name, args]); return { data: 2, error: null }; },
  };
  await copyNativeManualFoodDiaryV1(transport, owner, input);
  assert.deepEqual(calls, [['copy_native_manual_food_diary_v1', {
    p_source_day: yesterday, p_source_meal_type: 'lunch', p_target_day: today, p_target_meal_type: 'dinner',
    p_source_ids: input.rows.map((row) => row.id), p_expected_amounts: ['200.000','0.500'],
    p_time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  }]]);
});

test('same meal, future, foreign or duplicate selections fail before sending', async () => {
  const transport: NativeManualDiaryTransportV1 = { async rpc() { assert.fail('transport contacted'); } };
  await assert.rejects(() => copyNativeManualFoodDiaryV1(transport, owner, { ...input, targetDate: yesterday, targetMealType: 'lunch' }), { code: 'invalid' });
  await assert.rejects(() => copyNativeManualFoodDiaryV1(transport, owner, { ...input, targetDate: tomorrow }), { code: 'invalid' });
  await assert.rejects(() => copyNativeManualFoodDiaryV1(transport, owner, { ...input, rows: [input.rows[0], input.rows[0]] }), { code: 'source_changed' });
  await assert.rejects(() => copyNativeManualFoodDiaryV1(transport, owner, { ...input, rows: [fixtureRow(input.rows[0].id, 'PER_100_ML', otherOwner)] }), { code: 'source_changed' });
});

test('uncertain confirmation and stale/conflicting server responses are not presented as success', async () => {
  for (const [serverCode, expected] of [['PM001', 'mixed_source'], ['P0002', 'source_changed'], ['23505', 'destination_conflict'], ['22023', 'invalid'], ['PGRST202', 'unavailable']] as const) {
    await assert.rejects(
      () => copyNativeManualFoodDiaryV1({ async rpc() { return { data: null, error: { code: serverCode } }; } }, owner, input),
      { code: expected },
    );
  }
  await assert.rejects(
    () => copyNativeManualFoodDiaryV1({ async rpc() { return { data: 1, error: null }; } }, owner, input),
    { code: 'unavailable' },
  );
});
