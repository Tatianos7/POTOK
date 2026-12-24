import { canAccessPrivateDeviceCache } from './privateDeviceCache';
import { Food, UserCustomFood } from '../types';
import { CATEGORY_DEFAULTS } from '../data/categoryDefaults';
import { barcodeLookupService } from './barcodeLookupService';
import { resolveExactBarcode } from './exactBarcodeLookup';
import { supabase } from '../lib/supabaseClient';
import {
  assertValidFoodMacros,
  buildNormalizedBrand,
  buildNormalizedName,
  normalizeFoodText,
  validateNutrition,
} from '../utils/foodNormalizer';
import { filterVisibleFoods, filterVisibleUserFoods } from '../utils/myProductsVisibility';
import { searchAnalyticsService, type FoodSearchAnalyticsContext } from './searchAnalyticsService';
// TODO: Re-enable Open Food Facts / USDA when stable
// import { openFoodFactsService } from './openFoodFactsService';
// import { usdaService } from './usdaService';
// import { foodCache } from '../utils/foodCache';

// Кэш для отслеживания доступности таблицы foods в Supabase
let foodsTableExistsCache: boolean | null = null;

/**
 * Архитектура работы с продуктами (РОССИЙСКАЯ БАЗА):
 * - Источник по умолчанию: Росстат / Скурихин (seed в проекте)
 * - Дополнительно: пользовательские продукты и ручные добавления (moderation)
 * - Штрихкод: сначала карточка владельца, затем актуальный общий каталог.
 */

// === Конфигурация и ключи ===
const PRODUCTS_STORAGE_KEY = 'potok_products_russia_v1';
const EAN_INDEX_STORAGE_KEY = 'potok_ean_index_v1';
const USER_CUSTOM_PRODUCTS_KEY = 'potok_user_products_v1';
const DB_VERSION_KEY = 'potok_products_version';
const DB_VERSION = 'cache-1.0';

// Only the live catalog may return moderated submissions. Never resurrect a
// withdrawn offer from a browser cache created by a previous release.
const isRevocableSharedFood = (food: Food) =>
  (food.source === 'core' || food.source === 'brand') &&
  food.sourceVersion === 'admin-reviewed-voluntary-offer-v1';

// Утилита: числовое значение с безопасным дефолтом
const toNumber = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

export const toNullableFiniteNumber = (value: unknown): number | null => {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'string' && value.trim() === '') {
    return null;
  }
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

const getSourcePriority = (source: Food['source']): number => {
  switch (source) {
    case 'user':
      return 3;
    case 'core':
      return 2;
    case 'brand':
    default:
      return 1;
  }
};

type SearchMatchSource =
  | 'canonical_exact'
  | 'alias_exact'
  | 'canonical_prefix'
  | 'alias_prefix'
  | 'canonical_contains'
  | 'alias_contains'
  | 'fallback';

type SearchMatchMetadata = {
  source: SearchMatchSource;
  normalizedQuery: string;
};

type SearchRankedFood = Food & {
  __searchMatch?: SearchMatchMetadata;
};

export const FOOD_SEARCH_MANUAL_DISAMBIGUATION_POLICY: Record<string, string[]> = {
  овсянка: [
    'овсяные хлопья',
    'овсяная крупа',
    'каша овсяная',
    'овсяная каша',
  ],
  чай: [
    'чай черный',
    'чай чёрный',
    'чай зеленый',
    'чай зелёный',
    'чай без сахара',
    'чай сухой',
    'чай с сахаром',
  ],
};

const SEARCH_MATCH_LEVEL: Record<SearchMatchSource, number> = {
  canonical_exact: 1,
  alias_exact: 2,
  canonical_prefix: 3,
  alias_prefix: 4,
  canonical_contains: 5,
  alias_contains: 6,
  fallback: 7,
};

const normalizeSearchQuery = (value: string): string => normalizeFoodText(value);

export const getFoodSearchDisambiguationPhrases = (query: string): string[] => {
  return FOOD_SEARCH_MANUAL_DISAMBIGUATION_POLICY[normalizeSearchQuery(query)] ?? [];
};

const startsWithSearchTerm = (value: string, query: string): boolean => {
  return value === query || value.startsWith(`${query} `);
};

const containsSearchTerm = (value: string, query: string): boolean => {
  return value === query || value.includes(` ${query} `) || value.startsWith(`${query} `) || value.endsWith(` ${query}`);
};

const inferFoodSearchMatch = (food: Food, normalizedQuery: string): SearchMatchMetadata => {
  const canonicalNames = [
    buildNormalizedName(food.name),
    food.name_original ? buildNormalizedName(food.name_original) : '',
    food.normalized_name ?? '',
  ].filter(Boolean);
  const aliases = (food.aliases ?? []).map((alias) => normalizeFoodText(alias)).filter(Boolean);

  if (canonicalNames.some((name) => name === normalizedQuery)) {
    return { source: 'canonical_exact', normalizedQuery };
  }
  if (aliases.some((alias) => alias === normalizedQuery)) {
    return { source: 'alias_exact', normalizedQuery };
  }
  if (canonicalNames.some((name) => startsWithSearchTerm(name, normalizedQuery))) {
    return { source: 'canonical_prefix', normalizedQuery };
  }
  if (aliases.some((alias) => startsWithSearchTerm(alias, normalizedQuery))) {
    return { source: 'alias_prefix', normalizedQuery };
  }
  if (canonicalNames.some((name) => containsSearchTerm(name, normalizedQuery) || name.includes(normalizedQuery))) {
    return { source: 'canonical_contains', normalizedQuery };
  }
  if (aliases.some((alias) => containsSearchTerm(alias, normalizedQuery) || alias.includes(normalizedQuery))) {
    return { source: 'alias_contains', normalizedQuery };
  }

  return { source: 'fallback', normalizedQuery };
};

const getSearchMatch = (food: SearchRankedFood, normalizedQuery: string): SearchMatchMetadata => {
  if (food.__searchMatch?.normalizedQuery === normalizedQuery) {
    return food.__searchMatch;
  }
  return inferFoodSearchMatch(food, normalizedQuery);
};

const withSearchMatch = (food: Food, source: SearchMatchSource, normalizedQuery: string): SearchRankedFood => ({
  ...food,
  __searchMatch: { source, normalizedQuery },
});

