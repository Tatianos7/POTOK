import { supabase } from '../lib/supabaseClient';
import { createNativeManualFoodDiaryV1 } from './nativeManualFoodDiaryV1';

export function isNativeManualFoodStaging(flag: unknown, backend: unknown): boolean {
  return flag === 'true' && backend === 'https://ozidryfvhkcbtpnulakq.supabase.co';
}

// Never infer permission from a query string, client storage or connection to Production.
const env = (import.meta as unknown as { env?: Record<string, unknown> }).env;
export const nativeManualFoodStagingEnabled = isNativeManualFoodStaging(
  env?.VITE_NATIVE_MANUAL_DIARY_STAGING, env?.VITE_SUPABASE_URL,
);

export function nativeManualFoodStagingClient(ownerId: string) {
  if (!nativeManualFoodStagingEnabled || !supabase) throw new Error('native_diary_unavailable');
  const sb = supabase;
  return createNativeManualFoodDiaryV1({
    async rpc(name, args) {
      const session = await sb.auth.getSession();
      if (session.error || session.data.session?.user.id !== ownerId) {
        return { data: null, error: { code: '42501' } };
      }
      return sb.rpc(name, args);
    },
  }, ownerId);
}
