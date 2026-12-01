import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {auditSelectedSources, parseMasterNutritionNote} from './starter-catalog-source-coverage.mjs';

const root = new URL('../../docs/premium/drafts/starter-catalog/', import.meta.url);
const fields = ['calories', 'protein', 'fat', 'totalCarbs', 'fiber'];
const round = value => Math.round(value * 1000) / 1000;

export function auditRebalancedWeek(week, prior, selectedAudit, fixedCatalog = null) {
  const fixed1600 = week.contract === 'potok-1600-fixed-reference-week-v1';
  if ((!fixed1600 && week.contract !== 'potok-1703-reference-week-rebalanced-v1')
    || week.publicationEligible !== false
    || week.status !== 'AUTHORING_REFERENCE_ONLY_NOT_RUNTIME_PUBLICATION'
    || week.targetCalories !== (fixed1600 ? 1600 : 1703) || week.days?.length !== 7
    || (fixed1600 && (week.calorieCorridor?.minimum !== 1550
      || week.calorieCorridor?.maximum !== 1650
      || week.nutritionBasis !== 'FIXED_REFERENCE_PER_100_G_WITH_SOURCE_OR_STAGING_EXACT'
      || week.sourceWeek !== '1703-reference-week-rebalanced-v1.json'))
    || prior.contract !== 'potok-selected-prior-catalog-reference-v1'
    || prior.status !== 'AUTHORING_REFERENCE_ONLY_NOT_RUNTIME'
    || prior.source.sourceApproved !== false || prior.recipes?.length !== 5
    || !/^[a-f0-9]{64}$/.test(prior.source.sha256)) throw Error('INVALID_REFERENCE_PROVENANCE');
  const excluded = new Set(selectedAudit.defaultExcludedRecipes ?? []);
  const optional = week.optionalChoices;
  if (!Array.isArray(selectedAudit.defaultExcludedRecipes) || !Array.isArray(optional)
    || new Set(optional).size !== optional.length || excluded.size !== optional.length
    || optional.some(id => !excluded.has(id))) throw Error('INVALID_OPTIONAL_CHOICES');
  if (fixed1600 && (fixedCatalog?.contract !== 'potok-selected-fixed-average-catalog-v1'
    || fixedCatalog.status !== 'AUTHORING_FIXED_REFERENCE_NOT_RUNTIME_PUBLICATION'
    || fixedCatalog.recipes?.length !== 18)) throw Error('MISSING_FIXED_REFERENCE_CATALOG');
  const nutrition = new Map(selectedAudit.recipeReferenceChecks.map(row => [row.recipeId,row.selectedPerServing]));
  const fixedRecipes = new Map(fixedCatalog?.recipes?.map(recipe => [recipe.recipeId,recipe]) ?? []);
  if (fixed1600 && (fixedRecipes.size !== 18 || selectedAudit.recipeReferenceChecks.some(row => {
    const saved = fixedRecipes.get(row.recipeId)?.referencePerServing;
    return !saved || ['calories','protein','fat','availableCarbs','fiber']
      .some(key => saved[key] !== row.selectedPerServing[key]);
  }))) throw Error('FIXED_REFERENCE_SOURCE_DRIFT');
  const sourceChecks = [], publicationBlockers = [];
  for (const row of prior.recipes) {
    const recipe = row.sourceRecipe;
    if (nutrition.has(row.recipeId) || recipe.recipe_id !== row.recipeId || recipe.servings !== 1 && recipe.servings !== 2
      || row.sourceStatus !== 'READY_FOR_REVIEW' || row.review.sourceApproved !== false
      || row.review.runtimePublishable !== false || row.referenceNutrition.verified !== false
      || row.ingredients.length < 2 || row.ingredients.some(i => i.recipe_id !== row.recipeId
        || !Number.isFinite(i.weight_g) || i.weight_g < 0 || i.canonical_status !== 'UNRESOLVED'
        || i.food_stable_id !== null)) throw Error(`UNAPPROVED_SOURCE_REQUIRED:${row.recipeId}`);
    const total = Object.fromEntries(fields.map(key => [key,0]));
    for (const ingredient of row.ingredients) {
      const per100 = parseMasterNutritionNote(ingredient.notes);
      if (!per100) throw Error(`MISSING_INGREDIENT_REFERENCE:${ingredient.ingredient_row_id}`);
      for (const key of fields) total[key] += per100[key] * ingredient.weight_g / 100;
    }
    const perServing = Object.fromEntries(fields.map(key => [key,round(total[key] / recipe.servings)]));
    perServing.availableCarbs = round(perServing.totalCarbs-perServing.fiber);
    const expected = [recipe.ref_kcal_per_serving,recipe.ref_protein_g,recipe.ref_fat_g,
      recipe.ref_carbs_g,recipe.ref_fiber_g];
    if (fields.some((key,index) => Math.abs(perServing[key] - expected[index]) > 0.11))
      throw Error(`REFERENCE_DRIFT:${row.recipeId}`);
    nutrition.set(row.recipeId, perServing);
    sourceChecks.push({recipeId:row.recipeId, perServing, canonical:false});
    for (const reason of recipe.owner_notes.matchAll(/PUBLICATION_BLOCKED:\s*([A-Z_]+)/g))
      publicationBlockers.push({recipeId:row.recipeId,reason:reason[1]});
  }
  const counts = new Map(), occurrences = new Map();
  const proxyRecipes = new Set(selectedAudit.brandedProxyRecipes ?? []);
  if (fixed1600 && !Array.isArray(selectedAudit.brandedProxyRecipes))
    throw Error('MISSING_BRANDED_PROXY_EVIDENCE');
  const days = week.days.map((day,index) => {
    const ids = Object.values(day.slots);
    if (day.dayNumber !== index+1 || Object.keys(day.slots).sort().join(',') !== 'breakfast,dinner,lunch,snack'
      || ids.length !== 4 || new Set(ids).size !== 4 || ids.some(id => !nutrition.has(id)))
      throw Error(`INVALID_DAY:${day.dayNumber}`);
    if (ids.some(id => excluded.has(id))) throw Error(`DEFAULT_EXCLUDED_RECIPE:${day.dayNumber}`);
    if (fixed1600 && ids.some(id => proxyRecipes.has(id)))
      throw Error(`BRANDED_PROXY_DEFAULT_RECIPE:${day.dayNumber}`);
    if (fixed1600 && ids.some(id => fixedRecipes.has(id) && fixedRecipes.get(id).defaultWeekEligible !== true))
      throw Error(`FIXED_REFERENCE_DEFAULT_EXCLUDED:${day.dayNumber}`);
    for (const id of ids) {
      counts.set(id,(counts.get(id) ?? 0)+1);
      occurrences.set(id,[...(occurrences.get(id) ?? []),day.dayNumber]);
    }
    const totals = Object.fromEntries(fields.map(key => [key, round(ids.reduce((sum,id) => sum+nutrition.get(id)[key],0))]));
    totals.availableCarbs = round(totals.totalCarbs-totals.fiber);
    if (fixed1600 && (totals.calories < week.calorieCorridor.minimum
      || totals.calories > week.calorieCorridor.maximum))
      throw Error(`FIXED_REFERENCE_TARGET_OUT_OF_RANGE:${day.dayNumber}`);
    return {dayNumber:day.dayNumber,referenceNutrition:totals,
      differenceFromTarget:round(totals.calories-week.targetCalories)};
  });
  if ([...counts.values()].some(count => count > 2)) throw Error('EXACT_RECIPE_REPEAT_EXCEEDED');
  if (fixed1600 && [...occurrences.values()].some(days => days.length === 2 && days[1] !== days[0]+1))
    throw Error('TWO_DAY_BATCH_NOT_ADJACENT');
  return {status:'REFERENCE_ONLY_NOT_RUNTIME_VALIDATED',sourceChecks,publicationBlockers,days,
    recipeCounts:Object.fromEntries([...counts].sort()),publishable:false};
}

