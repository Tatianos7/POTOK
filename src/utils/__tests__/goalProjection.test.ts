import test from 'node:test';
import assert from 'node:assert/strict';

import { calculateGoalTimeline, calculateMacros, calculateCaloriesFromMacros, finalizeGoalCaloriesEdit, isGoalEnergyConsistent, updateGoalEditValues } from '../goalProjection';

test('editing macros replaces stale calories with their actual energy', () => {
  const updated = updateGoalEditValues(
    { calories: '1690', proteins: '146', fats: '69', carbs: '135' }, 'carbs', '136'
  );
  assert.equal(updated.calories, '1749');
  assert.equal(calculateCaloriesFromMacros(146, 69, 136), 1749);
  assert.equal(isGoalEnergyConsistent(1690, 146, 69, 136), false);
  assert.equal(isGoalEnergyConsistent(1749, 146, 69, 136), true);
});

test('editing calories preserves chosen protein and fat and adjusts carbohydrates first', () => {
  const updated = updateGoalEditValues(
    { calories: '1749', proteins: '146', fats: '69', carbs: '136' }, 'calories', '1690'
  );
  assert.deepEqual(updated, { calories: '1690', proteins: '146', fats: '69', carbs: '121' });
  assert.ok(isGoalEnergyConsistent(1690, Number(updated.proteins), Number(updated.fats), Number(updated.carbs)));
});

test('lower calorie input retains custom macros while typing, then recalculates on leaving the field', () => {
  const initial = { calories: '1749', proteins: '240', fats: '108', carbs: '0' };
  const partial = updateGoalEditValues(initial, 'calories', '1');
  assert.equal(partial.proteins, '240');
  const updated = finalizeGoalCaloriesEdit(updateGoalEditValues(partial, 'calories', '1690'), 55);
  const macros = calculateMacros(55, 1690);
  assert.deepEqual(updated, { calories: '1690', proteins: '110', fats: '50', carbs: '200' });
  assert.equal(macros.proteins, 110);
  assert.equal(macros.fats, 50);
  assert.ok(isGoalEnergyConsistent(1690, macros.proteins, macros.fats, macros.carbs));
});

test('an impossible calorie target cannot be confirmed with fixed protein and fat', () => {
  const updated = updateGoalEditValues(
    { calories: '2200', proteins: '240', fats: '108', carbs: '67' }, 'calories', '900'
  );
  const finalized = finalizeGoalCaloriesEdit(updated, 120);
  const macros = calculateMacros(120, 900);
  assert.equal(finalized.carbs, '0');
  assert.equal(isGoalEnergyConsistent(900, macros.proteins, macros.fats, macros.carbs), false);
  assert.equal(isGoalEnergyConsistent(0, 0, 0, 0), false);
});

test('calculateMacros returns positive carbs for normal calories', () => {
  const macros = calculateMacros(70, 2200);

  assert.equal(macros.proteins, 140);
  assert.equal(macros.fats, 63);
  assert.ok(macros.carbs > 0);
});

test('calculateMacros clamps carbs to zero for low calories', () => {
  const macros = calculateMacros(70, 1000);

  assert.equal(macros.proteins, 140);
  assert.equal(macros.fats, 63);
  assert.equal(macros.carbs, 0);
});

test('calculateMacros clamps carbs to zero when remaining calories are negative', () => {
  const macros = calculateMacros(120, 900);

  assert.equal(macros.proteins, 240);
  assert.equal(macros.fats, 108);
  assert.equal(macros.carbs, 0);
});

test('calculateMacros keeps protein and fat unchanged when carbs are clamped', () => {
  const normalCalories = calculateMacros(70, 2200);
  const lowCalories = calculateMacros(70, 900);

  assert.equal(lowCalories.proteins, normalCalories.proteins);
  assert.equal(lowCalories.fats, normalCalories.fats);
  assert.equal(lowCalories.carbs, 0);
});

test('create and edit goal flows can use the same macro helper result', () => {
  const weight = 82;
  const calories = 2400;

  const createFlowMacros = calculateMacros(weight, calories);
  const editFlowMacros = calculateMacros(weight, calories);

  assert.deepEqual(editFlowMacros, createFlowMacros);
});

test('maintain goal returns no timeline duration', () => {
  const timeline = calculateGoalTimeline({
    goal: 'maintain',
    currentWeight: 70,
    targetWeight: 70,
    tdee: 1972,
    calories: 1972,
  });

  assert.equal(timeline.daysToGoal, 0);
  assert.equal(timeline.monthsToGoal, 0);
  assert.equal(timeline.deficitPerDay, 0);
  assert.equal(timeline.surplusPerDay, 0);
});
