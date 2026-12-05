import { ParsedRecipeIngredient } from './recipeParser';

export interface CalculatedIngredient extends ParsedRecipeIngredient {
  proteins: number;
  fats: number;
  carbs: number;
  calories: number;
  canonical_food_id?: string | null;
  resolution_status?: 'resolved' | 'ambiguous' | 'unresolved';
  resolution_reason?: 'catalog_match' | 'catalog_unmatched' | 'demo_match_only' | 'unit_conversion_missing' | 'catalog_ambiguous' | 'catalog_unavailable' | 'invalid_nutrition';
  resolved_food_name?: string | null;
  usedCatalogDefault?: boolean;
  candidate_food_names?: string[];
  warning?: string | null;
}

export interface NutritionTotals {
  total: { proteins: number; fats: number; carbs: number; calories: number; weight: number };
  per100: { proteins: number; fats: number; carbs: number; calories: number };
}

export function calcTotals(items: CalculatedIngredient[]): NutritionTotals {
  const total = items.reduce(
    (acc, i) => {
      const canContributeToTotals =
        (i.resolution_status === 'resolved' && Boolean(i.canonical_food_id)) ||
        i.resolution_reason === 'demo_match_only';

      if (!canContributeToTotals) {
        return acc;
      }
      acc.proteins += i.proteins;
      acc.fats += i.fats;
      acc.carbs += i.carbs;
      acc.calories += i.calories;
      acc.weight += i.quantity_g ?? i.gramsEquivalent ?? i.amountGrams;
      return acc;
    },
    { proteins: 0, fats: 0, carbs: 0, calories: 0, weight: 0 }
  );

  const weight100 = total.weight > 0 ? total.weight : 100;
  const per100 = {
    proteins: (total.proteins * 100) / weight100,
    fats: (total.fats * 100) / weight100,
    carbs: (total.carbs * 100) / weight100,
    calories: (total.calories * 100) / weight100,
  };

  // Keep the original precision until persistence or rendering.
  return { total, per100 };
}

export function calcRecipeDiaryPortion(
  per100: NutritionTotals['per100'],
  weight: number,
): NutritionTotals['per100'] | null {
  if (!Number.isFinite(weight) || weight <= 0 ||
      !Object.values(per100).every(value => Number.isFinite(value) && value >= 0)) return null;
  const multiplier = weight / 100;
  const totals = {
    calories: per100.calories * multiplier,
    proteins: per100.proteins * multiplier,
    fats: per100.fats * multiplier,
    carbs: per100.carbs * multiplier,
  };
  return Object.values(totals).every(Number.isFinite) ? totals : null;
}
