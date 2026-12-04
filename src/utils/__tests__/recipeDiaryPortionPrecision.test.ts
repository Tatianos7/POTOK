import test from 'node:test';
import assert from 'node:assert/strict';
import { calcRecipeDiaryPortion, calcTotals, type CalculatedIngredient } from '../nutritionCalculator';

const nutrition = { calories: 75.5, proteins: 2, fats: 3, carbs: 4 };

test('recipe diary preserves unrounded nutrients for a weighed portion', () => {
  const saved = calcRecipeDiaryPortion(nutrition, 150);
  assert.deepEqual(saved, { calories: 113.25, proteins: 3, fats: 4.5, carbs: 6 });
});

test('fractional nutrient basis is not rounded before the serving multiplication', () => {
  const ingredients = [{
    calories: 120.125,
    proteins: 7.125,
    fats: 2.441,
    carbs: 31.7,
    quantity_g: 173.33,
    canonical_food_id: 'synthetic',
    resolution_status: 'resolved',
  } as CalculatedIngredient];
  const result = calcTotals(ingredients);
  const saved = calcRecipeDiaryPortion(result.per100, 261.2)!;
  assert.ok(Math.abs(saved.calories - 120.125 * (261.2 / 173.33)) < 1e-10);
  assert.notEqual(saved.calories, Math.round(result.per100.calories * 100) / 100 * 2.612);
});

test('invalid weight or nutrient values do not produce a diary payload', () => {
  for (const weight of [0, -1, Infinity, NaN]) assert.equal(calcRecipeDiaryPortion(nutrition, weight), null);
  assert.equal(calcRecipeDiaryPortion({ ...nutrition, fats: -1 }, 150), null);
  assert.equal(calcRecipeDiaryPortion({ ...nutrition, fats: Infinity }, 150), null);
  assert.deepEqual(calcRecipeDiaryPortion({ calories: 0, proteins: 0, fats: 0, carbs: 0 }, 150),
    { calories: 0, proteins: 0, fats: 0, carbs: 0 });
});
