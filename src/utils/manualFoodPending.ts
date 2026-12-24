import { validProductBarcode } from './productBarcode';
import type { ManualFoodDiarySubmission, ManualFoodPersonalSubmission } from './manualFoodFlow';
import { parseManualPortionGrams } from './manualFoodFlow';
import { validateNativeManualLabelV2, type SaveNativeManualDiaryV1, type SaveNativeManualLabelV2 } from '../services/nativeManualFoodDiaryV1';
import { createNativeManualFoodSnapshotV1 } from './nativeManualFoodSnapshotV1';
import { getInvalidFoodMacroReason } from './foodNormalizer';

type PendingStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

type Scope = { owner: string; variant: 'custom' | 'brand'; date: string; initialMeal: string; barcode?: string | null };
export type PendingManualFood =
  | { kind: 'grams'; input: ManualFoodDiarySubmission; favorite: boolean }
  | { kind: 'native'; input: SaveNativeManualDiaryV1; owner: string }
  | { kind: 'grams_personal'; input: ManualFoodPersonalSubmission; favorite: boolean }
  | { kind: 'native_personal'; owner: string; input: SaveNativeManualLabelV2 & Pick<SaveNativeManualDiaryV1, 'date' | 'mealType'> };

const operationId = (pending: PendingManualFood): string => {
  if (pending.kind === 'grams' || pending.kind === 'grams_personal') return pending.input.requestId;
  if (pending.kind === 'native_personal') return pending.input.foodId;
  return pending.input.entryId;
};

const maxAge = 24 * 60 * 60 * 1000;
const id = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const meals = new Set(['breakfast', 'lunch', 'dinner', 'snack']);
const validText = (value: unknown, min: number, max: number): value is string =>
  typeof value === 'string' && Array.from(value.trim()).length >= min && Array.from(value.trim()).length <= max;
const key = (scope: Scope) => `potok:manual-food:pending:v1:${scope.owner}:${scope.variant}:${scope.date}:${scope.initialMeal}${scope.barcode ? ":"+scope.barcode : ""}`;

