import { Capacitor } from '@capacitor/core';

export const FREE_STAGING_BACKEND = 'https://ozidryfvhkcbtpnulakq.supabase.co';
export const FREE_PRODUCTION_BACKEND = 'https://dtsdnhbcwpbfrhcazqkb.supabase.co';

// Deliberate build-time opt-in. The account/write authorization RPC remains
// authoritative; enabling these client routes cannot grant server privileges.
export function isAndroidFreeParityEnabled(input: {
  mode: unknown; release: unknown; backend: unknown; native: boolean; platform: unknown;
}): boolean {
  return input.mode === 'mobile' && input.native && input.platform === 'android' &&
    ((input.release === 'staging' && input.backend === FREE_STAGING_BACKEND) ||
     (input.release === 'production' && input.backend === FREE_PRODUCTION_BACKEND));
}
const env = import.meta.env;
export const androidFreeParityEnabled = isAndroidFreeParityEnabled({
  mode: env?.MODE, release: env?.VITE_POTOK_ANDROID_FREE_PARITY,
  backend: env?.VITE_SUPABASE_URL, native: Capacitor.isNativePlatform(),
  platform: Capacitor.getPlatform(),
});

export function isNutritionLabelPhotoEnabled(input: {
  mode: unknown; stagingPreview: unknown; staging: unknown; web: unknown;
  backend: unknown; native: boolean; androidParity: boolean;
}) {
  if (input.native) return input.androidParity && input.mode === 'mobile';
  return (input.mode === 'staging-preview' && input.stagingPreview === 'true' &&
    input.staging === 'true' && input.backend === FREE_STAGING_BACKEND) ||
    (input.mode === 'production' && input.web === 'true' && input.backend === FREE_PRODUCTION_BACKEND);
}

export const nutritionLabelPhotoEnabled = isNutritionLabelPhotoEnabled({
  mode: env?.MODE, stagingPreview: env?.VITE_POTOK_STAGING_PREVIEW,
  staging: env?.VITE_POTOK_LABEL_OCR, web: env?.VITE_POTOK_LABEL_OCR_WEB,
  backend: env?.VITE_SUPABASE_URL, native: Capacitor.isNativePlatform(),
  androidParity: androidFreeParityEnabled,
});

export function supportReleaseAccess(input: { web: unknown; native: boolean; androidParity: boolean }) {
  // Native parity enables personal support, not admin or staff operations.
  return {
    personal: input.native ? input.androidParity : input.web === 'true',
    staff: !input.native && input.web === 'true',
  };
}
