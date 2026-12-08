import type { DiaryAmounts } from '../services/freeDiaryForwardCopyV1';

export const diaryNutrients = [
  { key: 'protein', label: 'Белки', unit: ' г', digits: 1 },
  { key: 'fat', label: 'Жиры', unit: ' г', digits: 1 },
  { key: 'carbs', label: 'Углеводы', unit: ' г', digits: 1 },
  { key: 'calories', label: 'Ккал', unit: '', digits: 0 },
] as const;

const formatters = [
  new Intl.NumberFormat('ru-RU', { useGrouping: false, maximumFractionDigits: 0 }),
  new Intl.NumberFormat('ru-RU', { useGrouping: false, maximumFractionDigits: 1 }),
];

export const formatDiaryNutrient = (value: number, digits: 0 | 1) => formatters[digits].format(value);

// Subtract the saved amounts, not the numbers already rounded for display.
export function diaryTargetBalance(totals: DiaryAmounts, targets: DiaryAmounts) {
  function difference(goal: number, actual: number, digits: 0 | 1) {
    const delta = goal - actual;
    const factor = 10 ** digits;
    // Keep decimal boundaries (e.g. 10 - 9.95 = 0.05) stable after subtraction.
    const error = Number.EPSILON * Math.max(Math.abs(goal), Math.abs(actual), 1);
    const amount = Math.round((Math.abs(delta) + error) * factor) / factor;
    return { remaining: delta > 0 ? amount : 0, over: delta < 0 ? amount : 0 };
  }
  return {
    calories: difference(targets.calories, totals.calories, 0),
    protein: difference(targets.protein, totals.protein, 1),
    fat: difference(targets.fat, totals.fat, 1),
    carbs: difference(targets.carbs, totals.carbs, 1),
  };
}
