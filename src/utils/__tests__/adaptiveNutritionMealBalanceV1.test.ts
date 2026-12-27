import assert from 'node:assert/strict';
import test from 'node:test';
import {
  adaptiveMealCompositionEligibilityV1_1,
  composeAdaptiveMealV1,
  type MealAnchorKindV1,
  type MealComponentCandidateV1,
  type MealComponentRoleV1,
  type MealCompositionPolicyV1,
  type MealSnapshotV1,
} from '../adaptiveNutritionMealCompositionV1';
import {
  balancePolicyContractV1,
  decodeMealComponentEvidenceRawV2,
  calculateGoalTargetFitV1,
  dayValidatorInputContractV1,
  decodeGoalNutritionTargetV1,
  goalNutritionTargetContractV1,
  goalTargetFitInputContractV1,
  mealCandidateEvidenceContractV1,
  mealCandidateEvidenceContractV2,
  mealValidatorInputContractV1,
  optimizationInputContractV1,
  optimizationPolicyContractV1,
  optimizeValidMealsV1,
  validateDaySnapshotV1,
  validateMealSnapshotV1,
  validateWeekSnapshotV1,
  validateWeekSnapshotRawV2,
  validateWeekSnapshotWithChildResultsRawV2,
  validatorResultContractV1,
  weekValidatorInputContractV1,
  weekValidatorInputContractV2,
  type AccessibilityClassV1,
  type BalancePolicyV1,
  type DayValidationInputV1,
  type GoalNutritionTargetV1,
  type MealComponentEvidenceV1,
  type MealComponentEvidenceV2,
  type MealSourceKindV1,
  type MealValidationInputV1,
  type OptimizationCandidateV1,
  type OptimizationPolicyV1,
  type ValidatorReasonCodeV1,
  type ValidatorResultV1,
  type WeekValidationInputV1,
} from '../adaptiveNutritionMealBalanceV1';
import {
  adaptiveNutritionCandidateManifestContractV2,
  adaptiveNutritionCandidateManifestEncodingV2,
  candidateRecipeSnapshotDigestV2,
  sealAdaptiveNutritionCandidateManifestV2,
  type AdaptiveNutritionCandidateManifestEntryV2,
} from '../adaptiveNutritionAuthoritiesV1';
import {
  scalePremiumRecipeCollectionV1,
  type GraphMealTypeV1,
  type GraphNutritionV1,
  type GraphRecipeSnapshotV1,
} from '../adaptiveNutritionGraphV1';

const n = (calories: string, protein = '20.000', fat = '10.000', carbs = '30.000', fiber = '5.000'):
GraphNutritionV1 => ({ calories, protein, fat, carbs, fiber });
const zero = n('0.000', '0.000', '0.000', '0.000', '0.000');
const high = n('9999.000', '9999.000', '9999.000', '9999.000', '9999.000');
const nutritionKeys = ['calories', 'protein', 'fat', 'carbs', 'fiber'] as const;
const decimalMinor = (value: string): bigint => BigInt(value.replace('.', ''));
const decimalFromMinor = (value: bigint): string =>
  `${value / 1_000n}.${String(value % 1_000n).padStart(3, '0')}`;
const sumNutrition = (values: GraphNutritionV1[]): GraphNutritionV1 => Object.fromEntries(
  nutritionKeys.map((key) => [key, decimalFromMinor(values.reduce(
    (sum, value) => sum + decimalMinor(value[key]), 0n,
  ))]),
) as unknown as GraphNutritionV1;
const uuid = (value: number): string => `${value.toString(16).padStart(8, '0')}-0000-4000-8000-${String(value).padStart(12, '0')}`;
const hash = (character: string): string => character.repeat(64);
let nextId = 20_000;
const id = (): string => uuid(nextId++);

interface CandidateOptions {
  role?: MealComponentRoleV1;
  anchorKind?: MealAnchorKindV1;
  required?: MealComponentRoleV1[][];
  allowedMealTypes?: GraphMealTypeV1[];
  recipeRevision?: string;
  repeatFamily?: string;
  nutrition?: GraphNutritionV1;
}

function candidate(options: CandidateOptions = {}): MealComponentCandidateV1 {
  const recipeRevision = options.recipeRevision ?? id();
  const role = options.role ?? 'MAIN_COMPONENT';
  const value = options.nutrition ?? n('300.000');
  const recipe: GraphRecipeSnapshotV1 = {
    recipeId: id(),
    recipeRevisionId: recipeRevision,
    displayNameSnapshot: `Synthetic ${recipeRevision}`,
    baseYield: { servings: '1.000', servingLabel: 'порция', totalYieldGrams: '100.000' },
    fullRecipeNutrition: value,
    ingredients: [{
      componentId: id(),
      recipeRevisionId: recipeRevision,
      identity: { kind: 'canonical_food', canonicalFoodId: id() },
      displayNameSnapshot: 'Synthetic ingredient',
      state: 'as-sold',
      quantity: { amount: '100.000', unit: 'g' },
      normalizedGrams: '100.000',
      normalizationEvidenceRef: null,
      scaling: { mode: 'continuous' },
      nutrition: value,
      sortOrder: 0,
    }],
  };
  const preview = scalePremiumRecipeCollectionV1(recipe, '1.000');
  return {
    mealComponentId: id(),
    eligibility: {
      contract: adaptiveMealCompositionEligibilityV1_1,
      eligibilityRevisionId: id(),
      recipeRevisionId: recipeRevision,
      compositionPolicyRevision: uuid(10),
      role,
      anchorKind: options.anchorKind ?? (role === 'MAIN_COMPONENT' ? 'COMPLETE' : 'NONE'),
      allowedMealTypes: options.allowedMealTypes ?? ['breakfast', 'lunch', 'dinner', 'snack'],
      requiredCompanionRoleSets: options.required ?? [],
      pairingTags: [],
      incompatiblePairingTags: [],
      repeatFamily: options.repeatFamily ?? `family_${nextId}`,
      energyClass: 'BALANCED',
      beverageClass: role === 'BEVERAGE' ? 'NON_CALORIC' : 'NOT_BEVERAGE',
    },
    recipeRevision,
    portionRevision: id(),
    recipe,
    assignedPortion: {
      source: 'potok_generator',
      portionRevisionId: '',
      assignedServings: '1.000',
      servingMultiplier: preview.scaleFactor,
      assignedGrams: '100.000',
    },
    ingredients: preview.ingredients,
    nutrition: preview.nutrition,
  };
}

function finalizeCandidate(value: MealComponentCandidateV1): MealComponentCandidateV1 {
  value.assignedPortion.portionRevisionId = value.portionRevision;
  return value;
}

function compositionPolicy(patterns: MealComponentRoleV1[][], maxComponents = 5): MealCompositionPolicyV1 {
  return {
    policyRevision: uuid(10),
    maxComponents,
    patterns: patterns.map((roles, index) => ({
      patternId: `policy_pattern_${index}`,
      allowedMealTypes: ['breakfast', 'lunch', 'dinner', 'snack'],
      roles,
    })),
    nutritionWeights: { calories: 1, protein: 1, fat: 1, carbs: 1, fiber: 1 },
  };
}

const warningCodes: ValidatorReasonCodeV1[] = [
  'LONG_PREPARATION_BURDEN', 'LOWER_CONVENIENCE_SCORE', 'OPTIONAL_EXPENSIVE_USED',
  'OPTIONAL_SPECIALTY_USED', 'REPETITION_LIMIT_APPROACHING', 'SHOPPING_LIST_BURDEN',
  'SOFT_TARGET_FIT_DEVIATION',
].sort() as ValidatorReasonCodeV1[];

function balancePolicy(): BalancePolicyV1 {
  return {
    contract: balancePolicyContractV1,
    policyRevision: uuid(11),
    maxComponents: 5,
    exactRecipePerWeek: 2,
    exactRecipePerDay: 1,
    repeatFamilyPerWeek: 3,
    dominantIngredientFamilyPerWeek: 4,
    specialtyMealsPerWeek: 1,
    expensiveMealsPerWeek: 2,
    allowedWarningCodes: warningCodes,
  };
}

