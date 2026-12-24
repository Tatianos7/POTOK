import type { Food, MealEntry } from '../types';
import type { DiaryMealType } from '../services/diaryCreateService';

export function buildDiaryReturnNavigationState(selectedDate: string): { selectedDate: string } {
  return { selectedDate };
}

// The diary stores weights to 0.01 g. Never default an invalid entry to 100 g.
export function parseManualPortionGrams(input: string): number | null {
  const clean = input.trim();
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(clean)) return null;
  const amount = Number(clean.replace(',', '.'));
  return amount > 0 && amount <= 999999.99 ? amount : null;
}

export function parseDiaryDisplayAmount(input: string, unit: string): number | null {
  if (unit === 'г') return parseManualPortionGrams(input);
  const clean = input.trim();
  if (!/^\d+(?:[.,]\d+)?$/.test(clean)) return null;
  const amount = Number(clean.replace(',', '.'));
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

export type ManualFoodCreateData = Omit<Food, 'id' | 'source' | 'created_by_user_id' | 'createdAt' | 'updatedAt'>;

export function makeManualFoodDiaryEntry(food: Food, grams: number): MealEntry {
  const factor = grams / 100;
  return {
    id: food.id, foodId: food.id, food, canonicalFoodId: food.canonical_food_id ?? food.id,
    weight: grams, baseUnit: 'г', displayUnit: 'г', displayAmount: grams,
    calories: food.calories * factor, protein: food.protein * factor, fat: food.fat * factor, carbs: food.carbs * factor,
  };
}

export interface ManualFoodDiarySubmission {
  requestId: string;
  userId: string;
  foodData: ManualFoodCreateData;
  grams: number;
  date: string;
  mealType: DiaryMealType;
}

export type ManualFoodPersonalSubmission = Omit<ManualFoodDiarySubmission, 'grams'>;

export async function saveManualFoodPersonalProduct(submission: ManualFoodPersonalSubmission, deps: {
  create: (owner: string, data: ManualFoodCreateData, requestId: string) => Promise<Food>;
}): Promise<Food> {
  const { requestId, userId, foodData } = submission;
  return deps.create(userId, foodData, requestId);
}

export async function saveManualFoodDiaryPortion(submission: ManualFoodDiarySubmission, deps: {
  create: (owner: string, data: ManualFoodCreateData, requestId: string) => Promise<Food>;
  add: (owner: string, day: string, meal: DiaryMealType, entry: MealEntry) => Promise<unknown>;
}): Promise<Food> {
  const { requestId, userId, foodData, grams, date, mealType } = submission;
  const food = await deps.create(userId, foodData, requestId);
  await deps.add(userId, date, mealType, makeManualFoodDiaryEntry(food, grams));
  return food;
}
