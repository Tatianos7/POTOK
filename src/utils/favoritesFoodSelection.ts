import type { Food } from '../types';
import type { FavoriteEntry } from '../services/favoritesService';
import { isValidCanonicalFoodId, resolveCanonicalFoodId } from './foodDiaryMultiAdd';
import { normalizeFoodText } from './foodNormalizer';

export interface FavoriteFoodCandidate {
  favorite?: FavoriteEntry;
  foodId: string;
  foodName: string;
  weight: number;
  lastUsedAt: string;
}

export type FavoriteFoodSelectionResult =
  | { kind: 'resolved'; food: Food }
  | { kind: 'blocked_suspicious_zero'; food: Food }
  | { kind: 'not_found' };

export interface FavoriteFoodSelectionDeps {
  getFoodByIdFresh: (foodId: string, userId?: string) => Promise<Food | null>;
  resolveExact: (name: string, userId?: string) => Promise<{ status: string; food: Food | null }>;
  isSuspiciousFood: (food: Food) => boolean;
}

export const safeFavoriteWeight = (weight: number | undefined): number =>
  weight !== undefined && Number.isFinite(weight) && weight > 0 ? weight : 100;

export function makeDiaryFavoriteCandidates(
  favorites: readonly FavoriteEntry[],
  recent: readonly FavoriteFoodCandidate[],
  cachedFood: (id: string) => Food | null,
): FavoriteFoodCandidate[] {
  const weights = new Map<string, number>();
  for (const item of recent) {
    if (item.foodId && !weights.has(item.foodId)) weights.set(item.foodId, item.weight);
  }
  const seen = new Set<string>();
  return favorites.flatMap((entry) => {
    const foodId = (isValidCanonicalFoodId(entry.canonicalFoodId) ? entry.canonicalFoodId : '')
      || (isValidCanonicalFoodId(entry.productId) ? entry.productId : '');
    if (!foodId && !entry.productId?.trim()) return [];
    const foodName = entry.productName?.trim() || (foodId ? cachedFood(foodId)?.name : entry.productId) || 'Сохранённый продукт';
    const key = entry.rowId || foodId || normalizeFoodText(foodName);
    if (!key || seen.has(key)) return [];
    seen.add(key);
    return [{
      foodId, foodName, lastUsedAt: entry.addedAt, favorite: entry,
      weight: safeFavoriteWeight(weights.get(foodId)),
    }];
  });
}

export async function resolveFavoriteFoodForAdd(
  candidate: FavoriteFoodCandidate,
  userId: string | undefined,
  deps: FavoriteFoodSelectionDeps,
): Promise<FavoriteFoodSelectionResult> {
  const id = candidate.foodId.trim();
  let selected: Food | null = null;
  if (isValidCanonicalFoodId(id)) {
    // A missing saved ID must not be silently replaced with a different food.
    selected = await deps.getFoodByIdFresh(id, userId);
    if (selected?.id !== id) return { kind: 'not_found' };
  } else {
    // Legacy favorites with only a name use the complete exact resolver, never the first ranked hit.
    if (!candidate.foodName.trim()) return { kind: 'not_found' };
    const exact = await deps.resolveExact(candidate.foodName, userId);
    if (exact.status === 'resolved') selected = exact.food;
  }

  if (!selected) return { kind: 'not_found' };
  const rootId = resolveCanonicalFoodId(selected);
  if (!rootId) return { kind: 'not_found' };
  const root = selected.id === rootId ? selected : await deps.getFoodByIdFresh(rootId, userId);
  if (!root || root.id !== rootId || resolveCanonicalFoodId(root) !== rootId ||
    !(root.source === 'core' || root.source === 'brand' || (userId && root.source === 'user' && root.created_by_user_id === userId))) {
    return { kind: 'not_found' };
  }
  if (deps.isSuspiciousFood(root)) return { kind: 'blocked_suspicious_zero', food: root };
  return { kind: 'resolved', food: root };
}