function evidence(component: MealComponentCandidateV1, overrides: Partial<MealComponentEvidenceV1> = {}):
MealComponentEvidenceV1 {
  return {
    contract: mealCandidateEvidenceContractV1,
    mealComponentId: component.mealComponentId,
    recipeRevision: component.recipeRevision,
    publicationStatus: 'PUBLISHED',
    publicationRevision: id(),
    canonicalStatus: 'READY',
    canonicalEvidenceRevision: id(),
    nutritionStatus: 'COMPLETE',
    nutritionEvidenceRevision: id(),
    allergenStatus: 'REVIEWED',
    allergenEvidenceRevision: id(),
    dietaryStatus: 'REVIEWED',
    dietaryEvidenceRevision: id(),
    portionPolicyRevision: component.portionRevision,
    accessibility: 'COMMON_RU_RETAIL',
    allergens: [],
    dietaryTags: [],
    ingredientFamilies: ['ordinary_food'],
    dominantIngredientFamily: 'ordinary_food',
    repeatFamily: component.eligibility.repeatFamily,
    assignedServingsMinimum: '1.000',
    assignedServingsMaximum: '1.000',
    proteinSource: true,
    produceSource: true,
    ...overrides,
  };
}

async function mealFrom(components: MealComponentCandidateV1[], roles: MealComponentRoleV1[],
  mealType: GraphMealTypeV1 = 'dinner', maxComponents = 5, slotId = id()): Promise<MealSnapshotV1> {
  const finalized = components.map(finalizeCandidate);
  const result = await composeAdaptiveMealV1({
    mealSlotId: slotId,
    mealSnapshotRevision: id(),
    mealType,
    goalRevision: uuid(12),
    goalProfile: 'MAINTENANCE',
    policy: compositionPolicy([roles], maxComponents),
    slotTarget: sumNutrition(finalized.map((item) => item.nutrition)),
    slotHardMaximum: high,
    currentDayNutrition: zero,
    dayTarget: high,
    dayHardMaximum: high,
    excludedRecipeRevisions: [],
    excludedRepeatFamilies: [],
    candidates: finalized,
  });
  assert.equal(result.status, 'COMPLETE');
  if (result.status !== 'COMPLETE') throw new Error('fixture_meal_incomplete');
  return result.meal;
}

function bounds(value: GraphNutritionV1): { minimum: GraphNutritionV1; target: GraphNutritionV1;
  maximum: GraphNutritionV1 } {
  return { minimum: zero, target: value, maximum: high };
}

function goalTarget(calories: { target: string; min: string; max: string },
  optional: Partial<Record<'protein' | 'fat' | 'carbs' | 'fiber', { target: string; min: string; max: string }>> = {},
  targetPolicyRevision = uuid(17)): GoalNutritionTargetV1 {
  return {
    contract: goalNutritionTargetContractV1,
    goalRevision: uuid(12),
    targetPolicyRevision,
    calories,
    protein: optional.protein ?? null,
    fat: optional.fat ?? null,
    carbs: optional.carbs ?? null,
    fiber: optional.fiber ?? null,
  };
}

function mealInput(meal: MealSnapshotV1, components: MealComponentCandidateV1[], roles: MealComponentRoleV1[],
  sourceKind: MealSourceKindV1 = components.length === 1 ? 'COMPLETE_RECIPE' : 'COMPOSED_MEAL',
  evidenceOverrides: Array<Partial<MealComponentEvidenceV1>> = []): MealValidationInputV1 {
  return {
    contract: mealValidatorInputContractV1,
    sourceKind,
    meal,
    compositionPolicy: compositionPolicy([roles]),
    balancePolicy: balancePolicy(),
    expected: { goalRevision: uuid(12), compositionPolicyRevision: uuid(10) },
    userConstraints: {
      revisionId: uuid(13), excludedAllergens: [], excludedIngredientFamilies: [],
      requiredDietaryTags: [], forbiddenDietaryTags: [],
    },
    componentEvidence: components.map((item, index) => evidence(item, evidenceOverrides[index])),
    nutritionBounds: bounds(meal.nutrition),
    requirements: { proteinSourceRequired: false, produceRequired: false },
    warningSignals: {
      softTargetFitDeviation: false, longPreparationBurden: false, shoppingListBurden: false,
      lowerConvenienceScore: false, repetitionApproachingLimit: false,
    },
  };
}

function dayInput(date: string, meals: MealValidationInputV1[], target?: GoalNutritionTargetV1): DayValidationInputV1 {
  const slots = meals.map((meal, sortOrder) => ({ sortOrder, slotId: meal.meal.mealSlotId, mealType: meal.meal.mealType }));
  const total = sumNutrition(meals.map((meal) => meal.meal.nutrition));
  return {
    contract: dayValidatorInputContractV1,
    date,
    timezone: 'Europe/Moscow',
    goalRevision: uuid(12),
    targetPolicyRevision: target?.targetPolicyRevision ?? uuid(17),
    planRevision: uuid(14),
    compositionPolicyRevision: uuid(10),
    balancePolicy: balancePolicy(),
    requiredSlots: slots,
    meals: meals.map((validationInput, sortOrder) => ({ ...slots[sortOrder], date, validationInput })),
    goalTarget: target ?? goalTarget({ target: total.calories, min: total.calories, max: total.calories }, {
      protein: { target: total.protein, min: total.protein, max: total.protein },
      fat: { target: total.fat, min: total.fat, max: total.fat },
      carbs: { target: total.carbs, min: total.carbs, max: total.carbs },
      fiber: { target: total.fiber, min: total.fiber, max: total.fiber },
    }),
    distributionBounds: meals.map((meal, sortOrder) => ({
      sortOrder, slotId: meal.meal.mealSlotId, bounds: bounds(meal.meal.nutrition),
    })),
  };
}

function weekInput(days: DayValidationInputV1[], fallbackStatus: WeekValidationInputV1['ordinaryFallbackProof']['status']
  = 'VALID'): WeekValidationInputV1 {
  return {
    contract: weekValidatorInputContractV1,
    weekAnchor: '2026-09-28',
    timezone: 'Europe/Moscow',
    goalRevision: uuid(12),
    targetPolicyRevision: uuid(17),
    planRevision: uuid(14),
    compositionPolicyRevision: uuid(10),
    balancePolicy: balancePolicy(),
    days,
    ordinaryFallbackProof: {
      candidatePoolDigest: hash('a'),
      status: fallbackStatus,
      ordinaryWeekDigest: fallbackStatus === 'VALID' ? hash('b') : null,
    },
  };
}

async function sevenDays(options: { sharedRecipes?: Map<number, MealComponentCandidateV1>;
  repeatFamily?: (day: number) => string; dominant?: (day: number) => string;
  accessibility?: (day: number) => AccessibilityClassV1 } = {}): Promise<DayValidationInputV1[]> {
  const days: DayValidationInputV1[] = [];
  for (let day = 0; day < 7; day += 1) {
    const item = options.sharedRecipes?.get(day) ?? candidate({ repeatFamily: options.repeatFamily?.(day) });
    const meal = await mealFrom([item], ['MAIN_COMPONENT'], 'dinner');
    const input = mealInput(meal, [item], ['MAIN_COMPONENT'], 'COMPLETE_RECIPE', [{
      repeatFamily: item.eligibility.repeatFamily,
      dominantIngredientFamily: options.dominant?.(day) ?? `ingredient_${day}`,
      ingredientFamilies: [options.dominant?.(day) ?? `ingredient_${day}`],
      accessibility: options.accessibility?.(day) ?? 'COMMON_RU_RETAIL',
    }]);
    const date = new Date('2026-09-28T00:00:00.000Z');
    date.setUTCDate(date.getUTCDate() + day);
    days.push(dayInput(date.toISOString().slice(0, 10), [input]));
  }
  return days;
}

interface AxesFixtureClassification {
  specialty: boolean;
  expensive: boolean;
  accessibility?: AccessibilityClassV1;
}

