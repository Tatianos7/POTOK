import { Recipe, RecipeTab } from '../types/recipe';
import { trackEvent } from './analyticsService';
import { supabase } from '../lib/supabaseClient';
import { aiMealPlansService } from './aiMealPlansService';
import { canonicalFoodResolver } from './canonicalFoodResolver';
import { parseDiaryNutrient } from './diaryCreateService';
import {
  getOptionalSupabaseResourceState,
  isOptionalSupabaseResourceMissingError,
  setOptionalSupabaseResourceState,
} from '../utils/optionalSupabaseResource';
import { recipeNotesService } from './recipeNotesService';
import type { MealEntry } from '../types';
import type { NativeManualDiaryRowV1 } from './nativeManualFoodDiaryV1';
import { beginPersonalRecipeAttempt } from './personalRecipeAttempts';

export class RecipeSaveValidationError extends Error {
  code: 'unresolved_ingredients';
  unresolvedIngredients: string[];

  constructor(message: string, unresolvedIngredients: string[]) {
    super(message);
    this.name = 'RecipeSaveValidationError';
    this.code = 'unresolved_ingredients';
    this.unresolvedIngredients = unresolvedIngredients;
  }
}

export function ensureRecipeIngredientsResolved(
  ingredients: Array<{ name: string; canonical_food_id?: string | null; resolution_status?: 'resolved' | 'ambiguous' | 'unresolved' }>
): void {
  const isValidUUID = (value: unknown): value is string =>
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

  const unresolvedIngredients = ingredients
    .filter((ingredient) => !ingredient.canonical_food_id || !isValidUUID(ingredient.canonical_food_id) ||
      (ingredient.resolution_status !== undefined && ingredient.resolution_status !== 'resolved'))
    .map((ingredient) => ingredient.name)
    .filter(Boolean);

  if (unresolvedIngredients.length > 0) {
    throw new RecipeSaveValidationError('Some ingredients are not matched to foods catalog', unresolvedIngredients);
  }
}

export function validateRecipeIngredients(ingredients: Recipe['ingredients']): void {
  if (!ingredients || ingredients.length === 0) {
    throw new Error('[recipesService] Recipe has no ingredients');
  }

  const invalid = ingredients.some((ing) =>
    !ing.name?.trim() ||
    typeof ing.grams !== 'number' || !Number.isFinite(ing.grams) ||
    ing.grams <= 0 ||
    !Number.isFinite(ing.calories) ||
    ing.calories < 0 ||
    !Number.isFinite(ing.proteins) ||
    ing.proteins < 0 ||
    !Number.isFinite(ing.fats) ||
    ing.fats < 0 ||
    !Number.isFinite(ing.carbs) ||
    ing.carbs < 0
  );

  if (invalid) {
    throw new Error('[recipesService] Invalid ingredient values');
  }
  for (const field of ['grams', 'calories', 'proteins', 'fats', 'carbs'] as const) {
    if (!Number.isFinite(ingredients.reduce((sum, ingredient) => sum + (ingredient[field] ?? NaN), 0))) {
      throw new Error('[recipesService] Recipe quantity or nutrition exceeds numeric range');
    }
  }
}

