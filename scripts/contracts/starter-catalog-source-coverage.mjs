import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';

const root = new URL('../../docs/premium/drafts/starter-catalog/', import.meta.url);
const fields = ['calories', 'protein', 'fat', 'totalCarbs', 'fiber'];
const number = '[0-9]+(?:[.,][0-9]+)?';
const russian = new RegExp(`(${number})\\s*ккал;\\s*Б\\s*(${number})\\s*г;\\s*Ж\\s*(${number})\\s*г;\\s*У\\s*(${number})\\s*г;\\s*клетчатка\\s*(${number})\\s*г`);
const english = new RegExp(`per 100 g:\\s*(${number})\\s*kcal;\\s*P\\s*(${number})\\s*g;\\s*F\\s*(${number})\\s*g;\\s*C\\s*(${number})\\s*g;\\s*fiber\\s*(${number})\\s*g`);

/** Master annotations are reference authoring data, never a canonical revision. */
export function parseMasterNutritionNote(note) {
  if (typeof note !== 'string' || !note.includes('REVIEWED_REFERENCE')) return null;
  const match = note.match(russian) ?? note.match(english);
  if (!match) return null;
  const values = Object.fromEntries(fields.map((key, index) => [key, Number(match[index + 1].replace(',', '.'))]));
  if (Object.values(values).some(value => !Number.isFinite(value) || value < 0)
    || values.fiber > values.totalCarbs) return null;
  return values;
}