async function axesWeek(classify: (day: number, component: number) => AxesFixtureClassification,
  suppliedDays?: DayValidationInputV1[], reuseFixture = false) {
  const days = suppliedDays ?? await sevenDays();
  const sharedFixtureEvidence=new Map<string,MealComponentEvidenceV1>();
  const entries: AdaptiveNutritionCandidateManifestEntryV2[] = [];
  const week = weekInput(days);
  for (let dayIndex = 0; dayIndex < days.length; dayIndex += 1) {
    for (const dayMeal of days[dayIndex].meals) {
      const input = dayMeal.validationInput;
      for (let index = 0; index < input.meal.components.length; index += 1) {
        const component = input.meal.components[index];
        const item = input.componentEvidence[index];
        const classification = classify(dayIndex, index);
        const eligibility = component.eligibility;
        item.accessibility = classification.accessibility ?? 'COMMON_RU_RETAIL';
        if(reuseFixture){
          const key=component.recipeRevision;
          const previous=sharedFixtureEvidence.get(key);
          if(previous){
            Object.assign(item,previous,{mealComponentId:item.mealComponentId});
            continue; // exact same synthetic immutable recipe already in manifest
          }
          sharedFixtureEvidence.set(key,{...item});
        }
        entries.push({
          recipeId: component.recipe.recipeId, recipeRevisionId: component.recipeRevision,
          portionRevisionId: component.portionRevision, eligibilityRevisionId: eligibility.eligibilityRevisionId,
          publicationRevision: item.publicationRevision!, publicationStatus: 'PUBLISHED',
          canonicalEvidenceRevision: item.canonicalEvidenceRevision!, canonicalEvidenceDigest: hash('a'),
          nutritionEvidenceRevision: item.nutritionEvidenceRevision!, nutritionEvidenceDigest: hash('b'),
          allergenEvidenceRevision: item.allergenEvidenceRevision!, dietaryEvidenceRevision: item.dietaryEvidenceRevision!,
          ingredientIds: component.recipe.ingredients.map((ingredient) => {
            if (ingredient.identity.kind !== 'canonical_food') throw new Error('fixture_noncanonical_ingredient');
            return ingredient.identity.canonicalFoodId;
          }).sort(),
          allergenCodes: item.allergens, intoleranceCodes: [], dietaryCodes: item.dietaryTags,
          allowedMealTypes: eligibility.allowedMealTypes, role: eligibility.role, anchorKind: eligibility.anchorKind,
          requiredCompanionRoleSets: eligibility.requiredCompanionRoleSets, pairingTags: eligibility.pairingTags,
          incompatiblePairingTags: eligibility.incompatiblePairingTags, repeatFamily: eligibility.repeatFamily,
          energyClass: eligibility.energyClass, beverageClass: eligibility.beverageClass,
          dominantIngredientFamily: item.dominantIngredientFamily, accessibility: item.accessibility,
          specialty: classification.specialty, expensive: classification.expensive,
          portionRules: { mode: 'HYBRID', assignedServingsMinimum: item.assignedServingsMinimum,
            assignedServingsMaximum: item.assignedServingsMaximum, assignedServingsIncrement: '1.000', componentIncrements: [] },
          recipeSnapshot: component.recipe, recipeSnapshotDigest: await candidateRecipeSnapshotDigestV2(component.recipe),
        });
      }
    }
  }
  const manifest = await sealAdaptiveNutritionCandidateManifestV2({
    contract: adaptiveNutritionCandidateManifestContractV2, encoding: adaptiveNutritionCandidateManifestEncodingV2,
    manifestRevision: uuid(90_000), supersedesManifestRevision: null, publicationState: 'PUBLISHED',
    publishedAt: '2026-09-28T00:00:00.000Z', entries: entries.sort((left, right) => {
      const key = (entry: AdaptiveNutritionCandidateManifestEntryV2) =>
        `${entry.recipeId}:${entry.recipeRevisionId}:${entry.portionRevisionId}:${entry.eligibilityRevisionId}`;
      return key(left) < key(right) ? -1 : key(left) > key(right) ? 1 : 0;
    }),
  });
  const value = { ...week, contract: weekValidatorInputContractV2, days: days.map((day, dayIndex) => ({
    ...day, meals: day.meals.map((dayMeal) => ({ ...dayMeal, validationInput: {
      ...dayMeal.validationInput,
      componentEvidence: dayMeal.validationInput.componentEvidence.map((item, index): MealComponentEvidenceV2 => {
        const component = dayMeal.validationInput.meal.components[index];
        const classification = classify(dayIndex, index);
        return { ...item, contract: mealCandidateEvidenceContractV2, recipeId: component.recipe.recipeId,
          portionRevision: component.portionRevision, eligibilityRevision: component.eligibility.eligibilityRevisionId,
          manifestRevision: manifest.manifestRevision, manifestDigest: manifest.digest,
          specialty: classification.specialty, expensive: classification.expensive };
      }),
    } })),
  })) };
  return { value, manifest, manifestRaw: JSON.stringify(manifest), check: () =>
    validateWeekSnapshotRawV2(JSON.stringify(value), JSON.stringify(manifest)) };
}

for (const [name, specialtyDays, expensiveDays, expected] of [
  ['ordinary', 0, 0, []],
  ['one specialty', 1, 0, []],
  ['two specialty', 2, 0, ['SPECIALTY_LIMIT_EXCEEDED']],
  ['two expensive', 0, 2, []],
  ['three expensive', 0, 3, ['EXPENSIVE_LIMIT_EXCEEDED']],
  ['both axes within limits', 1, 1, []],
  ['both: specialty alone exceeds', 2, 2, ['SPECIALTY_LIMIT_EXCEEDED']],
  ['both independently exceed', 3, 3, ['SPECIALTY_LIMIT_EXCEEDED', 'EXPENSIVE_LIMIT_EXCEEDED']],
] as const) {
  test(`V2 independent boolean counters: ${name}`, async () => {
    const fixture = await axesWeek((day) => ({ specialty: day < specialtyDays, expensive: day < expensiveDays }));
    const checked = await fixture.check();
    assert.deepEqual(checked.reasons.filter((reason) => reason.code.endsWith('_LIMIT_EXCEEDED'))
      .map((reason) => reason.code).sort(), [...expected].sort());
    assert.equal(checked.status, expected.length ? 'INVALID' : 'VALID');
    assert.ok(Object.isFrozen(checked));
  });
}

test('V2 specialty classification does not hide the expensive axis', async () => {
  const fixture = await axesWeek((day) => ({ specialty: day < 3, expensive: day < 3,
    accessibility: day < 3 ? 'SPECIALTY_PRODUCT_REQUIRED' : 'COMMON_RU_RETAIL' }));
  const checked = await fixture.check();
  assert.ok(checked.reasons.some((reason) => reason.code === 'SPECIALTY_LIMIT_EXCEEDED'));
  assert.ok(checked.reasons.some((reason) => reason.code === 'EXPENSIVE_LIMIT_EXCEEDED'));
});

test('V2 accessibility blocked is a blocker regardless of false axes', async () => {
  const fixture = await axesWeek((day) => ({ specialty: false, expensive: false,
    accessibility: day === 0 ? 'ACCESSIBILITY_BLOCKED' : 'COMMON_RU_RETAIL' }));
  const checked = await fixture.check();
  assert.equal(checked.status, 'INVALID');
  assert.ok(checked.reasons.some((reason) => reason.code === 'ACCESSIBILITY_BLOCKED'));
});

for (const status of ['VALID', 'UNAVAILABLE_SPECIALTY', 'UNAVAILABLE_EXPENSIVE', 'UNAVAILABLE_BOTH'] as const) {
  test(`V2 both axes preserve fallback semantics: ${status}`, async () => {
    const fixture = await axesWeek((day) => ({ specialty: day === 0, expensive: day === 0 }));
    fixture.value.ordinaryFallbackProof.status = status;
    fixture.value.ordinaryFallbackProof.ordinaryWeekDigest = status === 'VALID' ? hash('b') : null;
    const checked = await fixture.check();
    assert.equal(checked.reasons.some((reason) => reason.code === 'SPECIALTY_DEPENDENCY_REQUIRED'),
      status === 'UNAVAILABLE_SPECIALTY' || status === 'UNAVAILABLE_BOTH');
    assert.equal(checked.reasons.some((reason) => reason.code === 'EXPENSIVE_DEPENDENCY_REQUIRED'),
      status === 'UNAVAILABLE_EXPENSIVE' || status === 'UNAVAILABLE_BOTH');
  });
}

