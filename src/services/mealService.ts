import { canAccessPrivateDeviceCache } from './privateDeviceCache';
import { recentFoodsFromDiary, type RecentFood } from '../utils/recentDiaryFoods';
import { privateOperationDiagnostics } from '../utils/privateOperationDiagnostics';
import { DIARY_OPTIONAL_WAIT_MS, readDiaryOptional } from '../utils/diaryOptionalRead';
import { applyDayMetadata, legacyMetadata, metadataFields, parseDayMetadata, parseMetadataCell, type DayMetadata, type MetadataField, type MetadataValue } from './diaryDayMetadata';
import { DailyMeals, MealEntry, Food } from '../types';
import type { Recipe } from '../types/recipe';
import { trackEvent } from './analyticsService';
import { supabase } from '../lib/supabaseClient';
import { mealEntryNotesService } from './mealEntryNotesService';
import { aiRecommendationsService, DayAnalysisContext } from './aiRecommendationsService';
import { foodIngestionService } from './foodIngestionService';
import { goalService } from './goalService';
import { userStateService } from './userStateService';
import { coachRuntime } from './coachRuntime';
import { getLocalDayKey } from '../utils/dayKey';
import {
  buildDiaryInsertPayload,
  createDiaryBasket,
  copyDiaryEntries,
  type DiaryBasketRepository,
  DiaryCreateService,
  DiaryCreateServiceError,
  parseDiaryNutrient,
  type CreateDiaryEntryRequest,
  type DiaryEntryRecord,
  type DiaryFoodRecord,
  type DiaryInsertPayload,
} from './diaryCreateService';

const DIARY_ENTRY_COLUMNS = 'id,user_id,date,meal_type,canonical_food_id,product_name,weight,calories,protein,fat,carbs,fiber,idempotency_key,created_at,base_unit,display_unit,display_amount';

export type MealSyncStatus = 'synced' | 'local_only' | 'failed';

const nullableNumber = (value: number | undefined | null): number | null => {
  if (value === null || value === undefined) return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
};

export const diaryDayMetadataSyncEnabled = import.meta.env?.VITE_DIARY_DAY_METADATA_SYNC === 'true';

type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';

class MealService {
  private readonly MEALS_STORAGE_KEY = 'potok_daily_meals';
  private readonly FOOD_DIARY_SYNC_CHANNEL = 'potok';
  private readonly FOOD_DIARY_SYNC_STORAGE_KEY = 'potok_food_diary_changed';
  private syncStatusByDate = new Map<string, MealSyncStatus>();
  private syncGeneration = 0;
  private dayMetadata = new Map<string, DayMetadata>();

  // If DB missing unique index for idempotency upsert, warn once
  private idempotencyIndexWarned = false;
  private upsertErrorLogged = false;

  private isAuthGuardError(error: unknown): boolean {
    if (!(error instanceof Error)) return false;
    return error.message === 'auth_required' || error.message === 'auth_mismatch';
  }

  private isValidUUID(value: string | null | undefined): boolean {
    if (!value) return false;
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
  }

