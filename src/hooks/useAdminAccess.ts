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
  const [status, setStatus] = useState<AdminAccessStatus>('checking');

  useEffect(() => {
    let isActive = true;

    if (authStatus === 'booting' || authStatus === 'unavailable') {
      setStatus('checking');
      return () => {
        isActive = false;
      };
    }

    if (authStatus === 'unauthenticated') {
      setStatus('denied');
      return () => {
        isActive = false;
      };
    }

    if (!user?.id) {
      setStatus('checking');
      return () => {
        isActive = false;
      };
    }

    setStatus('checking');
    void adminAccessService.verifyCurrentUserIsAdmin(user.id).then((isAdmin) => {
      if (!isActive) return;
      setStatus(isAdmin ? 'allowed' : 'denied');
    });

    return () => {
      isActive = false;
    };
  }, [authStatus, user?.id]);

  return status;
};