for (const field of ['specialty', 'expensive', 'manifestDigest', 'manifestRevision', 'recipeId', 'portionRevision',
  'eligibilityRevision', 'accessibility', 'publicationRevision'] as const) {
  test(`V2 supplied ${field} cannot replace separately pinned manifest classification/binding`, async () => {
    const fixture = await axesWeek(() => ({ specialty: false, expensive: false }));
    const evidence = fixture.value.days[0].meals[0].validationInput.componentEvidence[0];
    if (field === 'specialty' || field === 'expensive') evidence[field] = true;
    else if (field === 'manifestDigest') evidence[field] = hash('f');
    else if (field === 'accessibility') evidence[field] = 'SEASONAL_BUT_COMMON';
    else evidence[field] = uuid(99_999);
    await assert.rejects(fixture.check(), /component_axes_/);
  });
}

test('V2 two classified components in one meal increment each counter only once', async () => {
  const days = await sevenDays();
  const components = [candidate({ anchorKind: 'PARTIAL', required: [['CARB_SIDE']] }),
    candidate({ role: 'CARB_SIDE', anchorKind: 'NONE' })];
  const roles: MealComponentRoleV1[] = ['MAIN_COMPONENT', 'CARB_SIDE'];
  const meal = await mealFrom(components, roles);
  const input = mealInput(meal, components, roles, 'COMPOSED_MEAL', components.map((_, index) => ({
    ingredientFamilies: [`ingredient_${index}`], dominantIngredientFamily: `ingredient_${index}`,
  })));
  days[0] = dayInput(days[0].date, [input]);
  const fixture = await axesWeek((day) => ({ specialty: day === 0, expensive: day === 0 }), days);
  assert.equal((await fixture.check()).status, 'VALID');
});

for (const [field, replacement] of [['specialty', null], ['expensive', 'true'], ['extra', true]] as const) {
  test(`V2 evidence rejects wrong/unknown ${field}`, async () => {
    const fixture = await axesWeek(() => ({ specialty: false, expensive: false }));
    const evidence = fixture.value.days[0].meals[0].validationInput.componentEvidence[0];
    Object.assign(evidence, { [field]: replacement });
    await assert.rejects(fixture.check(), /invalid_/);
  });
}

test('V2 missing explicit axes has no enum-based default', async () => {
  const fixture = await axesWeek(() => ({ specialty: false, expensive: false }));
  const evidence = fixture.value.days[0].meals[0].validationInput.componentEvidence[0];
  Reflect.deleteProperty(evidence, 'specialty');
  await assert.rejects(fixture.check(), /invalid_component_evidence_v2_fields/);
});

test('V2 wrapper snapshot binding: dinner wrapper and dinner snapshot pass', async () => {
  const fixture = await axesWeek(() => ({ specialty: false, expensive: false }));
  const wrapped = fixture.value.days[0].meals[0];
  assert.equal(wrapped.mealType, 'dinner');
  assert.equal(wrapped.validationInput.meal.mealType, 'dinner');
  assert.equal((await fixture.check()).status, 'VALID');
});

for (const scenario of ['breakfast wrapper and dinner snapshot', 'required slot matches wrapper',
  'manifest permits both meal types', 'correct slotId but wrong mealType'] as const) {
  test(`V2 wrapper snapshot binding: ${scenario} rejects`, async () => {
    const fixture = await axesWeek(() => ({ specialty: false, expensive: false }));
    const day = fixture.value.days[0];
    const wrapped = day.meals[0];
    assert.equal(wrapped.validationInput.meal.mealType, 'dinner');
    wrapped.mealType = 'breakfast';
    if (scenario !== 'breakfast wrapper and dinner snapshot') day.requiredSlots[0].mealType = 'breakfast';
    if (scenario === 'required slot matches wrapper') assert.equal(day.requiredSlots[0].mealType, wrapped.mealType);
    if (scenario === 'manifest permits both meal types') {
      const entry = fixture.manifest.entries.find((candidate) =>
        candidate.recipeId === wrapped.validationInput.meal.components[0].recipe.recipeId)!;
      assert.ok(entry.allowedMealTypes.includes('breakfast'));
      assert.ok(entry.allowedMealTypes.includes('dinner'));
    }
    assert.equal(wrapped.slotId, wrapped.validationInput.meal.mealSlotId);
    await assert.rejects(fixture.check(), { message: 'axes_meal_type_binding_mismatch' });
  });
}

test('V2 root cannot select the legacy V1 enum counter path', async () => {
  const fixture = await axesWeek(() => ({ specialty: true, expensive: true }));
  await assert.rejects(validateWeekSnapshotRawV2(JSON.stringify({ ...fixture.value, contract: weekValidatorInputContractV1 }),
    fixture.manifestRaw), /unsupported_week_validation_input_v2/);
});

for (const duplicate of ['"specialty":false,"specialty":false',
  '"specialty":false,"special\\u0074y":false']) {
  test(`V2 duplicate-aware evidence/manifest/week parsing: ${duplicate}`, async () => {
    const fixture = await axesWeek(() => ({ specialty: false, expensive: false }));
    const meal = fixture.value.days[0].meals[0].validationInput;
    const evidenceRaw = JSON.stringify(meal.componentEvidence[0]).replace('"specialty":false', duplicate);
    await assert.rejects(decodeMealComponentEvidenceRawV2(evidenceRaw, fixture.manifestRaw,
      JSON.stringify(meal.meal)), /duplicate/i);
    const manifestRaw = fixture.manifestRaw.replace('"specialty":false', duplicate);
    await assert.rejects(validateWeekSnapshotRawV2(JSON.stringify(fixture.value), manifestRaw), /duplicate/i);
    const weekRaw = JSON.stringify(fixture.value).replace('"specialty":false', duplicate);
    await assert.rejects(validateWeekSnapshotRawV2(weekRaw, fixture.manifestRaw), /duplicate/i);
    const mealRaw = JSON.stringify(meal.meal).replace('"contractVersion":1', '"contractVersion":1,"contractVersion":1');
    await assert.rejects(decodeMealComponentEvidenceRawV2(JSON.stringify(meal.componentEvidence[0]),
      fixture.manifestRaw, mealRaw), /duplicate/i);
  });
}

test('V2 component evidence requires exact coverage and identity order', async () => {
  const fixture = await axesWeek(() => ({ specialty: false, expensive: false }));
  const input = fixture.value.days[0].meals[0].validationInput;
  input.componentEvidence.push(input.componentEvidence[0]);
  await assert.rejects(fixture.check(), /component_axes_coverage_mismatch/);
});

test('V2 absent recipe in pinned manifest is rejected', async () => {
  const fixture = await axesWeek(() => ({ specialty: false, expensive: false }));
  const content = { ...fixture.manifest };
  Reflect.deleteProperty(content, 'digest');
  const absent = await sealAdaptiveNutritionCandidateManifestV2({ ...content, entries: fixture.manifest.entries.slice(1) });
  for (const day of fixture.value.days) for (const dayMeal of day.meals) {
    for (const evidence of dayMeal.validationInput.componentEvidence) evidence.manifestDigest = absent.digest;
  }
  await assert.rejects(validateWeekSnapshotRawV2(JSON.stringify(fixture.value), JSON.stringify(absent)),
    /component_axes_candidate_binding_mismatch/);
});

