/**
 * Structural predicates for reviewed additions to the personal reference menu.
 * Keep composition separate from nutrient, portion, exclusion, source-pin and
 * repetition validation: those remain the responsibility of the existing
 * generator and server. Never infer admissibility from the displayed name.
 *
 * The V34 identities below are a deliberately narrow allow-list. A new
 * breakfast must be explicitly classified as savory in its pinned recipe
 * metadata; a new snack is NOT implicitly allowed to pair with a salad.
 */
export type MealCompatibilityRecipeV35 = {
  readonly id: string;
  readonly allowedMealTypes: readonly string[];
  readonly role: string;
  readonly anchor: string;
  readonly proteinSource: boolean;
  readonly produceSource: boolean;
  readonly porridge: boolean;
  readonly snackEligible: boolean;
  readonly savoryBreakfast?: boolean;
  /** New soup recipes carry this marker in the source-bound catalog. */
  readonly dishKind?: string;
  readonly smoothieKind?: 'fruit' | 'savory';
  readonly companionRequired?: boolean;
};

// Existing V34 breakfasts, confirmed against the original catalog plus the
// V28/V30/V33 immutable additions. Sweet non-porridge breakfasts are excluded.
export const savoryBreakfastIdsV35 = Object.freeze([
  '0c4bf1a0-a55f-5b45-a5bc-480c628b5044', // chickpea, eggs and vegetables
  'a99a71af-9857-5c43-ab95-ea916b2d2ade', // chicken, buckwheat and vegetables
  'ea472747-0761-57c4-8b93-ff5c3e1b370f', // egg, buckwheat and tomato
  '225e698e-5029-5b09-b977-cfd8ec4f9335', // barley, turkey and mushrooms
  'a5ac2c45-909a-51ce-b91e-885ed1b7ee64', // savory oats, turkey and tomato
  'B14', // steamed egg-white omelet (produce comes from its salad)
  'D34', // egg and avocado
  'OLD022', // omelet with tomato
  'OLD024', // omelet with broccoli
  'OLD025', // omelet with mushrooms
] as const);

// Approved V34 savory snack bases only. A complete meat/fish dish, a new
// arbitrary snackEligible row, fruit, nuts and sweet dairy snacks are excluded.
export const savorySnackIdsV35 = Object.freeze([
  '2625d36f-2671-5f16-b50e-333f87a6b4fb', // egg and avocado
  '5bcd8e31-53f4-5f25-a81e-8d1b87c5336b', // egg and vegetables
  'B14', // steamed egg-white omelet
  'D18', // hard-boiled eggs
  'OLD122', // egg and cucumber
  'Q2', // egg and vegetable muffins
  'Q6', // crispbread with chicken and vegetables
  'Q10', // turkey and cucumber sandwich
  'Q11', // crispbread, egg, soft cheese and cucumber
] as const);

export const fruitSmoothieCompanionIdsV35 = Object.freeze([
  'Q3','Q4','Q5','Q8',
  'e73bd691-ae63-5583-b4c5-cc00a11c9e1f',
  '448e0ba3-30ab-53ee-b288-99e699d8e23f',
  'REFERENCE_SINGLE_WALNUT_30G','D18',
] as const);
export const savorySmoothieCompanionIdsV35 = Object.freeze([
  'D18','OLD122','B14','Q2','Q6','Q10','Q11','REFERENCE_SINGLE_WALNUT_30G',
] as const);

const savoryBreakfasts = new Set<string>(savoryBreakfastIdsV35);
const savoryV59=['V59_WHITE_OMELET','V59_EGG_WHITE','V59_TUNA_CRISP','V59_OAT_WHITE'];
const savorySnacks = new Set<string>([...savorySnackIdsV35,...savoryV59]);
export const fruitCurdSmoothieCompanionIdsV44=Object.freeze(['V44_SN_PEAR_CURD','V44_SN_KIWI_CURD','V44_SN_ORANGE_CURD'] as const);
const fruitSmoothieCompanions = new Set<string>([...fruitSmoothieCompanionIdsV35,...fruitCurdSmoothieCompanionIdsV44,'V59_EGG_WHITE','V59_WHITE_OMELET','V59_CURD_APPLE','V59_DUMPLINGS_CURD']);
const savorySmoothieCompanions = new Set<string>([...savorySmoothieCompanionIdsV35,...savoryV59]);

