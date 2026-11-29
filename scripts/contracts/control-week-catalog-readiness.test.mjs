import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {assessControlWeek} from './control-week-catalog-readiness.mjs';

const root = new URL('../../docs/premium/drafts/starter-catalog/', import.meta.url);
const [week, catalog] = await Promise.all(['1703-control-week-recovered-v1.json', 'ingredient-bindings.json']
  .map(async name => JSON.parse(await readFile(new URL(name, root), 'utf8'))));

test('the selected week remains complete but unpublished while nutrient revisions are absent', () => {
  const result = assessControlWeek(week, catalog);
  assert.equal(result.dayCount, 7);
  assert.equal(result.slotCount, 28);
  assert.equal(result.referencedRecipes, 18);
  assert.equal(result.missingSlots.length, 0);
  assert.equal(result.invalidIngredients.length, 0);
  assert.equal(result.unresolved.length, 56);
  assert.equal(result.uniqueUnresolvedNames.length, 42);
  assert.equal(result.ready, false);
});

test('a missing recipe or unknown weight cannot be admitted even if status flags are changed', () => {
  const candidate = structuredClone(week);
  const bindings = structuredClone(catalog);
  candidate.publicationEligible = true;
  bindings.status = 'APPROVED';
  candidate.days[0].slots.breakfast = 'not-in-catalog';
  bindings.recipes.find(r => r.recipeId === 'chicken_bulgur_zucchini').ingredients[0].weightG = null;
  const result = assessControlWeek(candidate, bindings);
  assert.equal(result.ready, false);
  assert.equal(result.missingSlots.length, 1);
  assert.equal(result.invalidIngredients.length, 1);
});
