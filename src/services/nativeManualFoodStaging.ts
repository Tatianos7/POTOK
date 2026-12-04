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

export const nativeManualDiaryCompatReaderEnabled = isNativeManualDiaryCompatReader(
  env?.VITE_NATIVE_MANUAL_DIARY_COMPAT_READ, env?.VITE_SUPABASE_URL,
);
export const nativeManualFoodStagingEnabled = !nativeManualDiaryCompatReaderEnabled && isNativeManualFoodStaging(
  env?.VITE_NATIVE_MANUAL_DIARY_STAGING, env?.VITE_SUPABASE_URL,
);
export const nativeManualDiaryReadEnabled =
  nativeManualFoodStagingEnabled || nativeManualDiaryCompatReaderEnabled;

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

function nativeManualDiaryTransport(ownerId: string, readOnly: boolean): NativeManualDiaryTransportV1 {
  const available = readOnly ? nativeManualDiaryReadEnabled : nativeManualFoodStagingEnabled;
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

export function nativeManualFoodStagingTransport(ownerId: string) {
  return nativeManualDiaryTransport(ownerId, false);
}

export function readNativeManualDiaryDay(ownerId: string, date: string) {
  return createNativeManualFoodDiaryV1(nativeManualDiaryReadTransport(ownerId), ownerId).readDay(date);
}

export function nativeManualFoodStagingClient(ownerId: string) {
  return createNativeManualFoodDiaryV1(nativeManualFoodStagingTransport(ownerId), ownerId);
}
