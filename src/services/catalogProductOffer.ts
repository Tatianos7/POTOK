import { supabase } from '../lib/supabaseClient';

export type CatalogProductOffer = {
  name: string;
  brand: string | null;
  barcode: string | null;
  basis: 'grams' | 'PER_100_ML' | 'PER_PORTION';
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
};
type Nutrient = 'calories' | 'protein' | 'fat' | 'carbs';
type Candidate = {
  name: unknown; brand?: unknown; barcode?: unknown; basis: unknown;
} & Record<Nutrient, unknown>;

export function catalogProductPayload(input: Candidate): CatalogProductOffer | null {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const brand = typeof input.brand === 'string' ? input.brand.trim() || null : null;
  const barcode = typeof input.barcode === 'string' && /^\d{8,14}$/.test(input.barcode) ? input.barcode : null;
  const basis = input.basis;
  if (!name || Array.from(name).length > 200 || (brand && Array.from(brand).length > 120) ||
      (basis !== 'grams' && basis !== 'PER_100_ML' && basis !== 'PER_PORTION')) return null;
  const macros = Object.fromEntries((['calories', 'protein', 'fat', 'carbs'] as const).map(key => {
    const value = input[key];
    return [key, typeof value === 'number' ? value : typeof value === 'string' && /^\d+(?:\.\d{1,3})?$/.test(value) ? Number(value) : NaN];
  })) as Record<Nutrient, number>;
  if (Object.values(macros).some(n => !Number.isFinite(n) || n < 0 || n > 999999.99)) return null;
  // Do not spread an input object: it can carry a private ID, serving or photo.
  return { name, brand, barcode, basis, ...macros };
}

type PendingCatalogProduct = { key: string; owner: string; product: CatalogProductOffer };
let pending: PendingCatalogProduct | undefined;
export const clearCatalogProductOffer = () => { pending = undefined; };

export function rememberCatalogProductOffer(owner: string, input: Candidate) {
  const env = import.meta.env;
  const enabled = env?.VITE_POTOK_CATALOG_PROPOSAL === 'true' ||
    (env?.MODE === 'staging-preview' && env?.VITE_POTOK_STAGING_PREVIEW === 'true');
  if (!owner || !enabled || typeof globalThis.crypto?.randomUUID !== 'function') return undefined;
  const product = catalogProductPayload(input);
  if (!product) return undefined;
  const key = globalThis.crypto.randomUUID();
  pending = { key, owner, product };
  window.setTimeout(() => { if (pending?.key === key) pending = undefined; }, 5 * 60_000);
  return key;
}

export function readCatalogProductOffer(owner: string, key: unknown) {
  return pending?.owner === owner && pending?.key === key ? pending : undefined;
}

export async function submitCatalogProductOffer(offer: PendingCatalogProduct): Promise<void> {
  const client = supabase;
  if (!client || readCatalogProductOffer(offer.owner, offer.key) !== offer) throw new Error('offer_unavailable');
  const { data, error: sessionError } = await client.auth.getSession();
  if (sessionError || data.session?.user.id !== offer.owner ||
      readCatalogProductOffer(offer.owner, offer.key) !== offer) throw new Error('offer_unavailable');
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 12_000);
  try {
    const { error } = await client.rpc('submit_catalog_product_offer_v1', { p_product: offer.product }).abortSignal(controller.signal);
    if (error) throw new Error('offer_not_confirmed');
    if (readCatalogProductOffer(offer.owner, offer.key) === offer) clearCatalogProductOffer();
  } finally {
    window.clearTimeout(timeout);
  }
}
