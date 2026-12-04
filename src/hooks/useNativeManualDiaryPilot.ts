import { useEffect, useState } from 'react';
import { fetchNativeManualDiaryPilotAccess, nativeManualDiaryWebPilot } from '../services/nativeManualFoodStaging';

export function useNativeManualDiaryPilot(owner: string | undefined): boolean {
  const [allowedOwner, setAllowedOwner] = useState<string>();
  useEffect(() => {
    setAllowedOwner(undefined);
    if (!nativeManualDiaryWebPilot || !owner) return;
    let active = true;
    void fetchNativeManualDiaryPilotAccess(owner).then((allowed) => {
      if (active && allowed) setAllowedOwner(owner);
    }).catch(() => { /* Keep writes disabled when approval cannot be established. */ });
    return () => { active = false; };
  }, [owner]);
  return owner !== undefined && owner === allowedOwner;
}
