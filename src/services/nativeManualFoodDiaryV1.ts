import { parseLabel, type NativeManualFoodLabelV1 } from './nativeManualFoodLabelsV1';
import { validProductBarcode } from '../utils/productBarcode';
/** Versioned native-label diary adapter. Keep off the gram-only Food/MealEntry path. */
import type { DailyMeals } from '../types';
import type { NutritionValuesV1 } from '../utils/nutritionIntegrityV1';
import {
  createNativeManualFoodSnapshotV1, resizeNativeManualFoodSnapshotV1,
  type NativeManualFoodSnapshotV1,
  type NativeManualLabelBasisV1,
} from '../utils/nativeManualFoodSnapshotV1';

const mealTypes = ['breakfast', 'lunch', 'dinner', 'snack'] as const;
type MealType = typeof mealTypes[number];
const nutrients = ['calories', 'protein', 'fat', 'carbs'] as const;
const nutritionKeys = [...nutrients, 'fiber'] as const;
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type NativeManualDiaryRowV1 = Readonly<{
  id: string;
  date: string;
  mealType: MealType;
  name: string;
  brand: string | null;
  createdAt: string;
  snapshot: NativeManualFoodSnapshotV1;
}>;

export interface SaveNativeManualDiaryV1 {
  entryId: string;
  foodId: string;
  barcode?: string | null;
  date: string;
  mealType: MealType;
  name: string;
  brand?: string | null;
  perBasis: NutritionValuesV1;
  basis: NativeManualLabelBasisV1;
  quantity: { unit: 'ml' | 'portion'; amount: string };
}

export type SaveNativeManualLabelV2 = Pick<SaveNativeManualDiaryV1, 'foodId' | 'barcode' | 'name' | 'brand' | 'perBasis' | 'basis'>;

/** Check the declared nutrition at its exact label basis, not a diary portion. */
export function validateNativeManualLabelV2(input: SaveNativeManualLabelV2, ownerId: string) {
  return createNativeManualFoodSnapshotV1({ ownerId, foodId: input.foodId, basis: input.basis, perBasis: input.perBasis },
    input.basis === 'PER_100_ML' ? { unit: 'ml', amount: '100' } : { unit: 'portion', amount: '1' });
}

export interface NativeManualDiaryTransportV1 {
  rpc(functionName: string, args: Record<string, unknown>):
    PromiseLike<{ data: unknown; error: { code?: string } | null }>;
}

function obj(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function isDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && idPattern.test(value);
}

function isMealType(value: unknown): value is MealType {
  return typeof value === 'string' && mealTypes.some((meal) => meal === value);
}

function parseNutrition(value: unknown): NutritionValuesV1 | null {
  const x = obj(value);
  if (!x || typeof x.calories !== 'string' || typeof x.protein !== 'string' ||
      typeof x.fat !== 'string' || typeof x.carbs !== 'string' ||
      (x.fiber !== null && typeof x.fiber !== 'string')) return null;
  return { calories: x.calories, protein: x.protein, fat: x.fat, carbs: x.carbs, fiber: x.fiber };
}

const decimalEquivalent = (a: string | null, b: string | null) =>
  a === null || b === null ? a === b : Number(a) === Number(b);

function readRow(raw: unknown, ownerId: string, expectedDate: string): NativeManualDiaryRowV1 {
  const x = obj(raw);
  if (!x || x.version !== 1 || x.status !== 'ESTIMATE' || x.normalized_grams !== null ||
      x.day !== expectedDate || !isId(x.id) || !isId(x.food_id) || !isMealType(x.meal_type) ||
      typeof x.name !== 'string' || !x.name.trim() ||
      (x.brand !== null && typeof x.brand !== 'string') ||
      typeof x.created_at !== 'string' || !Number.isFinite(Date.parse(x.created_at)) ||
      (x.basis !== 'PER_100_ML' && x.basis !== 'PER_PORTION') ||
      (x.unit !== 'ml' && x.unit !== 'portion') || typeof x.amount !== 'string') {
    throw new Error('native_diary_invalid_response');
  }

  const perBasis = parseNutrition(x.per_basis);
  const totals = parseNutrition(x.totals);
  const snapshot = perBasis && createNativeManualFoodSnapshotV1({
    ownerId, foodId: x.food_id, basis: x.basis, perBasis,
  }, { unit: x.unit, amount: x.amount });

  if (!snapshot || !totals || x.amount !== snapshot.amount ||
      !nutritionKeys.every((k) => totals[k] === snapshot.totals[k])) {
    throw new Error('native_diary_invalid_response');
  }
  return Object.freeze({
    id: x.id, date: expectedDate, mealType: x.meal_type, name: x.name, brand: x.brand,
    createdAt: x.created_at, snapshot,
  });
}