export async function prepareRecipeIngredients(
  ingredients: Recipe['ingredients'],
  userId: string,
  resolve = canonicalFoodResolver.resolve
): Promise<NonNullable<Recipe['ingredients']>> {
  if (!ingredients?.length || ingredients.some((ingredient) =>
    !ingredient.name?.trim() || typeof ingredient.grams !== 'number' || !Number.isFinite(ingredient.grams) || ingredient.grams <= 0)) {
    throw new Error('[recipesService] Invalid ingredient quantity or name');
  }
  // Keep the name, amount and selected snapshot from the same invocation while
  // catalog requests are pending. The caller may edit its draft in the meantime.
  const snapshots = ingredients.map((ingredient) => ({ ...ingredient }));
  const enrichedIngredients = await Promise.all(
    snapshots.map(async (ingredient) => {
      if (ingredient.canonical_food_id || (ingredient.resolution_status !== undefined && ingredient.resolution_status !== 'resolved')) {
        return ingredient;
      }
      try {
        const result = await resolve(ingredient.name, userId);
        if (result.status !== 'resolved') return { ...ingredient, canonical_food_id: null, resolution_status: result.status };
        const k = (ingredient.grams ?? NaN) / 100;
        return { ...ingredient, canonical_food_id: result.food.canonical_food_id, resolution_status: 'resolved' as const,
          calories: result.food.calories * k, proteins: result.food.protein * k,
          fats: result.food.fat * k, carbs: result.food.carbs * k };
      } catch {
        return ingredient;
      }
    })
  );
  validateRecipeIngredients(enrichedIngredients);
  ensureRecipeIngredientsResolved(enrichedIngredients);
  return enrichedIngredients;
}

export function mapRecipeGraphIngredient(row: {
  food_id: string | null;
  amount_g: unknown;
  food: unknown;
}): NonNullable<Recipe['ingredients']>[number] {
  // The joined relation must be one food object. Missing/array responses are
  // unavailable; never select an arbitrary first related row.
  const food = row.food && typeof row.food === 'object' && !Array.isArray(row.food)
    ? row.food as Record<string, unknown> : null;
  const grams = parseDiaryNutrient(row.amount_g);
  const k = grams / 100;
  return {
    name: typeof food?.name === 'string' && food.name ? food.name : 'Unknown',
    canonical_food_id: row.food_id,
    quantity: grams,
    unit: 'г',
    grams,
    // Missing joined food/nutrients must remain invalid for the save preflight.
    // Converting them to zero would overwrite a recipe with invented nutrition.
    calories: parseDiaryNutrient(food?.calories) * k,
    proteins: parseDiaryNutrient(food?.protein) * k,
    fats: parseDiaryNutrient(food?.fat) * k,
    carbs: parseDiaryNutrient(food?.carbs) * k,
  };
}

class RecipesService {
  private async listOptionalRelationRecipeIds(
    table: 'recipe_collections',
    userId: string
  ): Promise<string[]> {
    if (!supabase) {
      return [];
    }

    const cachedState = getOptionalSupabaseResourceState(table);
    if (cachedState === 'missing') {
      return [];
    }

    const { data, error } = await supabase
      .from(table)
      .select('recipe_id')
      .eq('user_id', userId);

    if (error) {
      if (isOptionalSupabaseResourceMissingError(error)) {
        setOptionalSupabaseResourceState(table, 'missing');
        return [];
      }
      throw error;
    }

    setOptionalSupabaseResourceState(table, 'present');
    return (data || []).map((row: any) => row.recipe_id).filter(Boolean);
  }

  private async loadIngredientsFromGraph(recipeIds: string[]): Promise<Map<string, Recipe['ingredients']>> {
    const map = new Map<string, Recipe['ingredients']>();
    if (!supabase || recipeIds.length === 0) return map;

    const { data, error } = await supabase
      .from('recipe_ingredients')
      .select('recipe_id, food_id, amount_g, food:foods(id,name,calories,protein,fat,carbs)')
      .in('recipe_id', recipeIds);

    if (error || !data) {
      return map;
    }

    for (const row of data) {
      const recipeId = String((row as any).recipe_id ?? '');
      if (!recipeId) continue;
      if (!map.has(recipeId)) map.set(recipeId, []);
      const list = map.get(recipeId)!;
      list.push(mapRecipeGraphIngredient(row));
    }

    return map;
  }