export async function auditRebalancedWeekFromFiles(weekOverride,priorOverride) {
  const files = ['ingredient-bindings.json','evidence/selected-master-recipe-evidence.json',
    'evidence/oat-source-adaptations.json','evidence/fruit-and-broccoli-source-candidates.json',
    'evidence/oat-reference-nutrition-candidates.json','evidence/beef_patties_roasted_carrot-nutrition.json',
    '1703-control-week-recovered-v1.json','1703-reference-week-rebalanced-v1.json',
    'evidence/selected-prior-catalog-reference.json','fixed-average-selected-catalog-v1.json'];
  const [catalog,master,oats,fruit,oatCandidates,beef,original,week,prior,fixedCatalog] = await Promise.all(
    files.map(async file => JSON.parse(await readFile(new URL(file,root),'utf8'))));
  const retained = {packageData:JSON.parse(await readFile(new URL('../../retained-sources/p5-03b/source-package-v1.json',root),'utf8')),
    sourceText:await readFile(new URL('../../retained-sources/p5-03b/oats-usda-sr28-08120.txt',root),'utf8')};
  return auditRebalancedWeek(weekOverride ?? week,priorOverride ?? prior,
    auditSelectedSources(catalog,master,oats,fruit,retained,oatCandidates,beef,original),fixedCatalog);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.stdout.write(`${JSON.stringify(await auditRebalancedWeekFromFiles(),null,2)}\n`);