export function readManualFoodPending(storage: PendingStorage, scope: Scope, now = Date.now()): PendingManualFood | null {
  try {
    const raw = storage.getItem(key(scope));
    if (!raw || raw.length > 5000) return null;
    const { createdAt, pending } = JSON.parse(raw) as { createdAt: unknown; pending: PendingManualFood };
    if (typeof createdAt !== 'number' || !Number.isFinite(createdAt) || createdAt > now ||
      now - createdAt > maxAge || pending.input.date !== scope.date || !meals.has(pending.input.mealType)) return null;
    if (pending.kind === 'grams' || pending.kind === 'grams_personal') {
      const { input, favorite } = pending;
      const { name, brand, calories, protein, fat, carbs, barcode } = input.foodData;
      const macros = { calories, protein, fat, carbs };
      if ((barcode ?? null) !== (scope.barcode ?? null) || (barcode != null && validProductBarcode(barcode) !== barcode) || input.userId !== scope.owner || typeof favorite !== 'boolean' || typeof input.requestId !== 'string' ||
          !id.test(input.requestId) ||
          (pending.kind === 'grams' && (typeof pending.input.grams !== 'number' || parseManualPortionGrams(String(pending.input.grams)) !== pending.input.grams)) ||
          (pending.kind === 'grams_personal' && 'grams' in pending.input) ||
          !validText(name, 1, 200) || (brand !== null && !validText(brand, 0, 120)) ||
          Object.values(macros).some(n => typeof n !== 'number' || !Number.isFinite(n) ||
            n < 0 || n > 999999.99 || !/^\d+(?:\.\d{1,2})?$/.test(String(n))) ||
          getInvalidFoodMacroReason(macros, Object.fromEntries(Object.entries(macros).map(([k, v]) => [k, String(v)])))) return null;
      const base = { requestId: input.requestId, userId: input.userId, date: input.date, mealType: input.mealType, foodData: {
        name, brand, ...macros, unit: 'g', barcode: barcode ?? null, photo: null, fiber: null,
      } };
      return pending.kind === 'grams' ? { kind: 'grams', favorite, input: { ...base, grams: pending.input.grams } }
        : { kind: 'grams_personal', favorite, input: base };
    }
    if (pending.kind === 'native_personal') {
      const { input, owner } = pending;
      if ((input.barcode ?? null) !== (scope.barcode ?? null) ||
          (input.barcode != null && validProductBarcode(input.barcode) !== input.barcode) ||
          owner !== scope.owner || typeof input.foodId !== 'string' || !id.test(input.foodId) ||
          'entryId' in input || 'quantity' in input || !validText(input.name, 1, 200) ||
          (input.brand != null && !validText(input.brand, 0, 120)) ||
          !['PER_100_ML', 'PER_PORTION'].includes(input.basis) || input.perBasis.fiber !== null ||
          [input.perBasis.calories, input.perBasis.protein, input.perBasis.fat, input.perBasis.carbs]
            .some(n => typeof n !== 'string' || n.length > 30) || !validateNativeManualLabelV2(input, owner)) return null;
      return pending;
    }
    if (pending.kind === 'native') {
      const { input, owner } = pending;
      if ((input.barcode ?? null) !== (scope.barcode ?? null) || (input.barcode != null && validProductBarcode(input.barcode) !== input.barcode) || owner !== scope.owner || typeof input.entryId !== 'string' || typeof input.foodId !== 'string' ||
          !id.test(input.entryId) || !id.test(input.foodId) || !validText(input.name, 1, 200) ||
          (input.brand != null && !validText(input.brand, 0, 120)) ||
          !['PER_100_ML', 'PER_PORTION'].includes(input.basis) || input.perBasis.fiber !== null ||
          [input.perBasis.calories, input.perBasis.protein, input.perBasis.fat, input.perBasis.carbs, input.quantity.amount]
            .some(n => typeof n !== 'string' || n.length > 30) ||
          !createNativeManualFoodSnapshotV1({ ownerId: owner, foodId: input.foodId, basis: input.basis, perBasis: input.perBasis },
            input.quantity)) return null;
      return pending;
    }
  } catch { /* Corruption or unavailable storage must not block opening a clean form. */ }
  return null;
}

export function writeManualFoodPending(storage: PendingStorage, scope: Scope, pending: PendingManualFood, now = Date.now()): void {
  // Retain original expiry on a replay, including when another tab step timed out.
  try {
    const previous = readManualFoodPending(storage, scope, now);
    if (previous?.kind === pending.kind && operationId(previous) === operationId(pending)) return;
    storage.setItem(key(scope), JSON.stringify({ createdAt: now, pending }));
  } catch { /* The same mounted form can still retry using its refs. */ }
}

export function clearManualFoodPending(storage: PendingStorage, scope: Scope, completedRequestId: string): void {
  try {
    const raw = storage.getItem(key(scope));
    if (!raw) return;
    const pending = (JSON.parse(raw) as { pending: PendingManualFood }).pending;
    const storedId = operationId(pending);
    if (storedId === completedRequestId) storage.removeItem(key(scope));
  } catch { /* Browser storage is optional. */ }
}

export function getManualFoodStorage(): Storage | undefined {
  try { return window.sessionStorage; } catch { return undefined; }
}

// A scanned product can become visible in the catalog before its original
// diary receipt reaches the device. Resume that exact operation, never create
// a second independent entry merely because the same code now resolves.
export function findManualBarcodePending(storage: PendingStorage, owner: string, date: string, barcode: string, now = Date.now()): Scope | null {
  if (validProductBarcode(barcode) !== barcode) return null;
  const found: Scope[] = [];
  for (const initialMeal of meals) {
    const scope: Scope = {owner,date,barcode,initialMeal,variant:'custom'};
    if (readManualFoodPending(storage,scope,now)) found.push(scope);
  }
  if (found.length > 1) throw new Error('manual_barcode_pending_ambiguous');
  return found[0] ?? null;
}
