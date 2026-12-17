import { useSyncExternalStore, type PropsWithChildren } from 'react';

const syntheticUser = {
  id: 'bottom-dock-synthetic-user',
  name: 'Тестовый пользователь',
  hasPremium: false,
  createdAt: '2025-01-01T00:00:00.000Z',
};

let owner = syntheticUser;
const listeners = new Set<() => void>();

export function switchFixtureAccount(id: string) {
  owner = { ...syntheticUser, id };
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
const getOwner = () => owner;

export function useAuth() {
  const user = useSyncExternalStore(subscribe, getOwner);
  return {
    user,
    authStatus: 'authenticated' as const,
    isAuthenticated: true,
    isLoading: false,
    profile: null,
  };
}

export function AuthProvider({ children }: PropsWithChildren) {
  return children;
}