const isDisambiguationCandidate = (food: Food, phrase: string): boolean => {
  const normalizedPhrase = normalizeSearchQuery(phrase);
  const names = [
    buildNormalizedName(food.name),
    food.name_original ? buildNormalizedName(food.name_original) : '',
    food.normalized_name ?? '',
    ...(food.aliases ?? []).map((alias) => normalizeFoodText(alias)),
  ].filter(Boolean);

  return names.some((name) => (
    name === normalizedPhrase ||
    startsWithSearchTerm(name, normalizedPhrase) ||
    containsSearchTerm(name, normalizedPhrase) ||
    name.includes(normalizedPhrase)
  ));
};

const stripSearchMatch = (food: SearchRankedFood): Food => {
  const { __searchMatch: _searchMatch, ...cleanFood } = food;
  return cleanFood;
};

const canonicalSearchKey = (food: Food): string => {
  return food.canonical_food_id || food.id || `${buildNormalizedName(food.name)}_${buildNormalizedBrand(food.brand ?? null)}`;
};

const getSpecificityScore = (food: Food, normalizedQuery: string): number => {
  const normalizedName = buildNormalizedName(food.name);
  const extraLength = Math.max(0, normalizedName.length - normalizedQuery.length);
  const tokenCount = normalizedName ? normalizedName.split(' ').length : 99;
  return extraLength + tokenCount * 2;
};

const getStableTieBreaker = (food: Food): string => {
  return (food.stable_food_id ?? food.canonical_food_id ?? food.id ?? food.name).toString();
};

// Preserve the reviewed generic salt result even when PostgREST omits aliases.
// This only ranks displayed candidates; it does not resolve or rewrite identity.
const getReviewedQueryPreference = (food: Food, query: string): number =>
  query === 'соль' && food.stable_food_id === 'salt' && food.source === 'core' ? 1 : 0;

const compareSearchFoods = (a: SearchRankedFood, b: SearchRankedFood, normalizedQuery: string): number => {
  const aMatch = getSearchMatch(a, normalizedQuery);
  const bMatch = getSearchMatch(b, normalizedQuery);
  const matchDelta = SEARCH_MATCH_LEVEL[aMatch.source] - SEARCH_MATCH_LEVEL[bMatch.source];
  if (matchDelta !== 0) return matchDelta;

  const aSource = getSourcePriority(a.source);
  const bSource = getSourcePriority(b.source);
  if (aSource !== bSource) return bSource - aSource;

  if ((a.verified ?? false) !== (b.verified ?? false)) {
    return (b.verified ? 1 : 0) - (a.verified ? 1 : 0);
  }

  const reviewedPreference = getReviewedQueryPreference(b, normalizedQuery) - getReviewedQueryPreference(a, normalizedQuery);
  if (reviewedPreference !== 0) return reviewedPreference;

  const specificityDelta = getSpecificityScore(a, normalizedQuery) - getSpecificityScore(b, normalizedQuery);
  if (specificityDelta !== 0) return specificityDelta;

  const popularityDelta = (b.popularity ?? 0) - (a.popularity ?? 0);
  if (popularityDelta !== 0) return popularityDelta;

  return getStableTieBreaker(a).localeCompare(getStableTieBreaker(b), 'en');
};

const preferSearchRankCandidate = (
  existing: SearchRankedFood,
  candidate: SearchRankedFood,
  normalizedQuery: string
): SearchRankedFood => {
  const preferredFood = preferSearchFoodCandidate(existing, candidate);
  if (preferredFood.id === candidate.id) return candidate;
  if (preferredFood.id === existing.id) {
    const matchDelta = compareSearchFoods(candidate, existing, normalizedQuery);
    if (matchDelta < 0 && hasUsableFoodNutrition(candidate) === hasUsableFoodNutrition(existing)) {
      return candidate;
    }
    return existing;
  }
  return existing;
};

const VALID_ZERO_MACRO_FOOD_NAMES = new Set([
  'соль',
  'соль поваренная',
  'salt',
  'вода',
  'water',
]);

export const hasUsableFoodNutrition = (
  food: Pick<Food, 'calories' | 'protein' | 'fat' | 'carbs' | 'fiber'>
): boolean => {
  const calories = toNumber(food.calories);
  const protein = toNumber(food.protein);
  const fat = toNumber(food.fat);
  const carbs = toNumber(food.carbs);
  const fiber = food.fiber == null ? 0 : toNumber(food.fiber);

  if ([calories, protein, fat, carbs, fiber].some((value) => value < 0)) {
    return false;
  }

  return calories > 0 || protein > 0 || fat > 0 || carbs > 0 || fiber > 0;
};

export const isAllZeroMacroFood = (
  food: Pick<Food, 'calories' | 'protein' | 'fat' | 'carbs'>
): boolean => {
  return (
    toNumber(food.calories) === 0 &&
    toNumber(food.protein) === 0 &&
    toNumber(food.fat) === 0 &&
    toNumber(food.carbs) === 0
  );
};

export const isAllowedZeroMacroFood = (
  food: Pick<Food, 'name' | 'calories' | 'protein' | 'fat' | 'carbs'>
): boolean => {
  if (!isAllZeroMacroFood(food)) {
    return false;
  }

  return VALID_ZERO_MACRO_FOOD_NAMES.has(buildNormalizedName(food.name));
};

export const isSuspiciousAllZeroCatalogFood = (
  food: Pick<Food, 'name' | 'source' | 'calories' | 'protein' | 'fat' | 'carbs'>
): boolean => {
  if (food.source !== 'core' && food.source !== 'brand') {
    return false;
  }

  return isAllZeroMacroFood(food) && !isAllowedZeroMacroFood(food);
};

export const shouldApplySearchNutritionFallback = (food: Food): boolean => {
  if (food.source !== 'user') {
    return false;
  }

  return !hasUsableFoodNutrition(food);
};

export const preferSearchFoodCandidate = (existing: Food, candidate: Food): Food => {
  const existingHasNutrition = hasUsableFoodNutrition(existing);
  const candidateHasNutrition = hasUsableFoodNutrition(candidate);

  if (!existingHasNutrition && candidateHasNutrition) {
    return candidate;
  }

  if (existingHasNutrition && !candidateHasNutrition) {
    return existing;
  }

  const existingPriority = getSourcePriority(existing.source);
  const candidatePriority = getSourcePriority(candidate.source);

  if (candidatePriority > existingPriority) {
    return candidate;
  }

  if (existingPriority > candidatePriority) {
    return existing;
  }

  if ((candidate.verified ?? false) && !(existing.verified ?? false)) {
    return candidate;
  }

  if ((existing.verified ?? false) && !(candidate.verified ?? false)) {
    return existing;
  }

  if ((candidate.popularity ?? 0) > (existing.popularity ?? 0)) {
    return candidate;
  }

  return existing;
};

