import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { supabase } from '../lib/supabaseClient';

export function useAdminWorkspacePresence(enabled: boolean, accountId: string | undefined) {
  useEffect(() => {
    const client = supabase;
    if (!enabled || !accountId || !client || Capacitor.isNativePlatform()) return;
    let pending: AbortController | null = null;
    let lastAttempt = -Infinity;
    function pulse() {
      if (!client || pending || document.visibilityState !== 'visible' || performance.now() - lastAttempt < 30_000) return;
      lastAttempt = performance.now();
      const request = new AbortController();
      pending = request;
      const timer = window.setTimeout(() => request.abort(), 8_000);
      void Promise.resolve(client.rpc('admin_workspace_presence_v1').abortSignal(request.signal))
        .catch(() => undefined)
        .finally(() => {
          window.clearTimeout(timer);
          if (pending === request) pending = null;
        });
    }
    pulse();
    const timer = window.setInterval(pulse, 60_000);
    document.addEventListener('visibilitychange', pulse);
    return () => {
      pending?.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', pulse);
    };
  }, [enabled, accountId]);
}
