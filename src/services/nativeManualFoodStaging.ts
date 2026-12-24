import { Capacitor } from '@capacitor/core';
import { supabase } from '../lib/supabaseClient';
import { createNativeManualFoodDiaryV1, type NativeManualDiaryTransportV1 } from './nativeManualFoodDiaryV1';

export function isNativeManualFoodStaging(flag: unknown, backend: unknown): boolean {
  return flag === 'true' && backend === 'https://ozidryfvhkcbtpnulakq.supabase.co';
}

// Never infer permission from a query string, client storage or connection to Production.
const env = (import.meta as unknown as { env?: Record<string, unknown> }).env;
// Reader-first release mode never enables any mutation. Both endpoints must
// already exist on the selected backend before this opt-in build is distributed.
export function isNativeManualDiaryCompatReader(mode: unknown, backend: unknown): boolean {
  return (mode === 'staging' && backend === 'https://ozidryfvhkcbtpnulakq.supabase.co') ||
    (mode === 'production' && backend === 'https://dtsdnhbcwpbfrhcazqkb.supabase.co');
}

// Default only for the native Android bridge on the exact production backend.
// An explicit mode (including an empty/off value) still wins. The write guard
// below deliberately continues to require the raw explicit production mode.
export function isNativeManualDiaryDefaultAndroidReader(mode: unknown, backend: unknown, platform: unknown): boolean {
  return mode === undefined && platform === 'android' &&
    isNativeManualDiaryCompatReader('production', backend);
}

export const nativeManualDiaryCompatReaderEnabled = isNativeManualDiaryCompatReader(
  env?.VITE_NATIVE_MANUAL_DIARY_COMPAT_READ, env?.VITE_SUPABASE_URL,
) || isNativeManualDiaryDefaultAndroidReader(
  env?.VITE_NATIVE_MANUAL_DIARY_COMPAT_READ, env?.VITE_SUPABASE_URL, Capacitor.getPlatform(),
);
export const nativeManualFoodStagingEnabled = !nativeManualDiaryCompatReaderEnabled && isNativeManualFoodStaging(
  env?.VITE_NATIVE_MANUAL_DIARY_STAGING, env?.VITE_SUPABASE_URL,
);
// Set only in the GitHub Pages build. Android stays on its existing release path.
export const nativeManualDiaryWebPilot = env?.VITE_NATIVE_MANUAL_DIARY_WEB_PILOT === 'true' &&
  env?.VITE_SUPABASE_URL === 'https://dtsdnhbcwpbfrhcazqkb.supabase.co' && !Capacitor.isNativePlatform();
// Released Android may opt in only with the exact production reader and the
// server's account authorization. A reader-only build can never write.
export function isNativeManualDiaryCompatWriter(flag: unknown, mode: unknown, backend: unknown, native: boolean): boolean {
  return native && flag === 'true' && mode === 'production' && isNativeManualDiaryCompatReader(mode, backend);
}

export const nativeManualDiaryAccountGateEnabled = nativeManualDiaryWebPilot || isNativeManualDiaryCompatWriter(
  env?.VITE_NATIVE_MANUAL_DIARY_COMPAT_WRITE, env?.VITE_NATIVE_MANUAL_DIARY_COMPAT_READ,
  env?.VITE_SUPABASE_URL, Capacitor.isNativePlatform(),
);
export const nativeManualDiaryReadEnabled =
  nativeManualFoodStagingEnabled || nativeManualDiaryCompatReaderEnabled || nativeManualDiaryWebPilot;

export async function fetchNativeManualDiaryPilotAccess(ownerId: string, signal: AbortSignal): Promise<boolean> {
  if (!nativeManualDiaryAccountGateEnabled || !supabase) return false;
  const session = await supabase.auth.getSession();
  if (session.error || session.data.session?.user.id !== ownerId) throw new Error('native_diary_session_unavailable');
  const {data, error} = await supabase.rpc('native_manual_diary_web_pilot_access_v1').abortSignal(signal);
  if (error || typeof data !== 'boolean') throw new Error('native_diary_access_unavailable');
  return data;
}

