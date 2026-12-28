import test from 'node:test';
import assert from 'node:assert/strict';

import type { DailyMeals, MealEntry } from '../../types';
import { mealService } from '../mealService';
import { recipeDiaryService } from '../recipeDiaryService';
import { DiaryCreateServiceError, type CreateDiaryEntryRequest, type DiaryEntryRecord } from '../diaryCreateService';

function createEmptyMeals(date: string): DailyMeals {
  return {
    date,
    breakfast: [],
    lunch: [],
    dinner: [],
    snack: [],
    water: 0,
    notes: {
      breakfast: null,
      lunch: null,
      dinner: null,
      snack: null,
    },
  };
}

function createCanonicalEntry(): MealEntry {
  return {
    id: 'entry-1',
    foodId: '11111111-1111-4111-8111-111111111111',
    food: {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Яйцо',
      calories: 155,
      protein: 13,
      fat: 11,
      carbs: 1.1,
      fiber: null,
      source: 'core',
      canonical_food_id: '11111111-1111-4111-8111-111111111111',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    weight: 100,
    calories: 155,
    protein: 13,
    fat: 11,
    carbs: 1.1,
    baseUnit: 'г',
    displayUnit: 'г',
    displayAmount: 100,
    idempotencyKey: '2026-03-18:breakfast:11111111-1111-4111-8111-111111111111',
    canonicalFoodId: '11111111-1111-4111-8111-111111111111',
  };
}

test('canonical diary request preserves selected food null fiber', () => {
  const svc = mealService as any;
  const entry = createCanonicalEntry();
  const request = svc.toDiaryCreateRequest('user-1', '2026-03-18', 'breakfast', entry);

  assert.equal(request.fiber, null);
  assert.equal(request.resolver.canonical_food_id, entry.canonicalFoodId);
});

test('updateMealEntry uses strict canonical update path and bypasses batch save', async () => {
  const svc = mealService as any;
  const original = {
    requireSessionUser: svc.requireSessionUser,
    getMealsFromLocalStorage: svc.getMealsFromLocalStorage,
    updateCanonicalDiaryEntryWithEnforcement: svc.updateCanonicalDiaryEntryWithEnforcement,
    reconcileLocalDiaryEntry: svc.reconcileLocalDiaryEntry,
  };

  const calls: string[] = [];

  svc.requireSessionUser = async () => 'user-1';
  svc.getMealsFromLocalStorage = () => {
    const meals = createEmptyMeals('2026-03-18');
    meals.breakfast.push(createCanonicalEntry());
    return meals;
  };
  svc.updateCanonicalDiaryEntryWithEnforcement = async () => {
    calls.push('updateCanonical');
    return {
      id: 'entry-1',
      user_id: 'user-1',
      date: '2026-03-18',
      meal_type: 'breakfast',
      canonical_food_id: '11111111-1111-4111-8111-111111111111',
      product_name: 'Яйцо',
      weight: 150,
      calories: 232.5,
      protein: 19.5,
      fat: 16.5,
      carbs: 1.65,
      fiber: 0,
      idempotency_key: '2026-03-18:breakfast:11111111-1111-4111-8111-111111111111',
      created_at: new Date().toISOString(),
    };
  };
  svc.reconcileLocalDiaryEntry = () => {
    calls.push('reconcile');
  };
  try {
    await mealService.updateMealEntry('user-1', '2026-03-18', 'breakfast', 'entry-1', {
      ...createCanonicalEntry(),
      weight: 150,
      displayAmount: 150,
    });
    assert.deepEqual(calls, ['updateCanonical', 'reconcile']);
  } finally {
    Object.assign(svc, original);
  }
});

test('updateMealEntry blocks legacy non-canonical path', async () => {
  const svc = mealService as any;
  const original = {
    requireSessionUser: svc.requireSessionUser,
    getMealsFromLocalStorage: svc.getMealsFromLocalStorage,
  };

  svc.requireSessionUser = async () => 'user-1';
  svc.getMealsFromLocalStorage = () => {
    const meals = createEmptyMeals('2026-03-18');
    meals.breakfast.push({
      ...createCanonicalEntry(),
      canonicalFoodId: null,
      foodId: 'legacy-food',
      food: { ...createCanonicalEntry().food, id: 'legacy-food', canonical_food_id: null },
    });
    return meals;
  };

  try {
    await assert.rejects(
      () =>
        mealService.updateMealEntry('user-1', '2026-03-18', 'breakfast', 'entry-1', {
          ...createCanonicalEntry(),
          canonicalFoodId: null,
          foodId: 'legacy-food',
          food: { ...createCanonicalEntry().food, id: 'legacy-food', canonical_food_id: null },
        }),
      (error: unknown) =>
        error instanceof DiaryCreateServiceError && error.code === 'resolver_not_resolved'
    );
  } finally {
    Object.assign(svc, original);
  }
});

test('recipe diary flow waits for authoritative persistence and keeps canonical food identity null', async () => {
  const svc = mealService as any;
  const originalAddMealEntry = svc.addMealEntry;
  let captured: MealEntry | null = null;

  svc.addMealEntry = async (_userId: string, _date: string, _mealType: string, entry: MealEntry) => {
    captured = entry;
    return {
      ...entry,
      id: 'persisted-recipe-entry-1',
    } as MealEntry;
  };

  try {
    const persisted = await recipeDiaryService.saveRecipeEntry({
      userId: 'user-1',
      date: '2026-03-18',
      mealType: 'dinner',
      recipeName: 'Омлет',
      weight: 250,
      per100: { calories: 120, proteins: 10, fats: 8, carbs: 3 },
      totals: { calories: 300, proteins: 25, fats: 20, carbs: 7.5 },
    });

    assert.ok(captured);
    const capturedEntry = captured as MealEntry;
    assert.equal(capturedEntry.recipeId?.startsWith('recipe_'), true);
    assert.equal(capturedEntry.canonicalFoodId ?? null, null);
    assert.equal(persisted.id, 'persisted-recipe-entry-1');
    assert.equal(persisted.canonicalFoodId ?? null, null);
  } finally {
    svc.addMealEntry = originalAddMealEntry;
  }
});

test('recipe diary flow propagates persistence failures instead of returning false success', async () => {
  const svc = mealService as any;
  const originalAddMealEntry = svc.addMealEntry;

  svc.addMealEntry = async () => {
    throw new Error('db write failed');
  };

  try {
    await assert.rejects(
      () =>
        recipeDiaryService.saveRecipeEntry({
          userId: 'user-1',
          date: '2026-03-18',
          mealType: 'dinner',
          recipeName: 'Омлет',
          weight: 250,
          per100: { calories: 120, proteins: 10, fats: 8, carbs: 3 },
          totals: { calories: 300, proteins: 25, fats: 20, carbs: 7.5 },
        }),
      /db write failed/
    );
  } finally {
    svc.addMealEntry = originalAddMealEntry;
  }
});

test('reconcileLocalDiaryEntry keeps persisted non-zero snapshot values', () => {
  const svc = mealService as any;
  const original = {
    getMealsFromLocalStorage: svc.getMealsFromLocalStorage,
    createEmptyMeals: svc.createEmptyMeals,
    saveMealsToLocalStorage: svc.saveMealsToLocalStorage,
    setSyncStatus: svc.setSyncStatus,
    publishFoodDiaryChanged: svc.publishFoodDiaryChanged,
  };

  let savedMeals: DailyMeals | null = null;

  svc.getMealsFromLocalStorage = () => {
    const meals = createEmptyMeals('2026-03-18');
    meals.breakfast.push({
      ...createCanonicalEntry(),
      calories: 0,
      protein: 0,
      fat: 0,
      carbs: 0,
    });
    return meals;
  };
  svc.createEmptyMeals = createEmptyMeals;
  svc.saveMealsToLocalStorage = (_userId: string, meals: DailyMeals) => {
    savedMeals = meals;
    return true;
  };
  svc.setSyncStatus = () => {};
  svc.publishFoodDiaryChanged = () => {};

  try {
    svc.reconcileLocalDiaryEntry(
      'user-1',
      '2026-03-18',
      'breakfast',
      '2026-03-18:breakfast:11111111-1111-4111-8111-111111111111',
      {
        id: 'entry-1',
        user_id: 'user-1',
        date: '2026-03-18',
        meal_type: 'breakfast',
        canonical_food_id: '11111111-1111-4111-8111-111111111111',
        product_name: 'Яйцо',
        weight: 150,
        calories: 232.5,
        protein: 19.5,
        fat: 16.5,
        carbs: 1.65,
        fiber: 0,
        idempotency_key: '2026-03-18:breakfast:11111111-1111-4111-8111-111111111111',
        created_at: new Date().toISOString(),
      }
    );

    assert.ok(savedMeals);
    const reconciledMeals = savedMeals as DailyMeals;
    assert.equal(reconciledMeals.breakfast[0].calories, 232.5);
    assert.equal(reconciledMeals.breakfast[0].protein, 19.5);
    assert.equal(reconciledMeals.breakfast[0].fat, 16.5);
    assert.equal(reconciledMeals.breakfast[0].carbs, 1.65);
    assert.equal(reconciledMeals.breakfast[0].food.calories, 155);
    assert.equal(reconciledMeals.breakfast[0].food.protein, 13);
  } finally {
    Object.assign(svc, original);
  }
});

test('authenticated canonical edit persists and preserves units even when the local diary cache is empty', async (t) => {
  const svc = mealService as unknown as {
    requireSessionUser(userId: string): Promise<string>;
    getMealsFromLocalStorage(userId: string, date: string): DailyMeals | null;
    updateCanonicalDiaryEntryWithEnforcement(userId: string, id: string, request: CreateDiaryEntryRequest): Promise<DiaryEntryRecord>;
    reconcileLocalDiaryEntry(): void;
  };
  const entry = createCanonicalEntry();
  t.mock.method(svc, 'requireSessionUser', async () => 'user-1');
  t.mock.method(svc, 'getMealsFromLocalStorage', () => null);
  const update = t.mock.method(svc, 'updateCanonicalDiaryEntryWithEnforcement', async (): Promise<DiaryEntryRecord> => ({
    id: entry.id, user_id: 'user-1', date: '2026-03-18', meal_type: 'breakfast',
    canonical_food_id: entry.foodId, product_name: entry.food.name, weight: 150, calories: 232.5,
    protein: 19.5, fat: 16.5, carbs: 1.65, fiber: null, idempotency_key: entry.idempotencyKey ?? null,
    created_at: '2026-03-18', base_unit: 'г', display_unit: 'кг', display_amount: 0.15,
  }));
  const reconcile = t.mock.method(svc, 'reconcileLocalDiaryEntry', () => {});
  await mealService.updateMealEntry('user-1', '2026-03-18', 'breakfast', entry.id, {
    ...entry, weight: 150, displayUnit: 'кг', displayAmount: 0.15,
  });
  const [, id, payload] = update.mock.calls[0].arguments;
  assert.ok(payload);
  assert.equal(id, entry.id);
  assert.equal(payload.display_unit, 'кг');
  assert.equal(payload.display_amount, 0.15);
  assert.equal(reconcile.mock.callCount(), 1);
});

test('readback preserves the portion unit and does not invent fiber for unknown snapshots', () => {
  const row = {
    id: 'existing', product_name: 'Яблоко', weight: 150, calories: 78,
    protein: 0.45, fat: 0.3, carbs: 18, fiber: null,
    base_unit: 'г', display_unit: 'кг', display_amount: 0.15,
  };
  const svc = mealService as unknown as { mapSupabaseEntryToMealEntry(record: unknown): MealEntry };
  const entry = svc.mapSupabaseEntryToMealEntry(row);
  assert.deepEqual([entry.weight, entry.displayUnit, entry.displayAmount, entry.food.fiber], [150, 'кг', 0.15, null]);
  const withFiber = svc.mapSupabaseEntryToMealEntry({ ...row, fiber: 6 });
  assert.equal(withFiber.food.fiber, 4);
});

test('water and meal notes keep confirmed food status and propagate browser write failure', async () => {
  const svc = mealService as any;
  const user = 'local-metadata-test';
  const date = '2026-03-18';
  const meals = createEmptyMeals(date);
  meals.breakfast.push(createCanonicalEntry());
  const original = {
    getMealsFromLocalStorage: svc.getMealsFromLocalStorage,
    saveMealsToLocalStorage: svc.saveMealsToLocalStorage,
    publishFoodDiaryChanged: svc.publishFoodDiaryChanged,
  };
  let fail = false;
  let stored = meals;
  const notifications: Array<{ userId: string; date: string }> = [];
  svc.getMealsFromLocalStorage = () => stored;
  svc.saveMealsToLocalStorage = (_: string, next: DailyMeals) => {
    if (fail) return false;
    stored = next;
    return true;
  };
  svc.publishFoodDiaryChanged = (change: { userId: string; date: string }) => notifications.push(change);
  try {
    await mealService.updateWater(user, date, 3);
    await mealService.saveMealNote(user, date, 'lunch', ' Note ');
    assert.equal(stored.water, 3);
    assert.equal(stored.notes?.lunch, 'Note');
    assert.equal(stored.breakfast[0].id, meals.breakfast[0].id);
    assert.equal(mealService.getSyncStatus(user, date), 'synced');
    fail = true;
    await assert.rejects(() => mealService.updateWater(user, date, 4), /diary_local_metadata_save_failed/);
    await assert.rejects(() => mealService.saveMealNote(user, date, 'lunch', ''), /diary_local_metadata_save_failed/);
    assert.deepEqual(notifications, Array.from({ length: 2 }, () => ({ userId: user, date })));
    assert.equal(stored.water, 3);
    assert.equal(stored.notes?.lunch, 'Note');
    assert.equal(mealService.getSyncStatus(user, date), 'synced');
  } finally {
    Object.assign(svc, original);
  }
});

test('protected menu recipe uses explicit portion without a fake gram weight or product id', async () => {
  const svc = mealService as unknown as { mapSupabaseEntryToMealEntry(record: unknown): MealEntry };
  const id='a1111111-1111-4111-8111-111111111111', event='b2222222-2222-4222-8222-222222222222';
  const row={id,product_name:'Тестовая порция',weight:null,canonical_food_id:null,calories:315.21,protein:24.11,fat:10.15,carbs:32.13,fiber:5.11,base_unit:'порция',display_unit:'порция',display_amount:1,nutrition_event_id:event,idempotency_key:'potok-stage-fact-v25:request:1'};
  const entry=svc.mapSupabaseEntryToMealEntry(row);
  assert.equal(entry.planFactEventId,event);assert.equal(entry.planFactRecipe,true);assert.equal(entry.canonicalFoodId,null);
  assert.equal(entry.weight,0);assert.equal(entry.displayUnit,'порция');assert.equal(entry.displayAmount,1);assert.equal(entry.calories,315.21);
  assert.notEqual(entry.foodId,id);
  await assert.rejects(mealService.updateMealEntry('fixture','2026-12-28','lunch',id,entry),/plan_fact_requires_retraction/);
  const spoof=svc.mapSupabaseEntryToMealEntry({...row,nutrition_event_id:null});assert.equal(spoof.planFactEventId,undefined);
});
