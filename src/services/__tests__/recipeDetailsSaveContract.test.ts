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

test('mixed units never derive mass from the gram-only subset; measured yield enables portion math', () => {
  const mixed: Recipe = { ...recipe, totalCalories:266.5, totalProteins:9, totalFats:11, totalCarbs:17,
    ingredients: [...recipe.ingredients!,
      { name:'Напиток', grams:null, unit:'мл', source_unit:'ml', quantity:200, calories:151, proteins:4, fats:6, carbs:8 },
      { name:'Батончик', grams:null, unit:'порц.', source_unit:'portion', quantity:0.5, calories:40, proteins:3, fats:2, carbs:5 }] };
  assert.equal(previewSavedRecipePortion(mixed,100),null);
  assert.deepEqual(previewSavedRecipePortion({...mixed,cookedYieldGrams:250},100),
    {calories:106.6,proteins:3.6,fats:4.4,carbs:6.8});
});
