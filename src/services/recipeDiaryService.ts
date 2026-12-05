import { mealService } from './mealService';
import { Food, MealEntry } from '../types';
import { supabase } from '../lib/supabaseClient';
import { beginPersonalRecipeAttempt } from './personalRecipeAttempts';

interface SaveRecipeParams {
  userId: string;
  date: string;
  mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  recipeName: string;
  weight: number;
  per100: { calories: number; proteins: number; fats: number; carbs: number };
  totals: { calories: number; proteins: number; fats: number; carbs: number };
}

const uuid = () => {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
};

class RecipeDiaryService {
  async addSavedPortion(params: Pick<SaveRecipeParams, 'userId' | 'date' | 'mealType' | 'weight'> & {
    recipeId: string; expectedUpdatedAt: string;
  }): Promise<void> {
    const sb = supabase;
    if (!sb) throw new Error('recipe_auth_required');
    const requireOwner = async () => {
      const session = await sb.auth.getUser();
      if (session.error || session.data.user?.id !== params.userId) throw new Error('recipe_auth_required');
    };
    await requireOwner();
    const args = { p_recipe_id: params.recipeId, p_expected_updated_at: params.expectedUpdatedAt,
      p_day: params.date, p_meal_type: params.mealType, p_weight_g: params.weight,
      p_time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' };
    const attempt = await beginPersonalRecipeAttempt(params.userId, 'portion', args);
    await requireOwner();
    const { data, error } = await sb.rpc('add_saved_recipe_portion_v1', { ...args, p_attempt_id: attempt.id });
    if (error) throw error;
    if (!data?.id || data.user_id !== params.userId || data.date !== params.date ||
        data.meal_type !== params.mealType || Number(data.weight) !== params.weight) {
      throw new Error('recipe_save_unconfirmed');
    }
    await requireOwner();
    mealService.acceptSavedRecipePortion(params.userId, params.date, params.mealType, data);
    attempt.complete();
  }


  async saveRecipeEntry(params: SaveRecipeParams): Promise<MealEntry> {
    const { userId, date, mealType, recipeName, weight, per100, totals } = params;
    const attempt = await beginPersonalRecipeAttempt(userId, 'legacy_portion', { date, mealType, recipeName, weight, totals });
    const recipeId = `recipe_${attempt.id}`;
    const now = new Date().toISOString();

    const food: Food = {
      id: recipeId,
      name: recipeName,
      calories: per100.calories,
      protein: per100.proteins,
      fat: per100.fats,
      carbs: per100.carbs,
      source: 'user',
      createdAt: now,
      updatedAt: now,
    } as Food;

    const entry: MealEntry = {
      id: `meal_${uuid()}`,
      foodId: recipeId,
      food,
      weight,
      calories: totals.calories,
      protein: totals.proteins,
      fat: totals.fats,
      carbs: totals.carbs,
      baseUnit: 'г',
      displayUnit: 'г',
      displayAmount: weight,
      recipeId,
      canonicalFoodId: null,
    };

    const saved = await mealService.addMealEntry(userId, date, mealType, entry);
    attempt.complete();
    return saved;
  }
}

export const recipeDiaryService = new RecipeDiaryService();