// Explicit release opt-in; production/staging modes are tied to the exact backend.
export function isNativeBarcodeV2Enabled(flag: unknown, backend: unknown, mode: unknown, native: boolean, platform: unknown): boolean {
  return isNativeManualDiaryCompatReader(flag, backend) &&
    (native ? platform === 'android' && mode === 'mobile' : mode === (flag === 'staging' ? 'staging-preview' : 'production'));
}
export const nativeBarcodeV2Enabled = isNativeBarcodeV2Enabled(env?.VITE_POTOK_NATIVE_BARCODE_V2, env?.VITE_SUPABASE_URL,
  env?.MODE, Capacitor.isNativePlatform(), Capacitor.getPlatform());
// The independent label-only endpoint is deployed separately; never offer it on an old backend.
export const nativeManualLabelOnlyEnabled = nativeBarcodeV2Enabled &&
  env?.VITE_NATIVE_MANUAL_SAVE_LABEL_ONLY === 'true';
const barcodeV2Rpcs = new Set(['save_native_manual_food_diary_barcode_v2', 'lookup_native_manual_food_barcode_v2', 'save_native_manual_food_label_only_v2']);

const diaryReadNames = new Set([
  'read_native_manual_food_diary_day_v1', 'read_native_manual_diary_progress_v1',
]);
export function isNativeManualDiaryReadRpc(name: string): boolean {
  return diaryReadNames.has(name);
}

export function isNativeManualFoodCopyStaging(baseEnabled: boolean, flag: unknown): boolean {
  return baseEnabled && flag === 'true';
}

export const nativeManualFoodCopyStagingEnabled = isNativeManualFoodCopyStaging(
  nativeManualFoodStagingEnabled, env?.VITE_NATIVE_MANUAL_COPY_STAGING,
);

function nativeManualDiaryTransport(ownerId: string, readOnly: boolean, pilot = false): NativeManualDiaryTransportV1 {
  const available = readOnly ? nativeManualDiaryReadEnabled :
    nativeManualFoodStagingEnabled || (nativeManualDiaryAccountGateEnabled && pilot);
  if (!available || !supabase) throw new Error('native_diary_unavailable');
  const sb = supabase;
  return {
    async rpc(name, args) {
      if ((name === 'save_native_manual_food_label_only_v2' && !nativeManualLabelOnlyEnabled) ||
          (barcodeV2Rpcs.has(name) && !nativeBarcodeV2Enabled) || (readOnly && !isNativeManualDiaryReadRpc(name))) {
        return { data: null, error: { code: '42501' } };
      }
      const session = await sb.auth.getSession();
      if (session.error || session.data.session?.user.id !== ownerId) {
        return { data: null, error: { code: '42501' } };
      }
      if (!barcodeV2Rpcs.has(name) && !(nativeBarcodeV2Enabled && name === 'reuse_native_manual_food_label_v1')) return sb.rpc(name, args);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12_000);
      try {
        const response = await sb.rpc(name, args).setHeader('Authorization', 'Bearer ' + session.data.session.access_token).abortSignal(controller.signal);
        const after = await sb.auth.getSession();
        if (after.error || after.data.session?.user.id !== ownerId || after.data.session.access_token !== session.data.session.access_token)
          return { data: null, error: { code: '42501' } };
        return response;
      } finally { clearTimeout(timer); }
    },
  };
}

export function nativeManualDiaryReadTransport(ownerId: string) {
  return nativeManualDiaryTransport(ownerId, true);
}

export function nativeManualFoodStagingTransport(ownerId: string, pilot = false) {
  return nativeManualDiaryTransport(ownerId, false, pilot);
}

export function readNativeManualDiaryDay(ownerId: string, date: string) {
  return createNativeManualFoodDiaryV1(nativeManualDiaryReadTransport(ownerId), ownerId).readDay(date);
}

export function nativeManualFoodStagingClient(ownerId: string, pilot = false) {
  return createNativeManualFoodDiaryV1(nativeManualFoodStagingTransport(ownerId, pilot), ownerId);
}