  private async withRetry<T>(fn: () => Promise<T>, attempts = 2, delayMs = 200): Promise<T> {
    let lastError: any;
    const generation = this.syncGeneration;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      if (generation !== this.syncGeneration) {
        throw new Error('sync_reset');
      }
      try {
        return await fn();
      } catch (error: any) {
        lastError = error;
        if (this.isAuthGuardError(error)) {
          throw error;
        }
        // If this is a schema-related error, do not retry and return error payload for graceful fallback
        try {
          const { isSchemaError } = await import('./dbUtils');
          if (isSchemaError(error)) {
            // warn once that schema is out-of-sync and return an object shaped like Supabase response
            if (!this.idempotencyIndexWarned && (String(error.message ?? '').toLowerCase().includes('no unique') || String(error.message ?? '').toLowerCase().includes('no unique or exclusion'))) {
              console.warn('[mealService] Missing unique index for upsert detected — apply migration phase8_food_upsert_indexes.sql');
              this.idempotencyIndexWarned = true;
            }
            // return a Supabase-like response object with error to allow callers to fallback
            return { data: null, error } as unknown as T;
          }
        } catch (e) {
          // ignore import errors
        }
        if (attempt === attempts) break;
        await new Promise((resolve) => setTimeout(resolve, delayMs * attempt));
      }
    }
    throw lastError;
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
      throw new Error('Аккаунт изменился. Откройте раздел снова.');
    }

    return data.user.id;
  }

  private async requireSessionUser(expectedUserId: string): Promise<string> {
    if (!supabase) {
      throw new Error('auth_required');
    }

    const { data, error } = await supabase.auth.getUser();
    const sessionUserId = data?.user?.id ?? null;
    if (error || !sessionUserId) {
      throw new Error('auth_required');
    }

    if (sessionUserId !== expectedUserId) {
      throw new Error('auth_mismatch');
    }

    return sessionUserId;
  }

  resetSyncStateForAuthChange(): void {
    this.syncGeneration += 1;
    this.syncStatusByDate.clear();
    this.dayMetadata.clear();
    this.idempotencyIndexWarned = false;
    this.upsertErrorLogged = false;
  }

  private getSyncStatusKey(userId: string, date: string): string {
    return `${userId}:${date}`;
  }

  private setSyncStatus(userId: string, date: string, status: MealSyncStatus): void {
    this.syncStatusByDate.set(this.getSyncStatusKey(userId, date), status);
  }

  getSyncStatus(userId: string, date: string): MealSyncStatus {
    return this.syncStatusByDate.get(this.getSyncStatusKey(userId, date)) ?? 'synced';
  }

  private buildIdempotencyKey(date: string, mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack', foodId?: string): string {
    const safeFoodId = foodId || 'unknown';
    return `${date}:${mealType}:${safeFoodId}`;
  }

  private normalizeIdempotencyKey(
    value: unknown,
    date: string,
    mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack',
    foodId?: string
  ): string {
    const raw = typeof value === 'string' ? value.trim() : '';
    return raw.length > 0 ? raw : this.buildIdempotencyKey(date, mealType, foodId);
  }

  private logUpsertErrorOnce(error: unknown): void {
    if (this.upsertErrorLogged) return;
    this.upsertErrorLogged = true;
    console.warn('[mealService] Supabase upsert error:', privateOperationDiagnostics(error));
  }

  private publishFoodDiaryChanged(payload: { userId: string; date: string }): void {
    const message = {
      type: 'food_diary_changed',
      userId: payload.userId,
      date: payload.date,
      ts: Date.now(),
    };

    if (typeof window === 'undefined') return;

    try {
      if (typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel(this.FOOD_DIARY_SYNC_CHANNEL);
        channel.postMessage(message);
        channel.close();
        return;
      }
    } catch {
      // fallback to storage event
    }

    try {
      localStorage.setItem(this.FOOD_DIARY_SYNC_STORAGE_KEY, JSON.stringify(message));
      localStorage.removeItem(this.FOOD_DIARY_SYNC_STORAGE_KEY);
    } catch {
      // ignore sync publish errors
    }
  }

  // Единый нормализатор Supabase entry → MealEntry
  // Гарантирует строгую типизацию и полный объект Food
  private resolveCanonicalFoodId(entry: {
    canonicalFoodId?: string | null;
    canonical_food_id?: string | null;
    foodId?: string | null;
    food_id?: string | null;
    food?: { id?: string | null; canonical_food_id?: string | null } | null;
  }): string | null {
    const candidates = [
      entry.canonicalFoodId,
      entry.canonical_food_id,
      entry.food?.canonical_food_id ?? null,
      entry.foodId,
      entry.food_id,
      entry.food?.id ?? null,
    ];
    for (const candidate of candidates) {
      if (this.isValidUUID(candidate ?? null)) {
        return candidate ?? null;
      }
    }
    return null;
  }

  private isCanonicalDiaryEntry(entry: MealEntry): boolean {
    return !entry.recipeId;
  }

  private toDiaryCreateRequest(
    userId: string,
    date: string,
    mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack',
    entry: MealEntry
  ): CreateDiaryEntryRequest {
    const canonicalFoodId = this.resolveCanonicalFoodId(entry);
    if (!canonicalFoodId || !this.isValidUUID(canonicalFoodId)) {
      throw new DiaryCreateServiceError('resolver_not_resolved', 'canonical_food_id is required for canonical diary create');
    }

    return {
      user_id: userId,
      date,
      meal_type: mealType,
      weight_g: Number(entry.weight) || 0,
      product_name: (entry.food?.name || 'Unknown').trim() || 'Unknown',
      resolver: {
        status: 'resolved',
        canonical_food_id: canonicalFoodId,
        matched_by: 'manual_choice',
        confidence: 1,
      },
      idempotency_key: this.normalizeIdempotencyKey(entry.idempotencyKey, date, mealType, entry.foodId),
      base_unit: (entry.baseUnit ?? 'г') as 'g' | 'г',
      display_unit: entry.displayUnit ?? entry.baseUnit ?? 'г',
      display_amount: Number(entry.displayAmount ?? entry.weight) || 0,
      calories: entry.calories,
      protein: entry.protein,
      fat: entry.fat,
      carbs: entry.carbs,
      fiber: nullableNumber(entry.food?.fiber),
    };
  }

  private async createDiaryEntryWithEnforcement(
    authUserId: string,
    request: CreateDiaryEntryRequest
  ): Promise<{ entry: DiaryEntryRecord; idempotent_replay: boolean }> {
    const { diaryRepo, foodsRepo } = this.getDiaryRepositories();
    const service = new DiaryCreateService({ diaryRepo, foodsRepo });
    return service.create(authUserId, request);
  }

  private getDiaryRepositories() {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }
    const sb = supabase;

    return {
      diaryRepo: {
        findByUserAndIdempotencyKey: async (userId: string, idempotencyKey: string): Promise<DiaryEntryRecord | null> => {
          const { data, error } = await sb
            .from('food_diary_entries')
            .select(DIARY_ENTRY_COLUMNS)
            .eq('user_id', userId)
            .eq('idempotency_key', idempotencyKey)
            .maybeSingle();

          if (error) throw error;
          return (data as DiaryEntryRecord | null) ?? null;
        },
        insert: async (payload: DiaryInsertPayload): Promise<DiaryEntryRecord> => {
          const { data, error } = await sb
            .from('food_diary_entries')
            .insert(payload)
            .select(DIARY_ENTRY_COLUMNS)
            .single();

          if (error) throw error;
          return data as DiaryEntryRecord;
        },
      },
      foodsRepo: {
        findById: async (foodId: string): Promise<DiaryFoodRecord | null> => {
          const { data, error } = await sb
            .from('foods')
            .select('id,canonical_food_id,source,created_by_user_id,calories,protein,fat,carbs,fiber')
            .eq('id', foodId)
            .maybeSingle();

          if (error) throw error;
          if (!data) return null;
          return {
            id: String(data.id),
            canonical_food_id: data.canonical_food_id ? String(data.canonical_food_id) : null,
            source: data.source as DiaryFoodRecord['source'],
            created_by_user_id: data.created_by_user_id ? String(data.created_by_user_id) : null,
            calories: parseDiaryNutrient(data.calories),
            protein: parseDiaryNutrient(data.protein),
            fat: parseDiaryNutrient(data.fat),
            carbs: parseDiaryNutrient(data.carbs),
            fiber: data.fiber == null ? null : parseDiaryNutrient(data.fiber),
          };
        },
      },
      supabase: sb,
    };
  }

  private async updateCanonicalDiaryEntryWithEnforcement(
    authUserId: string,
    entryId: string,
    request: CreateDiaryEntryRequest
  ): Promise<DiaryEntryRecord> {
    const { foodsRepo, supabase: sb } = this.getDiaryRepositories();
    const payload = await buildDiaryInsertPayload(authUserId, request, foodsRepo);
    const { data, error } = await sb
      .from('food_diary_entries')
      .update(payload)
      .eq('id', entryId)
      .eq('user_id', authUserId)
      .eq('date', request.date)
      .eq('meal_type', request.meal_type)
      .select(DIARY_ENTRY_COLUMNS)
      .single();

    if (error) throw error;
    return data as DiaryEntryRecord;
  }

  private async createRecipeDiaryEntry(
    authUserId: string,
    date: string,
    mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack',
    entry: MealEntry
  ): Promise<DiaryEntryRecord> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }

    const safeNumber = (value: number | undefined | null): number => {
      const num = Number(value);
      return isNaN(num) || !isFinite(num) ? 0 : Math.max(0, num);
    };

    const idempotencyKey = this.normalizeIdempotencyKey(entry.idempotencyKey, date, mealType, entry.foodId);
    const { data: existing, error: existingError } = await supabase
      .from('food_diary_entries')
      .select(DIARY_ENTRY_COLUMNS)
      .eq('user_id', authUserId)
      .eq('idempotency_key', idempotencyKey)
      .maybeSingle();

    if (existingError) throw existingError;
    if (existing) {
      const samePayload =
        existing.date === date &&
        existing.meal_type === mealType &&
        existing.canonical_food_id === null &&
        Number(existing.weight) === safeNumber(entry.weight) &&
        existing.product_name === ((entry.food?.name || 'Unknown').trim() || 'Unknown');
      if (!samePayload) {
        throw new DiaryCreateServiceError(
          'idempotency_conflict_payload_mismatch',
          'Existing idempotency key has a different payload'
        );
      }
      return existing as DiaryEntryRecord;
    }

    const payload = {
      user_id: authUserId,
      date,
      meal_type: mealType,
      canonical_food_id: null,
      product_name: (entry.food?.name || 'Unknown').trim() || 'Unknown',
      protein: safeNumber(entry.protein),
      fat: safeNumber(entry.fat),
      carbs: safeNumber(entry.carbs),
      fiber: safeNumber(entry.food?.fiber ?? 0),
      calories: safeNumber(entry.calories),
      weight: safeNumber(entry.weight),
      base_unit: entry.baseUnit ?? 'г',
      display_unit: entry.displayUnit ?? entry.baseUnit ?? 'г',
      display_amount: safeNumber(entry.displayAmount ?? entry.weight),
      idempotency_key: idempotencyKey,
    };

    const { data, error } = await supabase
      .from('food_diary_entries')
      .insert(payload)
      .select(DIARY_ENTRY_COLUMNS)
      .single();

    if (error) throw error;
    return data as DiaryEntryRecord;
  }

  private reconcileLocalDiaryEntry(
    userId: string,
    date: string,
    mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack',
    idempotencyKey: string,
    record: DiaryEntryRecord
  ): void {
    this.reconcileLocalDiaryEntries(userId, date, mealType, [{ record, idempotencyKey }]);
  }

  private reconcileLocalDiaryEntries(
    userId: string,
    date: string,
    mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack',
    entries: { record: DiaryEntryRecord; idempotencyKey: string }[],
  ): void {
    const meals = this.getMealsFromLocalStorage(userId, date) || this.createEmptyMeals(date);
    for (const { record, idempotencyKey } of entries) {
      const reconciled = this.mapSupabaseEntryToMealEntry(record);
      const index = meals[mealType].findIndex((entry) =>
        entry.id === reconciled.id || (idempotencyKey && entry.idempotencyKey === idempotencyKey)
      );
      if (index >= 0) {
        meals[mealType][index] = { ...meals[mealType][index], ...reconciled, idempotencyKey };
      } else {
        meals[mealType].push({ ...reconciled, idempotencyKey });
      }
    }

    const localSaved = this.saveMealsToLocalStorage(userId, meals);
    this.setSyncStatus(userId, date, localSaved ? 'synced' : 'failed');
    this.publishFoodDiaryChanged({ userId, date });
  }

  private mapSupabaseEntryToMealEntry(entry: any): MealEntry {
    if (!entry?.id) {
      throw new Error('Supabase entry without id');
    }

    const canonicalFoodId = this.resolveCanonicalFoodId({
      canonical_food_id: entry.canonical_food_id ?? null,
      food_id: entry.food_id ?? null,
    });
    const planFactEventId = typeof entry.idempotency_key === 'string' && entry.idempotency_key.startsWith('potok-stage-fact-v25:') && this.isValidUUID(entry.nutrition_event_id) ? String(entry.nutrition_event_id) : undefined;
    const planFactRecipe = !!planFactEventId && entry.weight === null && entry.base_unit === 'порция' && entry.display_unit === 'порция' && Number(entry.display_amount) === 1 && canonicalFoodId === null;
    const foodId = planFactRecipe ? 'plan-fact:' + entry.id : String(canonicalFoodId ?? entry.id);
    // The existing numeric view model uses 0 only for unknown weight; the
    // persisted recipe amount remains NULL and the diary displays one portion.
    const weight = Number(entry.weight ?? 0);
    const totalCalories = Number(entry.calories ?? 0);
    const totalProtein = Number(entry.protein ?? 0);
    const totalFat = Number(entry.fat ?? 0);
    const totalCarbs = Number(entry.carbs ?? 0);
    const per100Factor = weight > 0 ? 100 / weight : 0;

    const food: Food = {
      id: foodId,
      name: String(entry.product_name ?? 'Unknown'),
      name_original: undefined,
      barcode: null,
      calories: totalCalories * per100Factor,
      protein: totalProtein * per100Factor,
      fat: totalFat * per100Factor,
      carbs: totalCarbs * per100Factor,
      fiber: nullableNumber(entry.fiber) === null ? null : Number(entry.fiber) * per100Factor,
      unit: entry.base_unit ?? 'г',
      category: undefined,
      brand: null,
      source: 'user',
      canonical_food_id: canonicalFoodId,
      photo: null,
      aliases: undefined,
      autoFilled: undefined,
      popularity: undefined,
      createdAt: String(entry.created_at ?? new Date().toISOString()),
      updatedAt: String(entry.created_at ?? new Date().toISOString()),
    };

    return {
      id: String(entry.id),
      foodId: foodId,
      food,
      weight: weight,
      calories: totalCalories,
      protein: totalProtein,
      fat: totalFat,
      carbs: totalCarbs,
      baseUnit: entry.base_unit ?? 'г',
      displayUnit: entry.display_unit ?? 'г',
      displayAmount: Number(entry.display_amount ?? entry.weight ?? 0),
      idempotencyKey: entry.idempotency_key ?? undefined,
      canonicalFoodId,
      ...(planFactEventId?{planFactEventId,planFactRecipe}:{}),
    };
  }

  private assertMealEntryValid(entry: MealEntry): void {
    const values = [
      entry.weight,
      entry.calories,
      entry.protein,
      entry.fat,
      entry.carbs,
    ];
    const invalid = values.some((value) => !Number.isFinite(value) || value < 0);
    if (invalid) {
      throw new Error('[mealService] Invalid macro values in meal entry');
    }
    if (!entry.food?.name || entry.food.name.trim().length === 0) {
      throw new Error('[mealService] Invalid food name in meal entry');
    }
  }

  private buildDayAnalysisContext(meals: DailyMeals, goals?: Awaited<ReturnType<typeof goalService.getUserGoal>>): DayAnalysisContext {
    const sum = (entries: MealEntry[]) =>
      entries.reduce(
        (acc, entry) => ({
          calories: acc.calories + entry.calories,
          protein: acc.protein + entry.protein,
          fat: acc.fat + entry.fat,
          carbs: acc.carbs + entry.carbs,
          weight: acc.weight + entry.weight,
        }),
        { calories: 0, protein: 0, fat: 0, carbs: 0, weight: 0 }
      );

    const breakfast = sum(meals.breakfast);
    const lunch = sum(meals.lunch);
    const dinner = sum(meals.dinner);
    const snack = sum(meals.snack);

    return {
      date: meals.date,
      totals: {
        calories: breakfast.calories + lunch.calories + dinner.calories + snack.calories,
        protein: breakfast.protein + lunch.protein + dinner.protein + snack.protein,
        fat: breakfast.fat + lunch.fat + dinner.fat + snack.fat,
        carbs: breakfast.carbs + lunch.carbs + dinner.carbs + snack.carbs,
        weight: breakfast.weight + lunch.weight + dinner.weight + snack.weight,
      },
      meals: {
        breakfast: meals.breakfast.length,
        lunch: meals.lunch.length,
        dinner: meals.dinner.length,
        snack: meals.snack.length,
      },
      foods: [
        ...meals.breakfast,
        ...meals.lunch,
        ...meals.dinner,
        ...meals.snack,
      ].map((entry) => {
        const canonicalFoodId = this.resolveCanonicalFoodId(entry);
        return {
          canonical_food_id: canonicalFoodId,
          name: entry.food?.name ?? entry.foodId,
          grams: entry.weight,
          calories: entry.calories,
          protein: entry.protein,
          fat: entry.fat,
          carbs: entry.carbs,
        };
      }),
      goals: goals ? {
        calories: goals.calories,
        protein: goals.protein,
        fat: goals.fat,
        carbs: goals.carbs,
      } : null,
    };
  }

  async closeDay(userId: string, date: string): Promise<void> {
    const meals = await this.getFoodDiaryByDate(userId, date);
    const goals = await goalService.getUserGoal(userId);
    const periodEnd = date;
    const [year, month, day] = date.split('-').map(Number);
    const periodStartDate = new Date(year, month - 1, day);
    periodStartDate.setDate(periodStartDate.getDate() - 29);
    const periodStart = getLocalDayKey(periodStartDate);
    const userState = await userStateService.buildState(userId, { fromDate: periodStart, toDate: periodEnd });
    const context = this.buildDayAnalysisContext(meals, goals);
    const totals = this.calculateDayTotals(meals);
    const foodIds = Array.from(
      new Set((context.foods || []).map((item) => item.canonical_food_id).filter(Boolean))
    ) as string[];
    const confidenceMin = await foodIngestionService.getMinConfidence(foodIds);
    const blockAi = await foodIngestionService.shouldBlockAiForLowConfidence(foodIds);
    if (blockAi) {
      await aiRecommendationsService.queueDayRecommendation(userId, {
        ...context,
        user_state: userState,
        confidence_min: confidenceMin ?? undefined,
        confidence_blocked: true,
      } as any);
      return;
    }
    await aiRecommendationsService.queueDayRecommendation(userId, { ...context, user_state: userState } as any);

    if (goals?.calories && totals.calories > goals.calories) {
      await coachRuntime.handleUserEvent(
        {
          type: 'CalorieOverTarget',
          timestamp: new Date().toISOString(),
          payload: { date, calories: totals.calories, goal: goals.calories },
          confidence: 0.7,
          safetyClass: 'normal',
          trustImpact: 0,
        },
        {
          screen: 'Today',
          userMode: 'Manual',
          subscriptionState: 'Free',
        }
      );
    }

    if (goals?.protein && totals.protein < goals.protein) {
      await coachRuntime.handleUserEvent(
        {
          type: 'ProteinBelowTarget',
          timestamp: new Date().toISOString(),
          payload: { date, protein: totals.protein, goal: goals.protein },
          confidence: 0.7,
          safetyClass: 'normal',
          trustImpact: 0,
        },
        {
          screen: 'Today',
          userMode: 'Manual',
          subscriptionState: 'Free',
        }
      );
    }
  }

  async reopenDay(userId: string, date: string): Promise<DailyMeals> {
    const meals = await this.getFoodDiaryByDate(userId, date);
    try {
      await aiRecommendationsService.markDayRecommendationOutdated(userId, date);
    } catch (error) {
      console.error('[mealService] Error marking AI recommendation outdated on reopen:', privateOperationDiagnostics(error));
    }
    return meals;
  }

  // Get meals for a specific date from Supabase (primary source)
  /** Owner-only minimal diary read for rebuilding recent products on a new install. */
  async getRecentConfirmedFoods(userId: string): Promise<RecentFood[]> {
    if (!supabase || !canAccessPrivateDeviceCache(userId)) throw new Error('auth_required');
    const generation = this.syncGeneration;
    const owner = await this.requireSessionUser(userId);
    this.assertSyncGeneration(generation);
    const columns = 'user_id,canonical_food_id,product_name,weight,created_at';
    const read = (includePlanned: boolean) => supabase!
      .from('food_diary_entries')
      .select(includePlanned ? columns + ',planned' : columns)
      .eq('user_id', owner)
      .not('canonical_food_id', 'is', null)
      .lte('date', getLocalDayKey())
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(200);
    let response = await read(true);
    // Historical schemas may omit planned entirely, as supported by diary copy.
    if (response.error?.code === '42703' || response.error?.code === 'PGRST204') {
      this.assertSyncGeneration(generation);
      response = await read(false);
    }
    if (response.error) throw response.error;
    await this.requireSessionUser(owner);
    this.assertSyncGeneration(generation);
    if (!canAccessPrivateDeviceCache(owner)) throw new Error('auth_mismatch');
    return recentFoodsFromDiary((response.data ?? []) as unknown as Parameters<typeof recentFoodsFromDiary>[0], owner);
  }

  async getFoodDiaryByDate(userId: string, date: string, options: { strict?: boolean; optionalEntryNotes?: boolean } = {}): Promise<DailyMeals> {
    // Если в localStorage нет, загружаем из Supabase
    const meals = this.createEmptyMeals(date);
    const generation = this.syncGeneration;

    if (!supabase) {
      if (options.strict) throw new Error('auth_required');
      console.warn('[mealService] Supabase not available, returning empty meals');
      return meals;
    }

    try {
      const sessionUserId = options.strict ? await this.requireSessionUser(userId) : await this.getSessionUserId(userId);
      const { data, error } = await supabase
        .from('food_diary_entries')
        .select('*')
        .eq('user_id', sessionUserId)
        .eq('date', date)
        .order('meal_type', { ascending: true })
        .order('created_at', { ascending: true });

      if (error) {
        if (options.strict) throw error;
        console.error('[mealService] Supabase error:', privateOperationDiagnostics(error));
        return meals;
      }

      if (data && data.length > 0) {
        // Определяем тип даты для фильтрации
        const isPast = this.isPastDate(date);
        const isFuture = this.isFutureDate(date);
        
        // Group by meal_type
        data.forEach((entry) => {
          // Фильтруем данные по planned в зависимости от типа даты
          const entryPlanned = (entry as any).planned || false;
          
          // Для прошлых дат показываем только planned = false
          if (isPast && entryPlanned) {
            return; // Пропускаем планируемые записи для прошлых дат
          }
          
          // Для будущих дат показываем только planned = true
          const mealEntry = this.mapSupabaseEntryToMealEntry(entry);
          if (isFuture && !entryPlanned && !mealEntry.planFactEventId) {
            return; // Confirmed menu facts use the plan's saved civil timezone.
          }

          if (entry.meal_type === 'breakfast') meals.breakfast.push(mealEntry);
          else if (entry.meal_type === 'lunch') meals.lunch.push(mealEntry);
          else if (entry.meal_type === 'dinner') meals.dinner.push(mealEntry);
          else if (entry.meal_type === 'snack') meals.snack.push(mealEntry);
        });

        // Загружаем заметки для всех записей
        const allEntryIds = [
          ...meals.breakfast.map(e => e.id),
          ...meals.lunch.map(e => e.id),
          ...meals.dinner.map(e => e.id),
          ...meals.snack.map(e => e.id),
        ];

        if (allEntryIds.length > 0) {
          try {
            const readNotes = () => mealEntryNotesService.getNotesByEntryIds(sessionUserId, allEntryIds, { strict: options.strict });
            const notes = options.optionalEntryNotes
              ? await readDiaryOptional(readNotes, DIARY_OPTIONAL_WAIT_MS)
              : { available: true as const, value: await readNotes() };
            // Only reuse optional note text for the same owner, date and entry ID.
            const cached = !notes.available ? this.getMealsFromLocalStorage(sessionUserId, date) : null;
            const cachedNotes = new Map((cached
              ? [...cached.breakfast, ...cached.lunch, ...cached.dinner, ...cached.snack] : [])
              .map(entry => [entry.id, entry.note]));
            if (!notes.available) meals.entryNotesUnavailable = true;
            const assignNote = (entry: MealEntry) => {
              entry.note = (notes.available ? notes.value[entry.id] : cachedNotes.get(entry.id)) ?? null;
            };

            meals.breakfast.forEach(assignNote);
            meals.lunch.forEach(assignNote);
            meals.dinner.forEach(assignNote);
            meals.snack.forEach(assignNote);
          } catch (error) {
            if (options.strict) throw error;
            console.error('[mealService] Error loading notes:', privateOperationDiagnostics(error));
            // Продолжаем работу без заметок
          }
        }
      }

      // Only the interactive diary reads optional day metadata; totals and historical
      // readers do not depend on it.
      if (diaryDayMetadataSyncEnabled && options.optionalEntryNotes) {
        const optional = await readDiaryOptional(
          () => this.refreshDayMetadata(sessionUserId, date, generation),
          DIARY_OPTIONAL_WAIT_MS,
        );
        this.assertSyncGeneration(generation);
        if (!optional.available) meals.dayMetadataUnavailable = true;
      }
      if (options.strict) this.assertSyncGeneration(generation);
      // Read local state after remote awaits so a refresh cannot erase a change
      // made while it was in flight.
      const local = this.getMealsFromLocalStorage(sessionUserId, date);
      if (local) {
        meals.water = typeof local.water === 'number' ? local.water : meals.water;
        meals.notes = { ...meals.notes, ...local.notes };
      }
      if (diaryDayMetadataSyncEnabled) {
        applyDayMetadata(meals, this.dayMetadata.get(this.getSyncStatusKey(sessionUserId, date)) ?? {});
      }
      this.saveMealsToLocalStorage(sessionUserId, meals);

      return meals;
    } catch (err) {
      if (options.strict) throw err;
      console.error('[mealService] Supabase connection error:', privateOperationDiagnostics(err));
      return meals;
    }
  }

  acceptSavedRecipePortion(owner: string, date: string, mealType: MealType, record: DiaryEntryRecord): void {
    this.reconcileLocalDiaryEntry(owner, date, mealType, record.idempotency_key ?? '', record);
  }

  // Get meals for a specific date (with Supabase integration and localStorage fallback)
  async getMealsForDate(userId: string, date: string): Promise<DailyMeals> {
    // Приоритет: localStorage для мгновенного UI
    const local = this.getMealsFromLocalStorage(userId, date);
    if (local) return local;

    // Fallback: Supabase (если доступен)
    if (supabase) {
      try {
        return await this.getFoodDiaryByDate(userId, date);
      } catch (err) {
        console.error('[mealService] Error loading from Supabase:', privateOperationDiagnostics(err));
      }
    }

    // Совсем fallback: пустая структура
    return this.createEmptyMeals(date);
  }


  // Check if date is in the future (for planned field)
  private isFutureDate(date: string): boolean {
    const today = getLocalDayKey();
    return date > today;
  }

  // Check if date is in the past (more than today)
  private isPastDate(date: string): boolean {
    const today = getLocalDayKey();
    return date < today;
  }

  // Save meals for a specific date (with Supabase integration)
  async saveMealsForDate(userId: string, meals: DailyMeals): Promise<void> {
    // Always persist local snapshot for manual flow resilience
    const localSaved = this.saveMealsToLocalStorage(userId, meals);
    if (!localSaved) {
      this.setSyncStatus(userId, meals.date, 'failed');
    }

    try {
      // Try to save to Supabase
      if (supabase) {
        try {
        await this.requireSessionUser(userId);
        const sessionUserId = userId;
        // Подсчитываем общее количество записей
        const totalEntries = 
          meals.breakfast.length + 
          meals.lunch.length + 
          meals.dinner.length + 
          meals.snack.length;

        // Если нет записей о еде, только удаляем старые записи (если есть)
        if (totalEntries === 0) {
          await this.withRetry(async () =>
            await supabase!
              .from('food_diary_entries')
              .delete()
              .eq('user_id', sessionUserId)
              .eq('date', meals.date)
          );
          this.saveMealsToLocalStorage(sessionUserId, meals);
          try {
            await aiRecommendationsService.markDayRecommendationOutdated(sessionUserId, meals.date);
          } catch (error) {
            console.error('[mealService] Error marking AI recommendation outdated:', privateOperationDiagnostics(error));
          }
          this.setSyncStatus(userId, meals.date, 'synced');
          return;
        }

        // Insert all entries (без поля planned, т.к. в БД его может не быть)
        // Валидация и нормализация числовых значений
        const safeNumber = (value: number | undefined | null): number => {
          const num = Number(value);
          return isNaN(num) || !isFinite(num) ? 0 : Math.max(0, num);
        };

        const baseEntry = (entry: MealEntry, mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack') => {
          const canonicalFoodId = this.resolveCanonicalFoodId(entry);
          return {
            user_id: sessionUserId,
            date: meals.date,
            meal_type: mealType,
            product_name: (entry.food?.name || 'Unknown').trim() || 'Unknown',
            protein: safeNumber(entry.protein),
            fat: safeNumber(entry.fat),
            carbs: safeNumber(entry.carbs),
            fiber: safeNumber(entry.food?.fiber ?? 0),
            calories: safeNumber(entry.calories),
            weight: safeNumber(entry.weight),
            base_unit: entry.baseUnit ?? 'г',
            display_unit: entry.displayUnit ?? entry.baseUnit ?? 'г',
            display_amount: safeNumber(entry.displayAmount ?? entry.weight),
            canonical_food_id: canonicalFoodId,
            idempotency_key: this.normalizeIdempotencyKey(entry.idempotencyKey, meals.date, mealType, entry.foodId),
          };
        };

        const entriesToInsert = [
          ...meals.breakfast.map((entry) => baseEntry(entry, 'breakfast')),
          ...meals.lunch.map((entry) => baseEntry(entry, 'lunch')),
          ...meals.dinner.map((entry) => baseEntry(entry, 'dinner')),
          ...meals.snack.map((entry) => baseEntry(entry, 'snack')),
        ];
        const hasCanonicalOrRecipeEntries =
          [...meals.breakfast, ...meals.lunch, ...meals.dinner, ...meals.snack].some(
            (entry) => this.isCanonicalDiaryEntry(entry) || Boolean(entry.recipeId) || Boolean(entry.planFactEventId)
          );
        const entryIds = [
          ...meals.breakfast.map((entry) => entry.id),
          ...meals.lunch.map((entry) => entry.id),
          ...meals.dinner.map((entry) => entry.id),
          ...meals.snack.map((entry) => entry.id),
        ].filter((id): id is string => Boolean(id));

        // Валидация инвариантов
        [...meals.breakfast, ...meals.lunch, ...meals.dinner, ...meals.snack].forEach((entry) =>
          this.assertMealEntryValid(entry)
        );

        if (hasCanonicalOrRecipeEntries) {
          console.warn('[mealService] saveMealsForDate skipped: canonical/recipe diary entries must use dedicated write paths');
          this.setSyncStatus(userId, meals.date, localSaved ? 'local_only' : 'failed');
          return;
        }

        if (entriesToInsert.length > 0) {
          const validEntries = entriesToInsert.filter((entry) => {
            const isValid =
              entry.user_id &&
              entry.date &&
              entry.meal_type &&
              entry.product_name &&
              entry.product_name.trim() !== '' &&
              typeof entry.protein === 'number' &&
              typeof entry.fat === 'number' &&
              typeof entry.carbs === 'number' &&
              typeof entry.calories === 'number' &&
              typeof entry.weight === 'number' &&
              entry.idempotency_key;

            if (!isValid) {
              console.warn('[mealService] Invalid entry skipped');
            }
            return isValid;
          });

          if (validEntries.length === 0) {
            console.warn('[mealService] No valid entries to insert after validation');
            this.setSyncStatus(userId, meals.date, localSaved ? 'local_only' : 'failed');
            return;
          }

          const incomingKeys = new Set(validEntries.map((entry) => entry.idempotency_key));
          const incomingIds = new Set(entryIds);

          const { data: existingRows, error: existingError } = await this.withRetry(async () =>
            await supabase!
              .from('food_diary_entries')
              .select('id,idempotency_key')
              .eq('user_id', sessionUserId)
              .eq('date', meals.date)
          );

          if (existingError) {
            console.warn('[mealService] Failed to load existing entries:', privateOperationDiagnostics(existingError));
          }

          const staleKeys: string[] = [];
          const staleIds: string[] = [];

          (existingRows ?? []).forEach((row: { id?: string; idempotency_key?: string | null }) => {
            const rowKey = row.idempotency_key ? String(row.idempotency_key) : null;
            if (rowKey) {
              if (!incomingKeys.has(rowKey)) {
                staleKeys.push(rowKey);
              }
            } else if (row?.id) {
              const rowId = String(row.id);
              if (!incomingIds.has(rowId)) {
                staleIds.push(rowId);
              }
            }
          });

          if (staleKeys.length > 0) {
            await this.withRetry(async () =>
              await supabase!
                .from('food_diary_entries')
                .delete()
                .eq('user_id', sessionUserId)
                .eq('date', meals.date)
                .in('idempotency_key', staleKeys)
            );
          }

          if (staleIds.length > 0) {
            await this.withRetry(async () =>
              await supabase!
                .from('food_diary_entries')
                .delete()
                .eq('user_id', sessionUserId)
                .eq('date', meals.date)
                .in('id', staleIds)
            );
          }

          const upsert = (entries: Record<string, unknown>[]) =>
            this.withRetry(async () =>
              await supabase!
                .from('food_diary_entries')
                .upsert(entries, { onConflict: 'user_id,idempotency_key' })
            );

          const { error: upsertError } = await upsert(validEntries as Record<string, unknown>[]);
          if (upsertError) {
            this.logUpsertErrorOnce(upsertError);
            const message = String(upsertError.message ?? '').toLowerCase();
            const code = String(upsertError.code ?? '').toUpperCase();

            const missingDisplayFields =
              code === '42703' ||
              message.includes('base_unit') ||
              message.includes('display_unit') ||
              message.includes('display_amount');

            const uniqueConstraintMissing =
              message.includes('no unique or exclusion constraint matching') ||
              message.includes('no unique constraint matching');

            if (uniqueConstraintMissing) {
              // Inform once and avoid repeated noisy attempts — fix must be in DB (index)
              if (!this.idempotencyIndexWarned) {
                console.warn('[mealService] Missing unique index for upsert (user_id,idempotency_key). Apply migration supabase/phase8_food_upsert_indexes.sql to fix.');
                this.idempotencyIndexWarned = true;
              }
              this.setSyncStatus(userId, meals.date, localSaved ? 'local_only' : 'failed');
              return;
            }

            if (missingDisplayFields) {
              const stripped = validEntries.map((entry) => {
                const rest = { ...(entry as Record<string, unknown>) };
                delete rest.base_unit;
                delete rest.display_unit;
                delete rest.display_amount;
                return rest;
              });
              const { error: retryError } = await upsert(stripped);
              if (retryError) {
                console.warn('[mealService] Failed to upsert after stripping display fields:', privateOperationDiagnostics(retryError));
                this.setSyncStatus(userId, meals.date, localSaved ? 'local_only' : 'failed');
                return;
              }
            } else {
              console.warn('[mealService] Failed to upsert to Supabase:', privateOperationDiagnostics(upsertError));
              this.setSyncStatus(userId, meals.date, localSaved ? 'local_only' : 'failed');
              return;
            }
          }

          this.saveMealsToLocalStorage(sessionUserId, meals);
          try {
            await aiRecommendationsService.markDayRecommendationOutdated(sessionUserId, meals.date);
          } catch (error) {
            console.error('[mealService] Error marking AI recommendation outdated:', privateOperationDiagnostics(error));
          }
          this.setSyncStatus(userId, meals.date, 'synced');
        }
        } catch (err) {
          if (this.isAuthGuardError(err) || (err instanceof Error && err.message === 'sync_reset')) {
            this.setSyncStatus(userId, meals.date, localSaved ? 'local_only' : 'failed');
            return;
          }
          console.error('[mealService] Supabase save connection error:', privateOperationDiagnostics(err));
          this.setSyncStatus(userId, meals.date, localSaved ? 'local_only' : 'failed');
        }
      } else {
        this.setSyncStatus(userId, meals.date, localSaved ? 'local_only' : 'failed');
      }
    } finally {
      this.publishFoodDiaryChanged({ userId, date: meals.date });
    }
  }

  // Helper: Save to localStorage
  private saveMealsToLocalStorage(userId: string, meals: DailyMeals): boolean {
    if (!canAccessPrivateDeviceCache(userId)) return false;
    try {
      const stored = localStorage.getItem(`${this.MEALS_STORAGE_KEY}_${userId}`);
      const allMeals: Record<string, DailyMeals> = stored ? JSON.parse(stored) : {};
      allMeals[meals.date] = meals;
      localStorage.setItem(`${this.MEALS_STORAGE_KEY}_${userId}`, JSON.stringify(allMeals));
      return true;
    } catch (error) {
      console.error('[mealService] Error saving meals to localStorage:', privateOperationDiagnostics(error));
      return false;
    }
  }

  async addMealEntries(
    userId: string,
    date: string,
    mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack',
    entries: MealEntry[],
  ): Promise<MealEntry[]> {
    if (!entries.length) return [];
    const generation = this.syncGeneration;
    const sessionUserId = await this.requireSessionUser(userId);
    const { foodsRepo, supabase: sb } = this.getDiaryRepositories();
    const requests = entries.map((entry) => {
      if (!this.isCanonicalDiaryEntry(entry)) {
        throw new DiaryCreateServiceError('invalid_basket', 'Basket accepts only canonical products');
      }
      return this.toDiaryCreateRequest(sessionUserId, date, mealType, entry);
    });
    const checkGeneration = () => this.assertSyncGeneration(generation);
    const results = await createDiaryBasket(sessionUserId, requests, {
      foodsRepo, diaryRepo: this.getDiaryBatchRepository(sb, checkGeneration),
    });
    checkGeneration();

    this.reconcileLocalDiaryEntries(sessionUserId, date, mealType, results.map(({ entry }) => ({
      record: entry, idempotencyKey: entry.idempotency_key ?? '',
    })));
    results.forEach(({ entry, idempotent_replay }) => {
      if (!idempotent_replay) {
        void this.notifyCanonicalFoodAdded(userId, date, mealType, entry).catch((error) => {
          console.warn('[mealService] Post-save basket notification failed:', privateOperationDiagnostics(error));
        });
      }
    });
    return results.map(({ entry }) => this.mapSupabaseEntryToMealEntry(entry));
  }

  private assertSyncGeneration(generation: number): void {
    if (generation !== this.syncGeneration) throw new Error('sync_reset');
  }

  private getDiaryBatchRepository(
    sb: NonNullable<typeof supabase>, checkGeneration: () => void, includePlanned = false,
  ): DiaryBasketRepository {
    const columns = includePlanned ? `${DIARY_ENTRY_COLUMNS},planned` : DIARY_ENTRY_COLUMNS;
    return {
      findByKeys: async (ownerId, keys) => {
        checkGeneration();
        const records: DiaryEntryRecord[] = [];
        for (let i = 0; i < keys.length; i += 40) {
          const { data, error } = await sb.from('food_diary_entries')
            .select(columns).eq('user_id', ownerId).in('idempotency_key', keys.slice(i, i + 40))
            .overrideTypes<DiaryEntryRecord[], { merge: false }>();
          if (error) throw error;
          records.push(...((data ?? []) as DiaryEntryRecord[]));
        }
        return records;
      },
      insertAll: async (payloads) => {
        checkGeneration();
        // One PostgREST request and one SQL INSERT. Do not ignore conflicts or upsert.
        const { data, error } = await sb.from('food_diary_entries').insert(payloads).select(columns)
          .overrideTypes<DiaryEntryRecord[], { merge: false }>();
        if (error) throw error;
        return (data ?? []) as DiaryEntryRecord[];
      },
    };
  }

  private async notifyCanonicalFoodAdded(
    userId: string,
    date: string,
    mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack',
    record: DiaryEntryRecord,
  ): Promise<void> {
    void trackEvent({ name: 'add_food', userId });

    await coachRuntime.handleUserEvent(
      {
        type: 'MealLogged',
        timestamp: new Date().toISOString(),
        payload: {
          date,
          meal_type: mealType,
          calories: record.calories,
          protein: record.protein,
          food_id: record.canonical_food_id,
        },
        confidence: 0.8,
        safetyClass: 'normal',
        trustImpact: 0,
      },
      {
        screen: 'Today',
        userMode: 'Manual',
        subscriptionState: 'Free',
      }
    );
  }

  // Add meal entry to a specific meal type
  async addMealEntry(
    userId: string,
    date: string,
    mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack',
    entry: MealEntry
  ): Promise<MealEntry> {
    const entryWithKey: MealEntry = {
      ...entry,
      baseUnit: entry.baseUnit || 'г',
      displayUnit: entry.displayUnit || 'г',
      displayAmount: Number(entry.displayAmount ?? entry.weight) || 0,
      idempotencyKey: entry.idempotencyKey || this.buildIdempotencyKey(date, mealType, entry.foodId),
      canonicalFoodId: this.resolveCanonicalFoodId(entry),
    };

    if (this.isCanonicalDiaryEntry(entryWithKey)) {
      const generation = this.syncGeneration;
      const sessionUserId = await this.requireSessionUser(userId);
      this.assertSyncGeneration(generation);
      const request = this.toDiaryCreateRequest(sessionUserId, date, mealType, entryWithKey);
      const result = await this.createDiaryEntryWithEnforcement(sessionUserId, request);
      this.assertSyncGeneration(generation);

      this.reconcileLocalDiaryEntry(sessionUserId, date, mealType, request.idempotency_key ?? '', result.entry);
      if (!result.idempotent_replay) {
        void this.notifyCanonicalFoodAdded(userId, date, mealType, result.entry).catch(error => {
          console.warn('[mealService] Post-save notification failed:', privateOperationDiagnostics(error));
        });
      }
      return this.mapSupabaseEntryToMealEntry(result.entry);
    }

    if (entryWithKey.recipeId) {
      const sessionUserId = await this.requireSessionUser(userId);
      const record = await this.createRecipeDiaryEntry(sessionUserId, date, mealType, entryWithKey);
      this.reconcileLocalDiaryEntry(sessionUserId, date, mealType, entryWithKey.idempotencyKey ?? '', record);
      return this.mapSupabaseEntryToMealEntry(record);
    }

    throw new DiaryCreateServiceError(
      'resolver_not_resolved',
      'Legacy diary create path without resolved canonical identity is blocked'
    );
  }

  async addRecipeEntry(
    userId: string,
    date: string,
    mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack',
    recipe: Recipe
  ): Promise<MealEntry> {
    if (recipe.ingredients?.some(ing => ing.source_unit === 'ml' || ing.source_unit === 'portion')) {
      // Unit-aware recipes use the saved-portion RPC and explicit cooked yield, never this legacy writer.
      throw new Error('recipe_requires_measured_portion');
    }
    const totalWeight =
      recipe.ingredients?.reduce((sum, ing) => sum + (Number(ing.grams) || 0), 0) || 0;
    const weight = totalWeight > 0 ? totalWeight : 100;
    const entry: MealEntry = {
      id: `recipe-${recipe.id}-${Date.now()}`,
      foodId: recipe.id,
      food: {
        id: recipe.id,
        name: recipe.name,
        calories: recipe.totalCalories ?? 0,
        protein: recipe.totalProteins ?? 0,
        fat: recipe.totalFats ?? 0,
        carbs: recipe.totalCarbs ?? 0,
        source: 'user',
        createdAt: recipe.createdAt,
        updatedAt: recipe.updatedAt,
      },
      weight,
      calories: recipe.totalCalories ?? 0,
      protein: recipe.totalProteins ?? 0,
      fat: recipe.totalFats ?? 0,
      carbs: recipe.totalCarbs ?? 0,
      recipeId: recipe.id,
    };

    return this.addMealEntry(userId, date, mealType, entry);
  }

  async removeMealEntry(userId: string, date: string, mealType: MealType, entryId: string): Promise<void> {
    await this.deleteDiaryEntries(userId, date, mealType, [entryId]);
  }

  async clearMealType(userId: string, date: string, mealType: MealType, entryIds: readonly string[]): Promise<void> {
    await this.deleteDiaryEntries(userId, date, mealType, entryIds);
  }

  private async deleteDiaryEntries(userId: string, date: string, mealType: MealType, entryIds: readonly string[]): Promise<void> {
    const ids = [...new Set(entryIds)];
    if (!ids.length || ids.some(id => !this.isValidUUID(id))) throw new Error('invalid_diary_delete_target');

    const generation = this.syncGeneration;
    const owner = await this.requireSessionUser(userId);
    this.assertSyncGeneration(generation);
    if (!supabase) throw new Error('auth_required');

    // Keep retries tied to the original rows. A new entry in this meal must not be deleted on retry.
    const { data: removed, error } = await supabase.from('food_diary_entries').delete()
      .eq('user_id', owner).eq('date', date).eq('meal_type', mealType).in('id', ids).select('id');
    if (error) throw error;
    this.assertSyncGeneration(generation);

    const removedIds = new Set(removed?.map(row => row.id) ?? []);
    const unconfirmedIds = ids.filter(id => !removedIds.has(id));
    if (unconfirmedIds.length) {
      // No rows returned can mean a successful prior try or a rejected/filtered delete.
      const { data: remaining, error: readError } = await supabase.from('food_diary_entries').select('id')
        .eq('user_id', owner).eq('date', date).eq('meal_type', mealType).in('id', unconfirmedIds).limit(1);
      if (readError) throw readError;
      if (!Array.isArray(remaining) || remaining.length) throw new Error('diary_delete_not_confirmed');
      await this.requireSessionUser(owner);
      this.assertSyncGeneration(generation);
    }

    const meals = this.getMealsFromLocalStorage(owner, date);
    if (meals) {
      const confirmedIds = new Set(ids);
      meals[mealType] = meals[mealType].filter(entry => !confirmedIds.has(entry.id));
      if (!this.saveMealsToLocalStorage(owner, meals)) this.setSyncStatus(owner, date, 'failed');
    }
    this.publishFoodDiaryChanged({ userId: owner, date });
  }

  // Save note for a specific meal type
  async saveMealNote(userId: string, date: string, mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack', note: string): Promise<void> {
    const meals = this.getMealsFromLocalStorage(userId, date) ?? this.createEmptyMeals(date);
    if (diaryDayMetadataSyncEnabled) {
      await this.writeDayMetadata(userId, date, mealType, note.trim() || null);
      return;
    }
    const previousNotes = meals.notes ?? { breakfast: null, lunch: null, dinner: null, snack: null };
    this.saveLocalMealMetadata(userId, { ...meals, notes: { ...previousNotes, [mealType]: note.trim() || null } });
  }

  // Update meal entry (используем локальные данные, чтобы избежать устаревших значений)
  async updateMealEntry(userId: string, date: string, mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack', entryId: string, updatedEntry: MealEntry): Promise<void> {
    if(updatedEntry.planFactEventId) throw new Error('plan_fact_requires_retraction');
    let canSyncSupabase = false;
    try {
      await this.requireSessionUser(userId);
      canSyncSupabase = true;
    } catch (error) {
      if (this.isCanonicalDiaryEntry(updatedEntry)) throw error;
      if (!this.isAuthGuardError(error)) {
        console.warn('[mealService] updateMealEntry: sync guard failed');
      }
    }

    // Берём актуальные данные из localStorage (быстрее и не даёт устаревших значений)
    const meals = this.getMealsFromLocalStorage(userId, date) || this.createEmptyMeals(date);
    const index = meals[mealType].findIndex((entry) => entry.id === entryId);
    if (index < 0) {
      if (!this.isCanonicalDiaryEntry(updatedEntry)) return;
      if (!canSyncSupabase) throw new Error('diary_entry_unavailable');
    }
    const normalizedEntry: MealEntry = {
      ...updatedEntry,
      weight: Number(updatedEntry.weight) || 0,
      calories: Number(updatedEntry.calories) || 0,
      protein: Number(updatedEntry.protein) || 0,
      fat: Number(updatedEntry.fat) || 0,
      carbs: Number(updatedEntry.carbs) || 0,
      note: updatedEntry.note || null, // Сохраняем заметку
      baseUnit: updatedEntry.baseUnit || 'г',
      displayUnit: updatedEntry.displayUnit || 'г',
      displayAmount: Number(updatedEntry.displayAmount ?? updatedEntry.weight) || 0,
      idempotencyKey: updatedEntry.idempotencyKey || this.buildIdempotencyKey(date, mealType, updatedEntry.foodId),
      canonicalFoodId: this.resolveCanonicalFoodId(updatedEntry),
    };
    if (!canSyncSupabase) {
      meals[mealType][index] = normalizedEntry;
      const localSaved = this.saveMealsToLocalStorage(userId, meals);
      this.setSyncStatus(userId, date, localSaved ? 'local_only' : 'failed');
      this.publishFoodDiaryChanged({ userId, date });
      return;
    }

    const sessionUserId = userId;
    if (this.isCanonicalDiaryEntry(normalizedEntry)) {
      const request = this.toDiaryCreateRequest(sessionUserId, date, mealType, normalizedEntry);
      const record = await this.updateCanonicalDiaryEntryWithEnforcement(sessionUserId, entryId, request);
      this.reconcileLocalDiaryEntry(sessionUserId, date, mealType, request.idempotency_key ?? '', record);
      return;
    }

    if (normalizedEntry.recipeId) {
      if (!supabase) {
        throw new Error('Supabase не инициализирован');
      }
      const { data, error } = await supabase
        .from('food_diary_entries')
        .update({
          product_name: (normalizedEntry.food?.name || 'Unknown').trim() || 'Unknown',
          protein: Number(normalizedEntry.protein) || 0,
          fat: Number(normalizedEntry.fat) || 0,
          carbs: Number(normalizedEntry.carbs) || 0,
          fiber: Number(normalizedEntry.food?.fiber ?? 0),
          calories: Number(normalizedEntry.calories) || 0,
          weight: Number(normalizedEntry.weight) || 0,
          base_unit: normalizedEntry.baseUnit || 'г',
          display_unit: normalizedEntry.displayUnit || normalizedEntry.baseUnit || 'г',
          display_amount: Number(normalizedEntry.displayAmount ?? normalizedEntry.weight) || 0,
          canonical_food_id: null,
        })
        .eq('id', entryId)
        .eq('user_id', sessionUserId)
        .select(DIARY_ENTRY_COLUMNS)
        .single();

      if (error) throw error;
      this.reconcileLocalDiaryEntry(sessionUserId, date, mealType, normalizedEntry.idempotencyKey ?? '', data as DiaryEntryRecord);
      return;
    }

    throw new DiaryCreateServiceError(
      'resolver_not_resolved',
      'Legacy diary update path without resolved canonical identity is blocked'
    );
  }

  // Update water intake
  async updateWater(userId: string, date: string, glasses: number): Promise<void> {
    if (diaryDayMetadataSyncEnabled) {
      await this.writeDayMetadata(userId, date, 'water', glasses);
      return;
    }
    const meals = this.getMealsFromLocalStorage(userId, date) ?? this.createEmptyMeals(date);
    this.saveLocalMealMetadata(userId, { ...meals, water: glasses });
  }

  private mergeMetadata(owner: string, day: string, cells: DayMetadata) {
    const key = this.getSyncStatusKey(owner, day);
    const latest = { ...this.dayMetadata.get(key) };
    for (const field of metadataFields) {
      const cell = cells[field];
      if (cell && cell.revision > (latest[field]?.revision ?? 0)) latest[field] = cell;
    }
    this.dayMetadata.set(key, latest);
    return latest;
  }

  private async readDayMetadata(owner: string, day: string, signal?: AbortSignal): Promise<DayMetadata> {
    if (!supabase) throw new Error('auth_required');
    let query = supabase.rpc('potok_diary_metadata_read_v1', { p_owner: owner, p_day: day });
    if (signal) query = query.abortSignal(signal);
    const result = await query;
    if (result.error) throw result.error;
    return parseDayMetadata(result.data);
  }

  private async submitDayMetadata(owner: string, day: string, field: MetadataField,
      value: MetadataValue, expected: number, operation: string, signal?: AbortSignal) {
    if (!supabase) throw new Error('auth_required');
    let query = supabase.rpc('potok_diary_metadata_write_v1', {
      p_owner: owner, p_day: day, p_field: field, p_value: { value },
      p_expected_revision: expected, p_operation: operation,
    });
    if (signal) query = query.abortSignal(signal);
    const result = await query;
    if (result.error) throw result.error;
    return parseMetadataCell(field, result.data);
  }

  private updateLegacyMetadataBackup(owner: string, day: string, authoritative: DayMetadata,
      candidate?: ReturnType<typeof legacyMetadata>): void {
    const key = `potok_legacy_day_metadata_${owner}_${day}`;
    const deleted = metadataFields.filter(field => field !== 'water' && authoritative[field]?.value === null);
    const saved = localStorage.getItem(key);

    if (saved !== null) {
      if (!deleted.length) return;
      let backup: ReturnType<typeof legacyMetadata>;
      try {
        backup = JSON.parse(saved);
        if (!backup || typeof backup !== 'object' || Array.isArray(backup)) throw new Error('invalid_backup');
      } catch {
        localStorage.removeItem(key);
        return;
      }
      for (const field of deleted) delete backup[field];
      if (Object.keys(backup).length) localStorage.setItem(key, JSON.stringify(backup));
      else localStorage.removeItem(key);
      return;
    }
    if (!candidate) return;
    const backup = { ...candidate };
    for (const field of deleted) delete backup[field];
    if (Object.keys(backup).length) localStorage.setItem(key, JSON.stringify(backup));
  }

  private async refreshDayMetadata(owner: string, day: string, generation: number) {
    const control = new AbortController();
    const timer = setTimeout(() => control.abort(), DIARY_OPTIONAL_WAIT_MS);
    try {
      const remote = await this.readDayMetadata(owner, day, control.signal);
      this.assertSyncGeneration(generation);
      const old = legacyMetadata(this.getMealsFromLocalStorage(owner, day));
      // Back up local values before a remote value can replace them. A legacy
      // device has no revision or trustworthy edit time to resolve a conflict.
      const current = this.mergeMetadata(owner, day, remote);
      const conflict = metadataFields.some(field => old[field] !== undefined && current[field] && current[field]?.value !== old[field]);
      this.updateLegacyMetadataBackup(owner, day, current, conflict ? old : undefined);
      for (const field of metadataFields) {
        const value = old[field];
        if (value === undefined || this.dayMetadata.get(this.getSyncStatusKey(owner, day))?.[field]) continue;
        this.assertSyncGeneration(generation);
        try {
          const cell = await this.submitDayMetadata(owner, day, field, value, 0, crypto.randomUUID(), control.signal);
          this.assertSyncGeneration(generation);
          this.mergeMetadata(owner, day, { [field]: cell });
        } catch (error) {
          if ((error as { code?: string })?.code !== '40001') throw error;
          const newer = await this.readDayMetadata(owner, day, control.signal);
          this.assertSyncGeneration(generation);
          const current = this.mergeMetadata(owner, day, newer);
          this.updateLegacyMetadataBackup(owner, day, current, current[field]?.value !== value ? old : undefined);
        }
      }
    } finally {
      clearTimeout(timer);
    }
  }

  private async writeDayMetadata(owner: string, day: string, field: MetadataField, value: MetadataValue) {
    const generation = this.syncGeneration;
    await this.requireSessionUser(owner);
    this.assertSyncGeneration(generation);
    const key = this.getSyncStatusKey(owner, day);
    const expected = this.dayMetadata.get(key)?.[field]?.revision ?? 0;
    const operation = crypto.randomUUID();
    let cell;
    for (let attempt = 0; ; attempt++) {
      const control = new AbortController();
      const timer = setTimeout(() => control.abort(), 6_000);
      try {
        this.assertSyncGeneration(generation);
        cell = await this.submitDayMetadata(owner, day, field, value, expected, operation, control.signal);
        break;
      } catch (error) {
        const code = (error as {code?: string})?.code;
        // An unknown transport outcome can replay the same operation once.
        if (attempt || (code && code !== 'PGRST000' && code !== 'PGRST001' && code !== 'PGRST002')) throw error;
      } finally {
        clearTimeout(timer);
      }
    }
    this.assertSyncGeneration(generation);
    const latest = this.mergeMetadata(owner, day, { [field]: cell });
    // The server write is committed; unavailable browser storage is not a write failure.
    try { this.updateLegacyMetadataBackup(owner, day, latest); } catch { /* browser storage unavailable */ }
    const meals = this.getMealsFromLocalStorage(owner, day) ?? this.createEmptyMeals(day);
    applyDayMetadata(meals, latest);
    this.saveMealsToLocalStorage(owner, meals);
    this.publishFoodDiaryChanged({ userId: owner, date: day });
  }

  private saveLocalMealMetadata(userId: string, meals: DailyMeals): void {
    if (!this.saveMealsToLocalStorage(userId, meals)) throw new Error('diary_local_metadata_save_failed');
    // Water and meal notes are device-only. They must not change the status
    // of confirmed server food entries or invalidate the day's food totals.
    this.publishFoodDiaryChanged({ userId, date: meals.date });
  }

  // Copy the saved snapshot for selected rows from the owner's diary, never from a UI preview.
  async copyMeal(
    userId: string,
    sourceDate: string,
    sourceMealType: 'breakfast' | 'lunch' | 'dinner' | 'snack',
    targetDate: string,
    targetMealType: 'breakfast' | 'lunch' | 'dinner' | 'snack',
    selectedEntryIds: readonly string[],
  ): Promise<void> {
    const generation = this.syncGeneration;
    const ownerId = await this.requireSessionUser(userId);
    const { foodsRepo, supabase: sb } = this.getDiaryRepositories();
    const checkGeneration = () => this.assertSyncGeneration(generation);

    if (!selectedEntryIds.length || selectedEntryIds.some((id) => !this.isValidUUID(id))) {
      throw new DiaryCreateServiceError('copy_source_changed', 'Missing persisted source entry IDs');
    }
    // Read just the selected rows. Some schemas do not have a planned column;
    // inspect the owned source shape instead of issuing an incompatible select.
    const rows: DiaryEntryRecord[] = [];
    for (let i = 0; i < selectedEntryIds.length; i += 40) {
      checkGeneration();
      const { data, error } = await sb.from('food_diary_entries').select('*')
        .eq('user_id', ownerId).eq('date', sourceDate).eq('meal_type', sourceMealType)
        .in('id', selectedEntryIds.slice(i, i + 40));
      if (error) throw error;
      rows.push(...((data ?? []) as DiaryEntryRecord[]));
    }
    checkGeneration();
    if(rows.some(row=>row.nutrition_event_id)) throw new Error('plan_fact_requires_explicit_copy_policy');
    const notes = await mealEntryNotesService.getNotesByEntryIds(ownerId, rows.map((row) => row.id), { strict: true });
    const results = await copyDiaryEntries(ownerId,
      { date: sourceDate, meal: sourceMealType, ids: selectedEntryIds, rows },
      { date: targetDate, meal: targetMealType, today: getLocalDayKey() },
      {
        foodsRepo,
        diaryRepo: this.getDiaryBatchRepository(sb, checkGeneration, rows.some((row) => 'planned' in row)),
      },
    );
    checkGeneration();
    // Notes are optional and have a separate storage table. A retry can
    // finish missing notes without changing any existing destination note.
    await mealEntryNotesService.copyNotesIfMissing(ownerId, results.flatMap(({ entry }, index) => {
      const note = notes[selectedEntryIds[index]]?.trim();
      return note ? [{ entryId: entry.id, text: note }] : [];
    }));
    checkGeneration();
    // Refresh the complete target day. Seeding its cache with only the copied
    // products would hide any existing meals and omit their notes.
    await this.getFoodDiaryByDate(ownerId, targetDate, { strict: true });
    checkGeneration();
    this.setSyncStatus(ownerId, targetDate, 'synced');
    this.publishFoodDiaryChanged({ userId: ownerId, date: targetDate });

    results.forEach(({ entry, idempotent_replay }) => {
      if (!idempotent_replay && !entry.planned) {
        void this.notifyCanonicalFoodAdded(userId, targetDate, targetMealType, entry)
          .catch((failure) => console.warn('[mealService] Post-copy notification failed:', privateOperationDiagnostics(failure)));
      }
    });
  }

  // Calculate totals for a meal type
  calculateMealTotals(entries: MealEntry[]) {
    return entries.reduce(
      (totals, entry) => ({
        calories: totals.calories + entry.calories,
        protein: totals.protein + entry.protein,
        fat: totals.fat + entry.fat,
        carbs: totals.carbs + entry.carbs,
      }),
      { calories: 0, protein: 0, fat: 0, carbs: 0 }
    );
  }

  // Calculate totals for entire day
  calculateDayTotals(meals: DailyMeals) {
    const allEntries = [
      ...meals.breakfast,
      ...meals.lunch,
      ...meals.dinner,
      ...meals.snack,
    ];
    return this.calculateMealTotals(allEntries);
  }

  // Get meals for a date range (period)
  async getMealsByPeriod(userId: string, fromDate: string, toDate: string): Promise<DailyMeals[]> {
    const meals: DailyMeals[] = [];
    const [fromYear, fromMonth, fromDay] = fromDate.split('-').map(Number);
    const [toYear, toMonth, toDay] = toDate.split('-').map(Number);
    const startDate = new Date(fromYear, fromMonth - 1, fromDay);
    const endDate = new Date(toYear, toMonth - 1, toDay);
    
    // Iterate through all dates in the range
    const currentDate = new Date(startDate);
    while (currentDate <= endDate) {
      const dateStr = getLocalDayKey(currentDate);
      const dailyMeals = await this.getMealsForDate(userId, dateStr);
      meals.push(dailyMeals);
      currentDate.setDate(currentDate.getDate() + 1);
    }
    
    return meals;
  }

  // Create empty meals structure
  private createEmptyMeals(date: string): DailyMeals {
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

  // Чтение из localStorage (приоритет для мгновенного UI)
  private getMealsFromLocalStorage(userId: string, date: string): DailyMeals | null {
    if (!canAccessPrivateDeviceCache(userId)) return null;
    try {
      const stored = localStorage.getItem(`${this.MEALS_STORAGE_KEY}_${userId}`);
      if (stored) {
        const allMeals: Record<string, DailyMeals> = JSON.parse(stored);
        if (allMeals[date]) {
          return allMeals[date];
        }
      }
    } catch (error) {
      console.error('[mealService] Error loading meals from localStorage:', privateOperationDiagnostics(error));
    }
    return null;
  }
}

export const mealService = new MealService();
