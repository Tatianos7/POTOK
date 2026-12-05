import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRecipeGrams, previewSavedRecipePortion } from '../../utils/personalRecipePortion';
import type { Recipe } from '../../types/recipe';

const recipe: Recipe = { id: 'test', name: 'Recipe', totalCalories: 900, totalProteins: 60, totalFats: 30,
  totalCarbs: 120, createdAt: '', updatedAt: '',
  ingredients: [{name:'Test',grams:600,quantity:600,unit:'г',calories:900,proteins:60,fats:30,carbs:120}] };

test('raw and cooked basis have the same recipe totals, but different portions', () => {
  assert.deepEqual(previewSavedRecipePortion(recipe,150), {calories:225,proteins:15,fats:7.5,carbs:30});
  assert.deepEqual(previewSavedRecipePortion({...recipe,cookedYieldGrams:450},150),
    {calories:300,proteins:20,fats:10,carbs:40});
  assert.equal(recipe.totalCalories,900);
});
test('recipe portion rounds once at hundredths; decimal comma is accepted', () => {
  assert.equal(previewSavedRecipePortion({...recipe,totalCalories:0.03,cookedYieldGrams:200},100)?.calories,0.02);
  assert.equal(parseRecipeGrams('12,25'),12.25);
  for (const bad of ['', '0', '-12', '1e2', '12.255', 'Infinity']) assert.equal(parseRecipeGrams(bad),null);
  assert.equal(previewSavedRecipePortion({...recipe,ingredients:[]},150),null);
});
