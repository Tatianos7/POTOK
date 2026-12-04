import { getLocalDayKey } from '../utils/dayKey';
import type { DiaryMealType } from './diaryCreateService';
import type { NativeManualDiaryRowV1, NativeManualDiaryTransportV1 } from './nativeManualFoodDiaryV1';

export class NativeManualCopyError extends Error {
  constructor(public readonly code: 'invalid' | 'source_changed' | 'mixed_source' | 'destination_conflict' | 'unavailable') {
    super('native_manual_copy_' + code);
  }
}

const nativeId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const nativeAmount = /^(?:0|[1-9][0-9]{0,8})\.[0-9]{3}$/;
const mealTypes: readonly DiaryMealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];

function validDay(day: string, today: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day.startsWith('0000-') || day > today) return false;
  const parsed = new Date(day + 'T00:00:00Z');
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === day;
}

export async function copyNativeManualFoodDiaryV1(
  transport: NativeManualDiaryTransportV1,
  ownerId: string,
  input: {
    sourceDate: string; sourceMealType: DiaryMealType;
    targetDate: string; targetMealType: DiaryMealType;
    rows: readonly NativeManualDiaryRowV1[];
  },
): Promise<void> {
  const { sourceDate, sourceMealType, targetDate, targetMealType, rows } = input;
  const today = getLocalDayKey();
  if (!nativeId.test(ownerId) || !validDay(sourceDate, today) || !validDay(targetDate, today) ||
      !mealTypes.includes(sourceMealType) || !mealTypes.includes(targetMealType) ||
      (sourceDate === targetDate && sourceMealType === targetMealType) ||
      !rows.length || rows.length > 100) throw new NativeManualCopyError('invalid');

  const sourceIds = rows.map((row) => row.id.toLowerCase());
  if (new Set(sourceIds).size !== rows.length || rows.some(
    (row) => row.snapshot.ownerId !== ownerId || row.date !== sourceDate || row.mealType !== sourceMealType ||
      !nativeId.test(row.id) || !nativeAmount.test(row.snapshot.amount) || row.snapshot.amount === '0.000',
  )) throw new NativeManualCopyError('source_changed');

  const { data, error } = await transport.rpc('copy_native_manual_food_diary_v1', {
    p_source_day: sourceDate,
    p_source_meal_type: sourceMealType,
    p_target_day: targetDate,
    p_target_meal_type: targetMealType,
    p_source_ids: sourceIds,
    p_expected_amounts: rows.map((row) => row.snapshot.amount),
    p_time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  });
  if (error?.code === 'PM001') throw new NativeManualCopyError('mixed_source');
  if (error?.code === 'P0002') throw new NativeManualCopyError('source_changed');
  if (error?.code === '23505') throw new NativeManualCopyError('destination_conflict');
  if (error?.code === '22023') throw new NativeManualCopyError('invalid');
  if (error || data !== rows.length) throw new NativeManualCopyError('unavailable');
}
