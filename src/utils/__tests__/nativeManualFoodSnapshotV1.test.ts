import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createNativeManualFoodSnapshotV1,
  resizeNativeManualFoodSnapshotV1,
  type NativeManualFoodLabelV1,
} from '../nativeManualFoodSnapshotV1';

const label: NativeManualFoodLabelV1 = {
  basis: 'PER_100_ML', foodId: 'private-test-food', ownerId: 'test-owner',
  perBasis: { calories: '137.5', protein: '6.5', fat: '3', carbs: '10.25', fiber: null },
};

test('200 ml doubles exactly the per-100-ml label, with unknown grams and fiber', () => {
  const snapshot = createNativeManualFoodSnapshotV1(label, {unit: 'ml', amount: '200'});
  assert.ok(snapshot);
  assert.equal(snapshot.status, 'ESTIMATE');
  assert.equal(snapshot.normalizedGrams, null);
  assert.equal(snapshot.amount, '200.000');
  assert.equal(snapshot.basis, 'PER_100_ML');
  assert.equal(snapshot.unit, 'ml');
  assert.deepEqual(snapshot.totals, {
    calories: '275.000', protein: '13.000', fat: '6.000', carbs: '20.500', fiber: null,
  });
});

test('half a serving uses half the serving label; semantically equivalent inputs match', () => {
  const serving = {...label, basis: 'PER_PORTION' as const};
  const comma = createNativeManualFoodSnapshotV1(serving, {unit: 'portion', amount: '0,5'});
  assert.ok(comma);
  assert.deepEqual(comma, createNativeManualFoodSnapshotV1(serving, {unit: 'portion', amount: '0.500'}));
  assert.equal(comma.normalizedGrams, null);
  assert.deepEqual(comma.totals, {
    calories: '68.750', protein: '3.250', fat: '1.500', carbs: '5.125', fiber: null,
  });
});

test('editing a reopened snapshot uses the captured label rather than a newer product value', () => {
  const original = {...label, perBasis: {...label.perBasis, calories: '130'}};
  const snapshot = createNativeManualFoodSnapshotV1(original, {unit: 'ml', amount: '200'});
  assert.ok(snapshot);
  original.perBasis.calories = '200';
  const restored = JSON.parse(JSON.stringify(snapshot)) as typeof snapshot;
  const edited = resizeNativeManualFoodSnapshotV1(restored, {unit: 'ml', amount: '125'});
  assert.equal(edited?.totals.calories, '162.500');
  assert.equal(snapshot.totals.calories, '260.000');
  assert.equal(edited?.normalizedGrams, null);
  assert.equal(resizeNativeManualFoodSnapshotV1(restored, {unit: 'portion', amount: '1'}), null);
});

test('bad input, unrelated dimensions and missing owner metadata cannot yield snapshots', () => {
  for (const amount of ['0', '-0.5', '1e3', '.1', '0.0001', '999999999']) {
    assert.equal(createNativeManualFoodSnapshotV1(label, {unit: 'ml', amount}), null);
  }
  assert.equal(createNativeManualFoodSnapshotV1(label, {unit: 'portion', amount: '1'}), null);
  assert.equal(createNativeManualFoodSnapshotV1({...label, ownerId: ' '}, {unit: 'ml', amount: '100'}), null);
  assert.equal(createNativeManualFoodSnapshotV1({...label, perBasis: {...label.perBasis, protein: ''}}, {unit: 'ml', amount: '100'}), null);
});