export function createNativeManualFoodDiaryV1(transport: NativeManualDiaryTransportV1, ownerId: string) {
  // ownerId is a local snapshot context only and is never sent as authority.
  if (!isId(ownerId)) throw new Error('native_diary_auth_required');
  return {
    async changeAmount(entry: NativeManualDiaryRowV1, amount: string) {
      if (entry.snapshot.ownerId !== ownerId) throw new Error('native_diary_auth_required');
      const snapshot = resizeNativeManualFoodSnapshotV1(entry.snapshot, { unit: entry.snapshot.unit, amount });
      if (!snapshot) throw new Error('native_diary_invalid_input');
      const { data, error } = await transport.rpc('mutate_native_manual_food_diary_v1', {
        p_day: entry.date, p_entry_id: entry.id, p_expected_amount: entry.snapshot.amount, p_amount: snapshot.amount,
      });
      if (error) throw Object.assign(new Error('native_diary_edit_failed'), { code: error.code });
      const row = readRow(data, ownerId, entry.date);
      if (row.id !== entry.id || row.snapshot.foodId !== entry.snapshot.foodId ||
          row.mealType !== entry.mealType || row.name !== entry.name || row.brand !== entry.brand ||
          row.snapshot.amount !== snapshot.amount || row.snapshot.basis !== snapshot.basis ||
          !nutritionKeys.every((key) => decimalEquivalent(row.snapshot.perBasis[key], snapshot.perBasis[key]))) {
        throw new Error('native_diary_invalid_response');
      }
      return row;
    },

    async remove(entry: NativeManualDiaryRowV1) {
      if (entry.snapshot.ownerId !== ownerId) throw new Error('native_diary_auth_required');
      const { data, error } = await transport.rpc('mutate_native_manual_food_diary_v1', {
        p_day: entry.date, p_entry_id: entry.id, p_expected_amount: entry.snapshot.amount, p_amount: null,
      });
      if (error || data !== null) throw Object.assign(new Error('native_diary_delete_failed'), { code: error?.code });
    },

    async saveLabel(input: SaveNativeManualLabelV2): Promise<NativeManualFoodLabelV1> {
      const foodId = input.foodId.toLowerCase();
      const name = input.name.trim(), brand = input.brand?.trim() || null;
      const barcode = input.barcode ?? null;
      const snapshot = validateNativeManualLabelV2(input, ownerId);
      if (!isId(foodId) || !name || Array.from(name).length > 200 ||
          (brand && Array.from(brand).length > 120) || !snapshot ||
          (barcode !== null && validProductBarcode(barcode) !== barcode))
        throw new Error('native_label_invalid_input');
      const { data, error } = await transport.rpc('save_native_manual_food_label_only_v2', {
        p_food_id: foodId, p_name: name, p_brand: brand, p_basis: input.basis,
        p_per_basis: snapshot.perBasis, p_barcode: barcode,
      });
      if (error) throw Object.assign(new Error('native_label_save_failed'), { code: error.code });
      const row = parseLabel(data);
      // Exact duplicate labels may be reused by the server, so verify all values and
      // the barcode, not merely the requested UUID.
      if (row.name !== name || row.brand !== brand || row.basis !== input.basis ||
          obj(data)?.barcode !== barcode ||
          !nutritionKeys.every(key => decimalEquivalent(row.perBasis[key], input.perBasis[key])))
        throw new Error('native_label_invalid_response');
      return row;
    },

    async save(input: SaveNativeManualDiaryV1): Promise<NativeManualDiaryRowV1> {
      const foodId = input.foodId.toLowerCase();
      const entryId = input.entryId.toLowerCase();
      const name = input.name.trim();
      const brand = input.brand?.trim() || null;
      if (!isId(foodId) || !isId(entryId) || !isDay(input.date) || !isMealType(input.mealType) || !name) {
        throw new Error('native_diary_invalid_input');
      }
      const snapshot = createNativeManualFoodSnapshotV1({
        ownerId, foodId, basis: input.basis, perBasis: input.perBasis,
      }, input.quantity);
      if (!snapshot) throw new Error('native_diary_invalid_input');

      const barcode = input.barcode ?? null;
      if (barcode !== null && validProductBarcode(barcode) !== barcode) throw new Error('native_diary_invalid_input');
      const { data, error } = await transport.rpc(barcode ? 'save_native_manual_food_diary_barcode_v2' : 'save_native_manual_food_diary_v1', {
        ...(barcode ? {p_barcode: barcode} : {}),
        p_food_id: foodId, p_entry_id: entryId, p_day: input.date,
        p_meal_type: input.mealType, p_name: name, p_brand: brand,
        p_basis: snapshot.basis, p_unit: snapshot.unit,
        p_amount: snapshot.amount, p_per_basis: snapshot.perBasis,
        p_time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      });
      if (error) throw Object.assign(new Error('native_diary_save_failed'), { code: error.code });
      const row = readRow(data, ownerId, input.date);
      if ((barcode && obj(data)?.barcode !== barcode) || row.id !== entryId || row.snapshot.foodId !== foodId ||
          row.mealType !== input.mealType || row.name !== name || row.brand !== brand ||
          row.snapshot.amount !== snapshot.amount || row.snapshot.basis !== snapshot.basis ||
          !nutritionKeys.every((key) => decimalEquivalent(row.snapshot.perBasis[key], snapshot.perBasis[key]))) {
        throw new Error('native_diary_invalid_response');
      }
      return row;
    },

    async readDay(date: string): Promise<readonly NativeManualDiaryRowV1[]> {
      if (!isDay(date)) throw new Error('native_diary_invalid_input');
      const { data, error } = await transport.rpc('read_native_manual_food_diary_day_v1', { p_day: date });
      if (error) throw Object.assign(new Error('native_diary_read_failed'), { code: error.code });
      if (!Array.isArray(data)) throw new Error('native_diary_invalid_response');
      const rows = data.map((item) => readRow(item, ownerId, date));
      if (new Set(rows.map((row) => row.id)).size !== rows.length) throw new Error('native_diary_duplicate_entry');
      return Object.freeze(rows);
    },
  };
}