export const finalizeFoodSearchResults = (foods: Food[], query: string, limit = 30): Food[] => {
  const byKey = new Map<string, SearchRankedFood>();
  const normalizedQuery = normalizeSearchQuery(query);

  for (const rawFood of foods) {
    const food = rawFood as SearchRankedFood;
    if (isSuspiciousAllZeroCatalogFood(food)) {
      continue;
    }

    const key = canonicalSearchKey(food);
    const existing = byKey.get(key);
    byKey.set(key, existing ? preferSearchRankCandidate(existing, food, normalizedQuery) : food);
  }

  const results = Array.from(byKey.values()).map((food) => (
    shouldApplySearchNutritionFallback(food) ? {
      ...food,
      ...CATEGORY_DEFAULTS[food.category || 'vegetables'] || CATEGORY_DEFAULTS.vegetables,
      fiber: food.fiber,
      autoFilled: true,
      updatedAt: new Date().toISOString(),
    } : food
  ));

  results.sort((a, b) => {
    return compareSearchFoods(a, b, normalizedQuery);
  });

  return results.slice(0, limit).map(stripSearchMatch);
};

interface FoodSearchOptions {
  category?: string;
  limit?: number;
  userId?: string;
  searchContext?: FoodSearchAnalyticsContext;
}

class FoodService {
  constructor() {
    this.initializeStorage();
  }

