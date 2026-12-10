import { supabase } from '../lib/supabaseClient';
import { ProfileDetails } from '../types';
import type { CoachSettings, CoachVoiceSettings } from '../types/coachSettings';

export interface UserProfile {
  id_user: string;
  user_id?: string;
  first_name?: string;
  last_name?: string;
  middle_name?: string;
  birth_date?: string;
  age?: number;
  height?: number;
  goal?: string;
  email?: string;
  phone?: string;
  avatar_url?: string;
  has_premium: boolean;
  is_admin: boolean;
  created_at: string;
  updated_at: string;
}

const ORDINARY_PROFILE_WRITE_FIELDS = [
  'first_name',
  'last_name',
  'middle_name',
  'birth_date',
  'age',
  'height',
  'goal',
  'email',
  'phone',
  'avatar_url',
] as const;

const EXPLICIT_PROTECTED_PROFILE_FIELDS = [
  'has_premium',
  'is_admin',
  'premium_provenance_id',
  'premium_valid_until',
  'admin_provenance_id',
  'admin_valid_until',
] as const;

type OrdinaryProfileWriteField = (typeof ORDINARY_PROFILE_WRITE_FIELDS)[number];
export type OrdinaryProfileWritePayload = Partial<Record<OrdinaryProfileWriteField, unknown>>;

export interface PendingProfileWriteV2 {
  version: 2;
  account_id: string;
  ordinary: OrdinaryProfileWritePayload;
}

export interface ProfilePrivilegeQuarantineV1 {
  version: 1;
  account_id: string;
  status: 'requires_trusted_authority';
  omitted_fields: string[];
}

export interface DecodedPendingProfileWrite {
  pending: PendingProfileWriteV2 | null;
  quarantine: ProfilePrivilegeQuarantineV1 | null;
  shouldRewrite: boolean;
  accountMismatch: boolean;
}

const isProtectedProfileField = (field: string): boolean => {
  if ((EXPLICIT_PROTECTED_PROFILE_FIELDS as readonly string[]).includes(field)) return true;
  return /^(?:premium|admin)_.+(?:provenance|attestation|valid_until|expires_at|expiry)$/.test(field);
};

export const buildOrdinaryProfileWritePayload = (
  source: Record<string, unknown>,
): OrdinaryProfileWritePayload => {
  const payload: OrdinaryProfileWritePayload = {};
  for (const field of ORDINARY_PROFILE_WRITE_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(source, field)) {
      payload[field] = source[field] ?? null;
    }
  }
  return payload;
};

export type ProfileDetailsPatch = { [K in keyof ProfileDetails]?: ProfileDetails[K] | null };
export type ProfileSaveState = 'synced' | 'pending';

const DETAIL_COLUMNS = {
  firstName: 'first_name', lastName: 'last_name', middleName: 'middle_name',
  birthDate: 'birth_date', age: 'age', height: 'height', goal: 'goal',
  email: 'email', phone: 'phone',
} as const;

export const buildProfileDetailsPatch = (details: ProfileDetailsPatch): OrdinaryProfileWritePayload => {
  const ordinary: OrdinaryProfileWritePayload = {};
  for (const field of Object.keys(DETAIL_COLUMNS) as (keyof ProfileDetails)[]) {
    const value = details[field];
    if (value !== undefined) ordinary[DETAIL_COLUMNS[field]] = value;
  }
  return ordinary;
};

export const decodePendingProfileWrite = (
  accountId: string,
  raw: Record<string, unknown>,
): DecodedPendingProfileWrite => {
  const isV2 = raw.version === 2 && raw.ordinary !== null && typeof raw.ordinary === 'object';
  const rawAccountId = isV2
    ? raw.account_id
    : raw.id_user ?? raw.user_id ?? accountId;

  if (typeof rawAccountId !== 'string' || rawAccountId !== accountId) {
    return { pending: null, quarantine: null, shouldRewrite: false, accountMismatch: true };
  }

  const ordinarySource = isV2
    ? raw.ordinary as Record<string, unknown>
    : raw;
  const protectedFields = [...new Set([
    ...Object.keys(raw).filter(isProtectedProfileField),
    ...Object.keys(ordinarySource).filter(isProtectedProfileField),
  ])].sort();
  const pending: PendingProfileWriteV2 = {
    version: 2,
    account_id: accountId,
    ordinary: buildOrdinaryProfileWritePayload(ordinarySource),
  };

  return {
    pending,
    quarantine: protectedFields.length > 0
      ? {
          version: 1,
          account_id: accountId,
          status: 'requires_trusted_authority',
          omitted_fields: protectedFields,
        }
      : null,
    shouldRewrite: !isV2 || protectedFields.length > 0,
    accountMismatch: false,
  };
};

