import { userExerciseMediaService } from '../services/userExerciseMediaService';
import { measurementsService } from '../services/measurementsService';
import { clearCatalogProductOffer } from '../services/catalogProductOffer';
import React, { createContext, useContext, useState, useEffect, useRef, ReactNode } from 'react';
import type { User as SupabaseUser } from '@supabase/supabase-js';
import {
  User,
  LoginCredentials,
  RegisterCredentials,
  ResetPasswordPayload,
} from '../types';
import { getSessionCached, invalidateSessionCache, supabase } from '../lib/supabaseClient';
import { activityService } from '../services/activityService';
import { profileService, type UserProfile, type ProfileDetailsPatch, type ProfileSaveState } from '../services/profileService';
import { bindCoachPreferencesAccount } from '../services/accountCoachPreferences';
import { acknowledgeLegacyPinAfterEmail, clearPinSessionUnlocked } from '../services/pinLockService';
import { getAuthCallbackRedirectUrl } from '../utils/authRedirect';
import { useTheme } from './ThemeContext';
import { createAuthRequestGuard } from '../utils/authRequestGuard';
import { bindPrivateDeviceAccount, hasPossiblyUnsyncedDeviceWork } from '../services/privateDeviceCache';
import { adminAccessService } from '../services/adminAccessService';

export type AuthStatus = 'booting' | 'unavailable' | 'authenticated' | 'unauthenticated';

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  authStatus: AuthStatus;
  logoutWarning: boolean;
  isLoading: boolean;
  login: (credentials: LoginCredentials) => Promise<void>;
  register: (credentials: RegisterCredentials) => Promise<void>;
  verifyOtp: (params: { identifier: string; token: string }) => Promise<void>;
  updateProfile: (data: ProfileDetailsPatch) => Promise<ProfileSaveState>;
  completeProfileIntro: (input: Pick<ProfileDetailsPatch, 'firstName' | 'age' | 'exerciseVisualSex'> | null) => Promise<void>;
  requestPasswordReset: (payload: ResetPasswordPayload) => Promise<void>;
  updatePassword: (newPassword: string) => Promise<void>;
  logout: (scope?: 'global' | 'local') => Promise<boolean>;
  isAuthenticated: boolean;
  entitlements: Record<string, boolean> | null;
  trustScore: number | null;
  getAllUsers: () => Promise<User[]>;
  setAdminStatus: (userId: string, isAdmin: boolean) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// A tab reload must not conceal an earlier unconfirmed server revoke. This
// is a generic, tab-scoped warning only: no user identifier or token is stored.
const LOGOUT_WARNING_KEY = 'potok_logout_unconfirmed_v1';
const readLogoutWarning = (): boolean => {
  try { return sessionStorage.getItem(LOGOUT_WARNING_KEY) === '1'; }
  catch { return false; }
};