  private applyGraphIngredients(recipes: Recipe[], graph: Map<string, Recipe['ingredients']>): Recipe[] {
    return recipes.map((recipe) => {
      // A copy from the diary is a personal snapshot, never a partial gram graph.
      if (recipe.ingredients?.some(item => item.source_unit === 'ml' || item.source_unit === 'portion')) return recipe;
      const graphIngredients = graph.get(recipe.id);
      if (graphIngredients?.length) {
        const ingredientKey = (item: NonNullable<Recipe['ingredients']>[number]) =>
          `${item.canonical_food_id}:${item.grams}`;
        // Preserve the saved units and snapshots if the canonical graph is the same composition.
        const stored = recipe.ingredients || [];
        if (stored.length === graphIngredients.length &&
          stored.map(ingredientKey).sort().join('|') === graphIngredients.map(ingredientKey).sort().join('|') &&
          stored.every(item => item.name && item.unit && Number.isFinite(item.quantity))) {
          return recipe;
        }
        return { ...recipe, ingredients: graphIngredients };
      }
      return recipe;
    });
  }

  private async getSessionUserId(userId?: string): Promise<string> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }

    const { data, error } = await supabase.auth.getUser();
    if (error || !data?.user?.id) {
      throw new Error('Пользователь не авторизован');
    }

    if (userId && userId !== data.user.id) {
      throw new Error('[recipesService] Пользователь изменился. Повторите действие в текущем аккаунте.');
    }

    return data.user.id;
  }

  private mapRowToRecipe(row: any): Recipe {
    return {
      id: row.id,
      name: row.name,
      image: row.image ?? null,
      cookedYieldGrams: Number(row.yield_g) > 0 ? Number(row.yield_g) : null,
      totalCalories: Number(row.total_calories) || 0,
      totalProteins: Number(row.protein) || 0,
      totalFats: Number(row.fat) || 0,
      totalCarbs: Number(row.carbs) || 0,
      ingredients: Array.isArray(row.ingredients) ? row.ingredients : [],
      instructions: row.instructions ?? undefined,
      source: row.source ?? 'manual',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      userId: row.user_id,
    };
  }

  private calcTotals(ingredients: Recipe['ingredients']) {
    const totals = ingredients?.reduce(
      (sum, ing) => ({
        calories: sum.calories + (ing.calories || 0),
        proteins: sum.proteins + (ing.proteins || 0),
        fats: sum.fats + (ing.fats || 0),
        carbs: sum.carbs + (ing.carbs || 0),
      }),
      { calories: 0, proteins: 0, fats: 0, carbs: 0 }
    );

    if (totals && Object.values(totals).some((value) => !Number.isFinite(value))) {
      throw new Error('[recipesService] Recipe nutrition exceeds numeric range');
    }
    return totals ?? { calories: 0, proteins: 0, fats: 0, carbs: 0 };
  }

  async getAllRecipes(userId: string): Promise<Recipe[]> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }
    const sessionUserId = await this.getSessionUserId(userId);
    const { data, error } = await supabase
      .from('recipes')
      .select('*')
      .eq('user_id', sessionUserId)
      .order('created_at', { ascending: false })
      .limit(200);

    if (error) {
      throw error;
    }

    const recipes = (data || []).map((row) => this.mapRowToRecipe(row));
    const graph = await this.loadIngredientsFromGraph(recipes.map((recipe) => recipe.id));
    return this.applyGraphIngredients(recipes, graph);
  }

  async getRecipesByTab(tab: RecipeTab, userId?: string): Promise<Recipe[]> {
    if (!supabase) {
      return [];
    }

    if (!userId) {
      return [];
    }

    const sessionUserId = await this.getSessionUserId(userId);

    if (tab === 'my') {
      return this.getAllRecipes(sessionUserId);
    }

    if (tab === 'favorites') {
      const { data: links, error: favoritesError } = await supabase.from('favorite_recipes')
        .select('recipe_id').eq('user_id', sessionUserId);
      if (favoritesError) throw favoritesError;
      const ids = (links ?? []).map(row => row.recipe_id);
      await this.getSessionUserId(sessionUserId);
      if (ids.length === 0) {
        return [];
      }
      const { data, error: recipesError } = await supabase
        .from('recipes')
        .select('*')
        .eq('user_id', sessionUserId)
        .in('id', ids)
        .order('created_at', { ascending: false });

      if (recipesError) {
        throw recipesError;
      }

      const recipes = (data || []).map((row) => this.mapRowToRecipe(row));
      const graph = await this.loadIngredientsFromGraph(recipes.map((recipe) => recipe.id));
      return this.applyGraphIngredients(recipes, graph);
    }

    if (tab === 'collection') {
      const ids = await this.listOptionalRelationRecipeIds('recipe_collections', sessionUserId);
      if (ids.length === 0) {
        return [];
      }
      const { data, error: recipesError } = await supabase
        .from('recipes')
        .select('*')
        .in('id', ids)
        .order('created_at', { ascending: false });

      if (recipesError) {
        throw recipesError;
      }

      const recipes = (data || []).map((row) => this.mapRowToRecipe(row));
      const graph = await this.loadIngredientsFromGraph(recipes.map((recipe) => recipe.id));
      return this.applyGraphIngredients(recipes, graph);
    }

    return [];
  }

  async isRecipeFavorite(recipeId: string, userId: string): Promise<boolean> {
    if (!supabase) throw new Error('recipe_auth_required');
    const owner = await this.getSessionUserId(userId);
    const { data, error } = await supabase.from('favorite_recipes').select('recipe_id')
      .eq('user_id', owner).eq('recipe_id', recipeId).maybeSingle();
    if (error) throw error;
    if (data !== null && data?.recipe_id !== recipeId) throw new Error('recipe_favorite_unconfirmed');
    await this.getSessionUserId(owner);
    return data !== null;
  }

  async addToFavorites(recipeId: string, userId: string): Promise<void> {
    if (!supabase) throw new Error('recipe_auth_required');
    const owner = await this.getSessionUserId(userId);
    const { error } = await supabase.from('favorite_recipes')
      .upsert({ user_id: owner, recipe_id: recipeId }, { onConflict: 'user_id,recipe_id', ignoreDuplicates: true });
    if (error) throw error;
    if (!(await this.isRecipeFavorite(recipeId, owner))) throw new Error('recipe_favorite_unconfirmed');
  }

  async removeFromFavorites(recipeId: string, userId: string): Promise<void> {
    if (!supabase) throw new Error('recipe_auth_required');
    const owner = await this.getSessionUserId(userId);
    const { error } = await supabase.from('favorite_recipes').delete()
      .eq('user_id', owner).eq('recipe_id', recipeId);
    if (error) throw error;
    if (await this.isRecipeFavorite(recipeId, owner)) throw new Error('recipe_favorite_unconfirmed');
  }

  async addToCollection(recipeId: string, userId: string): Promise<void> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }
    const sessionUserId = await this.getSessionUserId(userId);
    const { error } = await supabase
      .from('recipe_collections')
      .upsert({ user_id: sessionUserId, recipe_id: recipeId }, { onConflict: 'user_id,recipe_id' });
    if (error) {
      throw error;
    }
  }

  async removeFromCollection(recipeId: string, userId: string): Promise<void> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }
    const sessionUserId = await this.getSessionUserId(userId);
    const { error } = await supabase
      .from('recipe_collections')
      .delete()
      .eq('user_id', sessionUserId)
      .eq('recipe_id', recipeId);
    if (error) {
      throw error;
    }
  }

  private async saveNewRecipe(recipe: Recipe): Promise<Recipe> {
    if (!supabase || !recipe.userId) throw new Error('recipe_auth_required');
    const sessionUserId = await this.getSessionUserId(recipe.userId);
    const ingredients = await prepareRecipeIngredients(recipe.ingredients, sessionUserId);
    const args = { p_name: recipe.name.trim(), p_ingredients: ingredients };
    const attempt = await beginPersonalRecipeAttempt(sessionUserId, 'recipe', args);
    await this.getSessionUserId(sessionUserId);

    const { data, error } = await supabase.rpc('save_personal_recipe_v1', { p_attempt_id: attempt.id, ...args });
    if (error) throw error;
    if (!data?.id || data.user_id !== sessionUserId) throw new Error('recipe_save_unconfirmed');
    await this.getSessionUserId(sessionUserId);
    attempt.complete();
    const saved = this.mapRowToRecipe(data);

    void trackEvent({ name: 'save_recipe', userId: sessionUserId,
      metadata: { recipe_id: saved.id, source: recipe.source ?? 'manual' } });
    void aiMealPlansService.markMealPlansOutdated(sessionUserId).catch(error =>
      console.warn('[recipesService] Could not mark meal plans outdated after save:', error));
    return saved;
  }

  async saveCookedYield(recipe: Recipe, grams: number | null): Promise<Recipe> {
    if (!supabase || !recipe.userId) throw new Error('recipe_auth_required');
    const owner = await this.getSessionUserId(recipe.userId);
    const { data, error } = await supabase.rpc('set_personal_recipe_yield_v1', {
      p_recipe_id: recipe.id, p_expected_updated_at: recipe.updatedAt, p_yield_g: grams,
    });
    if (error) throw error;
    if (data?.id !== recipe.id || data.user_id !== owner) throw new Error('recipe_save_unconfirmed');
    await this.getSessionUserId(owner);
    return this.mapRowToRecipe(data);
  }

  async createMixedRecipeFromMeal(input: {
    name: string;
    note?: string;
    userId: string;
    day: string;
    mealType: NativeManualDiaryRowV1['mealType'];
    gramRows: readonly MealEntry[];
    nativeRows: readonly NativeManualDiaryRowV1[];
  }): Promise<Recipe> {
    if (!supabase || !input.nativeRows.length) throw new Error('recipe_invalid_content');
    const owner = await this.getSessionUserId(input.userId);
    if (input.nativeRows.some(row => row.date !== input.day || row.mealType !== input.mealType ||
        row.snapshot.ownerId !== owner)) throw new Error('recipe_meal_changed');
    // Sort into a stable order so even a refresh doesn't turn a retry into a second save.
    const gramRows = [...input.gramRows].sort((a,b) => a.id.localeCompare(b.id));
    const nativeRows = [...input.nativeRows].sort((a,b) => a.id.localeCompare(b.id));
    const args = { p_name: input.name.trim(), p_day: input.day, p_meal_type: input.mealType,
      p_gram_ids: gramRows.map(row => row.id), p_gram_amounts: gramRows.map(row => row.weight),
      p_native_ids: nativeRows.map(row => row.id), p_native_amounts: nativeRows.map(row => row.snapshot.amount) };
    const attempt = await beginPersonalRecipeAttempt(owner, 'mixed_meal_snapshot_v1', args);
    await this.getSessionUserId(owner);
    const { data, error } = await supabase.rpc('save_mixed_meal_recipe_v1', { p_attempt_id: attempt.id, ...args });
    if (error) throw error;
    if (!data?.id || data.user_id !== owner || data.ingredients?.length !== gramRows.length + nativeRows.length) {
      throw new Error('recipe_save_unconfirmed');
    }
    await this.getSessionUserId(owner);
    if (input.note?.trim()) await recipeNotesService.saveNote(owner, data.id, input.note);
    await this.getSessionUserId(owner);
    attempt.complete();
    return this.mapRowToRecipe(data);
  }

  async createRecipeFromMeal(data: {
    name: string;
    note?: string;
    mealEntries: Array<{
      foodId: string;
      food: {
        id: string;
        name: string;
        canonical_food_id?: string | null;
      };
      weight: number;
      calories: number;
      displayAmount?: number;
      displayUnit?: string;
      protein: number;
      fat: number;
      carbs: number;
    }>;
    userId: string;
  }): Promise<Recipe> {
    const ingredients = data.mealEntries.map((entry) => ({
      name: entry.food.name,
      canonical_food_id: entry.food.canonical_food_id ?? null,
      quantity: entry.displayAmount ?? entry.weight,
      unit: entry.displayUnit ?? 'г',
      grams: entry.weight,
      calories: entry.calories,
      proteins: entry.protein,
      fats: entry.fat,
      carbs: entry.carbs,
    }));

    const totals = this.calcTotals(ingredients);

    const recipe: Recipe = {
      id: '',
      name: data.name,
      image: null,
      totalCalories: totals.calories,
      totalProteins: totals.proteins,
      totalFats: totals.fats,
      totalCarbs: totals.carbs,
      ingredients,
      instructions: data.note || undefined,
      source: 'meal',
      userId: data.userId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const savedRecipe = await this.saveNewRecipe(recipe);
    if (data.note?.trim()) {
      try {
        await recipeNotesService.saveNote(data.userId, savedRecipe.id, data.note);
      } catch (error) {
        console.warn('[recipesService] Recipe saved, but note persistence failed:', error);
      }
    }

    return savedRecipe;
  }

  async createRecipeFromAnalyzer(data: {
    name: string;
    image?: string | null;
    totalCalories: number;
    totalProteins: number;
    totalFats: number;
    totalCarbs: number;
    ingredients: Array<{
      name: string;
      canonical_food_id?: string | null;
      quantity: number;
      unit: string;
      grams: number;
      calories: number;
      proteins: number;
      fats: number;
      carbs: number;
      display_amount?: string | null;
      display_unit?: string | null;
    }>;
    userId: string;
  }): Promise<Recipe> {
    const recipe: Recipe = {
      id: '',
      name: data.name,
      image: data.image || null,
      totalCalories: data.totalCalories,
      totalProteins: data.totalProteins,
      totalFats: data.totalFats,
      totalCarbs: data.totalCarbs,
      ingredients: data.ingredients,
      source: 'recipe_analyzer',
      userId: data.userId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    return this.saveNewRecipe(recipe);
  }

  async deleteRecipe(recipeId: string, userId: string): Promise<void> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }
    const sessionUserId = await this.getSessionUserId(userId);
    const { error } = await supabase
      .from('recipes')
      .delete()
      .eq('id', recipeId)
      .eq('user_id', sessionUserId);

    if (error) {
      throw error;
    }

    try {
      await aiMealPlansService.markMealPlansOutdated(sessionUserId);
    } catch (error) {
      console.error('[recipesService] Error marking AI meal plans outdated:', error);
    }
  }

  async requestMealPlan(
    userId: string,
    context: { goals?: { calories: number; protein: number; fat: number; carbs: number } | null; preferences?: Record<string, unknown> } = {}
  ): Promise<void> {
    const sessionUserId = await this.getSessionUserId(userId);
    await aiMealPlansService.queueMealPlan(sessionUserId, {
      goals: context.goals ?? null,
      preferences: context.preferences ?? undefined,
    });
  }

  async getRecipeById(recipeId: string, userId: string): Promise<Recipe | null> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }
    const sessionUserId = await this.getSessionUserId(userId);
    const { data, error } = await supabase
      .from('recipes')
      .select('*')
      .eq('id', recipeId)
      .eq('user_id', sessionUserId)
      .maybeSingle();

    if (error) throw error;
    if (!data) return null;

    const recipe = this.mapRowToRecipe(data);
    const graph = await this.loadIngredientsFromGraph([recipe.id]);
    const withGraph = this.applyGraphIngredients([recipe], graph);
    return withGraph[0] ?? recipe;
  }
}

export const recipesService = new RecipesService();