export class ProfileUserScopeError extends Error {
  constructor() {
    super('Пользователь изменился. Откройте профиль текущего аккаунта.');
    this.name = 'ProfileUserScopeError';
  }
}

export class ProfilePrivilegeWriteBlockedError extends Error {
  constructor() {
    super('Изменение Premium/admin доступно только через защищённый серверный канал.');
    this.name = 'ProfilePrivilegeWriteBlockedError';
  }
}

class ProfileService {
  private readonly AVATAR_STORAGE_KEY = 'potok_user_avatar';
  private readonly COACH_SETTINGS_KEY = 'potok_coach_settings';
  private readonly VOICE_SETTINGS_KEY = 'potok_voice_settings';
  private readonly PROFILE_CACHE_KEY = 'profile_cache_v1';
  private readonly PROFILE_PENDING_KEY = 'profile_pending_v1';
  private readonly PROFILE_PRIVILEGE_QUARANTINE_KEY = 'profile_privilege_quarantine_v1';
  private userIdColumn: 'id_user' | 'user_id' = 'id_user';
  private isRemoteProfileQueryDisabled = false;
  private readonly unsupportedProfileColumns = new Set<string>();
  private lastProfileNotice: string | null = null;

  private isDev(): boolean {
    return typeof import.meta !== 'undefined' && Boolean(import.meta.env?.DEV);
  }

  private devLog(message: string, payload?: unknown): void {
    if (!this.isDev()) return;
    if (payload !== undefined) {
      console.info(`[profileService] ${message}`, payload);
      return;
    }
    console.info(`[profileService] ${message}`);
  }

  private cacheKey(userId: string): string {
    return `${this.PROFILE_CACHE_KEY}_${userId}`;
  }

  private pendingKey(userId: string): string {
    return `${this.PROFILE_PENDING_KEY}_${userId}`;
  }

  private privilegeQuarantineKey(userId: string): string {
    return `${this.PROFILE_PRIVILEGE_QUARANTINE_KEY}_${userId}`;
  }

  private buildDefaultProfile(userId: string): UserProfile {
    const now = new Date().toISOString();
    return {
      id_user: userId,
      user_id: userId,
      has_premium: false,
      is_admin: false,
      created_at: now,
      updated_at: now,
    };
  }

  private normalizeProfile(raw: Record<string, unknown>, fallbackUserId: string): UserProfile {
    const normalizedId = String(raw.id_user ?? raw.user_id ?? fallbackUserId);
    return {
      id_user: normalizedId,
      user_id: String(raw.user_id ?? raw.id_user ?? normalizedId),
      first_name: typeof raw.first_name === 'string' ? raw.first_name : undefined,
      last_name: typeof raw.last_name === 'string' ? raw.last_name : undefined,
      middle_name: typeof raw.middle_name === 'string' ? raw.middle_name : undefined,
      birth_date: typeof raw.birth_date === 'string' ? raw.birth_date : undefined,
      age: typeof raw.age === 'number' ? raw.age : undefined,
      height: typeof raw.height === 'number' ? raw.height : raw.height ? Number(raw.height) : undefined,
      goal: typeof raw.goal === 'string' ? raw.goal : undefined,
      email: typeof raw.email === 'string' ? raw.email : undefined,
      phone: typeof raw.phone === 'string' ? raw.phone : undefined,
      avatar_url: typeof raw.avatar_url === 'string' ? raw.avatar_url : undefined,
      // Legacy booleans have no verified attestation and must never authorize UI access.
      has_premium: false,
      is_admin: false,
      created_at: typeof raw.created_at === 'string' ? raw.created_at : new Date().toISOString(),
      updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : new Date().toISOString(),
    };
  }

  private readCachedProfile(userId: string): UserProfile | null {
    try {
      const raw = localStorage.getItem(this.cacheKey(userId));
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      return this.normalizeProfile(parsed, userId);
    } catch {
      return null;
    }
  }

  private writeCachedProfile(profile: UserProfile): void {
    try {
      localStorage.setItem(this.cacheKey(profile.id_user), JSON.stringify(profile));
    } catch (error) {
      console.warn('[profileService] Error writing profile cache:', error);
    }
  }

