import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {auditSelectedSources} from './starter-catalog-source-coverage.mjs';

const root = new URL('../../docs/premium/drafts/starter-catalog/', import.meta.url);
const [catalog, master, oats, fruitCandidates] = await Promise.all(['ingredient-bindings.json',
  'evidence/selected-master-recipe-evidence.json', 'evidence/oat-source-adaptations.json',
  'evidence/fruit-and-broccoli-source-candidates.json']
  .map(async name => JSON.parse(await readFile(new URL(name, root), 'utf8'))));

test('all selected recipes have an identified source; only reference nutrition is calculated', () => {
  const result = auditSelectedSources(catalog, master, oats, fruitCandidates);
  assert.equal(result.masterRecipes, 16);
  assert.equal(result.oatDrafts, 2);
  assert.equal(result.recipeReferenceChecks.length, 16);
  assert.ok(result.recipeReferenceChecks.every(row => row.matchesRoundedReference));
  assert.equal(result.unresolvedRows, 56);
  assert.equal(result.unresolvedNames, 42);
  assert.equal(result.missingNutritionSource.length, 17);
  assert.equal(result.referenceCandidates.length, 39);
  assert.ok(result.referenceCandidates.every(row => row.status === 'REFERENCE_ONLY_NO_CANONICAL_REVISION'));
  assert.deepEqual(result.sourceProfileConflicts, ['Хлеб цельнозерновой']);
  assert.deepEqual(result.candidateDrift, [{ingredientId: 'cottage_cheese_pear_ing_02', field: 'totalCarbs', master: 15.2, candidate: 15.23}]);
  assert.equal(result.publishable, false);
});

test('reference total carbs cannot be silently treated as usable carbs', () => {
  const result = auditSelectedSources(catalog, master, oats, fruitCandidates);
  const pear = result.recipeReferenceChecks.find(row => row.recipeId === 'cottage_cheese_pear');
  assert.ok(Math.abs(pear.sourceCarbsPerServing - 30.96) < 0.001);
  assert.ok(Math.abs(pear.availableCarbsPerServing - 25.38) < 0.001);
});

test('the oats remain source adaptations with no copied nutrition after changing portions', () => {
  const candidate = structuredClone(oats);
  candidate.recipes[0].potokNutrition = candidate.recipes[0].sourceNutritionPerServingOriginalOnly;
  assert.throws(() => auditSelectedSources(catalog, master, candidate), /INVALID_OAT_ADAPTATION/);
  candidate.recipes[0].potokNutrition = null;
  candidate.recipes[0].potokIngredientRows[0].weightG = 100;
  assert.throws(() => auditSelectedSources(catalog, master, candidate), /INVALID_OAT_ADAPTATION/);
});
