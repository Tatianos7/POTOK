export interface Recipe {
  id: string;
  name: string;
  image?: string | null;
  // Для рецептов из анализатора - общие калории (не на 100г)
  cookedYieldGrams?: number | null;
  totalCalories?: number;
  totalProteins?: number;
  totalFats?: number;
  totalCarbs?: number;
  // Для дефолтных рецептов - калории на 100г
  caloriesPer100?: number;
  proteinsPer100?: number;
  fatsPer100?: number;
  carbsPer100?: number;
  ingredients?: Array<{
    name: string;
    canonical_food_id?: string | null;
    resolution_status?: 'resolved' | 'ambiguous' | 'unresolved';
    quantity: number;
    unit: string;
    // A native volume or portion has no inferred mass.
    grams: number | null;
    source_unit?: 'ml' | 'portion';
    brand?: string | null;
    calories: number;
    proteins: number;
    fats: number;
    carbs: number;
    display_amount?: string | null;
    display_unit?: string | null;
  }>;
  instructions?: string;
  category?: string;
  isFavorite?: boolean;
  isInCollection?: boolean;
  source?: 'recipe_analyzer' | 'manual' | 'default' | 'meal';
  createdAt: string;
  updatedAt: string;
  userId?: string; // для "МОИ РЕЦЕПТЫ"
}

export type RecipeTab = 'my' | 'favorites' | 'collection';

