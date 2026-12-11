import { Capacitor } from '@capacitor/core';
import { supabase } from '../lib/supabaseClient';
import { rfBuildBackendTier } from '../lib/buildBackendTier';
import { createNativeManualFoodDiaryV1, type NativeManualDiaryTransportV1 } from './nativeManualFoodDiaryV1';

export function isNativeManualFoodStaging(flag: unknown, backend: unknown): boolean {
  return flag === 'true' && (rfBuildBackendTier ? rfBuildBackendTier === 'staging' && backend === env?.VITE_SUPABASE_URL
    : backend === 'https://ozidryfvhkcbtpnulakq.supabase.co');
}

// Never infer permission from a query string, client storage or connection to Production.
const env = (import.meta as unknown as { env?: Record<string, unknown> }).env;
// Reader-first release mode never enables any mutation. Both endpoints must
// already exist on the selected backend before this opt-in build is distributed.
export function isNativeManualDiaryCompatReader(mode: unknown, backend: unknown): boolean {
  if (rfBuildBackendTier) return mode === rfBuildBackendTier && backend === env?.VITE_SUPABASE_URL;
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
  isNativeManualDiaryCompatReader('production', env?.VITE_SUPABASE_URL) && !Capacitor.isNativePlatform();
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
      if (readOnly && !isNativeManualDiaryReadRpc(name)) {
        return { data: null, error: { code: '42501' } };
      }
      const session = await sb.auth.getSession();
      if (session.error || session.data.session?.user.id !== ownerId) {
        return { data: null, error: { code: '42501' } };
      }
      return sb.rpc(name, args);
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
