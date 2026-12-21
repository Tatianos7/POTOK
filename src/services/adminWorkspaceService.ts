import { supabase } from '../lib/supabaseClient';

export type AccountFilter = 'all' | 'online' | 'offline' | 'inactive';
export type OfferStatus = 'pending' | 'accepted' | 'rejected';
export type OfferIssue = 'duplicate_queue' | 'duplicate_catalog' | 'check_basis' | 'check_nutrition' | 'check_barcode';
export type AdminOverview = {
  registered: number; premiumAccess: number; online: number | null; inactive: number; noSignIn: number;
  deletions: number | null; deletionsSince: string | null;
  nutrition: number; workouts: number; goals: number; measurements: number;
};
export type AdminAggregateUsage = {
  textFound: number; textMissed: number; barcodeFound: number; barcodeMissed: number;
  usage: { addFood: number; saveRecipe: number; createHabit: number; completeHabit: number };
};
export type AdminAccount = { code: string; lastSignInDay: string | null; online: boolean | null };
export type AdminAuditAction = 'corrected' | 'published' | 'rejected' | 'hidden';
export type AdminAuditEntry = {
  action: AdminAuditAction; key: string; at: string; actorCode: string | null;
  isCurrentActor: boolean; productName: string;
};
export type AdminOffer = { key: string; date: string; issue: OfferIssue | null; published?: boolean; hidden?: boolean;
  conflict?: { name: string; brand: string | null; barcode: string | null } | null; product: {
  name: string; brand: string | null; barcode: string | null; basis: 'grams' | 'PER_100_ML' | 'PER_PORTION';
  calories: number; protein: number; fat: number; carbs: number;
}};
export type AdminList<T> = { items: T[]; hasMore: boolean };
const record = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value));
const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const nutrient = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const nullableText = (value: unknown) => value === null || typeof value === 'string';
const date = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value));
const nullableBool = (value: unknown) => value === null || typeof value === 'boolean';
const isOverview = (v: unknown): v is AdminOverview => record(v) &&
  ['registered', 'premiumAccess', 'inactive', 'noSignIn', 'nutrition', 'workouts', 'goals', 'measurements'].every(k => count(v[k])) &&
  (v.online === null || count(v.online)) && (v.deletions === null || count(v.deletions)) &&
  (v.deletionsSince === null || date(v.deletionsSince));
const isAggregateUsage = (v: unknown): v is AdminAggregateUsage => record(v) &&
  ['textFound', 'textMissed', 'barcodeFound', 'barcodeMissed'].every(k => count(v[k])) &&
  record(v.usage) && ['addFood', 'saveRecipe', 'createHabit', 'completeHabit'].every(k =>
    count((v.usage as Record<string, unknown>)[k]));
const isAccount = (v: unknown): v is AdminAccount => record(v) && typeof v.code === 'string' &&
  (v.lastSignInDay === null || date(v.lastSignInDay)) && nullableBool(v.online);
const isOffer = (v: unknown): v is AdminOffer => {
  if (!record(v) || typeof v.key !== 'string' || !/^[a-f0-9]{32}$/.test(v.key) || !date(v.date)) return false;
  if (v.published !== undefined && typeof v.published !== 'boolean') return false;
  if (v.hidden !== undefined && typeof v.hidden !== 'boolean') return false;
  const p = v.product;
  const match = v.conflict;
  return record(p) && typeof p.name === 'string' && nullableText(p.brand) && nullableText(p.barcode) &&
    ['grams', 'PER_100_ML', 'PER_PORTION'].some(b => b === p.basis) &&
    ['calories', 'protein', 'fat', 'carbs'].every(k => nutrient(p[k])) &&
    (v.issue === null || ['duplicate_queue', 'duplicate_catalog', 'check_basis', 'check_nutrition', 'check_barcode'].some(i => i === v.issue)) &&
    (match == null || (record(match) && typeof match.name === 'string' && nullableText(match.brand) && nullableText(match.barcode)));
};
const list = <T>(isItem: (v: unknown) => v is T) => (v: unknown): v is AdminList<T> =>
  record(v) && typeof v.hasMore === 'boolean' && Array.isArray(v.items) && v.items.length <= 25 && v.items.every(isItem);
const isAccountList = (v: unknown): v is AdminList<AdminAccount> & { presenceAvailable: boolean } =>
  record(v) && typeof v.presenceAvailable === 'boolean' && list(isAccount)(v);
const isAuditEntry = (v: unknown): v is AdminAuditEntry => record(v) &&
  ['corrected', 'published', 'rejected', 'hidden'].includes(String(v.action)) &&
  typeof v.key === 'string' && /^[a-f0-9]{32}$/.test(v.key) && date(v.at) &&
  nullableText(v.actorCode) && typeof v.isCurrentActor === 'boolean' &&
  typeof v.productName === 'string' && Array.from(v.productName).length <= 200;
const isHide = (v: unknown): v is { changed: boolean } => record(v) && typeof v.changed === 'boolean';
const isReview = (v: unknown): v is { changed: number; skipped: number } =>
  record(v) && count(v.changed) && count(v.skipped);

const run = async <T>(rpc: string, validate: (v: unknown) => v is T, signal: AbortSignal, args?: Record<string, unknown>): Promise<T> => {
  if (!supabase) throw new Error('admin_unavailable');
  const { data, error } = await supabase.rpc(rpc, args).abortSignal(signal);
  if (error || !validate(data)) throw new Error('admin_unavailable');
  return data;
};

export const adminWorkspace = {
  overview: (signal: AbortSignal) => run('admin_workspace_overview_v1', isOverview, signal),
  aggregateUsage: (signal: AbortSignal) => run('admin_aggregate_usage_metrics_v1', isAggregateUsage, signal),
  accounts: (filter: AccountFilter, page: number, signal: AbortSignal) =>
    run('admin_workspace_accounts_v1', isAccountList, signal, { p_filter: filter, p_page: page }),
  offers: (status: OfferStatus, page: number, signal: AbortSignal) =>
    run('admin_workspace_offers_v1', list(isOffer), signal, { p_status: status, p_page: page }),
  correct: async (key: string, product: AdminOffer['product'], signal: AbortSignal): Promise<{ key: string; changed: boolean }> => {
    if (!supabase) throw new Error('admin_unavailable');
    const { data, error } = await supabase.rpc('admin_workspace_correct_offer_v1', {
      p_key: key, p_product: product,
    }).abortSignal(signal);
    if (error?.code === '23505') throw new Error('offer_duplicate');
    if (error?.code === '22023') throw new Error('offer_invalid');
    if (error?.code === 'P0002') throw new Error('offer_stale');
    if (error || !record(data) || typeof data.key !== 'string' || !/^[a-f0-9]{32}$/.test(data.key) ||
      typeof data.changed !== 'boolean') throw new Error('admin_unavailable');
    return { key: data.key, changed: data.changed };
  },
  audit: (page: number, signal: AbortSignal) =>
    run('admin_workspace_audit_v1', list(isAuditEntry), signal, { p_page: page }),
  hide: (key: string, signal: AbortSignal) =>
    run('admin_workspace_hide_offer_v1', isHide, signal, { p_key: key }),
  review: (keys: string[], status: 'accepted' | 'rejected', signal: AbortSignal) =>
    status === 'accepted'
      ? run('admin_workspace_publish_offers_v1', isReview, signal, { p_keys: keys })
      : run('admin_workspace_review_v1', isReview, signal, { p_keys: keys, p_action: status }),
};

export function eligibleOfferKeys(offers: AdminOffer[]): string[] {
  return offers.filter((offer) => offer.issue === null).map((offer) => offer.key);
}