test('V2 self-consistent class substitution still fails against the pinned manifest', async () => {
  const fixture = await axesWeek(() => ({ specialty: true, expensive: true }));
  const content = { ...fixture.manifest };
  Reflect.deleteProperty(content, 'digest');
  const substitute = await sealAdaptiveNutritionCandidateManifestV2({ ...content,
    entries: fixture.manifest.entries.map((entry) => ({ ...entry, specialty: false, expensive: false })) });
  for (const day of fixture.value.days) for (const dayMeal of day.meals) for (const evidence of dayMeal.validationInput.componentEvidence) {
    evidence.manifestDigest = substitute.digest; evidence.specialty = false; evidence.expensive = false;
  }
  await assert.rejects(fixture.check(), /component_axes_manifest_binding_mismatch/);
});

test('V2 ordinary fallback never defaults a missing VALID proof', async () => {
  const fixture = await axesWeek(() => ({ specialty: false, expensive: false }));
  fixture.value.ordinaryFallbackProof.ordinaryWeekDigest = null;
  await assert.rejects(fixture.check(), /invalid_ordinary_week_digest/);
});

test('V2 evidence is immutable and independently manifest-bound', async () => {
  const fixture = await axesWeek(() => ({ specialty: true, expensive: true }));
  const meal = fixture.value.days[0].meals[0].validationInput;
  const decoded = await decodeMealComponentEvidenceRawV2(JSON.stringify(meal.componentEvidence[0]),
    fixture.manifestRaw, JSON.stringify(meal.meal));
  assert.equal(decoded.specialty, true);
  assert.equal(decoded.expensive, true);
  assert.ok(Object.isFrozen(decoded));
  assert.ok(Object.isFrozen(decoded.ingredientFamilies));
});

test('V2 raw boundary rejects objects/Proxy without calling traps', async () => {
  const fixture = await axesWeek(() => ({ specialty: false, expensive: false }));
  let traps = 0;
  const proxy = new Proxy({}, { get() { traps += 1; throw new Error('trap'); },
    ownKeys() { traps += 1; throw new Error('trap'); },
    getOwnPropertyDescriptor() { traps += 1; throw new Error('trap'); } });
  for (const value of [proxy, {}, [], new String('{}'), null, true, 4, () => '{}']) {
    await assert.rejects(validateWeekSnapshotRawV2(value as string, fixture.manifestRaw), /raw_string_required/);
    await assert.rejects(validateWeekSnapshotRawV2(JSON.stringify(fixture.value), value as string), /raw_string_required/);
    const input = fixture.value.days[0].meals[0].validationInput;
    for (const index of [0, 1, 2]) {
      const args = [JSON.stringify(input.componentEvidence[0]), fixture.manifestRaw, JSON.stringify(input.meal)];
      args[index] = value as string;
      await assert.rejects(decodeMealComponentEvidenceRawV2(args[0], args[1], args[2]), /raw_string_required/);
    }
  }
  assert.equal(traps, 0);
});

for (const corruption of ['digest', 'nutrition', 'composition', 'evidence'] as const) {
  test(`day/week preserve structured meal ${corruption} failure without throwing`, async () => {
    const days = await sevenDays();
    const input = days[0].meals[0].validationInput;
    if (corruption === 'digest') input.meal.digest = '0'.repeat(64);
    if (corruption === 'nutrition') input.meal.nutrition.calories = '999.000';
    if (corruption === 'composition') input.meal.components[0].eligibility.anchorKind = 'NONE';
    if (corruption === 'evidence') input.componentEvidence[0].canonicalEvidenceRevision = null;
    const mealResult = await validateMealSnapshotV1(input);
    assert.ok(['INVALID', 'BLOCKED_MISSING_EVIDENCE'].includes(mealResult.status));
    const dayResult = await validateDaySnapshotV1(days[0]);
    const weekResult = await validateWeekSnapshotV1(weekInput(days));
    assert.equal(dayResult.status, mealResult.status);
    assert.equal(weekResult.status, mealResult.status);
    for (const child of mealResult.reasons) {
      assert.ok(dayResult.reasons.some((reason) => reason.code === child.code && reason.severity === child.severity));
      assert.ok(weekResult.reasons.some((reason) => reason.code === child.code && reason.severity === child.severity));
    }
  });
}

function validResult(status: ValidatorResultV1['status'] = 'VALID'): ValidatorResultV1 {
  const reasons: ValidatorResultV1['reasons'] = status === 'INVALID' ? [{
    code: 'MEAL_TARGET_MISMATCH', severity: 'ERROR', path: 'nutritionBounds', evidenceRevision: null,
  }] : status === 'BLOCKED_MISSING_EVIDENCE' ? [{
    code: 'GOAL_EVIDENCE_MISSING', severity: 'BLOCKER', path: 'nutritionBounds', evidenceRevision: null,
  }] : status === 'VALID_WITH_WARNINGS' ? [{
    code: 'SOFT_TARGET_FIT_DEVIATION', severity: 'WARNING', path: 'nutritionBounds', evidenceRevision: null,
  }] : [];
  return {
    contract: validatorResultContractV1,
    status,
    scope: 'MEAL',
    policyRevision: uuid(11),
    subjectDigest: hash('c'),
    reasons,
  };
}

const optimizationPolicy = (revision = uuid(15)): OptimizationPolicyV1 => ({
  contract: optimizationPolicyContractV1,
  policyRevision: revision,
  weights: { targetFit: '0.400', diversity: '0.250', convenience: '0.200', shoppingReuse: '0.150' },
});

function optimizationCandidate(overrides: Partial<OptimizationCandidateV1> = {}): OptimizationCandidateV1 {
  const policyRevision = overrides.optimizationPolicyRevision ?? uuid(15);
  return {
    candidateId: id(),
    sourceKind: 'COMPOSED_MEAL',
    validation: validResult(),
    optimizationPolicyRevision: policyRevision,
    metrics: { targetFit: '0.800', diversity: '0.800', convenience: '0.800', shoppingReuse: '0.800' },
    patternOrder: 0,
    componentIdentitySequence: [id()].sort(),
    ...overrides,
  };
}

const calorieCorridor = (): GoalNutritionTargetV1 => goalTarget({
  target: '1650.000', min: '1600.000', max: '1700.000',
});

async function validateCalorieDay(actualCalories: string): Promise<ValidatorResultV1> {
  const item = candidate({ nutrition: n(actualCalories) });
  const meal = await mealFrom([item], ['MAIN_COMPONENT'], 'dinner');
  return validateDaySnapshotV1(dayInput('2026-09-28', [
    mealInput(meal, [item], ['MAIN_COMPONENT']),
  ], calorieCorridor()));
}

const targetFitInput = (actualCalories: string, target = calorieCorridor(),
  expectedTargetPolicyRevision = target.targetPolicyRevision) => ({
  contract: goalTargetFitInputContractV1,
  goalTarget: target,
  expected: { goalRevision: uuid(12), targetPolicyRevision: expectedTargetPolicyRevision },
  actualNutrition: n(actualCalories),
});

test('21: six components are invalid with COMPONENT_LIMIT_EXCEEDED', async () => {
  const components = [
    candidate(), candidate({ role: 'CARB_SIDE' }), candidate({ role: 'VEGETABLE_SIDE' }),
    candidate({ role: 'SALAD' }), candidate({ role: 'EXTRA' }), candidate({ role: 'SAUCE' }),
  ];
  const roles = components.map((item) => item.eligibility.role);
  const meal = await mealFrom(components, roles, 'dinner', 6);
  const input = mealInput(meal, components, roles.slice(0, 5));
  const checked = await validateMealSnapshotV1(input);
  assert.equal(checked.status, 'INVALID');
  assert.ok(checked.reasons.some((item) => item.code === 'COMPONENT_LIMIT_EXCEEDED'));
});

test('22: five-component reviewed pattern is valid', async () => {
  const components = [candidate(), candidate({ role: 'CARB_SIDE' }), candidate({ role: 'VEGETABLE_SIDE' }),
    candidate({ role: 'SALAD' }), candidate({ role: 'SAUCE' })];
  const roles = components.map((item) => item.eligibility.role);
  const meal = await mealFrom(components, roles);
  assert.equal((await validateMealSnapshotV1(mealInput(meal, components, roles))).status, 'VALID');
});

