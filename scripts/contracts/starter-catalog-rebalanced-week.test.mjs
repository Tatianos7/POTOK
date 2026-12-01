import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {auditRebalancedWeekFromFiles} from './starter-catalog-rebalanced-week.mjs';

const root = new URL('../../docs/premium/drafts/starter-catalog/',import.meta.url);
const [week,prior] = await Promise.all(['1703-reference-week-rebalanced-v1.json',
  'evidence/selected-prior-catalog-reference.json'].map(async path => JSON.parse(await readFile(new URL(path,root),'utf8'))));
const selected = await auditRebalancedWeekFromFiles();

test('seven authoring days use earlier recipes, each at most twice, without the fifth-day deficit', () => {
  assert.equal(selected.days.length,7);
  assert.deepEqual(selected.days.map(d => Math.round(d.referenceNutrition.calories*10)/10),
    [1700.1,1700.1,1664.6,1706,1699.2,1693.7,1686.8]);
  assert.ok(selected.days.every(d => d.differenceFromTarget >= -50 && d.differenceFromTarget <= 50));
  assert.ok(Object.values(selected.recipeCounts).every(count => count <= 2));
  assert.deepEqual(week.optionalChoices,['salmon_brown_rice','salmon_frozen_spinach']);
  assert.equal(selected.publishable,false);
  assert.equal(selected.status,'REFERENCE_ONLY_NOT_RUNTIME_VALIDATED');
  assert.ok(selected.sourceChecks.every(x => x.canonical === false));
  assert.deepEqual(selected.publicationBlockers,[{recipeId:'apple_peanut_butter',
    reason:'EXACT_PEANUT_BUTTER_PRODUCT_AND_NUTRITION_REVIEW_REQUIRED'}]);
});

test('prior recipe source cannot silently become approved or lose its ingredient evidence', async () => {
  const approved = structuredClone(prior);
  approved.recipes[0].review.sourceApproved = true;
  await assert.rejects(auditRebalancedWeekFromFiles(week,approved),/UNAPPROVED_SOURCE_REQUIRED/);
  const corrupted = structuredClone(prior);
  corrupted.recipes[0].ingredients[0].notes = 'estimated';
  await assert.rejects(auditRebalancedWeekFromFiles(week,corrupted),/MISSING_INGREDIENT_REFERENCE/);
});

test('rejects extra repeats and a substituted missing recipe', async () => {
  const repeated = structuredClone(week);
  repeated.days[4].slots.breakfast = 'ref_2000_lemon_poppy_seed_overnight_oats';
  await assert.rejects(auditRebalancedWeekFromFiles(repeated,prior),/EXACT_RECIPE_REPEAT_EXCEEDED/);
  const unknown = structuredClone(week);
  unknown.days[0].slots.breakfast = 'missing_recipe';
  await assert.rejects(auditRebalancedWeekFromFiles(unknown,prior),/INVALID_DAY/);
});

test('salmon cannot re-enter default days or disappear from optional choices', async () => {
  const withSalmon = structuredClone(week);
  withSalmon.days[2].slots.lunch = 'salmon_brown_rice';
  await assert.rejects(auditRebalancedWeekFromFiles(withSalmon,prior),/DEFAULT_EXCLUDED_RECIPE/);
  const missingChoice = structuredClone(week);
  missingChoice.optionalChoices.pop();
  await assert.rejects(auditRebalancedWeekFromFiles(missingChoice,prior),/INVALID_OPTIONAL_CHOICES/);
});

const fixed1600 = JSON.parse(await readFile(new URL('1600-fixed-reference-week-v1.json',root),'utf8'));

test('1600 reference week fits 1550–1650 with two-day batches and no branded lemon proxy', async () => {
  const result = await auditRebalancedWeekFromFiles(fixed1600,prior);
  assert.deepEqual(result.days.map(day => Math.round(day.referenceNutrition.calories * 10) / 10),
    [1584.3,1584.3,1586,1586,1594,1594,1633.4]);
  assert.ok(result.days.every(day => day.referenceNutrition.calories >= 1550
    && day.referenceNutrition.calories <= 1650));
  assert.ok(Object.values(result.recipeCounts).every(count => count <= 2));
  assert.equal(result.publishable,false);
  assert.deepEqual(fixed1600.optionalChoices,['salmon_brown_rice','salmon_frozen_spinach']);
});

test('1600 week rejects proxy recipes, drift outside the corridor and separated batches', async () => {
  const proxy = structuredClone(fixed1600);
  proxy.days[0].slots.breakfast = 'ref_2000_lemon_poppy_seed_overnight_oats';
  await assert.rejects(auditRebalancedWeekFromFiles(proxy,prior),/BRANDED_PROXY_DEFAULT_RECIPE/);
  const outOfRange = structuredClone(fixed1600);
  outOfRange.days[0].slots.snack = 'tvorog_blueberries';
  await assert.rejects(auditRebalancedWeekFromFiles(outOfRange,prior),/FIXED_REFERENCE_TARGET_OUT_OF_RANGE/);
  const separated = structuredClone(fixed1600);
  [separated.days[2].slots.breakfast,separated.days[4].slots.breakfast] =
    [separated.days[4].slots.breakfast,separated.days[2].slots.breakfast];
  await assert.rejects(auditRebalancedWeekFromFiles(separated,prior),/TWO_DAY_BATCH_NOT_ADJACENT/);
});
