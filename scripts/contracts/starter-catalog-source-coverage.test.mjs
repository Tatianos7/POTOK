import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {auditSelectedSources} from './starter-catalog-source-coverage.mjs';

const root = new URL('../../docs/premium/drafts/starter-catalog/', import.meta.url);
const [catalog, master, oats, fruitCandidates, oatReferenceCandidates, stagingBeef, selectedWeek] = await Promise.all(['ingredient-bindings.json',
  'evidence/selected-master-recipe-evidence.json', 'evidence/oat-source-adaptations.json',
  'evidence/fruit-and-broccoli-source-candidates.json', 'evidence/oat-reference-nutrition-candidates.json',
  'evidence/beef_patties_roasted_carrot-nutrition.json', '1703-control-week-recovered-v1.json']
  .map(async name => JSON.parse(await readFile(new URL(name, root), 'utf8'))));
const audit = (adaptation=oats,retained=retainedOats,week=selectedWeek) => auditSelectedSources(catalog,master,adaptation,
  fruitCandidates,retained,oatReferenceCandidates,stagingBeef,week);
const retainedOats = {packageData: JSON.parse(await readFile(new URL('../../retained-sources/p5-03b/source-package-v1.json', root), 'utf8')),
  sourceText: await readFile(new URL('../../retained-sources/p5-03b/oats-usda-sr28-08120.txt', root), 'utf8')};

test('all selected recipes have an identified source; only reference nutrition is calculated', () => {
  const result = audit();
  assert.equal(result.masterRecipes, 16);
  assert.equal(result.oatDrafts, 2);
  assert.equal(result.recipeReferenceChecks.length, 18);
  assert.ok(result.recipeReferenceChecks.filter(row => 'matchesRoundedReference' in row).every(row => row.matchesRoundedReference));
  assert.equal(result.unresolvedRows, 55);
  assert.equal(result.unresolvedNames, 41);
  assert.equal(result.missingNutritionSource.length, 0);
  assert.equal(result.referenceCandidates.length, 55);
  assert.equal(result.referenceGroups.length, 38);
  assert.equal(result.referenceGroups.reduce((count, group) => count + group.ingredientRows.length, 0), 55);
  assert.ok(result.referenceGroups.every(group => group.status === 'REFERENCE_VECTOR_ONLY_NOT_CANONICAL_IDENTITY'));
  assert.ok(result.referenceGroups.some(group => group.names.includes('Творог 5%') && group.names.includes('Творог 5% сухой консистенции')));
  assert.ok(result.recipeReferenceChecks.filter(row => 'complete' in row).every(row => row.complete));
  const beef = result.recipeReferenceChecks.find(row => row.recipeId === 'beef_patties_roasted_carrot');
  assert.equal(beef.calculatedReferencePerServing.calories,410.7);
  assert.equal(beef.selectedPerServing.calories,469.2);
  assert.deepEqual(result.selectedWeekDays.map(row => row.calories), [1714.1,1739.3,1661.4,1711.4,1609.7,1681.8,1686.8]);
  assert.ok(result.referenceCandidates.every(row => row.status === 'REFERENCE_ONLY_NO_CANONICAL_REVISION'));
  assert.deepEqual(result.sourceProfileConflicts, ['Хлеб цельнозерновой']);
  assert.deepEqual(result.candidateDrift, [{ingredientId: 'cottage_cheese_pear_ing_02', field: 'totalCarbs', master: 15.2, candidate: 15.23}]);
  assert.deepEqual(result.defaultExcludedRecipes, ['salmon_brown_rice', 'salmon_frozen_spinach']);
  assert.deepEqual(result.brandedProxyRecipes, ['ref_2000_lemon_poppy_seed_overnight_oats']);
  assert.equal(result.publishable, false);
});

test('reference total carbs cannot be silently treated as usable carbs', () => {
  const result = audit();
  const pear = result.recipeReferenceChecks.find(row => row.recipeId === 'cottage_cheese_pear');
  assert.ok(Math.abs(pear.sourceCarbsPerServing - 30.96) < 0.001);
  assert.ok(Math.abs(pear.availableCarbsPerServing - 25.38) < 0.001);
});

test('already selected turkey and rice alternative can correct the fifth day in reference calculations', () => {
  const candidate = structuredClone(selectedWeek);
  candidate.days[4].slots.dinner = 'turkey_meatballs_rice';
  const days = audit(oats,retainedOats,candidate).selectedWeekDays;
  assert.equal(days[4].calories,1664.6);
  assert.equal(days[4].differenceFromTarget,-38.4);
});

test('retained oat evidence must match source hash', () => {
  assert.throws(() => audit(oats,{...retainedOats, sourceText: retainedOats.sourceText + 'changed'}), /INVALID_RETAINED_OATS/);
});

test('the oats remain source adaptations with no copied nutrition after changing portions', () => {
  const candidate = structuredClone(oats);
  candidate.recipes[0].potokNutrition = candidate.recipes[0].sourceNutritionPerServingOriginalOnly;
  assert.throws(() => audit(candidate), /INVALID_OAT_ADAPTATION/);
  candidate.recipes[0].potokNutrition = null;
  candidate.recipes[0].potokIngredientRows[0].weightG = 100;
  assert.throws(() => audit(candidate), /INVALID_OAT_ADAPTATION/);
});


test('fixed average catalog pins 18 source calculations without treating unknown fiber as zero', async () => {
  const snapshot = JSON.parse(await readFile(new URL('fixed-average-selected-catalog-v1.json',root),'utf8'));
  const current = audit();
  assert.equal(snapshot.contract,'potok-selected-fixed-average-catalog-v1');
  assert.equal(snapshot.status,'AUTHORING_FIXED_REFERENCE_NOT_RUNTIME_PUBLICATION');
  assert.equal(snapshot.workbookSha256,catalog.workbookSha256);
  assert.equal(snapshot.recipes.length,18);
  const checks = new Map(current.recipeReferenceChecks.map(row => [row.recipeId,row.selectedPerServing]));
  const references = new Map(current.referenceCandidates.map(row => [row.ingredientId,row]));
  for (const recipe of snapshot.recipes) {
    const original = catalog.recipes.find(row => row.recipeId === recipe.recipeId);
    assert.ok(original);
    assert.equal(recipe.servings,original.servings);
    assert.equal(recipe.ingredients.length,original.ingredients.length);
    const values = checks.get(recipe.recipeId);
    assert.deepEqual(recipe.referencePerServing,{
      calories:values.calories,protein:values.protein,fat:values.fat,
      availableCarbs:values.availableCarbs,fiber:values.fiber,
    });
    for (const ingredient of recipe.ingredients) {
      const row = original.ingredients.find(item => item.id === ingredient.rowId);
      assert.ok(row);
      assert.equal(ingredient.weightG,row.weightG);
      assert.equal(ingredient.existingNutritionRevision,row.foodNutritionRevision);
      const reference = references.get(ingredient.rowId);
      assert.deepEqual(ingredient.referencePer100g,reference?.per100g ?? null);
      assert.equal(ingredient.referenceSourceNote,reference?.sourceNote ?? null);
    }
  }
  assert.deepEqual(snapshot.recipes.filter(recipe => !recipe.defaultWeekEligible).map(recipe => recipe.recipeId),
    ['salmon_brown_rice','salmon_frozen_spinach','wholegrain_turkey_cucumber_sandwich',
      'ref_2000_lemon_poppy_seed_overnight_oats','wholegrain_toast_egg_avocado']);
  assert.equal(snapshot.recipes.find(recipe => recipe.recipeId === 'beef_patties_roasted_carrot')
    .referencePerServing.calories,469.2);
});