test('23: a third exact recipe occurrence in one week is rejected', async () => {
  const shared = candidate();
  const days = await sevenDays({ sharedRecipes: new Map([[0, shared], [2, shared], [4, shared]]) });
  const checked = await validateWeekSnapshotV1(weekInput(days));
  assert.ok(checked.reasons.some((item) => item.code === 'WEEK_RECIPE_REPEAT_EXCEEDED'));
});

test('24: the same recipe twice on one civil day is rejected', async () => {
  const shared = candidate();
  const first = await mealFrom([shared], ['MAIN_COMPONENT'], 'lunch');
  const second = await mealFrom([shared], ['MAIN_COMPONENT'], 'dinner');
  const checked = await validateDaySnapshotV1(dayInput('2026-10-05', [
    mealInput(first, [shared], ['MAIN_COMPONENT']), mealInput(second, [shared], ['MAIN_COMPONENT']),
  ]));
  assert.ok(checked.reasons.some((item) => item.code === 'DAY_RECIPE_REPEAT_EXCEEDED'));
});

test('25: a fourth repeatFamily occurrence in one week is rejected', async () => {
  const days = await sevenDays({ repeatFamily: (day) => day < 4 ? 'shared_family' : `family_${day}` });
  const checked = await validateWeekSnapshotV1(weekInput(days));
  assert.ok(checked.reasons.some((item) => item.code === 'WEEK_REPEAT_FAMILY_EXCEEDED'));
});

test('26: a fifth dominant ingredient family occurrence in one week is rejected', async () => {
  const days = await sevenDays({ dominant: (day) => day < 5 ? 'shared_ingredient' : `ingredient_${day}` });
  const checked = await validateWeekSnapshotV1(weekInput(days));
  assert.ok(checked.reasons.some((item) => item.code === 'WEEK_INGREDIENT_REPEAT_EXCEEDED'));
});

test('27: one optional specialty meal is valid with an allowed warning', async () => {
  const days = await sevenDays({ accessibility: (day) => day === 0 ? 'SPECIALTY_PRODUCT_REQUIRED' : 'COMMON_RU_RETAIL' });
  const checked = await validateWeekSnapshotV1(weekInput(days));
  assert.equal(checked.status, 'VALID_WITH_WARNINGS');
  assert.ok(checked.reasons.some((item) => item.code === 'OPTIONAL_SPECIALTY_USED'));
});

test('28: a second specialty meal exceeds the week policy', async () => {
  const days = await sevenDays({ accessibility: (day) => day < 2 ? 'SPECIALTY_PRODUCT_REQUIRED' : 'COMMON_RU_RETAIL' });
  const checked = await validateWeekSnapshotV1(weekInput(days));
  assert.ok(checked.reasons.some((item) => item.code === 'SPECIALTY_LIMIT_EXCEEDED'));
});

test('29: two expensive optional meals are allowed', async () => {
  const days = await sevenDays({ accessibility: (day) => day < 2 ? 'EXPENSIVE_OPTIONAL' : 'COMMON_RU_RETAIL' });
  const checked = await validateWeekSnapshotV1(weekInput(days));
  assert.equal(checked.status, 'VALID_WITH_WARNINGS');
  assert.ok(!checked.reasons.some((item) => item.code === 'EXPENSIVE_LIMIT_EXCEEDED'));
});

test('30: a third expensive optional meal exceeds the week policy', async () => {
  const days = await sevenDays({ accessibility: (day) => day < 3 ? 'EXPENSIVE_OPTIONAL' : 'COMMON_RU_RETAIL' });
  const checked = await validateWeekSnapshotV1(weekInput(days));
  assert.ok(checked.reasons.some((item) => item.code === 'EXPENSIVE_LIMIT_EXCEEDED'));
});

test('31: a plan dependent on specialty content fails closed', async () => {
  const checked = await validateWeekSnapshotV1(weekInput(await sevenDays(), 'UNAVAILABLE_SPECIALTY'));
  assert.ok(checked.reasons.some((item) => item.code === 'SPECIALTY_DEPENDENCY_REQUIRED'));
});

test('32: a plan dependent on expensive optional content fails closed', async () => {
  const checked = await validateWeekSnapshotV1(weekInput(await sevenDays(), 'UNAVAILABLE_EXPENSIVE'));
  assert.ok(checked.reasons.some((item) => item.code === 'EXPENSIVE_DEPENDENCY_REQUIRED'));
});

test('33: a lunch+dinner eligibility revision is valid at lunch', async () => {
  const item = candidate({ allowedMealTypes: ['lunch', 'dinner'] });
  const meal = await mealFrom([item], ['MAIN_COMPONENT'], 'lunch');
  assert.equal((await validateMealSnapshotV1(mealInput(meal, [item], ['MAIN_COMPONENT']))).status, 'VALID');
});

test('34: the same lunch+dinner eligibility revision is valid at dinner', async () => {
  const item = candidate({ allowedMealTypes: ['lunch', 'dinner'] });
  const meal = await mealFrom([item], ['MAIN_COMPONENT'], 'dinner');
  assert.equal((await validateMealSnapshotV1(mealInput(meal, [item], ['MAIN_COMPONENT']))).status, 'VALID');
});

test('35: source lineage cannot authorize dinner when allowedMealTypes contains only lunch', async () => {
  const item = finalizeCandidate(candidate({ allowedMealTypes: ['lunch'] }));
  const result = await composeAdaptiveMealV1({
    mealSlotId: id(), mealSnapshotRevision: id(), mealType: 'dinner', goalRevision: uuid(12),
    goalProfile: 'MAINTENANCE', policy: compositionPolicy([['MAIN_COMPONENT']]),
    slotTarget: item.nutrition, slotHardMaximum: high, currentDayNutrition: zero,
    dayTarget: high, dayHardMaximum: high, excludedRecipeRevisions: [], excludedRepeatFamilies: [],
    candidates: [item],
  });
  assert.equal(result.status, 'INCOMPLETE');
});

test('36: legacy meal_type is irrelevant when reviewed allowedMealTypes authorizes dinner', async () => {
  const item = candidate({ allowedMealTypes: ['dinner'] });
  const meal = await mealFrom([item], ['MAIN_COMPONENT'], 'dinner');
  assert.equal((await validateMealSnapshotV1(mealInput(meal, [item], ['MAIN_COMPONENT']))).status, 'VALID');
});

test('37: invalid candidate with a perfect score is never optimized', async () => {
  const policy = optimizationPolicy();
  const invalid = optimizationCandidate({ validation: validResult('INVALID'), optimizationPolicyRevision: policy.policyRevision,
    metrics: { targetFit: '1.000', diversity: '1.000', convenience: '1.000', shoppingReuse: '1.000' } });
  const valid = optimizationCandidate({ optimizationPolicyRevision: policy.policyRevision,
    metrics: { targetFit: '0.500', diversity: '0.500', convenience: '0.500', shoppingReuse: '0.500' } });
  const result = await optimizeValidMealsV1({ contract: optimizationInputContractV1, policy, candidates: [invalid, valid] });
  assert.equal(result.selectedCandidateId, valid.candidateId);
  assert.equal(result.score, '0.500');
});

test('38: equal valid scores prefer COMPLETE_RECIPE only as a deterministic tie-break', async () => {
  const policy = optimizationPolicy();
  const composed = optimizationCandidate({ sourceKind: 'COMPOSED_MEAL', optimizationPolicyRevision: policy.policyRevision });
  const complete = optimizationCandidate({ sourceKind: 'COMPLETE_RECIPE', optimizationPolicyRevision: policy.policyRevision });
  const result = await optimizeValidMealsV1({ contract: optimizationInputContractV1, policy,
    candidates: [composed, complete] });
  assert.equal(result.selectedCandidateId, complete.candidateId);
});

test('39: repeated optimization with identical bytes and revisions is byte-identical', async () => {
  const policy = optimizationPolicy();
  const firstCandidate = optimizationCandidate({ optimizationPolicyRevision: policy.policyRevision });
  const value = { contract: optimizationInputContractV1, policy, candidates: [firstCandidate] };
  assert.deepEqual(await optimizeValidMealsV1(value), await optimizeValidMealsV1(structuredClone(value)));
});