  private readPendingProfile(userId: string): PendingProfileWriteV2 | null {
    try {
      const raw = localStorage.getItem(this.pendingKey(userId));
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const decoded = decodePendingProfileWrite(userId, parsed);
      if (decoded.accountMismatch) {
        this.lastProfileNotice = 'Отложенные изменения относятся к другому аккаунту и не синхронизированы.';
        return null;
      }
      if (!decoded.pending) return null;
      if (decoded.shouldRewrite) {
        try {
          localStorage.setItem(this.pendingKey(userId), JSON.stringify(decoded.pending));
        } catch (error) {
          console.warn('[profileService] Error rewriting legacy pending profile:', error);
        }
      }
      if (decoded.quarantine) {
        this.writePrivilegeQuarantine(decoded.quarantine);
        this.lastProfileNotice =
          'Обычные поля профиля сохранены отдельно. Старые поля Premium/admin помещены в карантин и не отправлены.';
      }
      return decoded.pending;
    } catch {
      return null;
    }
  }

  private writePendingProfile(userId: string, ordinary: OrdinaryProfileWritePayload): boolean {
    try {
      const pending: PendingProfileWriteV2 = { version: 2, account_id: userId, ordinary };
      localStorage.setItem(this.pendingKey(userId), JSON.stringify(pending));
      return true;
    } catch (error) {
      console.warn('[profileService] Error writing pending profile:', error);
      return false;
    }
  }

  private writePrivilegeQuarantine(next: ProfilePrivilegeQuarantineV1): void {
    try {
      const key = this.privilegeQuarantineKey(next.account_id);
      const currentRaw = localStorage.getItem(key);
      const current = currentRaw ? JSON.parse(currentRaw) as Partial<ProfilePrivilegeQuarantineV1> : null;
      const omittedFields = [...new Set([
        ...(Array.isArray(current?.omitted_fields) ? current.omitted_fields.filter((field): field is string => typeof field === 'string') : []),
        ...next.omitted_fields,
      ])].sort();
      localStorage.setItem(key, JSON.stringify({ ...next, omitted_fields: omittedFields }));
    } catch (error) {
      console.warn('[profileService] Error writing privilege quarantine:', error);
    }
  }

