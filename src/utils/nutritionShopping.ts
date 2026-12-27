import type { NutritionScope } from '../types/adaptiveNutrition';
import { nutritionWeekDates, shiftNutritionDate } from './nutritionWeek';

export interface PlannedShoppingMeal {
  date: string;
  slotId: string;
  recipeId: string;
  servings: number;
}

/** Catalog annotation supplied only after canonical review, never title resolution. */
export interface ShoppingRecipeComposition {
  recipeId: string;
  baseServings: number;
  ingredients: Array<{
    name: string;
    canonicalFoodId: string | null;
    state: 'raw' | 'dry' | 'frozen' | 'cooked' | 'as-sold';
    grams: number | null;
  }>;
}

export function deriveActiveWeekShoppingPreview(input: {
  currentUserId: string;
  scope: NutritionScope;
  today: string;
  fromDate: string;
  dayCount: 1 | 2 | 3 | 7;
  meals: PlannedShoppingMeal[];
  compositions: ShoppingRecipeComposition[];
}) {
  if (!input.currentUserId.trim() || input.scope.userId !== input.currentUserId ||
      Object.values(input.scope).some((value) => !value.trim())) throw new Error('invalid_shopping_scope');
  if (![1, 2, 3, 7].includes(input.dayCount)) throw new Error('invalid_shopping_period');
  const week = new Set(nutritionWeekDates(input.today));
  const dates = Array.from({ length: input.dayCount }, (_, i) => shiftNutritionDate(input.fromDate, i));
  if (dates.some((date) => !week.has(date))) throw new Error('shopping_period_outside_active_week');
  const selected = input.meals.filter((meal) => dates.includes(meal.date));
  const seen = new Set<string>();
  const products = new Map<string, { canonicalFoodId: string; state: ShoppingRecipeComposition['ingredients'][number]['state'];
    name: string; grams: number; recipeIds: string[] }>();
  const issues: Array<{ date: string; slotId: string; reason: string }> = [];
  for (const meal of selected) {
    const occurrence = `${meal.date}:${meal.slotId}`;
    if (!meal.slotId.trim() || !meal.recipeId.trim() || seen.has(occurrence)) throw new Error('duplicate_or_invalid_shopping_slot');
    seen.add(occurrence);
    const candidates = input.compositions.filter((recipe) => recipe.recipeId === meal.recipeId);
    const recipe = candidates.length === 1 ? candidates[0] : null;
    if (!recipe || !Number.isFinite(meal.servings) || meal.servings <= 0 ||
        !Number.isFinite(recipe.baseServings) || recipe.baseServings <= 0 || !recipe.ingredients.length) {
      issues.push({ date: meal.date, slotId: meal.slotId, reason: 'composition_or_portion_unavailable' });
      continue;
    }
    for (const ingredient of recipe.ingredients) {
      const foodId = ingredient.canonicalFoodId;
      if (!foodId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(foodId) ||
          ingredient.grams === null || !Number.isFinite(ingredient.grams) || ingredient.grams <= 0) {
        issues.push({ date: meal.date, slotId: meal.slotId, reason: 'canonical_amount_unavailable' });
        continue;
      }
      const grams = ingredient.grams * (meal.servings / recipe.baseServings);
      const key = `${foodId}:${ingredient.state}`;
      const previous = products.get(key);
      const total = (previous?.grams ?? 0) + grams;
      if (!Number.isFinite(total) || total <= 0) {
        issues.push({ date: meal.date, slotId: meal.slotId, reason: 'amount_overflow' });
        continue;
      }
      products.set(key, { canonicalFoodId: foodId, state: ingredient.state, name: previous?.name ?? ingredient.name,
        grams: total, recipeIds: [...new Set([...(previous?.recipeIds ?? []), meal.recipeId])] });
    }
  }
  // Do not return a partial list that appears sufficient for the selected meals.
  return { scope: { ...input.scope }, fromDate: dates[0], toDate: dates[dates.length - 1],
    status: issues.length ? 'review-required' as const : 'preview' as const,
    products: issues.length ? [] : [...products.values()], issues, selectedMealCount: selected.length,
    createsDiaryFact: false as const };
}

/** A projection from one trusted saved plan revision. This preview does not create
 * reservations, cooking events, storage attestations or diary facts. Actual batch
 * quantities and storage windows must be supplied by reviewed server evidence,
 * never inferred from cooked food weight, calendar adjacency or a client toggle. */