const allowed = (recipe: MealCompatibilityRecipeV35, meal: 'breakfast' | 'lunch' | 'snack') =>
  Array.isArray(recipe.allowedMealTypes) && recipe.allowedMealTypes.includes(meal);
const only = (recipe: MealCompatibilityRecipeV35, meal: 'lunch' | 'snack') =>
  Array.isArray(recipe.allowedMealTypes) && recipe.allowedMealTypes.length === 1 && recipe.allowedMealTypes[0] === meal;

/** Legacy soup remains valid under the old structural contract; it is still
 * optional when constructing menus with the new catalog. */
export function isOptionalSoupV35(recipe: MealCompatibilityRecipeV35): boolean {
  return recipe.id === 'OLD066' || recipe.dishKind === 'SOUP';
}

/** The legacy Q9 remains a standalone snack, not a new smoothie metadata row. */
export function isOptionalSmoothieV35(recipe: MealCompatibilityRecipeV35): boolean {
  return recipe.id === 'Q9' || recipe.dishKind === 'SMOOTHIE';
}

export function isSmoothieV35(recipe: MealCompatibilityRecipeV35): boolean {
  return recipe.dishKind === 'SMOOTHIE'
    && recipe.role === 'EXTRA'
    && recipe.anchor === 'NONE'
    && only(recipe, 'snack')
    && recipe.porridge === false
    && recipe.snackEligible === true
    && (recipe.smoothieKind === 'fruit' || recipe.smoothieKind === 'savory')
    && typeof recipe.companionRequired === 'boolean';
}

/** A reviewed snack component may accompany a newly marked smoothie, but
 * never a second drink or soup. Nutrients/portion/exclusion checks stay in
 * the caller. companionRequired regulates whether a smoothie can be served
 * alone; it does not prohibit a valid companion when false. */
export function canPairSnackSmoothieV35(
  companion: MealCompatibilityRecipeV35,
  smoothie: MealCompatibilityRecipeV35,
): boolean {
  return smoothie.id !== companion.id
    && isSmoothieV35(smoothie)
    && !isOptionalSoupV35(companion)
    && !isOptionalSmoothieV35(companion)
    && allowed(companion, 'snack')
    && companion.snackEligible === true
    && companion.porridge === false
    && ((companion.role === 'EXTRA' && companion.anchor === 'NONE')
      || (companion.role === 'MAIN_COMPONENT' && companion.anchor === 'COMPLETE'))
    && (smoothie.smoothieKind === 'fruit' ? fruitSmoothieCompanions : savorySmoothieCompanions).has(companion.id);
}

export function isSaladCompanionV35(
  salad: MealCompatibilityRecipeV35,
  meal: 'breakfast' | 'lunch' | 'snack',
): boolean {
  return salad.role === 'SALAD'
    && salad.anchor === 'NONE'
    && salad.produceSource === true
    && salad.proteinSource === false
    && salad.porridge === false
    && salad.snackEligible === false
    && !isOptionalSoupV35(salad)
    && !isOptionalSmoothieV35(salad)
    && allowed(salad, meal);
}

export function canPairBreakfastSaladV35(
  main: MealCompatibilityRecipeV35,
  salad: MealCompatibilityRecipeV35,
): boolean {
  return main.id !== salad.id
    && allowed(main, 'breakfast')
    && main.role === 'MAIN_COMPONENT'
    && main.anchor === 'COMPLETE'
    && main.proteinSource === true
    && main.porridge === false
    && !isOptionalSoupV35(main)
    && !isOptionalSmoothieV35(main)
    && (savoryBreakfasts.has(main.id) || main.savoryBreakfast === true)
    && isSaladCompanionV35(salad, 'breakfast');
}

export function canPairSnackSaladV35(
  snack: MealCompatibilityRecipeV35,
  salad: MealCompatibilityRecipeV35,
): boolean {
  return snack.id !== salad.id
    && savorySnacks.has(snack.id)
    && allowed(snack, 'snack')
    && snack.snackEligible === true
    && snack.porridge === false
    && !isOptionalSoupV35(snack)
    && !isOptionalSmoothieV35(snack)
    && ((snack.role === 'EXTRA' && snack.anchor === 'NONE')
      || (snack.role === 'MAIN_COMPONENT' && snack.anchor === 'COMPLETE'))
    && isSaladCompanionV35(salad, 'snack');
}

