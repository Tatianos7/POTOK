import { isValidCanonicalFoodId } from './foodDiaryMultiAdd';

export interface RecentFood {
  foodId: string;
  foodName: string;
  weight: number;
  lastUsedAt: string;
  origin?: 'diary';
}

interface DiaryRow {
  user_id?: unknown;
  canonical_food_id?: unknown;
  product_name?: unknown;
  weight?: unknown;
  created_at?: unknown;
  planned?: unknown;
}

export const RECENT_DIARY_LIMIT = 40;

/** Server order is newest first. Recipes and unresolved/invalid foods are never suggested. */
export function recentFoodsFromDiary(rows: readonly DiaryRow[], owner: string): RecentFood[] {
  const seen = new Set<string>();
  const result: RecentFood[] = [];
  for (const row of rows) {
    if (row.user_id !== owner || row.planned === true ||
      typeof row.canonical_food_id !== 'string' || !isValidCanonicalFoodId(row.canonical_food_id) ||
      typeof row.product_name !== 'string' || !row.product_name.trim() ||
      typeof row.created_at !== 'string' || !Number.isFinite(Date.parse(row.created_at))) continue;
    const id = row.canonical_food_id;
    const weight = typeof row.weight === 'number' || typeof row.weight === 'string' ? Number(row.weight) : NaN;
    if (seen.has(id) || !Number.isFinite(weight) || weight <= 0) continue;
    seen.add(id);
    result.push({ foodId: id, foodName: row.product_name.trim(), weight, lastUsedAt: row.created_at, origin: 'diary' });
    if (result.length >= RECENT_DIARY_LIMIT) break;
  }
  return result;
}

/** Missing/corrupt cache triggers a fallback; a valid empty array means deliberately empty. */
export function parseRecentFoodCache(raw: string | null): RecentFood[] | undefined {
  if (raw === null) return undefined;
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return undefined;
    const rows: RecentFood[] = [];
    const seen = new Set<string>();
    for (const item of value) {
      const row = typeof item === 'string'
        ? { foodId: '', foodName: item, weight: 100, lastUsedAt: '' } : item;
      if (!row || typeof row.foodId !== 'string' || typeof row.foodName !== 'string' || !row.foodName.trim()) continue;
      const key = row.foodId || row.foodName.trim().toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({ foodId: row.foodId, foodName: row.foodName,
        weight: Number.isFinite(row.weight) && row.weight > 0 ? row.weight : 100,
        lastUsedAt: typeof row.lastUsedAt === 'string' ? row.lastUsedAt : '',
        ...(row.origin === 'diary' ? {origin: 'diary' as const} : {}) });
    }
    return value.length > 0 && rows.length === 0 ? undefined : rows;
  } catch { return undefined; }
}

/** Keep the device's current entries/portion choices, append only missing diary products. */
export function mergeDiaryRecentFoods(local: RecentFood[] | undefined, diary: RecentFood[]): RecentFood[] {
  if (local?.length === 0) return local; // user deliberately cleared the list
  const rows = local ?? [];
  const seenIds = new Set(rows.filter(row => row.foodId).map(row => row.foodId));
  const legacyNames = new Set(rows.filter(row => !row.foodId).map(row => row.foodName.trim().toLowerCase()));
  return [...rows, ...diary.filter(row => !seenIds.has(row.foodId) && !legacyNames.has(row.foodName.trim().toLowerCase()))];
}
