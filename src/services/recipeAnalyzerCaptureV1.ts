import { Capacitor } from '@capacitor/core';
import type { NativeManualDiaryTransportV1 } from './nativeManualFoodDiaryV1';
import { supabase } from '../lib/supabaseClient';
import type { CalculatedIngredient } from '../utils/nutritionCalculator';
import { isNativeManualFoodStaging } from './nativeManualFoodStaging';
import { androidFreeParityEnabled } from './androidFreeParity';

const env = (import.meta as unknown as { env?: Record<string, unknown> }).env;
export function isRecipeAnalyzerCaptureEnabled(input: {
  staging: unknown; web: unknown; backend: unknown; native: boolean; androidParity?: boolean;
}) {
  if (input.native) return input.androidParity === true;
  return (isNativeManualFoodStaging(input.staging, input.backend) ||
    (input.web === 'true' && input.backend === 'https://dtsdnhbcwpbfrhcazqkb.supabase.co'));
}

export const recipeAnalyzerCaptureEnabled = isRecipeAnalyzerCaptureEnabled({
  staging: env?.VITE_RECIPE_ANALYZER_CAPTURE_STAGING,
  web: env?.VITE_RECIPE_ANALYZER_CAPTURE_WEB,
  backend: env?.VITE_SUPABASE_URL,
  native: Capacitor.isNativePlatform(), androidParity: androidFreeParityEnabled,
});

type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snack';
type Destination = { day: string; mealType: Meal; weight: number };
export type AnalyzerCapture = {
  userId: string;
  name: string;
  ingredients: CalculatedIngredient[];
} & ({ mode: 'recipe'; destination?: never } | { mode: 'diary' | 'both'; destination: Destination });

export class AnalyzerCaptureError extends Error {
  constructor(public readonly code: string) { super('recipe_capture_' + code); }
}

// Opaque retry IDs only. Never persist the ingredient text, meal data, or session credentials.
const inMemory = new Map<string, string>();
const getRetryKey = async (owner: string, intent: string) => {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(owner + '\n' + intent));
  return 'potok:recipe-capture:v1:' + Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('');
};

function attemptKey(key: string) {
  let existing = inMemory.get(key);
  try { existing ??= sessionStorage.getItem(key) ?? undefined; } catch { /* in-memory retry still available */ }
  if (existing && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(existing)) return existing;
  const fresh = crypto.randomUUID();
  inMemory.set(key, fresh);
  try { sessionStorage.setItem(key, fresh); } catch { /* do not drop the in-memory key */ }
  return fresh;
}

const clearKey = (key: string) => {
  inMemory.delete(key);
  try { sessionStorage.removeItem(key); } catch { /* cannot remove an unavailable store */ }
};

const sameOwner = async (owner: string) => {
  const session = await supabase?.auth.getSession();
  return !session?.error && session?.data.session?.user.id === owner;
};

// The ordinary recipe path must never send a native volume/portion request.
export function capturedRecipeCopyTransport(owner: string): NativeManualDiaryTransportV1 {
  const sb = supabase;
  if (!recipeAnalyzerCaptureEnabled || !sb) throw new AnalyzerCaptureError('unavailable');
  return {
    async rpc(name, args) {
      if (name !== 'copy_mixed_food_diary_v1' ||
          !Array.isArray(args.p_native_source_ids) || args.p_native_source_ids.length !== 0 ||
          !Array.isArray(args.p_native_expected_amounts) || args.p_native_expected_amounts.length !== 0 ||
          !(await sameOwner(owner))) return {data: null, error: {code: '42501'}};
      const response = await sb.rpc(name, args);
      return (await sameOwner(owner)) ? response : {data: null, error: {code: '42501'}};
    },
  };
}

export async function saveRecipeAnalyzerCapture(input: AnalyzerCapture) {
  const sb = supabase;
  if (!recipeAnalyzerCaptureEnabled || !sb) throw new AnalyzerCaptureError('unavailable');
  if (!(await sameOwner(input.userId))) throw new AnalyzerCaptureError('auth');
  if (!input.ingredients.length || input.ingredients.some(i => i.resolution_status !== 'resolved' || !i.canonical_food_id)) {
    throw new AnalyzerCaptureError('unresolved');
  }
  const args = {
    p_mode: input.mode,
    p_name: input.name.trim(),
    p_ingredients: input.ingredients.map(item => ({
      name: item.usedCatalogDefault ? (item.resolved_food_name ?? item.name) : item.name, canonical_food_id: item.canonical_food_id,
      grams: item.quantity_g ?? item.gramsEquivalent ?? item.amountGrams,
      quantity: item.originalAmount ?? item.quantity ?? item.amount,
      unit: item.unit || 'g',
      display_amount: item.displayAmount ?? (item.originalAmount != null ? String(item.originalAmount) : null),
      display_unit: item.originalUnit ?? item.displayUnit ?? null,
      calories: item.calories, proteins: item.proteins, fats: item.fats, carbs: item.carbs,
    })),
    p_day: input.destination?.day ?? null,
    p_meal_type: input.destination?.mealType ?? null,
    p_weight_g: input.destination?.weight ?? null,
    p_time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  };
  const key = await getRetryKey(input.userId, JSON.stringify(args));
  const result = await sb.rpc('save_recipe_analyzer_capture_v1', { p_attempt_id: attemptKey(key), ...args });
  if (result.error) {
    const { message, code } = result.error;
    if (message === 'recipe_capture_analysis_changed') throw new AnalyzerCaptureError('analysis_changed');
    if (message === 'recipe_capture_bad_grams' || message === 'recipe_capture_invalid_diary_destination') {
      throw new AnalyzerCaptureError('weight');
    }
    if (message === 'recipe_capture_already_removed') throw new AnalyzerCaptureError('removed');
    if (code === 'PGRST202' || code === '42883') throw new AnalyzerCaptureError('unavailable');
    if (code === '23505') throw new AnalyzerCaptureError('conflict');
    if (code === '42501') throw new AnalyzerCaptureError('auth');
    throw new AnalyzerCaptureError('retry');
  }
  if (!(await sameOwner(input.userId))) throw new AnalyzerCaptureError('auth');
  const recipeId = result.data?.recipe_id;
  const entryId = result.data?.entry_id;
  if ((input.mode === 'diary' ? recipeId !== null : typeof recipeId !== 'string') ||
      (input.mode === 'recipe' ? entryId !== null : typeof entryId !== 'string')) {
    throw new AnalyzerCaptureError('retry');
  }
  clearKey(key);
  return { recipeId: recipeId as string | null, entryId: entryId as string | null };
}

export function analyzerCaptureErrorMessage(issue: unknown) {
  const code = issue instanceof AnalyzerCaptureError ? issue.code : null;
  switch (code) {
    case 'analysis_changed': return 'Данные ингредиента обновились. Проанализируйте рецепт снова.';
    case 'weight': return 'Проверьте вес. Для сохранения укажите не более двух знаков после запятой.';
    case 'unresolved': return 'Не все ингредиенты подтверждены. Проверьте состав рецепта.';
    case 'removed': return 'Предыдущая запись была удалена. Повтор её не восстановит.';
    case 'conflict': return 'Не удалось подтвердить предыдущую попытку. Проверьте дневник и «Мои рецепты».';
    case 'unavailable': return 'Сохранение рецепта сейчас недоступно. Ничего не добавлено через старую форму.';
    case 'auth': return 'Войдите снова в тот же аккаунт, чтобы закончить сохранение.';
    default: return 'Сохранение не подтверждено. Повторите с теми же данными: дублей не будет.';
  }
}
