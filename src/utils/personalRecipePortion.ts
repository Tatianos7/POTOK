import type { Recipe } from '../types/recipe';

export function parseRecipeGrams(value: string): number | null {
  const clean = value.trim().replace(',', '.');
  if (!/^\d{0,6}(?:\.\d{1,2})?$/.test(clean)) return null;
  const number = Number(clean);
  return Number.isFinite(number) && number >= 0.01 && number <= 999999.99 ? number : null;
}

export function isMixedMealRecipe(recipe: Recipe): boolean {
  return recipe.ingredients?.some(item => item.source_unit === 'ml' || item.source_unit === 'portion') ?? false;
}

export function previewSavedRecipePortion(recipe: Recipe, weight: number | null) {
  const grams = recipe.cookedYieldGrams ?? (isMixedMealRecipe(recipe)
    ? null : recipe.ingredients?.reduce((sum, item) => sum + (item.grams ?? NaN), 0));
  const values = [recipe.totalCalories, recipe.totalProteins, recipe.totalFats, recipe.totalCarbs] as const;
  if (!weight || !grams || !Number.isFinite(grams) || grams < 0.01 ||
      !values.every(value => typeof value === 'number' && Number.isFinite(value) && value >= 0) ||
      !values.some(value => value && value > 0)) return null;
  // Mirrors the database's hundredths and half-up, without intermediate per-100 g rounding.
  const denominator = BigInt(Math.round(grams * 100));
  const portion = BigInt(Math.round(weight * 100));
  const scale = (value: number | undefined) =>
    Number((2n * BigInt(Math.round((value ?? 0) * 100)) * portion + denominator) / (2n * denominator)) / 100;
  const [calories, proteins, fats, carbs] = values.map(scale);
  return { calories, proteins, fats, carbs };
}