  private isValidUUID(id: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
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

  // Инициализация кеша (без mock-данных)
  private initializeStorage() {
    const version = localStorage.getItem(DB_VERSION_KEY);
    if (version !== DB_VERSION) {
      localStorage.setItem(PRODUCTS_STORAGE_KEY, JSON.stringify([]));
      localStorage.setItem(EAN_INDEX_STORAGE_KEY, JSON.stringify([]));
      localStorage.setItem(DB_VERSION_KEY, DB_VERSION);
    }
  }

  // === Работа с локальным хранилищем ===
  private normalizeFood(raw: Partial<Food>): Food {
    const now = new Date().toISOString();
    const normalizedName = buildNormalizedName(raw.name ?? raw.name_original ?? '');
    const normalizedBrand = buildNormalizedBrand(raw.brand ?? null);
    const nutritionVersion = raw.nutrition_version ?? 1;
    const unit = raw.unit ?? 'g';
    const fiber = toNullableFiniteNumber(raw.fiber);
    const { suspicious } = validateNutrition({
      calories: toNumber(raw.calories),
      protein: toNumber(raw.protein),
      fat: toNumber(raw.fat),
      carbs: toNumber(raw.carbs),
      fiber: fiber ?? undefined,
    });
    return {
      id: raw.id ?? `food_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
      stable_food_id: raw.stable_food_id ?? null,
      name: raw.name ?? raw.name_original ?? 'Без названия',
      name_original: raw.name_original,
      barcode: raw.barcode ?? null,
      calories: toNumber(raw.calories),
      protein: toNumber(raw.protein),
      fat: toNumber(raw.fat),
      carbs: toNumber(raw.carbs),
      fiber,
      unit,
      category: raw.category,
      brand: raw.brand ?? null,
      source: raw.source ?? 'core', // По умолчанию базовый продукт
      created_by_user_id: raw.created_by_user_id ?? null,
      canonical_food_id: raw.canonical_food_id ?? raw.id ?? null,
      normalized_name: normalizedName,
      normalized_brand: normalizedBrand || null,
      nutrition_version: nutritionVersion,
      verified: raw.verified ?? (raw.source === 'core' || raw.source === 'brand'),
      suspicious: raw.suspicious ?? suspicious,
      confidenceScore: raw.confidenceScore ?? (raw.verified ? 0.95 : 0.7),
      sourceVersion: raw.sourceVersion ?? null,
      allergens: raw.allergens ?? [],
      intolerances: raw.intolerances ?? [],
      photo: raw.photo ?? null,
      aliases: raw.aliases ?? [],
      autoFilled: raw.autoFilled ?? false,
      popularity: raw.popularity ?? 0,
      createdAt: raw.createdAt ?? now,
      updatedAt: now,
    };
  }

  private loadAll(): Food[] {
    try {
      const stored = localStorage.getItem(PRODUCTS_STORAGE_KEY);
      if (!stored) {
        return [];
      }
      const parsed: Food[] = JSON.parse(stored);
      if (!Array.isArray(parsed) || parsed.length === 0) {
        return [];
      }
      return parsed.filter(food => !isRevocableSharedFood(food));
    } catch (error) {
      console.error('[FoodService] Error loading products:', error);
      return [];
    }
  }

  private saveAll(foods: Food[]) {
    try {
      localStorage.setItem(PRODUCTS_STORAGE_KEY, JSON.stringify(foods.filter(food => !isRevocableSharedFood(food))));
    } catch (error) {
      console.error('Error saving products', error);
    }
  }

  private mergeAndSavePublicFoods(foods: Food[]) {
    const current = this.loadAll();
    const byId = new Map<string, Food>();

    current.forEach((food) => {
      byId.set(food.id, food);
    });

    foods.forEach((food) => {
      const existing = byId.get(food.id);
      byId.set(food.id, existing ? preferSearchFoodCandidate(existing, food) : food);
    });

    this.saveAll(Array.from(byId.values()));
  }

  private loadUserFoods(userId: string): UserCustomFood[] {
    if (!canAccessPrivateDeviceCache(userId)) return [];
    try {
      const stored = localStorage.getItem(`${USER_CUSTOM_PRODUCTS_KEY}_${userId}`);
      if (!stored) return [];
      const parsed: UserCustomFood[] = JSON.parse(stored);
      return parsed.map((item) => ({
        ...this.normalizeFood(item),
        userId,
        source: 'user', // Изменено с 'manual' на 'user'
        created_by_user_id: userId, // Обязательно для пользовательских продуктов
      }));
    } catch (error) {
      console.error('Error loading user foods', error);
      return [];
    }
  }

  private saveUserFoods(userId: string, foods: UserCustomFood[]) {
    if (!canAccessPrivateDeviceCache(userId)) return;
    try {
      localStorage.setItem(`${USER_CUSTOM_PRODUCTS_KEY}_${userId}`, JSON.stringify(foods));
    } catch (error) {
      console.error('Error saving user foods', error);
    }
  }

  // === Вспомогательные функции ===

  // ВРЕМЕННО НЕ ИСПОЛЬЗУЮТСЯ: для mockFoodDatabase используем простой includes
  // Функции оставлены для будущего использования с реальной базой
  // private normalizeText(text: string): string { ... }
  // private stemRu(word: string): string { ... }

  // === Основной pipeline ===
  private upsertFood(food: Food) {
    const foods = this.loadAll();
    const idx = foods.findIndex((f) => f.id === food.id || (food.barcode && f.barcode === food.barcode));
    if (idx >= 0) {
      foods[idx] = { ...foods[idx], ...food, updatedAt: new Date().toISOString() };
    } else {
      foods.push(food);
    }
    this.saveAll(foods);
  }

  private searchLocal(query: string, category?: string): Food[] {
    const all = this.loadAll();
    const q = query.toLowerCase().trim();
    
    if (all.length === 0) {
      this.initializeStorage();
      const retry = this.loadAll();
      if (retry.length === 0) {
        return [];
      }
      return this.searchLocal(query, category);
    }
    
    const filtered = all.filter((f) => {
      if (category && f.category !== category) return false;
      if (!q) return true;
      const nameLower = (f.name || '').toLowerCase();
      const nameOriginalLower = (f.name_original || '').toLowerCase();
      const aliases = f.aliases || [];
      const nameMatch = nameLower.includes(q);
      const nameOriginalMatch = nameOriginalLower.includes(q);
      const aliasMatch = aliases.some(alias => alias.toLowerCase().includes(q));
      return nameMatch || aliasMatch || nameOriginalMatch;
    });
    
    return filtered.sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
  }

  async findByBarcode(barcode: string, userId?: string): Promise<Food | null> {
    const cleaned = barcode?.trim();
    if (!cleaned) return null;

    let product: Food | null = null;
    if (supabase) {
      // Authentication and RLS protect the exact owner lookup. No cached personal
      // cards or packaged catalog can shadow the current database for a signed-in user.
      const client = supabase;
      const controller = new AbortController();
      let timeout: ReturnType<typeof setTimeout> | undefined;
      try {
        product = await Promise.race([
          resolveExactBarcode(cleaned, userId, {
            sessionUserId: async () => {
              const { data, error } = await client.auth.getSession();
              if (error || !data.session) throw new Error('barcode_session_unavailable');
              return data.session.user.id;
            },
            findOwned: async (code, owner) => {
              const { data, error } = await client.from('foods').select('*')
                .eq('source', 'user').eq('created_by_user_id', owner).eq('barcode', code)
                .limit(2).abortSignal(controller.signal);
              if (error || !data) throw new Error('barcode_lookup_unavailable');
              return data;
            },
            findShared: async (code) => {
              const { data, error } = await client.from('foods').select('*')
                .in('source', ['core', 'brand']).is('created_by_user_id', null).eq('barcode', code)
                .limit(2).abortSignal(controller.signal);
              if (error || !data) throw new Error('barcode_lookup_unavailable');
              return data;
            },
          }).then(row => row ? this.mapSupabaseRowToFood(row) : null),
          new Promise<never>((_, reject) => {
            timeout = setTimeout(() => {
              controller.abort();
              reject(new Error('barcode_lookup_timeout'));
            }, 5500);
          }),
        ]);
      } finally {
        clearTimeout(timeout);
        controller.abort();
      }
    } else {
      // Offline/demo builds may use public packaged data, never another account's cache.
      const indexedId = barcodeLookupService.findProductId(cleaned)?.productId;
      product = filterVisibleFoods(this.loadAll()).find(food =>
        food.id === indexedId || food.barcode === cleaned) ?? null;
    }
    if (supabase) void searchAnalyticsService.recordOutcome('barcode', product !== null);
    return product;
  }

  /**
   * Поиск продуктов с приоритетом пользовательских продуктов
   * Объединяет результаты из всех источников:
   * 1) Пользовательские продукты (localStorage + Supabase)
   * 2) Базовые продукты (локальная справочная база)
   * 3) Локальная таблица foods (localStorage)
   * 4) Supabase (открытые базы, если таблица существует)
   * 
   * TODO: Re-enable Open Food Facts / USDA when stable
   */
  async search(query: string, options?: FoodSearchOptions): Promise<Food[]> {
    return (await this.searchCatalog(query, options)).foods;
  }

  async searchWithAvailability(query: string, options?: FoodSearchOptions, cancel?: AbortSignal) {
    return this.searchCatalog(query, options, true, cancel);
  }

  private async searchCatalog(query: string, options?: FoodSearchOptions, reportAvailability = false, cancel?: AbortSignal) {
    const limit = options?.limit ?? 30;
    const category = options?.category;
    const userId = options?.userId;
    const q = query.toLowerCase().trim();

    // Если запрос пустой, возвращаем пустой массив
    if (!q) {
      return { foods: [], incomplete: false };
    }

    const allResults: Food[] = [];
    let incomplete = reportAvailability && !supabase;
    const controller = reportAvailability ? new AbortController() : undefined;
    const stop = () => controller?.abort();
    if (cancel?.aborted) stop();
    else cancel?.addEventListener('abort', stop, { once: true });
    const budget = controller ? setTimeout(stop, 3500) : undefined;
    const signal = controller?.signal;
    const ready = reportAvailability ? Boolean(supabase) : await this.checkFoodsTableExists();
    // Fetch public matches while the per-account products load.
    const strictPublic = reportAvailability && ready
      ? this.loadPublicFoodsFromSupabase(query, signal).then(foods => ({ foods, failed: false }),
          () => ({ foods: [] as Food[], failed: true }))
      : undefined;
    try {
      // 1. Пользовательские продукты (localStorage + Supabase)
      if (userId) {
        // Из localStorage
        const localUserFoods = this.loadUserFoods(userId).filter((f) => {
          if (category && f.category !== category) return false;
          if (!q) return true;
          const nameMatch = f.name.toLowerCase().includes(q);
          const aliasMatch = f.aliases?.some(alias => alias.toLowerCase().includes(q));
          return nameMatch || aliasMatch;
        });
        allResults.push(...localUserFoods);

        // Из Supabase (только если таблица существует)
        if (ready) {
          try {
            const supabaseUserFoods = await this.loadUserFoodsFromSupabase(userId, signal);
            const filtered = supabaseUserFoods.filter((f) => {
              if (category && f.category !== category) return false;
              if (!q) return true;
              const nameMatch = f.name.toLowerCase().includes(q);
              const aliasMatch = f.aliases?.some(alias => alias.toLowerCase().includes(q));
              return nameMatch || aliasMatch;
            });
            filtered.forEach((food) => {
              if (!allResults.find((f) => f.id === food.id)) {
                allResults.push(food);
              }
            });
          } catch (error) {
            if (reportAvailability) incomplete = true;
          }
        }
      }

      // 2. Supabase (открытые базы) - полнотекстовый поиск
      // Пробуем загрузить, но не блокируем основной поиск при ошибках
      let hasPublicSupabaseResults = false;
      if (supabase && q && ready) {
        try {
          let supabaseFoods: Food[] = [];
          try {
            if (strictPublic) {
              const result = await strictPublic;
              supabaseFoods = result.foods;
              incomplete ||= result.failed;
            } else {
              supabaseFoods = await Promise.race([
                this.loadPublicFoodsFromSupabase(query),
                new Promise<Food[]>((resolve) => setTimeout(() => resolve([]), 2000)),
              ]);
            }
          } catch { incomplete = true; }
          const filtered = category
            ? supabaseFoods.filter((f) => f.category === category)
            : supabaseFoods;
          hasPublicSupabaseResults = filtered.length > 0;
          filtered.forEach((food) => {
            if (!allResults.find((f) => this.isDuplicate(f, food))) {
              allResults.push(food);
            }
          });

          const normalizedQuery = normalizeFoodText(query);
          if (normalizedQuery) {
            const aliasQuery = supabase
              .from('food_aliases')
              .select('canonical_food_id')
              .eq('normalized_alias', normalizedQuery)
              .limit(20);
            const { data: aliasRows, error: aliasError } = await (signal ? aliasQuery.abortSignal(signal) : aliasQuery);
            if (reportAvailability && aliasError) incomplete = true;
            const aliasIds = (aliasRows || []).map((row: any) => row.canonical_food_id).filter(Boolean);
            if (aliasIds.length > 0) {
              const aliasFoodQuery = supabase
                .from('foods')
                .select('*')
                .in('id', aliasIds)
                .limit(50);
              const { data: aliasFoods, error: aliasFoodError } = await (signal ? aliasFoodQuery.abortSignal(signal) : aliasFoodQuery);
              if (reportAvailability && aliasFoodError) incomplete = true;
              (aliasFoods || []).forEach((row: any) => {
                const food = this.mapSupabaseRowToFood(row);
                if (category && food.category !== category) return;
                if (food.source === 'core' || food.source === 'brand') hasPublicSupabaseResults = true;
                allResults.push(withSearchMatch(food, 'alias_exact', normalizedQuery));
              });
            }

            const disambiguationPhrases = getFoodSearchDisambiguationPhrases(normalizedQuery);
            for (const phrase of disambiguationPhrases) {
              const phraseFoods = await this.loadPublicFoodsFromSupabase(phrase, signal);
              const disambiguationCandidates = phraseFoods
                .filter((food) => !category || food.category === category)
                .filter((food) => isDisambiguationCandidate(food, phrase));
              if (disambiguationCandidates.length > 0) {
                hasPublicSupabaseResults = true;
              }
              disambiguationCandidates.forEach((food) => {
                allResults.push(withSearchMatch(food, 'alias_prefix', normalizedQuery));
              });
            }
          }
        } catch (error) {
          if (reportAvailability) incomplete = true;
        }
      }

      // 3. Локальный cache для публичных продуктов используем только как fallback,
      // чтобы stale cache не подменял актуальные данные из Supabase.
      if (!hasPublicSupabaseResults) {
        try {
          const localFoods = this.searchLocal(query, category).filter((f) => {
            if (f.source === 'user') {
              return userId && f.created_by_user_id === userId;
            }
            return f.source === 'core' || f.source === 'brand';
          });
          allResults.push(...localFoods);
        } catch (error) {
          // Продолжаем работу даже при ошибке
        }
      }

      // TODO: Re-enable Open Food Facts / USDA when stable
      // 5. Open Food Facts API - ОТКЛЮЧЕНО
      // 6. USDA API - ОТКЛЮЧЕНО

      // Apply visibility after combining every source, including alias lookups,
      // before deduplication/ranking can let a private row replace a public row.
      const finalResults = finalizeFoodSearchResults(filterVisibleFoods(allResults, userId), q, limit);
      // Count only completed searches; do not send the search term, owner,
      // selected/candidate IDs, or free-form metadata to analytics.
      if (reportAvailability && ready && !incomplete && !cancel?.aborted && q.length >= 2) {
        void searchAnalyticsService.recordOutcome('text', finalResults.length > 0);
      }

      return { foods: finalResults, incomplete };
    } finally {
      if (budget !== undefined) clearTimeout(budget);
      cancel?.removeEventListener('abort', stop);
    }
  }

  /**
   * Проверяет, являются ли два продукта дубликатами
   * Дубликаты определяются по name + calories + macros
   */
  private isDuplicate(food1: Food, food2: Food): boolean {
    const nameMatch =
      buildNormalizedName(food1.name) === buildNormalizedName(food2.name);
    const brandMatch =
      buildNormalizedBrand(food1.brand ?? null) === buildNormalizedBrand(food2.brand ?? null);

    return nameMatch && brandMatch;
  }

  /**
   * Поиск с группировкой результатов по источникам
   * Возвращает объект с разделением на пользовательские и базовые продукты
   * Использует источники: localStorage, базовые продукты, Supabase
   * TODO: Re-enable Open Food Facts / USDA when stable
   */
  async searchGrouped(
    query: string,
    options?: { category?: string; limit?: number; userId?: string; searchContext?: FoodSearchAnalyticsContext }
  ): Promise<{ userFoods: Food[]; publicFoods: Food[] }> {
    const userId = options?.userId;
    const limit = options?.limit ?? 30;
    const category = options?.category;
    const q = query.toLowerCase().trim();

    // Получаем все результаты через основной метод search
    const allResults = await this.search(query, { category, limit: limit * 2, userId, searchContext: options?.searchContext });

    // Разделяем на пользовательские и базовые/общие
    const userFoods = allResults.filter((f) => f.source === 'user');
    const publicFoods = allResults.filter((f) => f.source !== 'user');

    // Сортировка внутри каждой группы
    const sortFoods = (foods: Food[]) => {
      return finalizeFoodSearchResults(foods, q, limit);
    };

    return {
      userFoods: sortFoods(userFoods),
      publicFoods: sortFoods(publicFoods),
    };
  }

  async searchByCategory(category: string, limit = 50): Promise<Food[]> {
    const foodsTableExists = await this.checkFoodsTableExists();
    if (supabase && foodsTableExists) {
      const supabaseFoods = await this.loadPublicFoodsFromSupabase();
      const filtered = supabaseFoods.filter((f) => f.category === category);
      return filtered.slice(0, limit);
    }
    const local = this.searchLocal('', category);
    return local.slice(0, limit);
  }

  // === Работа с Supabase ===
  /**
   * Проверяем, существует ли таблица foods в Supabase (кэшируем результат)
   */
  private async checkFoodsTableExists(): Promise<boolean> {
    if (foodsTableExistsCache !== null) {
      return foodsTableExistsCache;
    }

    if (!supabase) {
      foodsTableExistsCache = false;
      return false;
    }

    try {
      // Пробуем сделать простой запрос к таблице
      const { error } = await supabase
        .from('foods')
        .select('id')
        .limit(1);

      if (error) {
        if (error.code === 'PGRST205') {
          // Таблица не найдена
          foodsTableExistsCache = false;
          return false;
        }
        // Другая ошибка - считаем, что таблица существует, но есть проблема с доступом
        foodsTableExistsCache = true;
        return true;
      }

      foodsTableExistsCache = true;
      return true;
    } catch (error) {
      foodsTableExistsCache = false;
      return false;
    }
  }

  /**
   * Маппинг строки Supabase в Food
   */
  private mapSupabaseRowToFood(row: any): Food {
    return {
      id: row.id,
      stable_food_id: row.stable_food_id ?? null,
      name: row.name,
      name_original: row.name_original || undefined,
      barcode: row.barcode || null,
      calories: Number(row.calories) || 0,
      protein: Number(row.protein) || 0,
      fat: Number(row.fat) || 0,
      carbs: Number(row.carbs) || 0,
      fiber: toNullableFiniteNumber(row.fiber),
      unit: row.unit || 'g',
      category: row.category || undefined,
      brand: row.brand || null,
      source: row.source as Food['source'],
      created_by_user_id: row.created_by_user_id || null,
      canonical_food_id: row.canonical_food_id || row.id || null,
      normalized_name: row.normalized_name || undefined,
      normalized_brand: row.normalized_brand || null,
      nutrition_version: row.nutrition_version ?? 1,
      verified: row.verified ?? false,
      suspicious: row.suspicious ?? false,
      confidenceScore: row.confidence_score ?? 0.7,
      sourceVersion: row.source_version ?? null,
      allergens: row.allergens || [],
      intolerances: row.intolerances || [],
      photo: row.photo || null,
      aliases: row.aliases || [],
      autoFilled: row.auto_filled || false,
      popularity: row.popularity || 0,
      createdAt: row.created_at || new Date().toISOString(),
      updatedAt: row.updated_at || new Date().toISOString(),
    };
  }

  /**
   * Загружает пользовательские продукты из Supabase
   */
  private async loadUserFoodsFromSupabase(userId: string, signal?: AbortSignal): Promise<Food[]> {
    if (!supabase) return [];

    try {
      // Strict search has an authenticated read policy and an explicit owner filter.
      // Avoid an additional unabortable network call just to search.
      const sessionUserId = signal ? userId : await this.getSessionUserId(userId);
      const builder = supabase
        .from('foods')
        .select('*')
        .eq('source', 'user')
        .eq('created_by_user_id', sessionUserId)
        .order('created_at', { ascending: false });
      const { data, error } = await (signal ? builder.abortSignal(signal) : builder);

      if (error) {
        if (signal) throw error;
        // Если таблица не найдена (PGRST205), сбрасываем кэш и используем только localStorage
        if (error.code === 'PGRST205') {
          foodsTableExistsCache = false;
        }
        return [];
      }

      if (!data) {
        if (signal) throw new Error('food_catalog_response_missing');
        return [];
      }

      const mapped = data
        .filter(row => row.source === 'user' && row.created_by_user_id === sessionUserId)
        .map(row => this.mapSupabaseRowToFood(row));
      const userFoods = mapped.map((food) => ({
        ...food,
        userId: sessionUserId,
        source: 'user' as const,
        created_by_user_id: sessionUserId,
      }));
      this.saveUserFoods(sessionUserId, userFoods as UserCustomFood[]);
      return userFoods;
    } catch (error) {
      if (signal) throw error;
      // Продолжаем работу без Supabase
      return [];
    }
  }

  /**
   * Загружает открытые продукты из Supabase (core, brand)
   */
  private async loadPublicFoodsFromSupabase(query?: string, signal?: AbortSignal): Promise<Food[]> {
    if (!supabase) return [];

    try {
      let queryBuilder = supabase
        .from('foods')
        .select('*')
        .in('source', ['core', 'brand'])
        .limit(100);

      if (query && query.trim()) {
        queryBuilder = queryBuilder.textSearch('search_vector', query.trim(), { config: 'russian', type: 'websearch' });
      }

      const builder = queryBuilder.order('popularity', { ascending: false });
      const { data, error } = await (signal ? builder.abortSignal(signal) : builder);

      if (error) {
        if (signal) throw error;
        // Если таблица не найдена (PGRST205), сбрасываем кэш
        if (error.code === 'PGRST205') {
          foodsTableExistsCache = false;
        }
        return [];
      }

      if (!data) {
        if (signal) throw new Error('food_catalog_response_missing');
        return [];
      }

      const mapped = data.map((row) => this.mapSupabaseRowToFood(row));
      this.mergeAndSavePublicFoods(mapped);
      return mapped;
    } catch (error) {
      if (signal) throw error;
      // Продолжаем работу без Supabase
      return [];
    }
  }

  private async loadFoodByIdFromSupabase(foodId: string, userId?: string): Promise<Food | null> {
    if (!supabase || !this.isValidUUID(foodId)) return null;

    const foodsTableExists = await this.checkFoodsTableExists();
    if (!foodsTableExists) return null;

    try {
      let sessionUserId: string | undefined;
      if (userId) {
        try {
          sessionUserId = await this.getSessionUserId(userId);
        } catch {
          sessionUserId = userId;
        }
      }

      const { data, error } = await supabase
        .from('foods')
        .select('*')
        .eq('id', foodId)
        .maybeSingle();

      if (error || !data) {
        return null;
      }

      const mapped = this.mapSupabaseRowToFood(data);
      if (mapped.source === 'user' && sessionUserId && mapped.created_by_user_id !== sessionUserId) {
        return null;
      }

      if (mapped.source === 'user' && sessionUserId) {
        const cachedUserFoods = this.loadUserFoods(sessionUserId);
        const nextUserFoods = cachedUserFoods.filter((food) => food.id !== mapped.id);
        nextUserFoods.push({
          ...mapped,
          userId: sessionUserId,
          source: 'user',
          created_by_user_id: sessionUserId,
        });
        this.saveUserFoods(sessionUserId, nextUserFoods as UserCustomFood[]);
      } else {
        this.mergeAndSavePublicFoods([mapped]);
      }

      return mapped;
    } catch {
      return null;
    }
  }

  async getFoodByIdFresh(id: string, userId?: string): Promise<Food | null> {
    const fresh = await this.loadFoodByIdFromSupabase(id, userId);
    if (fresh) return fresh;
    return this.getFoodById(id, userId);
  }

  async hydrateFoodForDiarySelection(food: Food, userId?: string): Promise<Food> {
    const candidateIds = [
      food.id,
      food.canonical_food_id ?? null,
    ].filter((value, index, arr): value is string => Boolean(value) && arr.indexOf(value) === index);

    let freshestCandidate: Food | null = null;

    for (const candidateId of candidateIds) {
      const fresh = await this.getFoodByIdFresh(candidateId, userId);
      if (!fresh) {
        continue;
      }

      if (!freshestCandidate) {
        freshestCandidate = fresh;
      }

      if (hasUsableFoodNutrition(fresh)) {
        return fresh;
      }
    }

    return freshestCandidate ?? food;
  }

  async getUserFoods(userId: string): Promise<Food[]> {
    let sessionUserId = userId;
    try {
      sessionUserId = await this.getSessionUserId(userId);
    } catch {
      sessionUserId = userId;
    }

    const byId = new Map<string, Food>();

    filterVisibleUserFoods(this.loadUserFoods(sessionUserId), sessionUserId).forEach((food) => {
      byId.set(food.id, food);
    });

    const foodsTableExists = await this.checkFoodsTableExists();
    if (foodsTableExists) {
      const supabaseFoods = await this.loadUserFoodsFromSupabase(sessionUserId);
      filterVisibleUserFoods(supabaseFoods, sessionUserId).forEach((food) => {
        byId.set(food.id, food);
      });
    }

    return Array.from(byId.values()).sort((a, b) =>
      String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''))
    );
  }

  // === Пользовательские продукты ===
  /**
   * Создает пользовательский продукт
   * Сохраняет в localStorage и Supabase
   */
  async createUserFood(
    food: Food,
    userId: string,
    requestId?: string,
  ): Promise<UserCustomFood> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }
    const sessionUserId = await this.getSessionUserId(userId);
    if (requestId && (sessionUserId !== userId || !this.isValidUUID(requestId))) throw new Error('manual_food_scope_mismatch');
    assertValidFoodMacros({
      calories: Number(food.calories),
      protein: Number(food.protein),
      fat: Number(food.fat),
      carbs: Number(food.carbs),
      fiber: food.fiber == null ? undefined : Number(food.fiber),
    });
    const userFood: UserCustomFood = {
      ...this.normalizeFood(food),
      id: '',
      userId: sessionUserId,
      source: 'user',
      created_by_user_id: sessionUserId,
    };

    // Синхронизируем с Supabase
    try {
      const pending = {
        ...(requestId ? { id: requestId } : {}),
        name: userFood.name,
        name_original: userFood.name_original || null,
        barcode: userFood.barcode,
        calories: userFood.calories,
        protein: userFood.protein,
        fat: userFood.fat,
        carbs: userFood.carbs,
        fiber: userFood.fiber,
        unit: userFood.unit ?? 'g',
        category: userFood.category || null,
        brand: userFood.brand,
        source: 'user',
        created_by_user_id: sessionUserId,
        canonical_food_id: requestId ?? null,
        normalized_name: userFood.normalized_name,
        normalized_brand: userFood.normalized_brand,
        nutrition_version: userFood.nutrition_version ?? 1,
        verified: userFood.verified ?? false,
        suspicious: userFood.suspicious ?? false,
        confidence_score: userFood.confidenceScore ?? 0.7,
        source_version: userFood.sourceVersion ?? null,
        allergens: userFood.allergens ?? [],
        intolerances: userFood.intolerances ?? [],
        photo: userFood.photo,
        aliases: userFood.aliases || [],
        auto_filled: userFood.autoFilled || false,
        popularity: userFood.popularity || 0,
      };
      let data;
      try {
        const created = await supabase.from('foods').insert(pending).select('*').single();
        if (created.error) throw created.error;
        data = created.data;
      } catch (writeError) {
        if (!requestId) throw writeError;
        // A response can be lost after a successful insert. An exact owned
        // receipt is a replay; never attach a different food with the same name.
        const existing = await supabase.from('foods').select('*')
          .eq('id', requestId).eq('created_by_user_id', sessionUserId).maybeSingle();
        const row = existing.data;
        if (!existing.error && !row && (writeError as { code?: string })?.code === '23505') {
          throw new Error('manual_food_name_conflict');
        }
        if (existing.error || !row || row.id !== requestId || row.canonical_food_id !== requestId ||
          row.source !== 'user' || row.created_by_user_id !== sessionUserId ||
          row.name !== pending.name || (row.barcode ?? null) !== (pending.barcode ?? null) || (row.brand ?? null) !== (pending.brand ?? null) ||
          row.unit !== pending.unit || (row.fiber === null ? null : Number(row.fiber)) !== pending.fiber ||
          !(['calories', 'protein', 'fat', 'carbs'] as const).every((field) => Number(row[field]) === pending[field])) {
          throw writeError;
        }
        data = row;
      }
      if (!data?.id) {
        throw new Error('[FoodService] Supabase did not return id for created food');
      }
      if (requestId && (data.id !== requestId || data.canonical_food_id !== requestId ||
        data.source !== 'user' || data.created_by_user_id !== sessionUserId || (data.barcode ?? null) !== (pending.barcode ?? null))) throw new Error('manual_food_invalid_receipt');
      if (!data.canonical_food_id) {
        const { error: canonicalError } = await supabase
          .from('foods')
          .update({ canonical_food_id: data.id })
          .eq('id', data.id)
          .eq('created_by_user_id', sessionUserId);
        if (canonicalError) {
          console.warn('[FoodService] Failed to backfill canonical_food_id for user food:', canonicalError.message);
        } else {
          data.canonical_food_id = data.id;
        }
      }
      userFood.id = data.id;
      userFood.canonical_food_id = data.canonical_food_id || data.id;
      const userFoods = this.loadUserFoods(sessionUserId);
      const index = userFoods.findIndex((previous) => previous.id === userFood.id);
      if (index >= 0) userFoods[index] = userFood;
      else userFoods.push(userFood);
      try { this.saveUserFoods(sessionUserId, userFoods); } catch { /* The server has already saved the product. */ }
    } catch (error) {
      console.error('[FoodService] Error syncing with Supabase:', error);
      throw error;
    }

    return userFood;
  }

  /**
   * Обновляет пользовательский продукт
   */
  async updateUserFood(
    foodId: string,
    food: Partial<Food>,
    userId: string
  ): Promise<void> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }
    const sessionUserId = await this.getSessionUserId(userId);
    const userFoods = this.loadUserFoods(sessionUserId);
    const index = userFoods.findIndex((f) => f.id === foodId);
    
    if (index >= 0) {
      const updated: UserCustomFood = {
        ...userFoods[index],
        ...food,
        source: 'user', // Гарантируем, что source всегда 'user' для пользовательских продуктов
        created_by_user_id: userFoods[index].created_by_user_id, // Сохраняем существующий created_by_user_id
        updatedAt: new Date().toISOString(),
      };

      assertValidFoodMacros({
        calories: Number(updated.calories),
        protein: Number(updated.protein),
        fat: Number(updated.fat),
        carbs: Number(updated.carbs),
        fiber: updated.fiber == null ? undefined : Number(updated.fiber),
      });

      try {
        if (!this.isValidUUID(foodId)) {
          return;
        }
        const updateData: any = {};
        const normalizedName = buildNormalizedName(updated.name);
        const normalizedBrand = buildNormalizedBrand(updated.brand ?? null);
        const { suspicious } = validateNutrition({
          calories: Number(updated.calories) || 0,
          protein: Number(updated.protein) || 0,
          fat: Number(updated.fat) || 0,
          carbs: Number(updated.carbs) || 0,
          fiber: updated.fiber == null ? undefined : Number(updated.fiber),
        });
        
        if (food.name !== undefined) updateData.name = food.name;
        if (food.name_original !== undefined) updateData.name_original = food.name_original;
        if (food.barcode !== undefined) updateData.barcode = food.barcode;
        if (food.calories !== undefined) updateData.calories = food.calories;
        if (food.protein !== undefined) updateData.protein = food.protein;
        if (food.fat !== undefined) updateData.fat = food.fat;
        if (food.carbs !== undefined) updateData.carbs = food.carbs;
        if (food.fiber !== undefined) updateData.fiber = food.fiber;
        if (food.unit !== undefined) updateData.unit = food.unit;
        if (food.category !== undefined) updateData.category = food.category;
        if (food.brand !== undefined) updateData.brand = food.brand;
        if (food.photo !== undefined) updateData.photo = food.photo;
        if (food.aliases !== undefined) updateData.aliases = food.aliases;
        updateData.normalized_name = normalizedName;
        updateData.normalized_brand = normalizedBrand;
        updateData.nutrition_version = updated.nutrition_version ?? 1;
        updateData.verified = updated.verified ?? false;
        updateData.suspicious = updated.suspicious ?? suspicious;
        updateData.confidence_score = updated.confidenceScore ?? 0.7;
        updateData.source_version = updated.sourceVersion ?? null;
        updateData.allergens = updated.allergens ?? [];
        updateData.intolerances = updated.intolerances ?? [];

        const { error } = await supabase
          .from('foods')
          .update(updateData)
          .eq('id', foodId)
          .eq('created_by_user_id', sessionUserId)
          .eq('source', 'user');

        if (error) {
          console.error('[FoodService] Error updating in Supabase:', error);
          throw error;
        }
        userFoods[index] = updated;
        this.saveUserFoods(sessionUserId, userFoods);
      } catch (error) {
        console.error('[FoodService] Error syncing update with Supabase:', error);
        throw error;
      }
    }
  }

  /**
   * Удаляет пользовательский продукт
   */
  async deleteUserFood(foodId: string, userId: string): Promise<void> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }
    const sessionUserId = await this.getSessionUserId(userId);
    const userFoods = this.loadUserFoods(sessionUserId);
    const filtered = userFoods.filter((f) => f.id !== foodId);

    try {
      if (!this.isValidUUID(foodId)) {
        return;
      }
      const { error } = await supabase
        .from('foods')
        .delete()
        .eq('id', foodId)
        .eq('created_by_user_id', sessionUserId)
        .eq('source', 'user');

      if (error) {
        console.error('[FoodService] Error deleting from Supabase:', error);
        throw error;
      }
      this.saveUserFoods(sessionUserId, filtered);
    } catch (error) {
      console.error('[FoodService] Error syncing delete with Supabase:', error);
      throw error;
    }
  }

  /**
   * Создает пользовательский продукт только через Supabase
   */
  async createCustomFood(
    userId: string,
    data: Omit<Food, 'id' | 'source' | 'created_by_user_id' | 'createdAt' | 'updatedAt'>,
    requestId?: string,
  ): Promise<UserCustomFood> {
    const food: Food = {
      ...this.normalizeFood(data),
      source: 'user',
      created_by_user_id: userId,
    };

    return this.createUserFood(food, userId, requestId);
  }

  /**
   * Manual branded product remains a private user-owned food row.
   * `brand` is stored as an attribute, but the row still uses `source='user'`.
   * It must not be treated as a shared/public `source='brand'` catalog product.
   */
  async createManualBrandedFood(
    userId: string,
    data: Omit<Food, 'id' | 'source' | 'created_by_user_id' | 'createdAt' | 'updatedAt'>,
    requestId?: string,
  ): Promise<UserCustomFood> {
    return this.createCustomFood(userId, data, requestId);
  }

  saveFood(food: Food): void {
    this.upsertFood(this.normalizeFood(food));
  }

  getFoodById(id: string, userId?: string): Food | null {
    const all = this.loadAll();
    const local = all.find((f) => f.id === id);
    if (local) return local;
    if (userId) {
      const uf = this.loadUserFoods(userId).find((f) => f.id === id);
      if (uf) return uf;
    }
    return null;
  }

  getAllFoods(userId?: string): Food[] {
    const all = this.loadAll();
    if (userId) {
      const userFoods = this.loadUserFoods(userId);
      return [...all, ...userFoods];
    }
    return all;
  }
}

export const foodService = new FoodService();
