import test from 'node:test';
import assert from 'node:assert/strict';
import { computeGoalPlan, formatGoalDuration, getAutomaticGoalPlanBlock, hasLowGoalCalories } from '../goalProjection';

const closedMacros = { proteins: 100, fats: 40, carbs: 60 }; // 1,000 kcal exactly.

test('automatic calorie minimum is inclusive and does not substitute a different number', () => {
  assert.equal(getAutomaticGoalPlanBlock({ ...closedMacros, calories: 999 }), 'below_minimum');
  assert.equal(getAutomaticGoalPlanBlock({ ...closedMacros, calories: 1000 }), null);
  assert.equal(getAutomaticGoalPlanBlock({ ...closedMacros, calories: 1001 }), null);
  assert.equal(getAutomaticGoalPlanBlock({ ...closedMacros, calories: 1004 }), 'macro_mismatch');
  assert.equal(getAutomaticGoalPlanBlock({ ...closedMacros, calories: NaN }), 'macro_mismatch');
});

test('a gentler intensity can resolve a calorie minimum in an audited profile without changing formulas', () => {
  const input = { gender: 'female', age: 75, weight: 48, height: 145,
    lifestyle: 'sedentary', goal: 'weight-loss', targetWeight: 45 } as const;
  const blocked = computeGoalPlan({ ...input, intensity: '20' });
  assert.equal(blocked.calories, 975);
  assert.equal(getAutomaticGoalPlanBlock(blocked), 'below_minimum');
  assert.equal(getAutomaticGoalPlanBlock(computeGoalPlan({ ...input, intensity: '15' })), null);
});

test('there is no automatic alternative when every different preset still mismatches the macros', () => {
  for (const intensity of ['10', '15', '20']) {
    assert.equal(getAutomaticGoalPlanBlock(computeGoalPlan({
      gender: 'female', age: 58, height: 155, weight: 140, lifestyle: 'sedentary',
      goal: 'weight-loss', targetWeight: 120, intensity,
    })), 'macro_mismatch');
  }
});

test('the same approximate duration formatter handles days, months and missing estimates', () => {
  assert.equal(formatGoalDuration(0), null);
  assert.equal(formatGoalDuration(Infinity), null);
  assert.equal(formatGoalDuration(0.1), '1 день');
  assert.equal(formatGoalDuration(11), '11 дней');
  assert.equal(formatGoalDuration(16.59), '17 дней');
  assert.equal(formatGoalDuration(22), '22 дня');
  assert.equal(formatGoalDuration(30), '30 дней');
  assert.equal(formatGoalDuration(30.2), '1 месяц');
  assert.equal(formatGoalDuration(31), '1 месяц');
  assert.equal(formatGoalDuration(334), '11 месяцев');
});

test('the persistent warning is based on a real low target, not an empty or normal value', () => {
  for (const value of [null, undefined, NaN, 0, 1000, 1001, 2000]) {
    assert.equal(hasLowGoalCalories(value), false);
  }
  assert.equal(hasLowGoalCalories(960), true);
  assert.equal(hasLowGoalCalories(999), true);
});