  getProfilePrivilegeQuarantine(userId: string): ProfilePrivilegeQuarantineV1 | null {
    try {
      const raw = localStorage.getItem(this.privilegeQuarantineKey(userId));
      if (!raw) return null;
      const parsed = JSON.parse(raw) as ProfilePrivilegeQuarantineV1;
      if (
        parsed.version !== 1 ||
        parsed.account_id !== userId ||
        parsed.status !== 'requires_trusted_authority' ||
        !Array.isArray(parsed.omitted_fields)
      ) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  private clearPendingProfile(userId: string): void {
    try {
      localStorage.removeItem(this.pendingKey(userId));
    } catch {
      // ignore
    }
  }

  private readonly profileWrites = new Map<string, Promise<unknown>>();

  private runProfileWrite<T>(userId: string, operation: () => Promise<T>): Promise<T> {
    const next = (this.profileWrites.get(userId) ?? Promise.resolve()).catch(() => undefined).then(operation);
    this.profileWrites.set(userId, next);
    return next.finally(() => {
      if (this.profileWrites.get(userId) === next) this.profileWrites.delete(userId);
    });
  }

  private withPending(profile: UserProfile): UserProfile {
    const pending = this.readPendingProfile(profile.id_user);
    return pending ? this.normalizeProfile({ ...profile, ...pending.ordinary }, profile.id_user) : profile;
  }

  private clearConfirmedPending(userId: string, ordinary: OrdinaryProfileWritePayload): void {
    const current = this.readPendingProfile(userId);
    if (!current) return;
    const remaining = { ...current.ordinary };
    for (const key of ORDINARY_PROFILE_WRITE_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(ordinary, key) && Object.is(remaining[key], ordinary[key])) {
        delete remaining[key];
      }
    }
    if (Object.keys(remaining).length) this.writePendingProfile(userId, remaining);
    else this.clearPendingProfile(userId);
  }

  consumeProfileNotice(): string | null {
    const notice = this.lastProfileNotice;
    this.lastProfileNotice = null;
    return notice;
  }

  getCachedProfile(userId: string): UserProfile | null {
    const cached = this.readCachedProfile(userId);
    return cached ? this.withPending(cached) : null;
  }

  private isProfileSchemaError(error: unknown): boolean {
    if (!error || typeof error !== 'object') return false;
    const record = error as { code?: string; message?: string };
    const message = (record.message || '').toLowerCase();
    return (
      record.code === '42703' ||
      record.code === 'PGRST204' ||
      message.includes('column user_profiles.id_user does not exist') ||
      message.includes('column "id_user" does not exist') ||
      message.includes('column user_profiles.user_id does not exist') ||
      message.includes('column "user_id" does not exist') ||
      (message.includes('could not find the') && message.includes('column') && message.includes('user_profiles'))
    );
  }

  private isMissingColumnError(error: unknown, columnName: string): boolean {
    if (!error || typeof error !== 'object') return false;
    const record = error as { code?: string; message?: string };
    const message = (record.message || '').toLowerCase();
    const normalizedColumn = columnName.toLowerCase();
    return (
      record.code === '42703' ||
      record.code === 'PGRST204' ||
      message.includes(`column user_profiles.${normalizedColumn} does not exist`) ||
      message.includes(`column "${normalizedColumn}" does not exist`) ||
      (message.includes(`'${normalizedColumn}'`) && message.includes('user_profiles') && message.includes('schema cache'))
    );
  }

  private getAlternateUserIdColumn(column: 'id_user' | 'user_id'): 'id_user' | 'user_id' {
    return column === 'id_user' ? 'user_id' : 'id_user';
  }

  private rememberWorkingUserIdColumn(column: 'id_user' | 'user_id') {
    if (this.userIdColumn !== column) {
      this.userIdColumn = column;
      console.info(`[profileService] switched user id column to "${column}"`);
    }
  }

  private handleProfileReadError(context: string, error: unknown): void {
    if (this.isProfileSchemaError(error)) {
      this.isRemoteProfileQueryDisabled = true;
      return;
    }
    const message = error && typeof error === 'object' ? (error as { message?: string }).message : '';
    const isNetworkError =
      message?.includes('Failed to fetch') ||
      message?.includes('ERR_NAME_NOT_RESOLVED') ||
      message?.includes('NetworkError');
    if (!isNetworkError) {
      console.warn(`[profileService] ${context}:`, message || error);
    }
  }

  private async getSessionUserId(userId?: string): Promise<string> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }

    const { data, error } = await supabase.auth.getUser();
    if (error || !data?.user?.id) {
      throw new Error('Пользователь не авторизован');
    }

    if (userId && userId !== data.user.id) {
      throw new ProfileUserScopeError();
    }