test('40: changed optimization revision changes digest and stale candidates cannot be reused', async () => {
  const firstPolicy = optimizationPolicy(uuid(15));
  const firstCandidate = optimizationCandidate({ optimizationPolicyRevision: firstPolicy.policyRevision });
  const first = await optimizeValidMealsV1({ contract: optimizationInputContractV1,
    policy: firstPolicy, candidates: [firstCandidate] });
  const secondPolicy = optimizationPolicy(uuid(16));
  await assert.rejects(() => optimizeValidMealsV1({ contract: optimizationInputContractV1,
    policy: secondPolicy, candidates: [firstCandidate] }), /stale_optimization_policy_revision/);
  const rebound = { ...firstCandidate, optimizationPolicyRevision: secondPolicy.policyRevision };
  const second = await optimizeValidMealsV1({ contract: optimizationInputContractV1,
    policy: secondPolicy, candidates: [rebound] });
  assert.notEqual(first.digest, second.digest);
});

test('strict optimization DTO rejects unknown validator reason codes', async () => {
  const policy = optimizationPolicy();
  const value = optimizationCandidate({ optimizationPolicyRevision: policy.policyRevision });
  value.validation = {
    ...value.validation,
    status: 'INVALID',
    reasons: [{ code: 'UNKNOWN_REASON' as ValidatorReasonCodeV1, severity: 'ERROR', path: 'meal',
      evidenceRevision: null }],
  };
  await assert.rejects(() => optimizeValidMealsV1({
    contract: optimizationInputContractV1,
    policy,
    candidates: [value],
  }), /invalid_validation_reason_code/);
});

test('44: exact calorie target inside its hard corridor is valid', async () => {
  assert.equal((await validateCalorieDay('1650.000')).status, 'VALID');
});

test('45: a non-exact calorie value inside the hard corridor is valid', async () => {
  assert.equal((await validateCalorieDay('1648.000')).status, 'VALID');
});

test('46: the upper calorie boundary is inclusive', async () => {
  assert.equal((await validateCalorieDay('1700.000')).status, 'VALID');
});

test('47: the lower calorie boundary is inclusive', async () => {
  assert.equal((await validateCalorieDay('1600.000')).status, 'VALID');
});

test('48: calories above the hard maximum are invalid', async () => {
  const result = await validateCalorieDay('1700.001');
  assert.equal(result.status, 'INVALID');
  assert.ok(result.reasons.some((item) => item.code === 'DAY_TARGET_MISMATCH'));
});

test('49: calories below the hard minimum are invalid', async () => {
  const result = await validateCalorieDay('1599.999');
  assert.equal(result.status, 'INVALID');
  assert.ok(result.reasons.some((item) => item.code === 'DAY_TARGET_MISMATCH'));
});

test('50: 1648 ranks closer to 1650 than 1675 with the same hard corridor', async () => {
  const closer = await calculateGoalTargetFitV1(targetFitInput('1648.000'));
  const farther = await calculateGoalTargetFitV1(targetFitInput('1675.000'));
  assert.equal(closer.score, '0.960');
  assert.equal(farther.score, '0.500');
  assert.ok(decimalMinor(closer.score) > decimalMinor(farther.score));
});

test('51: practical 1640 remains eligible while an exact but DISCRETE-invalid candidate is rejected', async () => {
  assert.equal((await validateCalorieDay('1640.000')).status, 'VALID');
  const policy = optimizationPolicy();
  const practicalFit = await calculateGoalTargetFitV1(targetFitInput('1640.000'));
  const practical = optimizationCandidate({ optimizationPolicyRevision: policy.policyRevision,
    metrics: { targetFit: practicalFit.score, diversity: '0.500', convenience: '0.500', shoppingReuse: '0.500' } });
  const invalidExact = optimizationCandidate({ optimizationPolicyRevision: policy.policyRevision,
    validation: {
      ...validResult('INVALID'),
      reasons: [{ code: 'DISCRETE_FRACTION_REQUIRED', severity: 'ERROR', path: 'meal.components.0',
        evidenceRevision: null }],
    },
    metrics: { targetFit: '1.000', diversity: '1.000', convenience: '1.000', shoppingReuse: '1.000' } });
  const result = await optimizeValidMealsV1({
    contract: optimizationInputContractV1, policy, candidates: [invalidExact, practical],
  });
  assert.equal(result.selectedCandidateId, practical.candidateId);
});

test('52: an unauthorized optional side stays invalid even when it reaches the exact calorie target', async () => {
  const main = candidate({ nutrition: n('1640.000') });
  const extra = candidate({ role: 'EXTRA', anchorKind: 'NONE', nutrition: n('10.000') });
  const meal = await mealFrom([main, extra], ['MAIN_COMPONENT', 'EXTRA'], 'dinner');
  const input = mealInput(meal, [main, extra], ['MAIN_COMPONENT', 'EXTRA'], 'COMPOSED_MEAL');
  input.compositionPolicy = compositionPolicy([['MAIN_COMPONENT']]);
  const result = await validateMealSnapshotV1(input);
  assert.equal(meal.nutrition.calories, '1650.000');
  assert.equal(result.status, 'INVALID');
  assert.ok(result.reasons.some((item) => item.code === 'ROLE_PATTERN_NOT_ALLOWED'));
});

test('53: a Goal target rejects min greater than target', () => {
  assert.throws(() => decodeGoalNutritionTargetV1(goalTarget({
    target: '1650.000', min: '1650.001', max: '1700.000',
  })), /invalid_goal_target_calories_order/);
});

test('54: a Goal target rejects target greater than max', () => {
  assert.throws(() => decodeGoalNutritionTargetV1(goalTarget({
    target: '1700.001', min: '1600.000', max: '1700.000',
  })), /invalid_goal_target_calories_order/);
});

test('55: required calorie bounds cannot be omitted', () => {
  const malformed = { ...calorieCorridor(), calories: { target: '1650.000', max: '1700.000' } };
  assert.throws(() => decodeGoalNutritionTargetV1(malformed), /invalid_goal_target_calories_fields/);
});

test('56: changed target policy revision cannot reuse stale target-fit evidence', async () => {
  const changed = calorieCorridor();
  changed.targetPolicyRevision = uuid(18);
  await assert.rejects(() => calculateGoalTargetFitV1(targetFitInput('1650.000', changed, uuid(17))),
    /stale_target_policy_revision/);
});

test('57: identical Goal target bytes and revisions produce byte-identical target-fit evidence', async () => {
  const value = targetFitInput('1648.000');
  assert.deepEqual(await calculateGoalTargetFitV1(value), await calculateGoalTargetFitV1(structuredClone(value)));
});

test('RawV2 admits the existing Graph V2 canonical UTC timezone', async () => {
  const fixture = await axesWeek(() => ({ specialty: false, expensive: false }));
  fixture.value.timezone = 'UTC';
  for (const day of fixture.value.days) day.timezone = 'UTC';
  assert.equal((await fixture.check()).status, 'VALID');
});
test('legacy V1 retains slash-only timezone admission', async () => {
  const days = await sevenDays();
  for (const day of days) day.timezone = 'UTC';
  await assert.rejects(validateDaySnapshotV1(days[0]), /invalid_timezone/);
  await assert.rejects(validateWeekSnapshotV1({ ...weekInput(days), timezone: 'UTC' }), /invalid_timezone/);
});
test('RawV2 rejects timezone aliases instead of normalizing them', async () => {
  const fixture = await axesWeek(() => ({ specialty: false, expensive: false }));
  fixture.value.timezone = 'Etc/UTC';
  for (const day of fixture.value.days) day.timezone = 'Etc/UTC';
  await assert.rejects(fixture.check(), /invalid_timezone/);
});

