import { registerPlugin } from '@capacitor/core';

// Reuse the same Android system capture bridge for label and barcode photos.
const stillCamera = registerPlugin<{
  capture(): Promise<{ status: 'cancelled' } | { status: 'captured'; jpegBase64: string }>
}>('NutritionLabelCamera');

export async function captureNativeStillPhoto(): Promise<File | null> {
  const result = await stillCamera.capture();
  if (result.status === 'cancelled') return null;
  const decoded = atob(result.jpegBase64);
  const bytes = Uint8Array.from(decoded, char => char.charCodeAt(0));
  return new File([bytes], 'capture.jpg', { type: 'image/jpeg' });
}