export function auditSelectedSources(catalog, master, oats, fruitCandidates, retainedOats, oatReferenceCandidates,
  stagingBeef, selectedWeek) {
  if (catalog.workbookSha256 !== master.workbookSha256 || !Array.isArray(master.recipes)
    || oats?.contract !== 'potok-oat-source-adaptations-v1' || !Array.isArray(oats.recipes)) throw Error('INVALID_SOURCE');
  const masterById = new Map(master.recipes.map(row => [row.recipe.recipe_id, row]));
  const oatsById = new Map(oats.recipes.map(row => [row.recipeId, row]));
  if (masterById.size !== master.recipes.length || oatsById.size !== oats.recipes.length) throw Error('DUPLICATE_SOURCE');
  const unresolved = [], missingNutritionSource = [], sourceProfileVariants = new Map(), recipeReferenceChecks = [];
  const referenceCandidates = [];
  if (stagingBeef?.recipe !== 'beef_patties_roasted_carrot'
    || stagingBeef.workbookRevision !== master.workbookSha256
    || stagingBeef.ingredients?.length !== 4
    || stagingBeef.ingredients[0].row !== 'beef_patties_roasted_carrot_ing_01'
    || stagingBeef.ingredients[0].grams !== '300.000'
    || stagingBeef.servings !== '2.000'
    || stagingBeef.fullRecipe.calories !== '938.400') throw Error('INVALID_STAGING_BEEF_EVIDENCE');
  if (selectedWeek?.contract !== 'potok-control-week-1703-recovered-v1'
    || selectedWeek.days?.length !== 7 || selectedWeek.targetCalories !== 1703) throw Error('INVALID_SELECTED_WEEK');
  const oatCandidateRows = oatReferenceCandidates?.sources ?? [];
  if (oatReferenceCandidates?.contract !== 'potok-oat-reference-nutrition-candidates-v1'
    || oatReferenceCandidates.status !== 'CALCULATED_REFERENCE_ONLY_NOT_CANONICAL'
    || new Set(oatCandidateRows.map(row => row.name)).size !== oatCandidateRows.length
    || oatCandidateRows.some(row => !/^https:\/\/(www\.ars\.usda\.gov|usa\.fage|www\.tesco\.com)\//.test(row.url)
      || (row.ndb !== null && !/^\d{5}$/.test(row.ndb))
      || fields.some(key => !Number.isFinite(row[key]) || row[key] < 0)
      || row.fiber > row.totalCarbs)) throw Error('INVALID_OAT_REFERENCE_CANDIDATES');
  const oatCandidatesByName = new Map(oatCandidateRows.map(row => [row.name, row]));
  if (retainedOats) {
    const {packageData, sourceText} = retainedOats;
    const source = packageData?.oats;
    if (source?.stableFoodId !== 'oat_flakes' || source.foodState !== 'dry'
      || source.approval !== 'SOURCE_CANDIDATE_ONLY'
      || createHash('sha256').update(sourceText).digest('hex') !== source.source?.sha256
      || !sourceText.includes('NDB No. 08120')
      || !sourceText.includes('not fortified, dry')
      || !['Energy: 379 kcal', 'Protein (N x 5.83): 13.15 g',
        'Total lipid (fat): 6.52 g', 'Carbohydrate, by difference: 67.70 g',
        'Fiber, total dietary: 10.1 g'].every(line => sourceText.includes(line))
      || JSON.stringify(source.sourceFacts) !== JSON.stringify({calories:'379',protein:'13.15',fat:'6.52',
        totalCarbohydrate:'67.70',fiber:'10.1',carbohydrateSemantics:'TOTAL_CARBOHYDRATE_BY_DIFFERENCE_INCLUDING_FIBER'}))
      throw Error('INVALID_RETAINED_OATS');
  }
  const parsedRows = new Map();
  for (const recipe of catalog.recipes) {
    const source = masterById.get(recipe.recipeId);
    const oat = oatsById.get(recipe.recipeId);
    if (!source && !oat) throw Error(`MISSING_RECIPE_SOURCE:${recipe.recipeId}`);
    if (oat && (oat.potokServings !== recipe.servings || oat.potokNutrition !== null
      || oat.status !== 'DRAFT_ADAPTATION_NOT_APPROVED'
      || JSON.stringify(oat.potokIngredientRows.map(row => [row.id,row.weightG]))
        !== JSON.stringify(recipe.ingredients.map(row => [row.id,row.weightG])))) throw Error(`INVALID_OAT_ADAPTATION:${recipe.recipeId}`);
    const rows = new Map(source?.ingredients.map(row => [row.ingredient_row_id, row]) ?? []);
    const totals = Object.fromEntries(fields.map(key => [key, 0]));
    for (const ingredient of recipe.ingredients) {
      const row = rows.get(ingredient.id);
      const retained = retainedOats && !row && ingredient.name === 'Овсяные хлопья'
        ? retainedOats.packageData.oats : null;
      const candidate = !row && oatCandidatesByName.get(ingredient.name);
      const values = row ? parseMasterNutritionNote(row.notes) : retained ? {
        calories: Number(retained.sourceFacts.calories), protein: Number(retained.sourceFacts.protein),
        fat: Number(retained.sourceFacts.fat), totalCarbs: Number(retained.sourceFacts.totalCarbohydrate),
        fiber: Number(retained.sourceFacts.fiber)} : candidate ?
        Object.fromEntries(fields.map(key => [key, candidate[key]])) : null;
      if (!ingredient.foodNutritionRevision) {
        unresolved.push({recipeId: recipe.recipeId, ingredientId: ingredient.id, name: ingredient.name});
        if (!values) missingNutritionSource.push(ingredient.id);
        else referenceCandidates.push({recipeId: recipe.recipeId, ingredientId: ingredient.id,
          name: ingredient.name, per100g: {...values, availableCarbs: values.totalCarbs - values.fiber},
          sourceNote: row?.notes ?? (retained
            ? `${retained.source.provider} ${retained.source.version}; ${retained.sourceCode}; ${retained.source.sha256}`
            : `${candidate.ndb ? `USDA SR; NDB ${candidate.ndb}` : 'Manufacturer label; reference proxy'}; ${candidate.food}; ${candidate.url}`),
          status: 'REFERENCE_ONLY_NO_CANONICAL_REVISION'});
      }
      if (source && (!row || !values)) throw Error(`UNPARSEABLE_MASTER_ROW:${ingredient.id}`);
      if (!values) continue;
      parsedRows.set(ingredient.id, values);
      const signature = fields.map(key => values[key]).join('/');
      const variants = sourceProfileVariants.get(ingredient.name) ?? new Set();
      variants.add(signature); sourceProfileVariants.set(ingredient.name, variants);
      for (const key of fields) totals[key] += values[key] * ingredient.weightG / 100;
    }
    if (source) {
      const reference = source.recipe;
      const expected = [reference.ref_kcal_per_serving,reference.ref_protein_g,reference.ref_fat_g,
        reference.ref_carbs_g,reference.ref_fiber_g];
      const deviations = fields.map((key, index) => Math.abs(totals[key] / reference.servings - expected[index]));
      const perServing = Object.fromEntries(fields.map(key => [key, Math.round(totals[key] / reference.servings * 1000) / 1000]));
      // Workbook display values are rounded to one decimal place; retain the exact ingredient calculation.
      const stagingSelected = recipe.recipeId === stagingBeef.recipe
        ? {calories:Number(stagingBeef.perServing.calories),protein:Number(stagingBeef.perServing.protein),
          fat:Number(stagingBeef.perServing.fat),totalCarbs:Number(stagingBeef.perServing.carbs)+Number(stagingBeef.perServing.fiber),
          fiber:Number(stagingBeef.perServing.fiber),availableCarbs:Number(stagingBeef.perServing.carbs)} : null;
      recipeReferenceChecks.push({recipeId: recipe.recipeId, matchesRoundedReference: deviations.every(value => value <= 0.11),
        calculatedReferencePerServing: {...perServing,
          availableCarbs: Math.round((totals.totalCarbs - totals.fiber) / reference.servings * 1000) / 1000},
        selectedPerServing: stagingSelected ?? {...perServing,availableCarbs:Math.round((totals.totalCarbs-totals.fiber)/reference.servings*1000)/1000},
        stagingOverride: stagingSelected !== null,
        availableCarbsPerServing: (totals.totalCarbs - totals.fiber) / reference.servings,
        sourceCarbsPerServing: totals.totalCarbs / reference.servings});
    }
    if (oat) recipeReferenceChecks.push({recipeId: recipe.recipeId,
      complete: oat.potokIngredientRows.every(ingredient => parsedRows.has(ingredient.id)),
      knownReferenceSubtotal: Object.fromEntries(fields.map(key => [key,
        Math.round(totals[key] / oat.potokServings * 1000) / 1000])),
      selectedPerServing: {...Object.fromEntries(fields.map(key => [key,
        Math.round(totals[key] / oat.potokServings * 1000) / 1000])),
        availableCarbs:Math.round((totals.totalCarbs-totals.fiber)/oat.potokServings*1000)/1000}});
  }
  // Group equal authoring vectors once for batch review. Matching numbers do not
  // prove the same food identity, commercial product, or approved nutrition revision.
  const referenceGroupsByVector = new Map();
  for (const candidate of referenceCandidates) {
    const vector = fields.map(key => candidate.per100g[key]).join('/');
    const group = referenceGroupsByVector.get(vector) ?? {
      per100g: candidate.per100g, names: [], ingredientRows: [],
      status: 'REFERENCE_VECTOR_ONLY_NOT_CANONICAL_IDENTITY',
    };
    if (!group.names.includes(candidate.name)) group.names.push(candidate.name);
    group.ingredientRows.push(candidate.ingredientId);
    referenceGroupsByVector.set(vector, group);
  }
  const referenceGroups = [...referenceGroupsByVector.values()];
  const candidateDrift = [];
  for (const record of fruitCandidates?.records ?? []) {
    const fromMaster = parsedRows.get(record.ingredientRowId);
    if (!fromMaster) continue;
    const fromCandidate = record.sourceValuesPer100g;
    for (const [key, value] of Object.entries({calories: fromCandidate.kcal, protein: fromCandidate.proteinG,
      fat: fromCandidate.fatG, totalCarbs: fromCandidate.totalCarbohydratesG, fiber: fromCandidate.fiberG})) {
      if (Math.abs(fromMaster[key] - Number(value)) > 0.001)
        candidateDrift.push({ingredientId: record.ingredientRowId, field: key,
          master: fromMaster[key], candidate: Number(value)});
    }
  }
  const selectedById = new Map(recipeReferenceChecks.map(row => [row.recipeId,row.selectedPerServing]));
  const selectedWeekDays = selectedWeek.days.map(day => {
    const recipeIds = Object.values(day.slots);
    if (recipeIds.length !== 4 || recipeIds.some(id => !selectedById.has(id))) throw Error('INVALID_WEEK_RECIPE');
    const calories = Math.round(recipeIds.reduce((total,id) => total + selectedById.get(id).calories,0)*10)/10;
    return {day:day.dayNumber,calories,differenceFromTarget:Math.round((calories-selectedWeek.targetCalories)*10)/10};
  });
  return {masterRecipes: masterById.size, oatDrafts: oatsById.size, unresolvedRows: unresolved.length,
    unresolvedNames: new Set(unresolved.map(row => row.name)).size, missingNutritionSource,
    referenceCandidates, referenceGroups,
    brandedProxyRecipes: oats.recipes.filter(recipe => recipe.calculatedReferenceNutritionPerServing?.brandedReferenceProxies?.length > 0)
      .map(recipe => recipe.recipeId),
    sourceProfileConflicts: [...sourceProfileVariants].filter(([, variants]) => variants.size > 1).map(([name]) => name),
    defaultExcludedRecipes: catalog.recipes.filter(recipe => recipe.defaultWeekEligible === false).map(recipe => recipe.recipeId),
    candidateDrift, recipeReferenceChecks, selectedWeekDays, publishable: false};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [catalog, master, oats, fruitCandidates, oatReferenceCandidates, stagingBeef, selectedWeek] = await Promise.all(['ingredient-bindings.json',
    'evidence/selected-master-recipe-evidence.json', 'evidence/oat-source-adaptations.json',
    'evidence/fruit-and-broccoli-source-candidates.json', 'evidence/oat-reference-nutrition-candidates.json',
    'evidence/beef_patties_roasted_carrot-nutrition.json', '1703-control-week-recovered-v1.json']
    .map(async name => JSON.parse(await readFile(new URL(name, root), 'utf8'))));
  const retainedOats = {packageData: JSON.parse(await readFile(new URL('../../retained-sources/p5-03b/source-package-v1.json', root), 'utf8')),
    sourceText: await readFile(new URL('../../retained-sources/p5-03b/oats-usda-sr28-08120.txt', root), 'utf8')};
  process.stdout.write(`${JSON.stringify(auditSelectedSources(catalog, master, oats, fruitCandidates, retainedOats, oatReferenceCandidates,
    stagingBeef,selectedWeek), null, 2)}\n`);
}
