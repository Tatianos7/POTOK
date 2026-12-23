import { canAccessPrivateDeviceCache } from './privateDeviceCache';
import { validateProfileFieldPatch } from '../utils/profileFieldValidation';
import { supabase } from '../lib/supabaseClient';
import { ProfileDetails, type ExerciseVisualSex, type ProfileIntroStatus } from '../types';
import { normalizeExerciseVisualSex, normalizeProfileIntroStatus } from '../utils/profileIntro';
import type { CoachSettings, CoachVoiceSettings } from '../types/coachSettings';
import {
  acknowledgeCoachWrite, cacheConfirmedCoachSettings, DEFAULT_COACH_SETTINGS, getCoachWriteRevision,
  parseCoachSettings, readConfirmedCoachSettings,
} from './accountCoachPreferences';

type ProfileReadState = { source: 'server' | 'cache' | 'unavailable'; profile: UserProfile | null; pending: boolean };
type CoachReadState = { status: 'confirmed' | 'unavailable'; settings: CoachSettings | null };


export interface UserProfile {
  id_user: string;
  user_id?: string;
  first_name?: string;
  last_name?: string;
  middle_name?: string;
  birth_date?: string;
  age?: number;
  exercise_visual_sex?: ExerciseVisualSex | null;
  profile_intro_status?: ProfileIntroStatus | null;
  profile_intro_activation_at?: string | null;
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
  'exercise_visual_sex',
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
  birthDate: 'birth_date', age: 'age', exerciseVisualSex: 'exercise_visual_sex', height: 'height', goal: 'goal',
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
  private readonly VOICE_SETTINGS_KEY = 'potok_voice_settings';
  private readonly PROFILE_CACHE_KEY = 'profile_cache_v1';
  private readonly PROFILE_PENDING_KEY = 'profile_pending_v1';
  private readonly PROFILE_PRIVILEGE_QUARANTINE_KEY = 'profile_privilege_quarantine_v1';
  private userIdColumn: 'id_user' | 'user_id' = 'id_user';
  private isRemoteProfileQueryDisabled = false;
  private readonly unsupportedProfileColumns = new Set<string>();
  private readonly profileNotices = new Map<string, string>();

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
      exercise_visual_sex: normalizeExerciseVisualSex(raw.exercise_visual_sex),
      profile_intro_status: normalizeProfileIntroStatus(raw.profile_intro_status),
      profile_intro_activation_at: raw.profile_intro_activation_at === null ? null :
        typeof raw.profile_intro_activation_at === 'string' ? raw.profile_intro_activation_at : undefined,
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
    if (!canAccessPrivateDeviceCache(userId)) return null;
    try {
      const raw = localStorage.getItem(this.cacheKey(userId));
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const normalized = this.normalizeProfile(parsed, userId);
      return normalized.id_user === userId ? normalized : null;
    } catch {
      return null;
    }
  }

  private writeCachedProfile(profile: UserProfile): void {
    if (!canAccessPrivateDeviceCache(profile.id_user)) return;
    try {
      localStorage.setItem(this.cacheKey(profile.id_user), JSON.stringify(profile));
    } catch (error) {
      console.warn('[profileService] Error writing profile cache:', error);
    }
  }

  private readPendingProfile(userId: string): PendingProfileWriteV2 | null {
    if (!canAccessPrivateDeviceCache(userId)) return null;
    try {
      const raw = localStorage.getItem(this.pendingKey(userId));
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const decoded = decodePendingProfileWrite(userId, parsed);
      if (decoded.accountMismatch) {
        this.profileNotices.set(userId, 'Отложенные изменения относятся к другому аккаунту и не синхронизированы.');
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
        this.profileNotices.set(userId,
          'Обычные поля профиля сохранены отдельно. Старые поля Premium/admin не отправлены.');
      }
      return decoded.pending;
    } catch {
      return null;
    }
  }

  private writePendingProfile(userId: string, ordinary: OrdinaryProfileWritePayload): boolean {
    if (!canAccessPrivateDeviceCache(userId)) return false;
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
    if (!canAccessPrivateDeviceCache(next.account_id)) return;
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
    if (!canAccessPrivateDeviceCache(userId)) return null;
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
    else {
      this.clearPendingProfile(userId);
      this.profileNotices.delete(userId);
    }
  }

  consumeProfileNotice(userId: string): string | null {
    const notice = this.profileNotices.get(userId) ?? null;
    this.profileNotices.delete(userId);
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

  // Keep the legacy read contract for existing domain callers. The profile screen
  // uses readProfileState so an unconfirmed default can never look like a real row.
  async getProfile(userId: string): Promise<UserProfile | null> {
    const state = await this.readProfileState(userId, false);
    return state.profile;
  }

  async readProfileState(userId: string, strict = true): Promise<ProfileReadState> {
    const result = (source: ProfileReadState['source'], profile: UserProfile | null): ProfileReadState => ({
      source, profile, pending: Boolean(this.readPendingProfile(userId)),
    });
    const fallback = () => {
      const cached = this.readCachedProfile(userId);
      if (cached) return result('cache', this.withPending(cached));
      return result('unavailable', strict ? null : this.withPending(this.buildDefaultProfile(userId)));
    };
    if (!supabase) return fallback();

    let sessionUserId = userId;
    try {
      sessionUserId = await this.getSessionUserId(userId);
    } catch (error) {
      if (error instanceof ProfileUserScopeError) return { source: 'unavailable', profile: null, pending: false };
      return fallback();
    }
    const primaryUserIdColumn = this.userIdColumn;
    const client = supabase;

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

      const coachRevision = getCoachWriteRevision(sessionUserId);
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
        const row = data as Record<string, unknown>;
        const profile = this.normalizeProfile(row, sessionUserId);
        if (profile.id_user !== sessionUserId) return null;
        if (getCoachWriteRevision(sessionUserId) === coachRevision) this.rememberCoachFromProfileRow(sessionUserId, row);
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
            .insert(column === 'id_user' ? { id_user: sessionUserId } : { user_id: sessionUserId });
        let { error: insertError } = await insertByColumn(primaryUserIdColumn);
        if (insertError && this.isProfileSchemaError(insertError)) {
          const fallbackColumn = this.getAlternateUserIdColumn(primaryUserIdColumn);
          const retried = await insertByColumn(fallbackColumn);
          insertError = retried.error;
          if (!insertError) this.rememberWorkingUserIdColumn(fallbackColumn);
        }
        if (insertError && insertError.code !== '23505') {
          const message = insertError.message || '';
          const isRls =
            insertError.code === '42501' ||
            message.toLowerCase().includes('row-level security') ||
            message.toLowerCase().includes('permission denied');
          if (isRls) {
            this.profileNotices.set(sessionUserId, 'Не удалось создать профиль. Попробуйте ещё раз.');
          }
          this.devLog('remote ensure profile failed', { code: insertError.code, message: insertError.message });
          return null;
        }
        const reread = await fetchByColumn(this.userIdColumn);
        if (reread.data) {
          const row = reread.data as Record<string, unknown>;
          const profile = this.normalizeProfile(row, sessionUserId);
          if (profile.id_user !== sessionUserId) return null;
          if (getCoachWriteRevision(sessionUserId) === coachRevision) this.rememberCoachFromProfileRow(sessionUserId, row);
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
        if (remoteProfile) return result('server', remoteProfile);
      } catch (err: unknown) {
        this.handleProfileReadError('getProfile connection', err);
      }
    }

    return fallback();
  }

  // Send only changed fields. A queued write is not a server confirmation.
  saveProfile(userId: string, profile: ProfileDetailsPatch): Promise<ProfileSaveState> {
    return this.runProfileWrite(userId, () => this.saveProfilePatch(userId, profile));
  }

  private async saveProfilePatch(userId: string, profile: ProfileDetailsPatch): Promise<ProfileSaveState> {
    validateProfileFieldPatch(profile);
    const patch = buildProfileDetailsPatch(profile);
    // A changed visual preference must be acknowledged by the server.
    if (patch.exercise_visual_sex !== undefined) {
      await this.saveConfirmedProfileFields(userId, patch);
      return 'synced';
    }
    if (!Object.keys(patch).length) return this.readPendingProfile(userId) ? 'pending' : 'synced';
    const queue = () => {
      const ordinary = { ...this.readPendingProfile(userId)?.ordinary, ...patch };
      return { ordinary, stored: this.writePendingProfile(userId, ordinary) };
    };
    const pendingNotice = (stored: boolean): ProfileSaveState => {
      if (!stored) throw new Error('Не удалось сохранить изменения. Повторите попытку, не закрывая форму.');
      this.profileNotices.set(userId, 'Изменения сохранены на устройстве, но ещё не синхронизированы.');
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
    this.profileNotices.delete(userId);
    return 'synced';
  }

  private async saveConfirmedProfileFields(
    userId: string,
    patch: OrdinaryProfileWritePayload,
    introStatus?: 'completed' | 'skipped',
  ): Promise<UserProfile> {
    const sessionUserId = await this.getSessionUserId(userId);
    if (!supabase || !canAccessPrivateDeviceCache(sessionUserId)) throw new ProfileUserScopeError();
    const client = supabase;
    const payload = introStatus ? { ...patch, profile_intro_status: introStatus } : patch;
    const writeBy = (column: 'id_user' | 'user_id') => {
      let query = client.from('user_profiles').update(payload).eq(column, sessionUserId);
      // A stale introduction must not reopen an already handled form or overwrite
      // profile fields another device just saved.
      if (introStatus) query = query.eq('profile_intro_status', 'pending');
      return query.select('*').maybeSingle();
    };
    let column = this.userIdColumn;
    let result = await writeBy(column);
    if (result.error && this.isProfileSchemaError(result.error)) {
      column = this.getAlternateUserIdColumn(column);
      result = await writeBy(column);
    }
    const saved = result.data as Record<string, unknown> | null;
    if (result.error || !saved || saved[column] !== sessionUserId ||
        Object.entries(payload).some(([field, value]) => !Object.is(saved[field], value))) {
      throw new Error('Не удалось подтвердить сохранение профиля. Проверьте соединение и повторите. Если анкета уже заполнена на другом устройстве, обновите страницу.');
    }
    await this.getSessionUserId(sessionUserId);
    if (!canAccessPrivateDeviceCache(sessionUserId)) throw new ProfileUserScopeError();
    this.rememberWorkingUserIdColumn(column);
    const confirmed = this.normalizeProfile(saved, sessionUserId);
    this.writeCachedProfile(confirmed);
    const pending = this.readPendingProfile(sessionUserId);
    if (pending) {
      const remaining = { ...pending.ordinary };
      for (const field of Object.keys(patch) as OrdinaryProfileWriteField[]) delete remaining[field];
      if (Object.keys(remaining).length) this.writePendingProfile(sessionUserId, remaining);
      else this.clearPendingProfile(sessionUserId);
    }
    this.profileNotices.delete(sessionUserId);
    return confirmed;
  }

  saveVisualProfile(userId: string, profile: ProfileDetailsPatch): Promise<UserProfile> {
    return this.runProfileWrite(userId, async () => {
      validateProfileFieldPatch(profile);
      const patch = buildProfileDetailsPatch(profile);
      if (patch.exercise_visual_sex === undefined) throw new Error('Вариант иллюстраций не указан.');
      return this.saveConfirmedProfileFields(userId, patch);
    });
  }

  completeProfileIntro(
    userId: string,
    input: Pick<ProfileDetailsPatch, 'firstName' | 'age' | 'exerciseVisualSex'> | null,
  ): Promise<UserProfile> {
    return this.runProfileWrite(userId, async () => {
      if (input === null) return this.saveConfirmedProfileFields(userId, {}, 'skipped');
      validateProfileFieldPatch(input);
      if (typeof input.firstName !== 'string' || !input.firstName.trim() || input.firstName.trim().length > 80) {
        throw new Error('Введите имя длиной от 1 до 80 символов.');
      }
      const patch = buildProfileDetailsPatch({
        firstName: input.firstName.trim(),
        age: input.age,
        exerciseVisualSex: input.exerciseVisualSex,
      });
      return this.saveConfirmedProfileFields(userId, patch, 'completed');
    });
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

  // Do not publish a local preview as the saved avatar until the server confirms the exact value.
  saveAvatar(userId: string, avatarData: string): Promise<void> {
    return this.runProfileWrite(userId, async () => {
      const sessionUserId = await this.getSessionUserId(userId);
      if (!supabase) throw new Error('Сохранение аватара недоступно.');
      const client = supabase;
      const saveBy = async (column: 'id_user' | 'user_id') => client.from('user_profiles')
        .upsert({ [column]: sessionUserId, avatar_url: avatarData }, { onConflict: column })
        .select(`${column}, avatar_url`).maybeSingle();
      let column = this.userIdColumn;
      let result = await saveBy(column);
      if (result.error && this.isProfileSchemaError(result.error)) {
        column = this.getAlternateUserIdColumn(column);
        result = await saveBy(column);
      }
      const saved = result.data as Record<string, unknown> | null;
      if (result.error || saved?.[column] !== sessionUserId || saved.avatar_url !== avatarData) {
        throw new Error('Сервер не подтвердил сохранение аватара.');
      }
      this.rememberWorkingUserIdColumn(column);
      try {
        if (canAccessPrivateDeviceCache(sessionUserId)) localStorage.setItem(`${this.AVATAR_STORAGE_KEY}_${sessionUserId}`, avatarData);
      } catch {
        // Server confirmation is authoritative; browser storage is optional.
      }
    });
  }

  // Получить аватар
  async getAvatar(userId: string): Promise<string | null> {
    const sessionUserId = await this.getSessionUserId(userId);
    const primaryUserIdColumn = this.userIdColumn;
    if (this.unsupportedProfileColumns.has('avatar_url')) {
      try {
        return canAccessPrivateDeviceCache(sessionUserId) ? localStorage.getItem(`${this.AVATAR_STORAGE_KEY}_${sessionUserId}`) : null;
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
            if (canAccessPrivateDeviceCache(sessionUserId)) localStorage.setItem(`${this.AVATAR_STORAGE_KEY}_${sessionUserId}`, data.avatar_url);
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
      const avatar = canAccessPrivateDeviceCache(sessionUserId) ? localStorage.getItem(`${this.AVATAR_STORAGE_KEY}_${sessionUserId}`) : null;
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
      exerciseVisualSex: profile.exercise_visual_sex,
      height: profile.height,
      goal: profile.goal,
      email: profile.email,
      phone: profile.phone,
    };
  }

  private rememberCoachFromProfileRow(userId: string, row: Record<string, unknown>) {
    if (!Object.prototype.hasOwnProperty.call(row, 'coach_settings')) return;
    const settings = row.coach_settings === null ? DEFAULT_COACH_SETTINGS : parseCoachSettings(row.coach_settings);
    if (settings) cacheConfirmedCoachSettings(userId, settings);
  }

  async getCoachSettingsState(userId: string, signal?: AbortSignal): Promise<CoachReadState> {
    const fallback = (): CoachReadState => ({ status: 'unavailable', settings: readConfirmedCoachSettings(userId) });
    try {
      const sessionUserId = await this.getSessionUserId(userId);
      if (!supabase || signal?.aborted || this.unsupportedProfileColumns.has('coach_settings')) return fallback();
      const client = supabase;
      const fetchCoach = (column: 'id_user' | 'user_id') => {
        const query = client.from('user_profiles').select('coach_settings').eq(column, sessionUserId);
        return (signal ? query.abortSignal(signal) : query).maybeSingle();
      };
      const revision = getCoachWriteRevision(sessionUserId);
      const primary = this.userIdColumn;
      let { data, error } = await fetchCoach(primary);
      if (error && this.isProfileSchemaError(error)) {
        const alternate = this.getAlternateUserIdColumn(primary);
        ({ data, error } = await fetchCoach(alternate));
        if (!error) this.rememberWorkingUserIdColumn(alternate);
      }
      if (error && this.isMissingColumnError(error, 'coach_settings')) this.unsupportedProfileColumns.add('coach_settings');
      if (signal?.aborted || error || !data) return fallback();
      if (getCoachWriteRevision(sessionUserId) !== revision) {
        return { status: 'confirmed', settings: readConfirmedCoachSettings(sessionUserId) };
      }
      const settings = data.coach_settings == null ? DEFAULT_COACH_SETTINGS : parseCoachSettings(data.coach_settings);
      if (!settings) return fallback();
      cacheConfirmedCoachSettings(sessionUserId, settings);
      return { status: 'confirmed', settings };
    } catch (error) {
      return error instanceof ProfileUserScopeError ? { status: 'unavailable', settings: null } : fallback();
    }
  }

  async saveCoachSettings(userId: string, settings: CoachSettings): Promise<CoachSettings> {
    return this.runProfileWrite(userId, async () => {
      const sessionUserId = await this.getSessionUserId(userId);
      const client = supabase;
      if (!client || this.unsupportedProfileColumns.has('coach_settings')) throw new Error('Coach settings unavailable');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      try {
        const updateCoach = (column: 'id_user' | 'user_id') => client.from('user_profiles')
          .update({ coach_settings: settings }).eq(column, sessionUserId)
          .select('coach_settings').abortSignal(controller.signal).maybeSingle();
        const primary = this.userIdColumn;
        let { data, error } = await updateCoach(primary);
        if (!controller.signal.aborted && error && this.isProfileSchemaError(error)) {
          const alternate = this.getAlternateUserIdColumn(primary);
          ({ data, error } = await updateCoach(alternate));
          if (!error && data) this.rememberWorkingUserIdColumn(alternate);
        }
        const confirmed = !error && data ? parseCoachSettings(data.coach_settings) : null;
        if (!confirmed || confirmed.coach_enabled !== settings.coach_enabled || confirmed.coach_mode !== settings.coach_mode) {
          throw new Error('Coach settings were not confirmed');
        }
        acknowledgeCoachWrite(sessionUserId, confirmed);
        return confirmed;
      } finally {
        clearTimeout(timeout);
      }
    });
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

  private writeVoiceSettingsCache(userId: string, settings: CoachVoiceSettings) {
    try {
      localStorage.setItem(`${this.VOICE_SETTINGS_KEY}_${userId}`, JSON.stringify(settings));
    } catch (error) {
      console.warn('[profileService] Error saving voice settings to localStorage', error);
    }
  }

  private readVoiceSettingsCache(userId: string): CoachVoiceSettings | null {
    try {
      const raw = localStorage.getItem(`${this.VOICE_SETTINGS_KEY}_${userId}`);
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
