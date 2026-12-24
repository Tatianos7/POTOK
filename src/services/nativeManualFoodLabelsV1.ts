import type { NativeManualDiaryRowV1, NativeManualDiaryTransportV1 } from './nativeManualFoodDiaryV1';
import type { NutritionValuesV1 } from '../utils/nutritionIntegrityV1';

const env = (import.meta as unknown as { env?: Record<string, unknown> }).env;
export const nativeManualLabelReuseEnabled = env?.VITE_NATIVE_MANUAL_LABEL_REUSE === 'true';

export type NativeManualFoodLabelV1 = Readonly<{
  id: string;
  name: string;
  brand: string | null;
  perBasis: NutritionValuesV1;
} & ({ basis: 'PER_100_ML'; unit: 'ml' } | { basis: 'PER_PORTION'; unit: 'portion' })>;

export type ReuseNativeManualFoodLabelV1 = Readonly<{
  labelId: string;
  entryId: string;
  date: string;
  mealType: NativeManualDiaryRowV1['mealType'];
  amount: string;
  // Capture this alongside the operation ID, not on each retry.
  timeZone: string;
}>;

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const decimal = /^(0|[1-9][0-9]{0,8})(\.[0-9]{1,3})?$/;
const fields = ['calories', 'protein', 'fat', 'carbs'] as const;
const isDecimal = (x: unknown): x is string => typeof x === 'string' && decimal.test(x);
const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const isId = (x: unknown): x is string => typeof x === 'string' && uuid.test(x);
const invalid = () => new Error('native_label_invalid_response');

export function parseLabel(raw: unknown): NativeManualFoodLabelV1 {
  if (!object(raw) || !isId(raw.id) || typeof raw.name !== 'string' || !raw.name.trim() ||
      (raw.brand !== null && typeof raw.brand !== 'string') || !object(raw.per_basis) ||
      !fields.every(k => isDecimal(raw.per_basis && (raw.per_basis as Record<string, unknown>)[k])) ||
      (raw.per_basis.fiber !== null && !isDecimal(raw.per_basis.fiber))) throw invalid();
  const base = {id: raw.id, name: raw.name, brand: raw.brand, perBasis: Object.freeze({
    calories: raw.per_basis.calories as string, protein: raw.per_basis.protein as string,
    fat: raw.per_basis.fat as string, carbs: raw.per_basis.carbs as string, fiber: raw.per_basis.fiber as string | null,
  })};
  if (raw.basis === 'PER_100_ML' && raw.unit === 'ml') return Object.freeze({...base, basis: raw.basis, unit: raw.unit});
  if (raw.basis === 'PER_PORTION' && raw.unit === 'portion') return Object.freeze({...base, basis: raw.basis, unit: raw.unit});
  throw invalid();
}

export function createNativeManualFoodLabelsV1(transport: NativeManualDiaryTransportV1) {
  return {
    async list(afterId: string | null = null, limit = 50) {
      if ((afterId !== null && !isId(afterId)) || !Number.isInteger(limit) || limit < 1 || limit > 100)
        throw new Error('native_label_invalid_input');
      const {data, error} = await transport.rpc('list_native_manual_food_labels_v1', {
        p_after_id: afterId, p_limit: limit,
      });
      if (error) throw Object.assign(new Error('native_label_list_failed'), {code: error.code});
      if (!object(data) || !Array.isArray(data.labels) || data.labels.length > limit ||
        (data.next_after_id !== null && !isId(data.next_after_id))) throw invalid();
      const labels = data.labels.map(parseLabel);
      let previous = afterId?.toLowerCase() ?? '';
      for (const label of labels) {
        const id = label.id.toLowerCase();
        if (id <= previous) throw invalid();
        previous = id;
      }
      if (data.next_after_id !== null && (labels.length !== limit || data.next_after_id.toLowerCase() !== previous))
        throw invalid();
      return Object.freeze({labels: Object.freeze(labels), nextAfterId: data.next_after_id});
    },

    async reuse(input: ReuseNativeManualFoodLabelV1) {
      const amount = input.amount.trim().replace(',', '.');
      const dt = new Date(input.date + 'T00:00:00Z');
      if (!isId(input.labelId) || !isId(input.entryId) ||
          !/^\d{4}-\d{2}-\d{2}$/.test(input.date) || input.date.startsWith('0000-') ||
          !Number.isFinite(dt.valueOf()) || dt.toISOString().slice(0, 10) !== input.date ||
          !['breakfast', 'lunch', 'dinner', 'snack'].includes(input.mealType) ||
          !isDecimal(amount) || Number(amount) <= 0 || !input.timeZone.trim())
        throw new Error('native_label_invalid_input');
      const entryId = input.entryId.toLowerCase();
      const {data, error} = await transport.rpc('reuse_native_manual_food_label_v1', {
        p_food_id: input.labelId.toLowerCase(), p_entry_id: entryId, p_day: input.date,
        p_meal_type: input.mealType, p_amount: amount, p_time_zone: input.timeZone,
      });
      if (error) throw Object.assign(new Error('native_label_reuse_failed'), {code: error.code});
      if (!object(data) || data.entry_id !== entryId || typeof data.replayed !== 'boolean') throw invalid();
      return Object.freeze({entryId, replayed: data.replayed});
    },
  };
}
