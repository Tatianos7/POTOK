import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateBMR, calculateCaloriesFromMacros, calculateMacros, calculateTargetCalories, computeGoalPlan, formatGoalDuration, getActivityFactor, getAutomaticGoalPlanBlock, hasAutomaticMacroShares, hasLowGoalCalories } from '../goalProjection';

const closedMacros = { proteins: 50, fats: 28, carbs: 137 }; // 1,000 kcal exactly.

test('automatic calorie minimum is inclusive and does not substitute a different number', () => {
  assert.equal(getAutomaticGoalPlanBlock({ ...closedMacros, calories: 999 }, 30), 'below_minimum');
  assert.equal(getAutomaticGoalPlanBlock({ ...closedMacros, calories: 1000 }, 30), null);
  assert.equal(getAutomaticGoalPlanBlock({ ...closedMacros, calories: 1001 }, 30), null);
  assert.equal(getAutomaticGoalPlanBlock({ ...closedMacros, calories: 1004 }, 30), 'macro_mismatch');
  assert.equal(getAutomaticGoalPlanBlock({ ...closedMacros, calories: NaN }, 30), 'macro_mismatch');
});

test('a gentler intensity can resolve a calorie minimum in an audited profile without changing formulas', () => {
  const input = { gender: 'female', age: 75, weight: 48, height: 145,
    lifestyle: 'sedentary', goal: 'weight-loss', targetWeight: 45 } as const;
  const blocked = computeGoalPlan({ ...input, intensity: '20' });
  assert.equal(blocked.calories, 975);
  assert.equal(getAutomaticGoalPlanBlock(blocked, input.age), 'below_minimum');
  assert.equal(getAutomaticGoalPlanBlock(computeGoalPlan({ ...input, intensity: '15' }), input.age), null);
});

test('all previously incompatible intensities fit their own unchanged calorie amounts exactly', () => {
  for (const [intensity, expected] of [['10', 2129], ['15', 2011], ['20', 1892]] as const) {
    const plan = computeGoalPlan({
      gender: 'female', age: 58, height: 155, weight: 140, lifestyle: 'sedentary',
      goal: 'weight-loss', targetWeight: 120, intensity,
    });
    assert.equal(plan.calories, expected);
    assert.equal(plan.macrosAdjusted, true);
    assert.equal(calculateCaloriesFromMacros(plan.proteins, plan.fats, plan.carbs), plan.calories);
    assert.equal(getAutomaticGoalPlanBlock(plan, 58), null);
  }
});

test('the automatic gate checks age-specific shares independently of calorie consistency', () => {
  const ageBoundary = { calories: 2000, proteins: 155, fats: 48, carbs: 237 };
  assert.equal(getAutomaticGoalPlanBlock(ageBoundary, 18), 'macro_mismatch');
  assert.equal(getAutomaticGoalPlanBlock(ageBoundary, 19), null);
  assert.equal(getAutomaticGoalPlanBlock(ageBoundary, NaN), 'macro_mismatch');
  assert.equal(getAutomaticGoalPlanBlock({ calories: 1000, proteins: 100, fats: 40, carbs: 60 }, 50), 'macro_mismatch');
});

test('an original plan inside its range remains unchanged', () => {
  const plan = computeGoalPlan({ gender: 'female', age: 30, weight: 68, height: 170, lifestyle: 'high', goal: 'maintain' });
  assert.equal(plan.macrosAdjusted, false);
  assert.deepEqual({ proteins: plan.proteins, fats: plan.fats, carbs: plan.carbs }, calculateMacros(68, plan.calories));
});

test('adjusted macros are the closest exact valid allocation in the audit example', () => {
  const plan = computeGoalPlan({
    gender: 'female', age: 58, height: 155, weight: 140, lifestyle: 'sedentary',
    goal: 'weight-loss', targetWeight: 120, intensity: '10',
  });
  const original = calculateMacros(140, plan.calories);
  const score = ({ proteins, fats, carbs }: typeof original) =>
    ((proteins - original.proteins) * 4) ** 2 + ((fats - original.fats) * 9) ** 2 +
    ((carbs - original.carbs) * 4) ** 2;
  for (let fats = 0; fats <= plan.calories / 9; fats++) {
    for (let proteins = 0; proteins <= plan.calories / 4; proteins++) {
      const carbs = (plan.calories - fats * 9 - proteins * 4) / 4;
      if (carbs < 0 || !Number.isInteger(carbs) || !hasAutomaticMacroShares(58, { proteins, fats, carbs })) continue;
      assert.ok(score(plan) <= score({ proteins, fats, carbs }));
    }
  }
});

test('automatic macro selection never changes calories for age, weight, height, activity or mode', () => {
  for (const age of [18, 19, 58, 100])
  for (const weight of [30, 48, 70, 140, 300])
  for (const height of [120, 155, 175, 250])
  for (const gender of ['female', 'male'] as const)
  for (const lifestyle of ['sedentary', 'moderate', 'very-high'])
  for (const goal of ['maintain', 'gain', 'weight-loss'] as const) {
    const input = { gender, age, weight, height, lifestyle, goal, intensity: '20' };
    const plan = computeGoalPlan(input);
    const expected = calculateTargetCalories(calculateBMR(gender, weight, height, age), getActivityFactor(lifestyle), goal, input.intensity);
    assert.equal(plan.calories, expected);
    assert.equal(getAutomaticGoalPlanBlock(plan, age), expected < 1000 ? 'below_minimum' : null,
      JSON.stringify(input));
    if (plan.macrosAdjusted) assert.equal(calculateCaloriesFromMacros(plan.proteins, plan.fats, plan.carbs), expected);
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
