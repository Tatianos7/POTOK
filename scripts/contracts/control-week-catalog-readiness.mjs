import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const slots = ['breakfast', 'lunch', 'dinner', 'snack'];

/** Reconcile the selected rows against the immutable source workbook extract.
 * Missing oat recipes cannot be cleared by changing an authoring flag.
 */
export function reconcileSelectedMaster(week, catalog, evidence) {
  if (evidence?.contract !== 'potok-selected-recipe-master-evidence-v1'
    || evidence.status !== 'SOURCE_SNAPSHOT_NOT_PUBLICATION'
    || evidence.workbookSha256 !== catalog.workbookSha256
    || evidence.workbookSha256 !== week.sourceReconciliation?.masterWorkbookSha256
    || !Array.isArray(evidence.recipes)) throw Error('INVALID_MASTER_EVIDENCE');
  const source = new Map();
  for (const entry of evidence.recipes) {
    const id = entry.recipe?.recipe_id;
    if (typeof id !== 'string' || source.has(id) || !Array.isArray(entry.ingredients)) throw Error('INVALID_MASTER_RECIPE');
    source.set(id, entry);
  }
  const conflicts = [];
  for (const recipe of catalog.recipes) {
    const master = source.get(recipe.recipeId);
    if (!master) {conflicts.push(`recipe_source:${recipe.recipeId}`); continue;}
    if (recipe.servings !== master.recipe.servings) conflicts.push(`recipe_servings:${recipe.recipeId}`);
    const rows = new Map(master.ingredients.map(row => [row.ingredient_row_id, row]));
    if (rows.size !== master.ingredients.length) throw Error('DUPLICATE_MASTER_INGREDIENT');
    for (const ingredient of recipe.ingredients) {
      const row = rows.get(ingredient.id);
      if (!row || ingredient.weightG !== row.weight_g || ingredient.amount !== row.amount || ingredient.unit !== row.unit)
        conflicts.push(`ingredient_source:${ingredient.id}`);
      rows.delete(ingredient.id);
    }
    for (const id of rows.keys()) conflicts.push(`ingredient_missing:${id}`);
  }
  return conflicts;
}

/** Treat a recovered menu as a reference, never as an authority to publish recipes. */
export function assessControlWeek(week, catalog, masterEvidence) {
  if (!week || !catalog || !Array.isArray(week.days) || !Array.isArray(catalog.recipes)) throw Error('INVALID_INPUT');
  const recipes = new Map();
  for (const recipe of catalog.recipes) {
    if (typeof recipe.recipeId !== 'string' || recipes.has(recipe.recipeId) || !Array.isArray(recipe.ingredients)) throw Error('INVALID_RECIPE');
    recipes.set(recipe.recipeId, recipe);
  }
  const referenced = new Set(), missingSlots = [], invalidIngredients = [], unresolved = [], disallowedDefault = [];
  const days = new Set();
  for (const day of week.days) {
    if (!Number.isInteger(day.dayNumber) || days.has(day.dayNumber)) throw Error('INVALID_DAY');
    days.add(day.dayNumber);
    for (const slot of slots) {
      const id = day.slots?.[slot];
      if (typeof id !== 'string' || !recipes.has(id)) missingSlots.push(`${day.dayNumber}:${slot}:${id ?? ''}`);
      else {
        referenced.add(id);
        if (recipes.get(id).defaultWeekEligible === false) disallowedDefault.push(`${day.dayNumber}:${slot}:${id}`);
      }
    }
  }
  for (const id of week.additionalSelectedAlternatives ?? []) {
    if (typeof id !== 'string' || !recipes.has(id)) missingSlots.push(`alternative:${id ?? ''}`);
    else referenced.add(id);
  }
  for (const id of referenced) {
    const recipe = recipes.get(id);
    if (!Number.isInteger(recipe.servings) || recipe.servings < 1 || recipe.ingredients.length === 0) invalidIngredients.push(`${id}:servings_or_ingredients`);
    const ingredientIds = new Set();
    for (const ingredient of recipe.ingredients) {
      if (typeof ingredient.id !== 'string' || ingredientIds.has(ingredient.id) ||
          !Number.isFinite(ingredient.weightG) || ingredient.weightG <= 0) invalidIngredients.push(`${id}:${ingredient.id ?? ''}:weight_or_id`);
      ingredientIds.add(ingredient.id);
      if (!uuid.test(ingredient.foodNutritionRevision ?? '')) unresolved.push({recipeId: id, ingredientId: ingredient.id, name: ingredient.name});
    }
  }
  const source = week.sourceReconciliation;
  const sourceConflicts = [
    ...(masterEvidence ? reconcileSelectedMaster(week, catalog, masterEvidence)
      : [...(source?.recipesWithoutMasterRow ?? []).map(id => `recipe_source:${id}`),
        ...(source?.ingredientWeightConflicts ?? []).map(row => `ingredient_weight:${row.ingredientRowId}`)]),
  ];
  const ready = week.days.length === 7 && days.size === 7 && [...days].every(day => day >= 1 && day <= 7)
    && week.publicationEligible === true && catalog.status === 'APPROVED'
    && source?.masterWorkbookSha256 === catalog.workbookSha256 && sourceConflicts.length === 0
    && missingSlots.length === 0 && disallowedDefault.length === 0 && invalidIngredients.length === 0 && unresolved.length === 0;
  return {ready, dayCount: days.size, slotCount: week.days.length * slots.length,
    referencedRecipes: referenced.size, missingSlots, disallowedDefault, invalidIngredients, sourceConflicts, unresolved,
    uniqueUnresolvedNames: [...new Set(unresolved.map(row => row.name))].sort((a, b) => a.localeCompare(b, 'ru')),
    sourceStatus: {week: week.status, publicationEligible: week.publicationEligible, catalog: catalog.status}};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = new URL('../../docs/premium/drafts/starter-catalog/', import.meta.url);
  const [week, catalog, master] = await Promise.all(['1703-control-week-recovered-v1.json', 'ingredient-bindings.json', 'evidence/selected-master-recipe-evidence.json']
    .map(async name => JSON.parse(await readFile(new URL(name, root), 'utf8'))));
  const result = assessControlWeek(week, catalog, master);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (!result.ready) process.exitCode = 2;
}