/**
 * Newly introduced soups are lunch options only. Old entries without the
 * explicit marker continue under their original contract; e.g. OLD066.
 * A complete soup needs both protein and produce; a partial soup must supply
 * protein and have one or two declared lunch sides with produce overall.
 */
export function isLunchSoupV35(soup: MealCompatibilityRecipeV35): boolean {
  return soup.dishKind === 'SOUP'
    && soup.role === 'MAIN_COMPONENT'
    && allowed(soup, 'lunch')
    && soup.allowedMealTypes.every(meal => meal === 'lunch')
    && soup.porridge === false
    && soup.snackEligible === false
    && soup.proteinSource === true;
}

export function isCompleteLunchSoupV35(soup: MealCompatibilityRecipeV35): boolean {
  return isLunchSoupV35(soup)
    && soup.anchor === 'COMPLETE'
    && soup.produceSource === true;
}

/**
 * Vegetable soup is a produce side, never a self-sufficient main or snack.
 * Exact lunch-only membership is intentional; a marker is not a permission
 * to use the recipe in other slots.
 */
export function isLunchSoupSideV35(soup: MealCompatibilityRecipeV35): boolean {
  return soup.dishKind === 'SOUP'
    && soup.role === 'VEGETABLE_SIDE'
    && soup.anchor === 'NONE'
    && only(soup, 'lunch')
    && soup.produceSource === true
    && soup.proteinSource === false
    && soup.porridge === false
    && soup.snackEligible === false;
}

const isLunchCarbSide = (recipe: MealCompatibilityRecipeV35) =>
  recipe.role === 'CARB_SIDE'
  && recipe.anchor === 'NONE'
  && recipe.porridge === false
  && recipe.snackEligible === false
  && !isOptionalSoupV35(recipe)
  && !isOptionalSmoothieV35(recipe)
  && allowed(recipe, 'lunch');

/**
 * A side soup occupies the one produce-side place on an otherwise ordinary
 * partial-protein lunch. It can coexist with one declared carb side, but
 * not with a second soup, a second vegetable side, or a soup main.
 */
export function canPairLunchSoupSideV35(
  main: MealCompatibilityRecipeV35,
  sides: readonly MealCompatibilityRecipeV35[],
): boolean {
  if (isOptionalSoupV35(main) || isOptionalSmoothieV35(main)
      || main.role !== 'MAIN_COMPONENT'
      || main.anchor !== 'PARTIAL'
      || main.proteinSource !== true
      || main.porridge !== false
      || !allowed(main, 'lunch')
      || sides.length < 1
      || sides.length > 2
      || new Set([main.id, ...sides.map(side => side.id)]).size !== sides.length + 1) {
    return false;
  }
  return sides.filter(isLunchSoupSideV35).length === 1
    && sides.filter(isLunchCarbSide).length === sides.length - 1;
}

export function canPairLunchSoupV35(
  soup: MealCompatibilityRecipeV35,
  sides: readonly MealCompatibilityRecipeV35[],
): boolean {
  if (!isLunchSoupV35(soup)) return false;
  if (soup.anchor === 'COMPLETE') {
    return sides.length === 0 && isCompleteLunchSoupV35(soup);
  }
  if (soup.anchor !== 'PARTIAL' || sides.length < 1 || sides.length > 2
      || new Set([soup.id, ...sides.map(side => side.id)]).size !== sides.length + 1) {
    return false;
  }
  const carbs = sides.filter(isLunchCarbSide);
  const salads = sides.filter(side => isSaladCompanionV35(side, 'lunch'));
  return carbs.length <= 1
    && salads.length <= 1
    && carbs.length + salads.length === sides.length
    && (soup.produceSource === true || sides.some(side => side.produceSource === true));
}

/** V44: simple weighed fresh fruits from the pinned catalogue; never classify
 * a smoothie or arbitrary source name as a fruit component. */