test('RawV2 child receipts preserve the existing week result and validation digest domain', async () => {
  const fixture = await axesWeek(() => ({ specialty:false, expensive:false }));
  const results = await validateWeekSnapshotWithChildResultsRawV2(JSON.stringify(fixture.value),fixture.manifestRaw);
  assert.deepEqual(results.week, await fixture.check());
  assert.equal(results.days.length,7);
  for (let i=0;i<7;i++) {
    const day=fixture.value.days[i];
    assert.equal(results.days[i].date,day.date);
    assert.equal(results.days[i].meals[0].slotId,day.meals[0].slotId);
    const legacyDay = { ...day, meals:day.meals.map(meal => ({ ...meal, validationInput:{ ...meal.validationInput,
      componentEvidence:meal.validationInput.componentEvidence.map(({contract,recipeId,portionRevision,eligibilityRevision,
        manifestRevision,manifestDigest,specialty,expensive,...evidence}) => {
        assert.ok(contract && recipeId && portionRevision && eligibilityRevision && manifestRevision && manifestDigest);
        assert.equal(specialty,false);assert.equal(expensive,false);
        return {...evidence,contract:mealCandidateEvidenceContractV1};
      }) } })) };
    assert.deepEqual(results.days[i].validation,await validateDaySnapshotV1(legacyDay));
    assert.deepEqual(results.days[i].meals[0].validation,await validateMealSnapshotV1(legacyDay.meals[0].validationInput));
  }
  assert.ok(Object.isFrozen(results.days[0].meals[0].validation));
});
test('RawV2 child receipt API rejects arbitrary objects before reflection', async () => {
  let calls=0;const value=new Proxy({}, {get(){calls++;throw new Error('trap');},ownKeys(){calls++;throw new Error('trap');}});
  await assert.rejects(validateWeekSnapshotWithChildResultsRawV2(value as string,'{}'),/raw_string_required/);
  await assert.rejects(validateWeekSnapshotWithChildResultsRawV2('{}',value as string),/raw_string_required/);
  assert.equal(calls,0);
});

test('preparation reuse policy: two different plates with the same portioned gravy are valid, nutrition is not deduplicated',async()=>{
 const {preparationReuseBalancePolicyContractV1}=await import('../mealPreparationReuseV1');
 const shared=candidate({role:'MAIN_COMPONENT',anchorKind:'PARTIAL',required:[['CARB_SIDE']],nutrition:n('250.000')});
 const sides=[candidate({role:'CARB_SIDE',nutrition:n('150.000')}),candidate({role:'CARB_SIDE',nutrition:n('200.000')})];
 const roles:MealComponentRoleV1[]=['MAIN_COMPONENT','CARB_SIDE'];
 const lunch=await mealFrom([shared,sides[0]],roles,'lunch'),dinner=await mealFrom([shared,sides[1]],roles,'dinner');
 const day=dayInput('2026-09-28',[mealInput(lunch,[shared,sides[0]],roles),mealInput(dinner,[shared,sides[1]],roles)]);
 assert.equal(day.goalTarget?.calories.target,'850.000');assert.equal((await validateDaySnapshotV1(day)).status,'INVALID');
 const apply=(d:DayValidationInputV1)=>{d.balancePolicy={...d.balancePolicy,contract:preparationReuseBalancePolicyContractV1,policyRevision:uuid(811)};
  for(const m of d.meals)m.validationInput.balancePolicy=d.balancePolicy;return d;};
 assert.equal((await validateDaySnapshotV1(apply(day))).status,'VALID');
 const wrong=structuredClone(day);wrong.goalTarget!.calories={target:'600.000',min:'600.000',max:'600.000'};
 assert.ok((await validateDaySnapshotV1(wrong)).reasons.some(r=>r.code==='DAY_TARGET_MISMATCH'));
 const legacyChild=structuredClone(day);legacyChild.meals[0].validationInput.balancePolicy={...legacyChild.balancePolicy,contract:balancePolicyContractV1};
 assert.ok((await validateDaySnapshotV1(legacyChild)).reasons.some(r=>r.code==='STALE_POLICY_REVISION'));
 const identical=await mealFrom([shared,sides[0]],roles,'dinner');
 const bad=apply(dayInput('2026-09-28',[mealInput(lunch,[shared,sides[0]],roles),mealInput(identical,[shared,sides[0]],roles)]));
 assert.ok((await validateDaySnapshotV1(bad)).reasons.some(r=>r.code==='DAY_RECIPE_REPEAT_EXCEEDED'));
});
test('preparation reuse policy: two adjacent days with two portions pass; non-adjacent or third day fail', async()=>{
 const {preparationReuseBalancePolicyContractV1}=await import('../mealPreparationReuseV1');
 const shared=candidate({role:'MAIN_COMPONENT',anchorKind:'PARTIAL',required:[['CARB_SIDE']],nutrition:n('250.000')});
 const roles:MealComponentRoleV1[]=['MAIN_COMPONENT','CARB_SIDE'];
 const policy={...balancePolicy(),contract:preparationReuseBalancePolicyContractV1,policyRevision:uuid(812)};
 async function make(indices:number[]){
  const days=await sevenDays({dominant:d=>'unique_dom_'+d});
  for(const d of indices){
   const sides=[candidate({role:'CARB_SIDE'}),candidate({role:'CARB_SIDE'})];
   const meals=[];
   for(const [j,side] of sides.entries()){
    const m=await mealFrom([shared,side],roles,j===0?'lunch':'dinner');
    meals.push(mealInput(m,[shared,side],roles,'COMPOSED_MEAL',[{dominantIngredientFamily:'shared_gravy',ingredientFamilies:['shared_gravy']},{dominantIngredientFamily:'distinct_side_'+d+'_'+j,ingredientFamilies:['distinct_side_'+d+'_'+j]}]));
   }
   days[d]=dayInput(days[d].date,meals);
  }
  for(const d of days){d.balancePolicy=policy;for(const m of d.meals)m.validationInput.balancePolicy=policy;}
  return {...weekInput(days),balancePolicy:policy};
 }
 assert.equal((await validateWeekSnapshotV1(await make([0,1]))).status,'VALID');
 for(const x of [[0,2],[0,1,2]])assert.ok((await validateWeekSnapshotV1(await make(x))).reasons.some(r=>r.code==='WEEK_RECIPE_REPEAT_EXCEEDED'));
});

test('V2 pinned manifest accepts reuse only under the new policy and stable reviewed component role',async()=>{
 const {preparationReuseBalancePolicyContractV1}=await import('../mealPreparationReuseV1');
 const roles:MealComponentRoleV1[]=['MAIN_COMPONENT','CARB_SIDE'];
 const shared=candidate({role:'MAIN_COMPONENT',anchorKind:'PARTIAL',required:[['CARB_SIDE']],nutrition:n('250.000')});
 const sides=[candidate({role:'CARB_SIDE'}),candidate({role:'CARB_SIDE'})];
 const meals=[];
 for(const [j,side] of sides.entries()){
  const m=await mealFrom([shared,side],roles,j===0?'lunch':'dinner');
  meals.push(mealInput(m,[shared,side],roles,'COMPOSED_MEAL',[{dominantIngredientFamily:'shared_gravy',ingredientFamilies:['shared_gravy']},{dominantIngredientFamily:'side_'+j,ingredientFamilies:['side_'+j]}]));
 }
 const days=await sevenDays({dominant:d=>'unique_dom_'+d});
 days[0]=dayInput(days[0].date,meals);
 const fixture=await axesWeek(()=>({specialty:false,expensive:false}),days,true);
 assert.ok((await fixture.check()).reasons.some(r=>r.code==='DAY_RECIPE_REPEAT_EXCEEDED'));
 const policy={...balancePolicy(),contract:preparationReuseBalancePolicyContractV1,policyRevision:uuid(813)};
 fixture.value.balancePolicy=policy;
 for(const d of fixture.value.days){d.balancePolicy=policy;for(const m of d.meals)m.validationInput.balancePolicy=policy;}
 const validated=await fixture.check();assert.equal(validated.status,'VALID',JSON.stringify(validated.reasons));
 const oldChild=structuredClone(fixture.value);
 oldChild.days[0].balancePolicy={...policy,contract:balancePolicyContractV1};
 assert.notEqual((await validateWeekSnapshotRawV2(JSON.stringify(oldChild),fixture.manifestRaw)).status,'VALID');
});
