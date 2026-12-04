import { getLocalDayKey } from '../utils/dayKey';
import type { MealEntry } from '../types';
import type { DiaryMealType } from './diaryCreateService';
import type { NativeManualDiaryRowV1, NativeManualDiaryTransportV1 } from './nativeManualFoodDiaryV1';
import { nativeManualFoodCopyStagingEnabled } from './nativeManualFoodStaging';

const env = (import.meta as unknown as { env?: Record<string, unknown> }).env;
// Leave disabled until the separate mixed-copy migration and preview are approved.
export const mixedFoodDiaryCopyStagingEnabled = nativeManualFoodCopyStagingEnabled &&
  env?.VITE_NATIVE_MANUAL_MIXED_COPY_STAGING === 'true';

export type MixedCopyErrorCode = 'invalid' | 'source_changed' | 'unsupported_source' | 'destination_conflict' | 'unavailable';
export class MixedCopyError extends Error {
  constructor(public readonly code: MixedCopyErrorCode) { super('mixed_diary_copy_' + code); }
}

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const nativeAmount = /^(?:0|[1-9][0-9]{0,8})\.[0-9]{3}$/;
const mealTypes: readonly DiaryMealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];

export const mixedGramKey = (id: string) => 'gram:' + id;
export const mixedNativeKey = (id: string) => 'native:' + id;

function validActualDay(date: string, today: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000-') || date > today) return false;
  const ms = Date.parse(date + 'T00:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === date;
}

// A routing hint only. The RPC independently verifies ownership and the receipt.
export const isCapturedRecipeCopyEntry = (row: MealEntry) =>
  !row.canonicalFoodId && /:recipe_(capture|copy)_[0-9a-f-]{36}$/i.test(row.idempotencyKey ?? '');

export async function copyMixedFoodDiaryV1(transport: NativeManualDiaryTransportV1, owner: string, input: {
  sourceDate: string; sourceMeal: DiaryMealType; targetDate: string; targetMeal: DiaryMealType;
  gramEntries: readonly MealEntry[]; nativeEntries: readonly NativeManualDiaryRowV1[];
  selectedKeys: readonly string[];
}): Promise<void> {
  const { sourceDate, sourceMeal, targetDate, targetMeal, gramEntries, nativeEntries, selectedKeys } = input;
  const today = getLocalDayKey();
  const keys = new Set(selectedKeys);
  if (!uuid.test(owner) || !validActualDay(sourceDate, today) || !validActualDay(targetDate, today) ||
      !mealTypes.includes(sourceMeal) || !mealTypes.includes(targetMeal) || (sourceDate === targetDate && sourceMeal === targetMeal) ||
      !keys.size || keys.size > 100 || keys.size !== selectedKeys.length || !gramEntries.length || (!nativeEntries.length &&
      !gramEntries.some(row => keys.has(mixedGramKey(row.id)) && isCapturedRecipeCopyEntry(row)))) {
    throw new MixedCopyError('invalid');
  }

  const grams = gramEntries.filter(row => keys.has(mixedGramKey(row.id)));
  const native = nativeEntries.filter(row => keys.has(mixedNativeKey(row.id)));
  if (grams.length + native.length !== keys.size ||
    new Set(grams.map(row => row.id.toLowerCase())).size !== grams.length ||
    new Set(native.map(row => row.id.toLowerCase())).size !== native.length ||
    grams.some(row => !uuid.test(row.id) || !Number.isFinite(row.weight) || row.weight <= 0 ||
      row.weight > 999999.99 || Number(row.weight.toFixed(2)) !== row.weight) ||
    native.some(row => !uuid.test(row.id) || row.snapshot.ownerId !== owner || row.date !== sourceDate ||
      row.mealType !== sourceMeal || !nativeAmount.test(row.snapshot.amount) || row.snapshot.amount === '0.000')) {
    throw new MixedCopyError('source_changed');
  }

  const { data, error } = await transport.rpc('copy_mixed_food_diary_v1', {
    p_source_day: sourceDate, p_source_meal_type: sourceMeal,
    p_target_day: targetDate, p_target_meal_type: targetMeal,
    p_gram_source_ids: grams.map(row => row.id.toLowerCase()),
    p_gram_expected_amounts: grams.map(row => row.weight.toFixed(2)),
    p_native_source_ids: native.map(row => row.id.toLowerCase()),
    p_native_expected_amounts: native.map(row => row.snapshot.amount),
    p_time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  });
  if (error?.code === 'P0002') throw new MixedCopyError('source_changed');
  if (error?.code === '22023') throw new MixedCopyError('invalid');
  if (error?.code === 'PM002') throw new MixedCopyError('unsupported_source');
  if (error?.code === '23505') throw new MixedCopyError('destination_conflict');
  if (error?.code === '40001') throw new MixedCopyError('unavailable');
  if (error || data !== keys.size) throw new MixedCopyError('unavailable');
}