export interface ShoppingPlanComponent {
  componentId: string;
  recipeId: string;
  servings: number;
  allocation: { batchId: string; cookedGrams: number; serveAt: string } | null;
}
export interface ShoppingPlanPlate {
  date: string;
  slotId: string;
  components: ShoppingPlanComponent[];
}
export interface ShoppingPreparationBatch {
  batchId: string;
  recipeId: string;
  planVersion: string;
  status: 'planned' | 'prepared';
  prepDate: string;
  preparedAt: string;
  reuseUntil: string;
  storageEvidenceRef: string;
  /** Planned: reviewed yield for this specific recipe batch. Prepared: actual
   * measured usable inventory after any earlier consumption, not raw weight. */
  availableCookedGrams: number;
  purchaseComposition: ShoppingRecipeComposition | null;
}
export function deriveComponentWeekShoppingPreview(input: {
  currentUserId: string;
  scope: NutritionScope;
  expectedPlanVersion: string;
  timeZone: string;
  today: string;
  fromDate: string;
  dayCount: 1 | 2 | 3 | 7;
  plates: ShoppingPlanPlate[];
  compositions: ShoppingRecipeComposition[];
  batches: ShoppingPreparationBatch[];
}) {
  // Reuse the existing period, owner and canonical ingredient checks.
  const base = deriveActiveWeekShoppingPreview({ ...input, meals: [] });
  if (input.expectedPlanVersion !== input.scope.planVersion) throw Error('stale_shopping_plan_revision');
  const wholeWeek = nutritionWeekDates(input.today);
  const dates = new Set(Array.from({ length: input.dayCount }, (_, i) => shiftNutritionDate(input.fromDate, i)));
  const seenSlots = new Set<string>(), seenComponents = new Set<string>(), used = new Map<string, number>();
  const selectedBatches = new Set<string>();
  const items = new Map<string, ShoppingPreparationBatch>();
  const issues: Array<{ date: string; slotId: string; reason: string }> = [];
  const purchases: PlannedShoppingMeal[] = [];
  const purchaseRecipeIds = new Map<string, string>();
  const purchaseCompositions: ShoppingRecipeComposition[] = [];
  let selectedMealCount = 0;
  const nonempty = (x: string) => typeof x === 'string' && !!x.trim();
  const minor = (n: number) => Number.isFinite(n) && n > 0 && Number.isSafeInteger(Math.round(n * 1000)) && Math.abs(n * 1000 - Math.round(n * 1000)) < 1e-6 ? Math.round(n * 1000) : null;
  const instant = (x: string) => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(x) && Number.isFinite(Date.parse(x)) && new Date(x).toISOString() === (x.length === 20 ? x.replace('Z', '.000Z') : x) ? Date.parse(x) : NaN;
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: input.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  if (!nonempty(input.timeZone)) throw Error('shopping_timezone_required');
  const civilDate = (ms: number) => {
    if (!Number.isFinite(ms)) return null;
    const parts = Object.fromEntries(formatter.formatToParts(ms).map(p => [p.type, p.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  };
  const buyable = (r: ShoppingRecipeComposition | null): r is ShoppingRecipeComposition => !!r && r.ingredients.length > 0 && r.ingredients.every(i => ['raw', 'dry', 'frozen', 'as-sold'].includes(i.state));
  for (const batch of input.batches) {
    if (!nonempty(batch.batchId) || items.has(batch.batchId) || !nonempty(batch.recipeId) || batch.planVersion !== input.scope.planVersion) throw Error('duplicate_or_stale_shopping_batch');
    items.set(batch.batchId, batch);
  }
  for (const plate of input.plates) {
    if (!wholeWeek.includes(plate.date) || !nonempty(plate.slotId)) throw Error('invalid_shopping_plate');
    const slot = JSON.stringify([plate.date, plate.slotId]);
    if (seenSlots.has(slot)) throw Error('duplicate_shopping_plate');
    seenSlots.add(slot);
    const selected = dates.has(plate.date);
    if (selected) selectedMealCount++;
    if (!plate.components.length) { if (selected) issues.push({ date: plate.date, slotId: plate.slotId, reason: 'meal_components_unavailable' }); continue; }
    for (const component of plate.components) {
      const componentKey = JSON.stringify([slot, component.componentId]);
      if (!nonempty(component.componentId) || seenComponents.has(componentKey) || !nonempty(component.recipeId)) throw Error('duplicate_or_invalid_shopping_component');
      seenComponents.add(componentKey);
      if (!Number.isFinite(component.servings) || component.servings <= 0) { issues.push({ date: plate.date, slotId: plate.slotId, reason: 'portion_unavailable' }); continue; }
      if (component.allocation === null) {
        if (!selected) continue;
        const matches = input.compositions.filter(r => r.recipeId === component.recipeId);
        if (matches.length !== 1 || !buyable(matches[0])) { issues.push({ date: plate.date, slotId: plate.slotId, reason: 'purchase_composition_unavailable' }); continue; }
        const purchaseId = `component:${componentKey}`;
        purchases.push({ date: plate.date, slotId: purchaseId, recipeId: purchaseId, servings: component.servings });
        purchaseCompositions.push({ ...matches[0], recipeId: purchaseId });
        purchaseRecipeIds.set(purchaseId, component.recipeId);
        continue;
      }
      const a = component.allocation, b = items.get(a.batchId);
      const amount = minor(a.cookedGrams), capacity = b && minor(b.availableCookedGrams);
      const serveAt = instant(a.serveAt), preparedAt = b && instant(b.preparedAt), reuseUntil = b && instant(b.reuseUntil);
      if (!b || b.recipeId !== component.recipeId || !['planned', 'prepared'].includes(b.status) || !amount || !capacity || !nonempty(b.storageEvidenceRef) || !Number.isFinite(serveAt) || !Number.isFinite(preparedAt) || !Number.isFinite(reuseUntil) || serveAt < preparedAt! || serveAt > reuseUntil! || civilDate(serveAt) !== plate.date || civilDate(preparedAt!) !== b.prepDate) {
        issues.push({ date: plate.date, slotId: plate.slotId, reason: 'batch_allocation_or_storage_unavailable' }); continue;
      }
      const total = (used.get(b.batchId) ?? 0) + amount;
      if (!Number.isSafeInteger(total) || total > capacity) { issues.push({ date: plate.date, slotId: plate.slotId, reason: 'batch_capacity_exceeded' }); continue; }
      used.set(b.batchId, total);
      if (selected) selectedBatches.add(b.batchId);
    }
  }
  // A planned purchase is charged once for its whole verified batch, not once per
  // component draw. Do not silently drop a future meal relying on a hypothetical
  // prep outside the selected period, or convert cooked grams into raw grams.
  for (const id of selectedBatches) {
    const b = items.get(id)!;
    if (b.status === 'prepared') continue;
    if (!dates.has(b.prepDate) || !buyable(b.purchaseComposition) || b.purchaseComposition.recipeId !== b.recipeId) {
      issues.push({ date: b.prepDate, slotId: id, reason: 'batch_purchase_or_period_unavailable' }); continue;
    }
    const purchaseId = `batch:${id}`;
    purchases.push({ date: b.prepDate, slotId: purchaseId, recipeId: purchaseId, servings: b.purchaseComposition.baseServings });
    purchaseCompositions.push({ ...b.purchaseComposition, recipeId: purchaseId });
    purchaseRecipeIds.set(purchaseId, b.recipeId);
  }
  const derived = deriveActiveWeekShoppingPreview({ ...input, meals: purchases, compositions: purchaseCompositions });
  const allIssues = [...issues, ...derived.issues];
  const complete = !allIssues.length;
  return { ...base, status: complete ? 'preview' as const : 'review-required' as const,
    products: complete ? derived.products.map(p => ({ ...p, recipeIds: [...new Set(p.recipeIds.map(id => purchaseRecipeIds.get(id)!))] })) : [], issues: allIssues, selectedMealCount,
    batches: complete ? [...selectedBatches].map(batchId => ({ batchId, allocatedCookedGrams: (used.get(batchId) ?? 0) / 1000,
      remainingCookedGrams: (minor(items.get(batchId)!.availableCookedGrams)! - (used.get(batchId) ?? 0)) / 1000,
      existingInventory: items.get(batchId)!.status === 'prepared' })) : [],
    createsDiaryFact: false as const, createsCookEvent: false as const, canApply: false as const };
}
