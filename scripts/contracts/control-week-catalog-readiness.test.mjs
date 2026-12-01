import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {assessControlWeek} from './control-week-catalog-readiness.mjs';

const root = new URL('../../docs/premium/drafts/starter-catalog/', import.meta.url);
const [week, catalog, master] = await Promise.all(['1703-control-week-recovered-v1.json', 'ingredient-bindings.json', 'evidence/selected-master-recipe-evidence.json']
  .map(async name => JSON.parse(await readFile(new URL(name, root), 'utf8'))));

test('the selected week remains complete but unpublished while nutrient revisions are absent', () => {
  const result = assessControlWeek(week, catalog, master);
  assert.equal(result.dayCount, 7);
  assert.equal(result.slotCount, 28);
  assert.equal(result.referencedRecipes, 18);
  assert.equal(result.missingSlots.length, 0);
  assert.equal(result.invalidIngredients.length, 0);
  assert.deepEqual(result.disallowedDefault, [
    '1:dinner:salmon_frozen_spinach', '2:dinner:salmon_frozen_spinach',
    '3:lunch:salmon_brown_rice', '4:lunch:salmon_brown_rice',
  ]);
  assert.deepEqual(result.sourceConflicts, [
    'recipe_source:ref_2000_banana_overnight_oats',
    'recipe_source:ref_2000_lemon_poppy_seed_overnight_oats',
  ]);
  assert.equal(result.unresolved.length, 55);
  assert.equal(result.uniqueUnresolvedNames.length, 41);
  assert.equal(result.ready, false);
});

test('a missing recipe or unknown weight cannot be admitted even if status flags are changed', () => {
  const candidate = structuredClone(week);
  const bindings = structuredClone(catalog);
  candidate.publicationEligible = true;
  bindings.status = 'APPROVED';
  candidate.days[0].slots.breakfast = 'not-in-catalog';
  bindings.recipes.find(r => r.recipeId === 'chicken_bulgur_zucchini').ingredients[0].weightG = null;
  const result = assessControlWeek(candidate, bindings, master);
  assert.equal(result.ready, false);
  assert.equal(result.missingSlots.length, 1);
  assert.equal(result.invalidIngredients.length, 1);
});

test('authoring status cannot override a conflicting master source', () => {
  const candidate = structuredClone(week);
  const bindings = structuredClone(catalog);
  candidate.publicationEligible = true;
  bindings.status = 'APPROVED';
  for (const recipe of bindings.recipes) for (const ingredient of recipe.ingredients) {
    ingredient.foodNutritionRevision ??= 'fa694b44-0bea-4c28-bd14-5d45c0314831';
  }
  const result = assessControlWeek(candidate, bindings, master);
  assert.equal(result.unresolved.length, 0);
  assert.equal(result.ready, false);
  assert.equal(result.sourceConflicts.length, 2);
});

test('master source detects forged reconciliation flags and a later ingredient drift', () => {
  const candidate = structuredClone(week);
  candidate.sourceReconciliation.recipesWithoutMasterRow = [];
  const bindings = structuredClone(catalog);
  bindings.recipes.find(r => r.recipeId === 'buckwheat_chicken_liver').ingredients
    .find(i => i.id === 'buckwheat_chicken_liver_ing_04').weightG = 20;
  const result = assessControlWeek(candidate, bindings, master);
  assert.deepEqual(result.sourceConflicts.toSorted(), [
    'recipe_source:ref_2000_banana_overnight_oats',
    'recipe_source:ref_2000_lemon_poppy_seed_overnight_oats',
    'ingredient_source:buckwheat_chicken_liver_ing_04',
  ].toSorted());
});

test('salmon stays available as an optional choice but is rejected in the default week', () => {
  const candidate = structuredClone(week);
  candidate.days[0].slots.dinner = 'turkey_meatballs_rice';
  candidate.days[1].slots.dinner = 'turkey_meatballs_rice';
  candidate.days[2].slots.lunch = 'buckwheat_chicken_liver';
  candidate.days[3].slots.lunch = 'buckwheat_chicken_liver';
  candidate.additionalSelectedAlternatives.push('salmon_brown_rice', 'salmon_frozen_spinach');
  const result = assessControlWeek(candidate, catalog, master);
  assert.deepEqual(result.disallowedDefault, []);
  assert.deepEqual(result.missingSlots, []);
  assert.equal(result.ready, false); // Nutrition and source approval remain separate gates.
});

test('the draft default week excludes salmon and uses all 18 selected recipes with traceable reference calories', async () => {
  const [candidate, oats] = await Promise.all(['1703-default-week-candidate-v1.json', 'evidence/oat-source-adaptations.json']
    .map(async name => JSON.parse(await readFile(new URL(name, root), 'utf8'))));
  assert.equal(candidate.publicationEligible, false);
  assert.equal(candidate.status, 'DRAFT_SOURCE_REFERENCE_NOT_RUNTIME_PUBLICATION');
  const result = assessControlWeek(candidate, catalog, master);
  assert.equal(result.dayCount, 7);
  assert.equal(result.slotCount, 28);
  assert.equal(result.referencedRecipes, 18);
  assert.deepEqual(result.disallowedDefault, []);
  assert.deepEqual(result.missingSlots, []);
  assert.equal(result.unresolved.length, 55);
  assert.equal(result.ready, false);

  const references = new Map(master.recipes.map(entry => [
    entry.recipe.recipe_id, entry.recipe.ref_kcal_per_serving,
  ]));
  for (const recipe of oats.recipes) {
    assert.equal(recipe.status, 'DRAFT_ADAPTATION_NOT_APPROVED');
    assert.equal(recipe.calculatedReferenceNutritionPerServing.status, 'SOURCE_CANDIDATE_ONLY_NOT_CANONICAL');
    references.set(recipe.recipeId, Number(recipe.calculatedReferenceNutritionPerServing.values.calories));
  }
  for (const day of candidate.days) {
    const total = Number(Object.values(day.slots)
      .reduce((sum, id) => sum + references.get(id), 0).toFixed(3));
    assert.ok(Number.isFinite(total), `missing source reference: day ${day.dayNumber}`);
    assert.equal(candidate.referenceCaloriesByDay.find(row => row.dayNumber === day.dayNumber).calories, total);
    assert.ok(total >= candidate.targetCalories - 50 && total <= candidate.targetCalories + 50);
  }
  assert.deepEqual(candidate.additionalSelectedAlternatives.filter(id => id.startsWith('salmon_')).sort(), [
    'salmon_brown_rice', 'salmon_frozen_spinach',
  ]);
});