type DiaryNutrient = typeof nutrients[number];
type MacroTotals = Record<DiaryNutrient, number>;
type MealTotals = Readonly<MacroTotals & { knownWeightGrams: number; unknownWeightCount: number }>;

const milli = (value: string): bigint => {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, '0'));
};
function legacyMilli(value: number): bigint {
  if (!Number.isFinite(value) || value < 0 || value > 999999.999) throw new Error('legacy_diary_invalid_amount');
  return milli(value.toFixed(3));
}

function pack(source: Record<DiaryNutrient, bigint> & { weight: bigint; unknown: number }): MealTotals {
  const { calories, protein, fat, carbs, weight, unknown } = source;
  return {
    calories: Number(calories) / 1000, protein: Number(protein) / 1000,
    fat: Number(fat) / 1000, carbs: Number(carbs) / 1000,
    knownWeightGrams: Number(weight) / 1000, unknownWeightCount: unknown,
  };
}

const accum = () => ({ calories: 0n, protein: 0n, fat: 0n, carbs: 0n, weight: 0n, unknown: 0 });

/**
 * Combines versioned native items with canonical legacy FACT entries for one day.
 * Never extends or fills in MealEntry.weight. Preserve separate typed lists
 * so the legacy copy/edit path cannot accidentally write native food.
 */
export function summarizeDiaryWithNativeRowsV1(
  legacy: DailyMeals, native: readonly NativeManualDiaryRowV1[],
): Readonly<{ total: MealTotals; meals: Record<MealType, MealTotals> }> {
  if (!isDay(legacy.date) || native.some((row) => row.date !== legacy.date || !isMealType(row.mealType))) {
    throw new Error('native_diary_day_mismatch');
  }
  if (new Set(native.map((row) => row.id)).size !== native.length) throw new Error('native_diary_duplicate_entry');

  const totalsByMeal = { breakfast: accum(), lunch: accum(), dinner: accum(), snack: accum() };
  const total = accum();
  for (const mealType of mealTypes) {
    const accum = totalsByMeal[mealType];
    for (const entry of legacy[mealType]) {
      for (const n of nutrients) accum[n] += legacyMilli(entry[n]);
      accum.weight += legacyMilli(entry.weight);
    }
    for (const row of native) {
      if (row.mealType !== mealType) continue;
      for (const n of nutrients) accum[n] += milli(row.snapshot.totals[n]);
      accum.unknown++;
    }
    for (const n of nutrients) total[n] += accum[n];
    total.weight += accum.weight;
    total.unknown += accum.unknown;
  }
  return {
    total: pack(total), meals: {
      breakfast: pack(totalsByMeal.breakfast), lunch: pack(totalsByMeal.lunch),
      dinner: pack(totalsByMeal.dinner), snack: pack(totalsByMeal.snack),
    },
  };
}