    return data.user.id;
  }

  // Получить профиль пользователя
  async getProfile(userId: string): Promise<UserProfile | null> {
    if (!supabase) {
      const fallback = this.readCachedProfile(userId) ?? this.buildDefaultProfile(userId);
      this.devLog('fallback used: default (supabase unavailable)');
      return this.withPending(fallback);
    }

    let sessionUserId = userId;
    try {
      sessionUserId = await this.getSessionUserId(userId);
    } catch (error) {
      if (error instanceof ProfileUserScopeError) return null;
      const fallback = this.readCachedProfile(userId) ?? this.buildDefaultProfile(userId);
      this.devLog('fallback used: cache/default (session unavailable)');
      return this.withPending(fallback);
    }
    const primaryUserIdColumn = this.userIdColumn;
    const client = supabase;
    const defaultProfile = this.buildDefaultProfile(sessionUserId);

    const syncPendingProfile = () => this.runProfileWrite(sessionUserId, async () => {
      const pending = this.readPendingProfile(sessionUserId);
      if (!pending) return;
      try {
        await this.getSessionUserId(sessionUserId);
        const upsertByColumn = async (column: 'id_user' | 'user_id') =>
          await client
            .from('user_profiles')
            .upsert({ [column]: sessionUserId, ...pending.ordinary }, { onConflict: column });
        let { error } = await upsertByColumn(primaryUserIdColumn);
        if (error && this.isProfileSchemaError(error)) {
          const fallbackColumn = this.getAlternateUserIdColumn(primaryUserIdColumn);
          const retried = await upsertByColumn(fallbackColumn);
          error = retried.error;
          if (!error) this.rememberWorkingUserIdColumn(fallbackColumn);
        }
        if (!error) {
          this.clearConfirmedPending(sessionUserId, pending.ordinary);
          this.devLog('pending sync success');
        } else {
          this.devLog('pending sync failed', { code: error.code, message: error.message });
        }
      } catch (error) {
        this.devLog('pending sync failed', error);
      }
    });

    const tryEnsureRemoteProfile = async (): Promise<UserProfile | null> => {
      const fetchByColumn = async (column: 'id_user' | 'user_id') =>
        await client
          .from('user_profiles')
          .select('*')
          .eq(column, sessionUserId)
          .maybeSingle();

      let { data, error } = await fetchByColumn(primaryUserIdColumn);
      if (error && this.isProfileSchemaError(error)) {
        const fallbackColumn = this.getAlternateUserIdColumn(primaryUserIdColumn);
        const retried = await fetchByColumn(fallbackColumn);
        data = retried.data;
        error = retried.error;
        if (!error) this.rememberWorkingUserIdColumn(fallbackColumn);
      }

      if (error) {
        if (error.code !== 'PGRST116') {
          this.devLog('remote load error', { code: error.code, message: error.message });
          this.handleProfileReadError('getProfile', error);
        }
        return null;
      }

      if (data) {
        const profile = this.normalizeProfile(data as Record<string, unknown>, sessionUserId);
        this.writeCachedProfile(profile);
        this.devLog('remote load success');
        return this.withPending(profile);
      }

      // Профиль отсутствует: создаём дефолтную строку и перечитываем.
      this.devLog('remote load empty');
      try {
        const insertByColumn = async (column: 'id_user' | 'user_id') =>
          await client
            .from('user_profiles')
            .insert({ [column]: sessionUserId });
        let { error: insertError } = await insertByColumn(primaryUserIdColumn);
        if (insertError && this.isProfileSchemaError(insertError)) {
          const fallbackColumn = this.getAlternateUserIdColumn(primaryUserIdColumn);
          const retried = await insertByColumn(fallbackColumn);
          insertError = retried.error;
          if (!insertError) this.rememberWorkingUserIdColumn(fallbackColumn);
        }
        if (insertError) {
          const message = insertError.message || '';
          const isRls =
            insertError.code === '42501' ||
            message.toLowerCase().includes('row-level security') ||
            message.toLowerCase().includes('permission denied');
          if (isRls) {
            this.lastProfileNotice = 'Не удалось создать профиль. Проверьте права (RLS).';
          }
          this.devLog('remote ensure profile failed', { code: insertError.code, message: insertError.message });
          return null;
        }
        const reread = await fetchByColumn(this.userIdColumn);
        if (reread.data) {
          const profile = this.normalizeProfile(reread.data as Record<string, unknown>, sessionUserId);
          this.writeCachedProfile(profile);
          return this.withPending(profile);
        }
      } catch (error) {
        this.devLog('remote ensure profile failed', error);
      }

      return null;
    };

    // Try Supabase first
    if (supabase && !this.isRemoteProfileQueryDisabled) {
      try {
        await syncPendingProfile();
        const remoteProfile = await tryEnsureRemoteProfile();
        if (remoteProfile) return remoteProfile;
      } catch (err: unknown) {
        this.handleProfileReadError('getProfile connection', err);
      }
    }

    const cached = this.readCachedProfile(sessionUserId);
    if (cached) {
      this.devLog('fallback used: cache');
      return this.withPending(cached);
    }
    this.devLog('fallback used: default');
    return this.withPending(defaultProfile);
  }

  // Send only changed fields. A queued write is not a server confirmation.
  saveProfile(userId: string, profile: ProfileDetailsPatch): Promise<ProfileSaveState> {
    return this.runProfileWrite(userId, () => this.saveProfilePatch(userId, profile));
  }

  private async saveProfilePatch(userId: string, profile: ProfileDetailsPatch): Promise<ProfileSaveState> {
    const patch = buildProfileDetailsPatch(profile);
    if (!Object.keys(patch).length) return this.readPendingProfile(userId) ? 'pending' : 'synced';
    const queue = () => {
      const ordinary = { ...this.readPendingProfile(userId)?.ordinary, ...patch };
      return { ordinary, stored: this.writePendingProfile(userId, ordinary) };
    };
    const pendingNotice = (stored: boolean): ProfileSaveState => {
      if (!stored) throw new Error('Не удалось сохранить изменения. Повторите попытку, не закрывая форму.');
      this.lastProfileNotice = 'Изменения сохранены на устройстве, но ещё не синхронизированы.';
      return 'pending';
    };
    let sessionUserId: string;
    try {
      sessionUserId = await this.getSessionUserId(userId);
    } catch (error) {
      if (error instanceof ProfileUserScopeError) throw error;
      return pendingNotice(queue().stored);
    }

    const { ordinary, stored } = queue();
    const client = supabase!;
    const upsertByColumn = async (column: 'id_user' | 'user_id') =>
      await client.from('user_profiles').upsert({ [column]: sessionUserId, ...ordinary }, { onConflict: column });
    let error;
    try {
      const primary = this.userIdColumn;
      ({ error } = await upsertByColumn(primary));
      if (error && this.isProfileSchemaError(error)) {
        const alternate = this.getAlternateUserIdColumn(primary);
        ({ error } = await upsertByColumn(alternate));
        if (!error) this.rememberWorkingUserIdColumn(alternate);
      }
    } catch {
      return pendingNotice(stored);
    }
    if (error) return pendingNotice(stored);

    const previous = this.readCachedProfile(userId) ?? this.buildDefaultProfile(userId);
    this.writeCachedProfile(this.normalizeProfile({ ...previous, ...ordinary }, userId));
    this.clearConfirmedPending(userId, ordinary);
    this.lastProfileNotice = null;
    return 'synced';
  }

  // Обновить админ статус
  async updateAdminStatus(userId: string, isAdmin: boolean): Promise<void> {
    void userId;
    void isAdmin;
    throw new ProfilePrivilegeWriteBlockedError();
  }

  // Обновить премиум статус
  async updatePremiumStatus(userId: string, hasPremium: boolean): Promise<void> {
    void userId;
    void hasPremium;
    throw new ProfilePrivilegeWriteBlockedError();
  }

  // Сохранить аватар (base64 или URL)
  async saveAvatar(userId: string, avatarData: string): Promise<void> {
    const sessionUserId = await this.getSessionUserId(userId);
    const userIdColumn = this.userIdColumn;

    // Try to save to Supabase
    if (supabase && !this.isRemoteProfileQueryDisabled) {
      try {
        // Если это base64, сохраняем как avatar_url
        // В будущем можно загрузить в Supabase Storage и сохранить URL
        const { error } = await supabase
          .from('user_profiles')
          .update({ avatar_url: avatarData })
          .eq(userIdColumn, sessionUserId);

        if (error) {
          if (this.isMissingColumnError(error, 'avatar_url')) {
            this.unsupportedProfileColumns.add('avatar_url');
            return;
          }
          if (this.isProfileSchemaError(error)) {
            this.isRemoteProfileQueryDisabled = true;
          }
          // Если профиля еще нет, создаем его
          if (error.code === 'PGRST116' || error.message?.includes('No rows')) {
            const { error: insertError } = await supabase
              .from('user_profiles')
              .insert({
                [userIdColumn]: sessionUserId,
                avatar_url: avatarData,
              });

            if (insertError) {
              console.error('[profileService] Supabase avatar insert error:', insertError);
              return;
            }
          } else {
            console.error('[profileService] Supabase avatar update error:', error);
            return;
          }
        }

        try {
          localStorage.setItem(`${this.AVATAR_STORAGE_KEY}_${sessionUserId}`, avatarData);
        } catch (storageError) {
          console.error('[profileService] Error saving avatar to localStorage:', storageError);
        }
      } catch (err) {
        console.error('[profileService] Supabase avatar save connection error:', err);
      }
    }
  }

  // Получить аватар
  async getAvatar(userId: string): Promise<string | null> {
    const sessionUserId = await this.getSessionUserId(userId);
    const primaryUserIdColumn = this.userIdColumn;
    if (this.unsupportedProfileColumns.has('avatar_url')) {
      try {
        return localStorage.getItem(`${this.AVATAR_STORAGE_KEY}_${sessionUserId}`);
      } catch {
        return null;
      }
    }

    // Try Supabase first
    if (supabase && !this.isRemoteProfileQueryDisabled) {
      const client = supabase;
      try {
        const fetchAvatarByColumn = async (column: 'id_user' | 'user_id') => {
          return await client
            .from('user_profiles')
            .select('avatar_url')
            .eq(column, sessionUserId)
            .maybeSingle();
        };
        let { data, error } = await fetchAvatarByColumn(primaryUserIdColumn);
        if (error && this.isProfileSchemaError(error)) {
          const fallbackColumn = this.getAlternateUserIdColumn(primaryUserIdColumn);
          const retried = await fetchAvatarByColumn(fallbackColumn);
          data = retried.data;
          error = retried.error;
          if (!error) {
            this.rememberWorkingUserIdColumn(fallbackColumn);
          }
        }

        if (error && error.code !== 'PGRST116') {
          if (this.isMissingColumnError(error, 'avatar_url')) {
            this.unsupportedProfileColumns.add('avatar_url');
          } else if (this.isProfileSchemaError(error)) {
            this.isRemoteProfileQueryDisabled = true;
          } else {
            console.error('[profileService] Supabase avatar error:', error);
          }
          // Fallback to localStorage
        } else if (data?.avatar_url) {
          // Sync to localStorage
          try {
            localStorage.setItem(`${this.AVATAR_STORAGE_KEY}_${sessionUserId}`, data.avatar_url);
          } catch (err) {
            console.error('[profileService] Error syncing avatar to localStorage:', err);
          }
          return data.avatar_url;
        }
      } catch (err: unknown) {
        this.handleProfileReadError('getAvatar connection', err);
        // Fallback to localStorage
      }
    }

    // Fallback to localStorage
    try {
      const avatar = localStorage.getItem(`${this.AVATAR_STORAGE_KEY}_${sessionUserId}`);
      return avatar;
    } catch (error) {
      console.error('[profileService] Error loading avatar from localStorage:', error);
      return null;
    }
  }

  // Конвертировать UserProfile в ProfileDetails для использования в приложении
  toProfileDetails(profile: UserProfile | null): ProfileDetails {
    if (!profile) {
      return { firstName: '' };
    }

    return {
      firstName: profile.first_name || '',
      lastName: profile.last_name,
      middleName: profile.middle_name,
      birthDate: profile.birth_date,
      age: profile.age,
      height: profile.height,
      goal: profile.goal,
      email: profile.email,
      phone: profile.phone,
    };
  }

  async getCoachSettings(userId: string): Promise<CoachSettings> {
    const sessionUserId = await this.getSessionUserId(userId);
    const primaryUserIdColumn = this.userIdColumn;
    const fallback: CoachSettings = { coach_enabled: true, coach_mode: 'support' };
    if (this.unsupportedProfileColumns.has('coach_settings')) {
      return this.readCoachSettingsCache(sessionUserId) ?? fallback;
    }

    if (supabase && !this.isRemoteProfileQueryDisabled) {
      const client = supabase;
      try {
        const fetchCoachByColumn = async (column: 'id_user' | 'user_id') => {
          return await client
            .from('user_profiles')
            .select('coach_settings')
            .eq(column, sessionUserId)
            .maybeSingle();
        };
        let { data, error } = await fetchCoachByColumn(primaryUserIdColumn);
        if (error && this.isProfileSchemaError(error)) {
          const fallbackColumn = this.getAlternateUserIdColumn(primaryUserIdColumn);
          const retried = await fetchCoachByColumn(fallbackColumn);
          data = retried.data;
          error = retried.error;
          if (!error) {
            this.rememberWorkingUserIdColumn(fallbackColumn);
          }
        }
        if (!error && data?.coach_settings) {
          const settings = data.coach_settings as CoachSettings;
          this.writeCoachSettingsCache(sessionUserId, settings);
          return settings;
        }
        if (error && this.isMissingColumnError(error, 'coach_settings')) {
          this.unsupportedProfileColumns.add('coach_settings');
          return this.readCoachSettingsCache(sessionUserId) ?? fallback;
        }
      } catch (err: unknown) {
        this.handleProfileReadError('getCoachSettings', err);
      }
    }

    return this.readCoachSettingsCache(sessionUserId) ?? fallback;
  }

  async saveCoachSettings(userId: string, settings: CoachSettings): Promise<void> {
    const sessionUserId = await this.getSessionUserId(userId);
    const userIdColumn = this.userIdColumn;
    this.writeCoachSettingsCache(sessionUserId, settings);

    if (!supabase || this.isRemoteProfileQueryDisabled || this.unsupportedProfileColumns.has('coach_settings')) return;
    try {
      const { error } = await supabase
        .from('user_profiles')
        .update({ coach_settings: settings })
        .eq(userIdColumn, sessionUserId);
      if (error) {
        if (this.isMissingColumnError(error, 'coach_settings')) {
          this.unsupportedProfileColumns.add('coach_settings');
          return;
        }
        console.warn('[profileService] coach settings save error', error);
      }
    } catch (err) {
      console.warn('[profileService] coach settings save connection error', err);
    }
  }

  async getVoiceSettings(userId: string): Promise<CoachVoiceSettings> {
    const sessionUserId = await this.getSessionUserId(userId);
    const primaryUserIdColumn = this.userIdColumn;
    const fallback: CoachVoiceSettings = {
      enabled: false,
      mode: 'off',
      style: 'calm',
      intensity: 'soft',
    };
    if (this.unsupportedProfileColumns.has('voice_settings')) {
      return this.readVoiceSettingsCache(sessionUserId) ?? fallback;
    }

    if (supabase && !this.isRemoteProfileQueryDisabled) {
      const client = supabase;
      try {
        const fetchVoiceByColumn = async (column: 'id_user' | 'user_id') => {
          return await client
            .from('user_profiles')
            .select('voice_settings')
            .eq(column, sessionUserId)
            .maybeSingle();
        };
        let { data, error } = await fetchVoiceByColumn(primaryUserIdColumn);
        if (error && this.isProfileSchemaError(error)) {
          const fallbackColumn = this.getAlternateUserIdColumn(primaryUserIdColumn);
          const retried = await fetchVoiceByColumn(fallbackColumn);
          data = retried.data;
          error = retried.error;
          if (!error) {
            this.rememberWorkingUserIdColumn(fallbackColumn);
          }
        }
        if (!error && data?.voice_settings) {
          const settings = data.voice_settings as CoachVoiceSettings;
          this.writeVoiceSettingsCache(sessionUserId, settings);
          return settings;
        }
        if (error && this.isMissingColumnError(error, 'voice_settings')) {
          this.unsupportedProfileColumns.add('voice_settings');
          return this.readVoiceSettingsCache(sessionUserId) ?? fallback;
        }
      } catch (err: unknown) {
        this.handleProfileReadError('getVoiceSettings', err);
      }
    }

    return this.readVoiceSettingsCache(sessionUserId) ?? fallback;
  }

  async saveVoiceSettings(userId: string, settings: CoachVoiceSettings): Promise<void> {
    const sessionUserId = await this.getSessionUserId(userId);
    const userIdColumn = this.userIdColumn;
    this.writeVoiceSettingsCache(sessionUserId, settings);

    if (!supabase || this.isRemoteProfileQueryDisabled || this.unsupportedProfileColumns.has('voice_settings')) return;
    try {
      const { error } = await supabase
        .from('user_profiles')
        .update({ voice_settings: settings })
        .eq(userIdColumn, sessionUserId);
      if (error) {
        if (this.isMissingColumnError(error, 'voice_settings')) {
          this.unsupportedProfileColumns.add('voice_settings');
          return;
        }
        console.warn('[profileService] voice settings save error', error);
      }
    } catch (err) {
      console.warn('[profileService] voice settings save connection error', err);
    }
  }

  private writeCoachSettingsCache(userId: string, settings: CoachSettings) {
    try {
      localStorage.setItem(`${this.COACH_SETTINGS_KEY}_${userId}`, JSON.stringify(settings));
      localStorage.setItem(this.COACH_SETTINGS_KEY, JSON.stringify(settings));
    } catch (error) {
      console.warn('[profileService] Error saving coach settings to localStorage', error);
    }
  }

  private readCoachSettingsCache(userId: string): CoachSettings | null {
    try {
      const raw = localStorage.getItem(`${this.COACH_SETTINGS_KEY}_${userId}`) ?? localStorage.getItem(this.COACH_SETTINGS_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed as CoachSettings) : null;
    } catch (error) {
      console.warn('[profileService] Error reading coach settings from localStorage', error);
      return null;
    }
  }

  private writeVoiceSettingsCache(userId: string, settings: CoachVoiceSettings) {
    try {
      localStorage.setItem(`${this.VOICE_SETTINGS_KEY}_${userId}`, JSON.stringify(settings));
      localStorage.setItem(this.VOICE_SETTINGS_KEY, JSON.stringify(settings));
    } catch (error) {
      console.warn('[profileService] Error saving voice settings to localStorage', error);
    }
  }

  private readVoiceSettingsCache(userId: string): CoachVoiceSettings | null {
    try {
      const raw =
        localStorage.getItem(`${this.VOICE_SETTINGS_KEY}_${userId}`) ??
        localStorage.getItem(this.VOICE_SETTINGS_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed as CoachVoiceSettings) : null;
    } catch (error) {
      console.warn('[profileService] Error reading voice settings from localStorage', error);
      return null;
    }
  }
}

export const profileService = new ProfileService();
