/**
 * Isolated contract for private, user-declared food labels.
 * Do not pass these snapshots to the grams-only Food/MealEntry writer.
 * The future storage boundary must authenticate the owner and resolve the label
 * itself. This pure module cannot authorize a diary write.
 */
import {
  assessPortionV1,
  type NutritionValuesV1,
} from './nutritionIntegrityV1';

export type NativeManualLabelBasisV1 = 'PER_100_ML' | 'PER_PORTION';
export type NativeManualFoodLabelV1 = Readonly<{
  foodId: string;
  ownerId: string;
  basis: NativeManualLabelBasisV1;
  perBasis: Readonly<NutritionValuesV1>;
}>;

type NativeQuantityV1 =
  | { unit: 'ml'; amount: string }
  | { unit: 'portion'; amount: string };

export type NativeManualFoodSnapshotV1 = Readonly<{
  version: 1;
  foodId: string;
  ownerId: string;
  status: 'ESTIMATE';
  perBasis: Readonly<NutritionValuesV1>;
  totals: Readonly<NutritionValuesV1>;
  normalizedGrams: null;
} & (
  | { basis: 'PER_100_ML'; unit: 'ml'; amount: string }
  | { basis: 'PER_PORTION'; unit: 'portion'; amount: string }
)>;

export function createNativeManualFoodSnapshotV1(
  label: NativeManualFoodLabelV1,
  input: NativeQuantityV1,
): NativeManualFoodSnapshotV1 | null {
  if (!label.foodId.trim() || !label.ownerId.trim()) return null;

  // This is the native amount, NOT the display amount of an older gram snapshot.
  // Match dimensions explicitly instead of feeding gram estimates to the diary.
  const quantity = label.basis === 'PER_100_ML' && input.unit === 'ml'
    ? { basis: 'PER_100_ML' as const, unit: 'ml' as const }
    : label.basis === 'PER_PORTION' && input.unit === 'portion'
      ? { basis: 'PER_PORTION' as const, unit: 'portion' as const }
      : null;
  if (!quantity || typeof input.amount !== 'string') return null;
  const amount = input.amount.trim().replace(',', '.');
  const result = assessPortionV1({ foodId: label.foodId, unit: quantity.unit, amount }, {
    foodId: label.foodId,
    basis: quantity.basis,
    perBasis: label.perBasis,
    provenance: { kind: 'USER_DECLARED', ownerId: label.ownerId },
  });
  if (result.status !== 'ESTIMATE' || result.normalizedGrams !== null || result.legacyDiaryWriterCompatible) return null;

  // Canonicalize equivalent input strings (0,5 and 0.500) for replay comparisons.
  const [whole, fraction = ''] = amount.split('.');
  return Object.freeze({
    version: 1, foodId: label.foodId, ownerId: label.ownerId, status: 'ESTIMATE',
    ...quantity, amount: whole + '.' + fraction.padEnd(3, '0'),
    perBasis: Object.freeze({ ...label.perBasis }),
    totals: Object.freeze({ ...result.totals }), normalizedGrams: null,
  });
}

/** Recompute an explicit quantity edit from the label that the entry captured. */
export function resizeNativeManualFoodSnapshotV1(
  snapshot: NativeManualFoodSnapshotV1,
  input: NativeQuantityV1,
): NativeManualFoodSnapshotV1 | null {
  return createNativeManualFoodSnapshotV1(snapshot, input);
}