export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus>('booting');
  const [logoutWarning, setLogoutWarningState] = useState(readLogoutWarning);
  const setLogoutWarning = (value: boolean) => {
    setLogoutWarningState(value);
    try {
      if (value) sessionStorage.setItem(LOGOUT_WARNING_KEY, '1');
      else sessionStorage.removeItem(LOGOUT_WARNING_KEY);
    } catch { /* the warning remains visible in memory if storage is unavailable */ }
  };
  const [entitlements, setEntitlements] = useState<Record<string, boolean> | null>(null);
  const [trustScore, setTrustScore] = useState<number | null>(null);
  const { setThemeExplicit } = useTheme();
  const authRequests = useRef(createAuthRequestGuard());
  const currentDeviceOwner = useRef<string | null>(null);
  const bindDeviceOwner = (nextOwner: string | null) => {
    if (currentDeviceOwner.current !== nextOwner) userExerciseMediaService.clearPrivateCache();
    bindPrivateDeviceAccount(nextOwner);
    currentDeviceOwner.current = nextOwner;
  };
  const isInvalidRefreshTokenError = (error: unknown): boolean => {
    if (!error || typeof error !== 'object') return false;
    const message = ((error as { message?: string }).message || '').toLowerCase();
    return message.includes('invalid refresh token') || message.includes('refresh token not found');
  };

  const resetMealSyncState = () => {
    void import('../services/mealService')
      .then(({ mealService }) => {
        mealService.resetSyncStateForAuthChange();
      })
      .catch(() => undefined);
  };

  const resetInvalidSessionSafely = (client: NonNullable<typeof supabase>) => {
    void client.auth.signOut().catch(() => undefined);
    clearSessionState();
  };

  const withTimeout = async <T,>(promise: Promise<T>, timeoutMs: number): Promise<T | null> => {
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeoutPromise = new Promise<null>((resolve) => {
        timeoutId = setTimeout(() => resolve(null), timeoutMs);
      });
      const result = await Promise.race([promise, timeoutPromise]);
      return result as T | null;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  };

  const buildUser = async (
    sessionUser: SupabaseUser
  ): Promise<{ user: User; profile: UserProfile | null }> => {
    let supabaseProfile: UserProfile | null = null;
    try {
      const profileResult = await withTimeout(profileService.getProfile(sessionUser.id), 5000);
      supabaseProfile = profileResult?.id_user === sessionUser.id ? profileResult : null;
    } catch (error) {
      console.warn('[AuthContext] getProfile failed, continue without profile:', error);
    }
    const verifiedCapabilities = await withTimeout(
      adminAccessService.getVerifiedCurrentUserCapabilities(sessionUser.id),
      5000,
    ).catch(() => null);
    const email = sessionUser.email ?? supabaseProfile?.email ?? undefined;
    const phone = sessionUser.phone ?? supabaseProfile?.phone ?? undefined;
    const firstName =
      supabaseProfile?.first_name ||
      (sessionUser.user_metadata?.first_name as string | undefined) ||
      '';
    const lastName =
      supabaseProfile?.last_name ||
      (sessionUser.user_metadata?.last_name as string | undefined) ||
      undefined;
    const middleName =
      supabaseProfile?.middle_name ||
      (sessionUser.user_metadata?.middle_name as string | undefined) ||
      undefined;
    const name =
      firstName ||
      (sessionUser.user_metadata?.name as string | undefined) ||
      email ||
      phone ||
      'Пользователь';

    return {
      profile: supabaseProfile ?? null,
      user: {
      id: sessionUser.id,
      name,
      email,
      phone,
      hasPremium: verifiedCapabilities?.premium === true,
      premiumAccessVerified: verifiedCapabilities?.premiumVerified === true,
      createdAt: sessionUser.created_at || new Date().toISOString(),
      authCreatedAt: sessionUser.created_at,
      profile: {
        firstName,
        lastName,
        middleName,
        birthDate: supabaseProfile?.birth_date ?? undefined,
        age: supabaseProfile?.age ?? undefined,
        exerciseVisualSex: supabaseProfile?.exercise_visual_sex,
        height: supabaseProfile?.height ?? undefined,
        goal: supabaseProfile?.goal ?? undefined,
        email: supabaseProfile?.email,
        phone: supabaseProfile?.phone ?? phone,
      },
      isAdmin: verifiedCapabilities?.admin === true,
      adminAccessVerified: verifiedCapabilities?.adminVerified === true,
      },
    };
  };

  const clearSessionState = () => {
    bindDeviceOwner(null);
    measurementsService.bindPrivatePhotoAccount(null);
    bindCoachPreferencesAccount(null);
    authRequests.current.invalidate();
    invalidateSessionCache();
    resetMealSyncState();
    clearPinSessionUnlocked();
    clearCatalogProductOffer();
    setUser(null);
    setProfile(null);
    setEntitlements(null);
    setTrustScore(null);
    setAuthStatus('unauthenticated');
  };

  useEffect(() => {
    if (!supabase) {
      setAuthStatus('unauthenticated');
      return;
    }

    const supabaseClient = supabase;
    const requestGuard = authRequests.current;
    let isMounted = true;
    let lastAuthUserId: string | null = null;
    const resetSyncIfUserChanged = (nextUserId: string | null) => {
      bindDeviceOwner(nextUserId);
      measurementsService.bindPrivatePhotoAccount(nextUserId);
      bindCoachPreferencesAccount(nextUserId);
      if (lastAuthUserId !== nextUserId) {
        resetMealSyncState();
        if (lastAuthUserId !== null) clearPinSessionUnlocked();
        clearCatalogProductOffer();
        setUser(null);
        setProfile(null);
        setEntitlements(null);
        setTrustScore(null);
        setAuthStatus(nextUserId ? 'booting' : 'unauthenticated');
        lastAuthUserId = nextUserId;
      }
    };

    const init = async () => {
      const isCurrent = requestGuard.begin();
      let sessionResult = await withTimeout(getSessionCached(), 12000).catch(() => null);
      if (!isMounted || !isCurrent()) return;
      if (!sessionResult) {
        sessionResult = await withTimeout(supabaseClient.auth.getSession(), 5000).catch(() => null);
        if (!isMounted || !isCurrent()) return;
      }
      window.clearTimeout(authInitGuard);
      if (!sessionResult) {
        // A slow connection cannot tell us whether the stored session is gone.
        setAuthStatus('unavailable');
        return;
      }
      const { data, error } = sessionResult;
      if (error) {
        if (isInvalidRefreshTokenError(error) || error.name === 'AuthSessionMissingError') {
          clearSessionState();
        } else {
          setAuthStatus('unavailable');
        }
        return;
      }

      const currentSession = data?.session ?? null;
      resetSyncIfUserChanged(currentSession?.user?.id ?? null);

      if (currentSession?.user) {
        try {
          const built = await withTimeout(buildUser(currentSession.user), 8000);
          if (!isMounted || !isCurrent()) return;
          if (built) {
            setUser(built.user);
            setProfile(built.profile);
          } else {
            console.warn('[AuthContext] buildUser timeout, using minimal session user');
            setUser({
              id: currentSession.user.id,
              name:
                currentSession.user.email ||
                currentSession.user.phone ||
                'Пользователь',
              email: currentSession.user.email ?? undefined,
              phone: currentSession.user.phone ?? undefined,
              hasPremium: false,
              premiumAccessVerified: false,
              createdAt: currentSession.user.created_at || new Date().toISOString(),
              profile: {
                firstName:
                  (currentSession.user.user_metadata?.first_name as string | undefined) || '',
                lastName:
                  (currentSession.user.user_metadata?.last_name as string | undefined) || undefined,
                middleName:
                  (currentSession.user.user_metadata?.middle_name as string | undefined) || undefined,
                birthDate: undefined,
                age: undefined,
                height: undefined,
                goal: undefined,
                email: undefined,
                phone: currentSession.user.phone ?? undefined,
              },
              isAdmin: false,
              adminAccessVerified: false,
            });
            setProfile(null);
          }
          setAuthStatus('authenticated');
          activityService.updateActivity(currentSession.user.id);
        } catch (buildError) {
          if (!isMounted || !isCurrent()) return;
          if (isInvalidRefreshTokenError(buildError)) {
            resetInvalidSessionSafely(supabaseClient);
            return;
          }
          console.warn('[AuthContext] buildUser error:', buildError);
          const fallbackUser: User = {
            id: currentSession.user.id,
            name:
              currentSession.user.email ||
              currentSession.user.phone ||
              'Пользователь',
            email: currentSession.user.email ?? undefined,
            phone: currentSession.user.phone ?? undefined,
            hasPremium: false,
            premiumAccessVerified: false,
            createdAt: currentSession.user.created_at || new Date().toISOString(),
            profile: {
              firstName:
                (currentSession.user.user_metadata?.first_name as string | undefined) || '',
              lastName:
                (currentSession.user.user_metadata?.last_name as string | undefined) || undefined,
              middleName:
                (currentSession.user.user_metadata?.middle_name as string | undefined) || undefined,
              birthDate: undefined,
              age: undefined,
              height: undefined,
              goal: undefined,
              email: undefined,
              phone: currentSession.user.phone ?? undefined,
            },
            isAdmin: false,
            adminAccessVerified: false,
          };
          setUser(fallbackUser);
          setProfile(null);
          setAuthStatus('authenticated');
        }
      } else {
        clearSessionState();
      }
    };

    const authInitGuard = window.setTimeout(() => {
      if (!isMounted) return;
      setAuthStatus((prev) => (prev === 'booting' ? 'unavailable' : prev));
    }, 20000);

    void init();

    const { data: authListener } = supabaseClient.auth.onAuthStateChange((event, newSession) => {
      if (!isMounted) return;
      // Supabase emits INITIAL_SESSION with null for an errored read too.
      // Let the explicit startup read distinguish an error from a true logout.
      if (!newSession?.user && event !== 'SIGNED_OUT') return;
      window.clearTimeout(authInitGuard);
      invalidateSessionCache();
      const isCurrent = requestGuard.begin();
      resetSyncIfUserChanged(newSession?.user?.id ?? null);
      if (newSession?.user) {
        // Return synchronously to Supabase before starting profile requests.
        // Awaiting its client from the auth callback can hold the auth lock.
        window.setTimeout(async () => {
          if (!isMounted || !isCurrent()) return;
          try {
            const built = await withTimeout(buildUser(newSession.user), 8000);
            if (!isMounted || !isCurrent()) return;
            if (built) {
              setUser(built.user);
              setProfile(built.profile);
            } else {
              setUser({
                id: newSession.user.id,
                name:
                  newSession.user.email ||
                  newSession.user.phone ||
                  'Пользователь',
                email: newSession.user.email ?? undefined,
                phone: newSession.user.phone ?? undefined,
                hasPremium: false,
                premiumAccessVerified: false,
                createdAt: newSession.user.created_at || new Date().toISOString(),
                profile: {
                  firstName:
                    (newSession.user.user_metadata?.first_name as string | undefined) || '',
                  lastName:
                    (newSession.user.user_metadata?.last_name as string | undefined) || undefined,
                  middleName:
                    (newSession.user.user_metadata?.middle_name as string | undefined) || undefined,
                  birthDate: undefined,
                  age: undefined,
                  height: undefined,
                  goal: undefined,
                  email: undefined,
                  phone: newSession.user.phone ?? undefined,
                },
                isAdmin: false,
                adminAccessVerified: false,
              });
              setProfile(null);
            }
            setAuthStatus('authenticated');
            activityService.updateActivity(newSession.user.id);
          } catch (buildError) {
            if (!isMounted || !isCurrent()) return;
            if (isInvalidRefreshTokenError(buildError)) {
              resetInvalidSessionSafely(supabaseClient);
              return;
            }
            console.warn('[AuthContext] buildUser error:', buildError);
            const fallbackUser: User = {
              id: newSession.user.id,
              name:
                newSession.user.email ||
                newSession.user.phone ||
                'Пользователь',
              email: newSession.user.email ?? undefined,
              phone: newSession.user.phone ?? undefined,
              hasPremium: false,
              premiumAccessVerified: false,
              createdAt: newSession.user.created_at || new Date().toISOString(),
              profile: {
                firstName:
                  (newSession.user.user_metadata?.first_name as string | undefined) || '',
                lastName:
                  (newSession.user.user_metadata?.last_name as string | undefined) || undefined,
                middleName:
                  (newSession.user.user_metadata?.middle_name as string | undefined) || undefined,
                birthDate: undefined,
                age: undefined,
                height: undefined,
                goal: undefined,
                email: undefined,
                phone: newSession.user.phone ?? undefined,
              },
              isAdmin: false,
              adminAccessVerified: false,
            };
            setUser(fallbackUser);
            setProfile(null);
            setAuthStatus('authenticated');
          }
        });
      } else {
        clearSessionState();
      }
    });

    return () => {
      isMounted = false;
      requestGuard.invalidate();
      window.clearTimeout(authInitGuard);
      authListener?.subscription?.unsubscribe();
    };
  }, []);

  const login = async (credentials: LoginCredentials) => {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }

    const identifier = credentials.identifier.trim();
    const isEmail = identifier.includes('@');

    const { error } = await supabase.auth.signInWithOtp(
      isEmail
        ? {
            email: identifier,
            options: {
              shouldCreateUser: false,
              emailRedirectTo: getAuthCallbackRedirectUrl(),
            },
          }
        : { phone: identifier, options: { shouldCreateUser: false } }
    );

    if (error) {
      throw new Error(error.message || 'Ошибка отправки кода');
    }
  };

  const register = async (credentials: RegisterCredentials) => {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }

    const contact = credentials.contact.trim();
    const isEmail = contact.includes('@');

    const { error } = await supabase.auth.signInWithOtp(
      isEmail
        ? {
            email: contact,
            options: {
              shouldCreateUser: true,
              emailRedirectTo: getAuthCallbackRedirectUrl(),
              data: {
                first_name: credentials.firstName,
                last_name: credentials.lastName,
                middle_name: credentials.middleName,
              },
            },
          }
        : {
            phone: contact,
            options: {
              shouldCreateUser: true,
              data: {
                first_name: credentials.firstName,
                last_name: credentials.lastName,
                middle_name: credentials.middleName,
              },
            },
          }
    );

    if (error) {
      throw new Error(error.message || 'Ошибка отправки кода');
    }

    setThemeExplicit('light');
  };

  const verifyOtp = async (params: { identifier: string; token: string }) => {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }

    const identifier = params.identifier.trim();
    const token = params.token.trim();
    const isEmail = identifier.includes('@');

    const { data, error } = await supabase.auth.verifyOtp(
      isEmail
        ? { email: identifier, token, type: 'email' }
        : { phone: identifier, token, type: 'sms' }
    );

    if (error) {
      throw new Error(error.message || 'Ошибка проверки кода');
    }
    if (isEmail && data.session?.user.id) acknowledgeLegacyPinAfterEmail(data.session.user.id);
  };

  const updateProfile = async (data: ProfileDetailsPatch): Promise<ProfileSaveState> => {
    if (!user) throw new Error('Войдите снова, чтобы сохранить профиль.');
    const userId = user.id;
    const isCurrent = authRequests.current.capture();
    const confirmed = data.exerciseVisualSex !== undefined ? await profileService.saveVisualProfile(userId, data) : null;
    const saveState = confirmed ? 'synced' : await profileService.saveProfile(userId, data);
    if (!isCurrent()) return saveState;
    const updatedProfile = confirmed ?? profileService.getCachedProfile(userId);
    if (updatedProfile?.id_user === userId) {
      setProfile(updatedProfile);
      setUser((prev) =>
        prev?.id === userId && isCurrent()
          ? {
              ...prev,
              name: updatedProfile.first_name || prev.name,
              profile: {
                firstName: updatedProfile.first_name ?? prev.profile.firstName,
                lastName: updatedProfile.last_name,
                middleName: updatedProfile.middle_name,
                birthDate: updatedProfile.birth_date,
                age: updatedProfile.age,
                exerciseVisualSex: updatedProfile.exercise_visual_sex,
                height: updatedProfile.height,
                goal: updatedProfile.goal,
                email: updatedProfile.email,
                phone: updatedProfile.phone ?? prev.phone,
              },
            }
          : prev
      );
    }
    return saveState;
  };

  const completeProfileIntro: AuthContextType['completeProfileIntro'] = async (input) => {
    if (!user) throw new Error('Войдите снова, чтобы сохранить профиль.');
    const owner = user.id;
    const isCurrent = authRequests.current.capture();
    const confirmed = await profileService.completeProfileIntro(owner, input);
    if (!isCurrent() || currentDeviceOwner.current !== owner || confirmed.id_user !== owner) {
      throw new Error('Аккаунт изменился. Откройте профиль текущего аккаунта.');
    }
    setProfile(confirmed);
    setUser(prev => prev?.id === owner && isCurrent() ? {
      ...prev,
      name: confirmed.first_name || prev.name,
      profile: { ...profileService.toProfileDetails(confirmed), phone: confirmed.phone ?? prev.phone },
    } : prev);
  };

  const requestPasswordReset = async (payload: ResetPasswordPayload) => {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }

    const email = payload.email.trim();
    if (!email) {
      throw new Error('Укажите email для восстановления');
    }

    const { error } = await supabase.auth.resetPasswordForEmail(email);
    if (error) {
      throw new Error(error.message || 'Ошибка восстановления пароля');
    }
  };

  const updatePassword = async (newPassword: string) => {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }

    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      throw new Error(error.message || 'Ошибка обновления пароля');
    }
  };

  const logout = async (scope: 'global' | 'local' = 'global'): Promise<boolean> => {
    const owner = currentDeviceOwner.current;
    if (owner && hasPossiblyUnsyncedDeviceWork(owner)) {
      if (!window.confirm(
        'На этом устройстве могут быть черновики или данные, ещё не сохранённые на сервере. ' +
        'При выходе их локальные копии будут удалены. Сохранённые на сервере данные останутся. ' +
        'Нажмите «Отмена», если хотите сначала проверить и сохранить изменения.'
      )) return false;
    }
    if (supabase) {
      try {
        const { error } = await supabase.auth.signOut({ scope });
        if (error && error.name !== 'AuthSessionMissingError') throw error;
      } catch {
        // New SDKs clear the device first for local logout even if server
        // revocation fails. Do not retry with a removed token or claim revocation.
        if (currentDeviceOwner.current === null) {
          setLogoutWarning(true);
          // Keep the uncertain offline work. Mirrored snapshots are already cleared.
          return true;
        }
        throw new Error('Не удалось выйти. Проверьте соединение и повторите.');
      }
    }
    // A later device-only logout does not establish that an earlier revoke
    // reached the server; only an explicit global logout clears that warning.
    if (scope === 'global') setLogoutWarning(false);
    // A confirmed remote logout is the only point when consenting to discard
    // mixed/offline data is acted on. The SDK's prior SIGNED_OUT event has
    // already removed the mirrored snapshots, not the pending drafts.
    if (!currentDeviceOwner.current || currentDeviceOwner.current === owner) clearSessionState();
    if (owner) bindPrivateDeviceAccount(currentDeviceOwner.current, owner);
    return true;
  };

      const mapProfileToUser = (profile: Record<string, any>): User | null => {
        const id = profile?.id_user ?? profile?.user_id ?? profile?.id;
        if (!id) {
          return null;
        }
        const firstName = profile?.first_name || '';
        const lastName = profile?.last_name || undefined;
        const name =
          `${firstName} ${lastName ?? ''}`.trim() ||
          profile?.email ||
          profile?.phone ||
          'Пользователь';

        return {
          id,
          name,
          email: profile?.email || undefined,
          phone: profile?.phone || undefined,
          hasPremium: false,
          premiumAccessVerified: false,
          createdAt: profile?.created_at || new Date().toISOString(),
          profile: {
            firstName,
            lastName,
            middleName: profile?.middle_name || undefined,
            birthDate: profile?.birth_date || undefined,
            age: profile?.age ?? undefined,
            height: profile?.height ?? undefined,
            goal: profile?.goal ?? undefined,
            email: profile?.email || undefined,
            phone: profile?.phone || undefined,
          },
          isAdmin: false,
          adminAccessVerified: false,
        };
      };

      const getAllUsers = async (): Promise<User[]> => {
        if (!supabase) {
          return [];
        }
        try {
          let { data, error } = await supabase
            .from('user_profiles')
            .select('*')
            .order('created_at', { ascending: false });

          if (error && error.message?.includes('created_at')) {
            const fallback = await supabase.from('user_profiles').select('*');
            if (!fallback.error) {
              data = fallback.data;
              error = null;
            } else {
              error = fallback.error;
            }
          }

          if (error) {
            if (error.code !== 'PGRST205') {
              console.warn('[AuthContext] getAllUsers error:', error.message || error);
            }
            return [];
          }

          return (data || [])
            .map((profile) => mapProfileToUser(profile))
            .filter((userEntry): userEntry is User => Boolean(userEntry));
        } catch (err) {
          console.warn('[AuthContext] getAllUsers failed:', err);
          return [];
        }
      };

      const setAdminStatus = async (userId: string, isAdmin: boolean) => {
        await profileService.updateAdminStatus(userId, isAdmin);
      };

      const isLoading = authStatus === 'booting';
      const isAuthenticated = authStatus === 'authenticated';

      return (
        <AuthContext.Provider
          value={{
            user,
            profile,
            authStatus,
            logoutWarning,
            isLoading,
            login,
            register,
            verifyOtp,
            updateProfile,
            completeProfileIntro,
            requestPasswordReset,
            updatePassword,
            logout,
            isAuthenticated,
            entitlements,
            trustScore,
            getAllUsers,
            setAdminStatus,
          }}
        >
          {children}
        </AuthContext.Provider>
      );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
