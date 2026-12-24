import { parseLabel, type NativeManualFoodLabelV1 } from './nativeManualFoodLabelsV1';
import type { NativeManualDiaryTransportV1 } from './nativeManualFoodDiaryV1';
import { validProductBarcode } from '../utils/productBarcode';

export async function lookupNativeBarcodeV2(transport: NativeManualDiaryTransportV1, barcode: string): Promise<NativeManualFoodLabelV1 | null> {
  if (validProductBarcode(barcode) !== barcode) throw new Error('native_barcode_invalid');
  const {data, error} = await transport.rpc('lookup_native_manual_food_barcode_v2', {p_barcode: barcode});
  if (error || !data || typeof data !== 'object' || Array.isArray(data)) throw new Error('native_barcode_lookup_failed');
  const result = data as Record<string, unknown>;
  if (result.status === 'none') return null;
  if (result.status === 'ambiguous') throw new Error('barcode_ambiguous');
  if (result.status !== 'native' || !result.label || typeof result.label !== 'object' || (result.label as Record<string,unknown>).barcode !== barcode)
    throw new Error('native_barcode_invalid_response');
  return parseLabel(result.label);
}
