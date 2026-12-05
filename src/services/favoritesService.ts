import { Food } from '../types';
import { foodService } from './foodService';
import { supabase } from '../lib/supabaseClient';
import { makeFavoriteRowId } from '../utils/favoriteRowId';
import { getFoodDisplayName } from '../utils/foodDisplayName';
import { canonicalFoodResolver } from './canonicalFoodResolver';

export interface FavoriteEntry {
  rowId?: string;
  productId: string;
  productName?: string;
  usage: number;
  addedAt: string;
  canonicalFoodId?: string | null;
}

const getSessionUserId = async (userId?: string): Promise<string> => {
  if (!supabase) {
    throw new Error('Supabase не инициализирован');
  }

  const request = supabase.auth.getUser();
  let deadline: ReturnType<typeof setTimeout> | undefined;
  const { data, error } = await Promise.race([
    request,
    new Promise<never>((_, reject) => {
      deadline = setTimeout(() => reject(new Error('favorites_unavailable')), 6000);
    }),
  ]).finally(() => { if (deadline !== undefined) clearTimeout(deadline); });
  if (error || !data?.user?.id) {
    throw new Error('Пользователь не авторизован');
  }

  if (userId && userId !== data.user.id) {
    throw new Error('[favoritesService] Пользователь изменился. Повторите действие в текущем аккаунте.');
  }

  return data.user.id;
};

const isValidUUID = (value?: string | null): boolean => {
  if (!value) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
};

export const resolveCanonicalFavoriteId = async (
  userId: string,
  productId: string,
  food?: Food | null,
  resolve = canonicalFoodResolver.resolve
): Promise<string | null> => {
  if (isValidUUID(food?.canonical_food_id ?? null)) return food?.canonical_food_id ?? null;
  if (isValidUUID(food?.id ?? null)) return food?.id ?? null;
  if (isValidUUID(productId)) return productId;

  const lookupName = food?.name?.trim() || productId.trim();
  if (!lookupName) return null;

  try {
    const result = await resolve(lookupName, userId);
    return result.status === 'resolved' ? result.food.canonical_food_id ?? null : null;
  } catch {
    // fallback handled by null
  }

  return null;
};

function toFavoriteEntry(row: {
  id: string; product_name: string; usage_count: number; created_at: string; canonical_food_id?: string | null;
}): FavoriteEntry {
  return {
    rowId: row.id,
    productId: row.canonical_food_id || row.product_name,
    productName: row.product_name,
    usage: row.usage_count || 0,
    addedAt: row.created_at,
    canonicalFoodId: row.canonical_food_id ?? null,
  };
}

export const favoritesService = {
  async getFavorites(userId: string): Promise<FavoriteEntry[]> {
    const sessionUserId = await getSessionUserId(userId);
    if (!supabase) throw new Error('favorites_unavailable');
    const { data, error } = await supabase.from('favorite_products').select('*')
      .eq('user_id', sessionUserId).order('usage_count', { ascending: false }).limit(500)
      .abortSignal(AbortSignal.timeout(6000));
    if (error || !data) throw error ?? new Error('favorites_unavailable');
    return data.filter(row => row.user_id === sessionUserId).map(toFavoriteEntry);
  },

  async addToFavorites(userId: string, product: string | Food): Promise<FavoriteEntry> {
    const owner = await getSessionUserId(userId);
    if (!supabase) throw new Error('favorites_unavailable');
    const food = typeof product === 'string' ? foodService.getFoodById(product, owner) : product;
    if (!food || !(food.source === 'core' || food.source === 'brand' ||
        (food.source === 'user' && food.created_by_user_id === owner))) {
      throw new Error('favorite_food_not_found');
    }
    const canonical = await resolveCanonicalFavoriteId(owner, food.id, food);
    if (!canonical) throw new Error('favorite_food_not_found');
    const known = await supabase.from('favorite_products').select('*').eq('user_id', owner)
      .eq('canonical_food_id', canonical).limit(1).abortSignal(AbortSignal.timeout(6000));
    if (known.error) throw known.error;
    if (known.data?.[0]?.user_id === owner && known.data[0].canonical_food_id === canonical) return toFavoriteEntry(known.data[0]);

    const name = getFoodDisplayName(food).trim();
    if (!name) throw new Error('favorite_food_not_found');
    const id = await makeFavoriteRowId(owner, canonical);
    const payload = {
      id, user_id: owner, product_name: name, canonical_food_id: canonical,
      protein: food.protein, fat: food.fat, carbs: food.carbs, calories: food.calories,
    };
    // A repeat may follow a lost reply. Never overwrite another product or reset usage.
    const write = await supabase.from('favorite_products')
      .upsert(payload, { onConflict: 'id', ignoreDuplicates: true })
      .abortSignal(AbortSignal.timeout(6000));
    const confirmed = await supabase.from('favorite_products').select('*').eq('user_id', owner)
      .eq('id', id).limit(1).abortSignal(AbortSignal.timeout(6000));
    if (confirmed.error) throw confirmed.error;
    const row = confirmed.data?.[0];
    if (row?.user_id === owner && row.id === id && row.canonical_food_id === canonical) return toFavoriteEntry(row);
    throw write.error ?? new Error('favorite_save_unconfirmed');
  },

  async removeFromFavorites(userId: string, entry: FavoriteEntry): Promise<void> {
    const owner = await getSessionUserId(userId);
    if (!supabase || !isValidUUID(entry.rowId)) throw new Error('favorite_row_not_found');
    const rowId = entry.rowId as string;
    const deleted = await supabase.from('favorite_products').delete().eq('user_id', owner)
      .eq('id', rowId).select('id').abortSignal(AbortSignal.timeout(6000));
    if (!deleted.error && deleted.data?.some(row => row.id === rowId)) return;
    // A zero-row or lost response is not a confirmation; re-read this exact row.
    await getSessionUserId(owner);
    const remaining = await supabase.from('favorite_products').select('id').eq('user_id', owner)
      .eq('id', rowId).limit(1).abortSignal(AbortSignal.timeout(6000));
    if (remaining.error || !remaining.data || remaining.data.length !== 0) {
      throw deleted.error ?? remaining.error ?? new Error('favorite_delete_unconfirmed');
    }
  },

};