export const freshFruitIdsV44=Object.freeze(['V44_FR_APPLE','V44_FR_PEAR','V44_FR_ORANGE','V44_FR_KIWI','V44_FR_BANANA','V44_FR_STRAWBERRY'] as const);
export const fruitSnackCompanionIdsV44=Object.freeze(['Q1','Q2','Q3','Q4','Q5','Q6','Q7','Q8','Q10','Q11','D18','B14','OLD122','5bcd8e31-53f4-5f25-a81e-8d1b87c5336b'] as const);
const freshFruitIds=new Set<string>(freshFruitIdsV44),fruitSnackCompanions=new Set<string>([...fruitSnackCompanionIdsV44,'V46_FIBER_BREAD','V59_WHITE_OMELET','V59_EGG_WHITE','V59_CURD_APPLE','V59_DUMPLINGS_CURD']);
export function isFreshFruitV44(r:MealCompatibilityRecipeV35){return freshFruitIds.has(r.id)&&r.role==='EXTRA'&&r.anchor==='NONE'&&r.produceSource===true&&r.proteinSource===false&&r.snackEligible===true&&only(r,'snack')&&!r.porridge&&!isOptionalSmoothieV35(r)&&!isOptionalSoupV35(r);}
export function canPairSnackFruitV44(snack:MealCompatibilityRecipeV35,fruit:MealCompatibilityRecipeV35){return snack.id!==fruit.id&&fruitSnackCompanions.has(snack.id)&&allowed(snack,'snack')&&snack.snackEligible===true&&snack.porridge===false&&!isOptionalSoupV35(snack)&&!isOptionalSmoothieV35(snack)&&(snack.role==='EXTRA'&&snack.anchor==='NONE'||snack.role==='MAIN_COMPONENT'&&snack.anchor==='COMPLETE')&&isFreshFruitV44(fruit)&&!(snack.id==='Q5'&&fruit.id==='V44_FR_APPLE'||['Q3','Q8'].includes(snack.id)&&fruit.id==='V44_FR_STRAWBERRY'||snack.id==='Q7'&&fruit.id==='V44_FR_BANANA');}

/** V45 plain vegetables: explicit savory protein companions, not another drink or full meat main. */
export const vegetableStickIdsV45=Object.freeze(["V45_VEG_CARROT","V45_VEG_CUCUMBER","V45_VEG_CELERY","V45_VEG_MIX"] as const);
const vegetableSticksV45=new Set<string>(vegetableStickIdsV45);
const vegetableSnackCompanionsV45=new Set<string>(["D18","Q1","Q2","Q6","Q10","Q11","OLD122","B14","5bcd8e31-53f4-5f25-a81e-8d1b87c5336b","2625d36f-2671-5f16-b50e-333f87a6b4fb","V45_OMELET_ROLL","V46_TUNA_TOAST","V46_BEAN_ROLL","V46_FIBER_BREAD","V59_WHITE_OMELET","V59_EGG_WHITE","V59_OAT_WHITE","V59_TUNA_CRISP"]);
export function isVegetableStickV45(r:MealCompatibilityRecipeV35){return vegetableSticksV45.has(r.id)&&r.role==='EXTRA'&&r.anchor==='NONE'&&r.produceSource===true&&r.proteinSource===false&&r.snackEligible===true&&only(r,'snack')&&r.porridge===false&&!isOptionalSmoothieV35(r)&&!isOptionalSoupV35(r);}
export function canPairSnackVegetableV45(snack:MealCompatibilityRecipeV35,veg:MealCompatibilityRecipeV35){return vegetableSnackCompanionsV45.has(snack.id)&&snack.id!==veg.id&&allowed(snack,'snack')&&snack.snackEligible===true&&snack.porridge===false&&!isOptionalSoupV35(snack)&&!isOptionalSmoothieV35(snack)&&(snack.role==='EXTRA'&&snack.anchor==='NONE'||snack.role==='MAIN_COMPONENT'&&snack.anchor==='COMPLETE')&&isVegetableStickV45(veg)&&!((["Q2","V46_TUNA_TOAST","V46_BEAN_ROLL"].includes(snack.id)&&['V45_VEG_CARROT','V45_VEG_MIX'].includes(veg.id))||(["Q6","Q10","Q11","OLD122","5bcd8e31-53f4-5f25-a81e-8d1b87c5336b","2625d36f-2671-5f16-b50e-333f87a6b4fb","V46_TUNA_TOAST","V46_BEAN_ROLL"].includes(snack.id)&&['V45_VEG_CUCUMBER','V45_VEG_MIX'].includes(veg.id)));}
