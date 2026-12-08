import test from 'node:test';
import assert from 'node:assert/strict';
import { diaryTargetBalance, formatDiaryNutrient } from '../diaryNutrientDisplay';

test('daily balance uses unrounded consumed macros and an explicit zero target', () => {
  const b = diaryTargetBalance(
    { calories: 288.75, protein: 9, fat: 11.5, carbs: 20 },
    { calories: 1760, protein: 120, fat: 56, carbs: 0 },
  );
  assert.deepEqual(b, {
    calories: { remaining: 1471, over: 0 },
    protein: { remaining: 111, over: 0 },
    fat: { remaining: 44.5, over: 0 },
    carbs: { remaining: 0, over: 20 },
  });
});

test('one precision for macro overshoot and remainder, with no intermediate rounding', () => {
  const b = diaryTargetBalance(
    { calories: 288.75, protein: 9.05, fat: 9.95, carbs: 20 },
    { calories: 280, protein: 9, fat: 10, carbs: 19.7 },
  );
  assert.deepEqual(b, {
    calories: { remaining: 0, over: 9 },
    protein: { remaining: 0, over: 0.1 },
    fat: { remaining: 0.1, over: 0 },
    carbs: { remaining: 0, over: 0.3 },
  });
  assert.equal(formatDiaryNutrient(11.5, 1), '11,5');
});
