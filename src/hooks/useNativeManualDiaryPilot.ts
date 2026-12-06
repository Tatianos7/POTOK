import { useEffect, useState } from 'react';
import { fetchNativeManualDiaryPilotAccess, nativeManualDiaryAccountGateEnabled } from '../services/nativeManualFoodStaging';

type Status = 'checking' | 'allowed' | 'denied' | 'unavailable' | 'not_applicable';

export function useNativeManualDiaryAccess(owner: string | undefined) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ owner: string; attempt: number; status: Status }>();
  useEffect(() => {
    if (!nativeManualDiaryAccountGateEnabled || !owner) return;
    let active = true;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
      if (active) setResult({ owner, attempt, status: 'unavailable' });
    }, 8_000);
    void fetchNativeManualDiaryPilotAccess(owner, controller.signal).then((allowed) => {
      if (active && !controller.signal.aborted) setResult({ owner, attempt, status: allowed ? 'allowed' : 'denied' });
    }).catch(() => {
      if (active && !controller.signal.aborted) setResult({ owner, attempt, status: 'unavailable' });
    }).finally(() => clearTimeout(timer));
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [owner, attempt]);
  const status: Status = !nativeManualDiaryAccountGateEnabled || !owner ? 'not_applicable'
    : result && result.owner === owner && result.attempt === attempt ? result.status : 'checking';
  return { status, retry: () => setAttempt((previous) => previous + 1) };
}

export function useNativeManualDiaryPilot(owner: string | undefined): boolean {
  return useNativeManualDiaryAccess(owner).status === 'allowed';
}
