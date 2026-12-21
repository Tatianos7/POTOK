import type { AuthStatus } from '../context/AuthContext';
import { useEffect, useState } from 'react';
import type { User } from '../types';
import type { UserProfile } from '../services/profileService';
import { adminAccessService } from '../services/adminAccessService';


export type AdminAccessStatus = 'checking' | 'allowed' | 'denied';

export const useAdminAccess = ({
  authStatus,
  user,
}: {
  authStatus: AuthStatus;
  user: User | null;
  profile: UserProfile | null;
}): AdminAccessStatus => {
  const [verified, setVerified] = useState<{ ownerId: string; status: AdminAccessStatus } | null>(null);

  useEffect(() => {
    let isActive = true;

    if (authStatus === 'booting' || authStatus === 'unavailable') {
      setVerified(null);
      return () => {
        isActive = false;
      };
    }

    if (authStatus === 'unauthenticated') {
      setVerified(null);
      return () => {
        isActive = false;
      };
    }

    if (!user?.id) {
      setVerified(null);
      return () => {
        isActive = false;
      };
    }

    const ownerId = user.id;
    setVerified(null);
    void adminAccessService.verifyCurrentUserIsAdmin(ownerId).then((isAdmin) => {
      if (!isActive) return;
      setVerified({ ownerId, status: isAdmin ? 'allowed' : 'denied' });
    }).catch(() => {
      if (isActive) setVerified({ ownerId, status: 'denied' });
    });

    return () => {
      isActive = false;
    };
  }, [authStatus, user?.id]);

  // Never reuse an earlier account's successful check during the render before
  // the new account's effect runs. The backend remains independently guarded.
  if (authStatus === 'unauthenticated') return 'denied';
  if (authStatus !== 'authenticated' || !user?.id || verified?.ownerId !== user.id) return 'checking';
  return verified.status;
};
