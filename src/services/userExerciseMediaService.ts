import { canAccessPrivateDeviceCache } from './privateDeviceCache';
import { supabase } from '../lib/supabaseClient';
import type { UserExerciseMedia } from '../types/workout';

export const USER_EXERCISE_MEDIA_BUCKET = 'user-exercise-media';
const USER_EXERCISE_MEDIA_SIGNED_URL_TTL_SECONDS = 60 * 60;
export const USER_EXERCISE_MEDIA_REQUEST_TIMEOUT_MS = 4000;
export const USER_EXERCISE_MEDIA_IMAGE_UPLOAD_TIMEOUT_MS = 60000;
export const USER_EXERCISE_MEDIA_VIDEO_UPLOAD_TIMEOUT_MS = 180000;
export const USER_EXERCISE_MEDIA_MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const USER_EXERCISE_MEDIA_MAX_VIDEO_BYTES = 50 * 1024 * 1024;
export const USER_EXERCISE_MEDIA_ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const USER_EXERCISE_MEDIA_ALLOWED_VIDEO_TYPES = ['video/mp4', 'video/quicktime'] as const;

export interface PersistedWorkoutExerciseMediaItem extends UserExerciseMedia {
  kind: 'image' | 'video';
  previewUrl: string;
}

export interface WorkoutExerciseMediaReadResult {
  status: 'complete' | 'partial';
  items: PersistedWorkoutExerciseMediaItem[];
}

export interface SaveWorkoutExerciseMediaDraftsInput {
  exerciseId: string;
  workoutEntryId?: string | null;
  workoutDate?: string | null;
  files: File[];
}

export interface UserExerciseMediaGateway {
  getSessionUserId(): Promise<string>;
  listMediaRows(userId: string, workoutEntryId: string): Promise<UserExerciseMedia[]>;
  listMediaRowsForWorkoutEntries(userId: string, workoutEntryIds: string[]): Promise<UserExerciseMedia[]>;
  uploadFile(path: string, file: File): Promise<void>;
  insertMediaRows(rows: Array<{
    id: string;
    user_id: string;
    exercise_id: string;
    workout_entry_id?: string | null;
    workout_date?: string | null;
    file_path: string;
    file_type: 'image' | 'video';
  }>): Promise<UserExerciseMedia[]>;
  deleteMediaRow(mediaId: string): Promise<void>;
  restoreMediaRow(row: UserExerciseMedia): Promise<void>;
  createSignedUrl(path: string, expiresIn: number): Promise<string>;
  removeFiles(paths: string[]): Promise<void>;
}

export interface UserExerciseMediaServiceOptions {
  imageUploadTimeoutMs?: number;
  videoUploadTimeoutMs?: number;
}

type SupabaseDiagnosticError = {
  code?: unknown;
  message?: unknown;
  details?: unknown;
  hint?: unknown;
  status?: unknown;
  statusCode?: unknown;
  name?: unknown;
  cause?: unknown;
};

export function getUserExerciseMediaErrorDiagnostics(error: unknown): {
  code: string | null;
  message: string | null;
  details: string | null;
  hint: string | null;
  status: string | number | null;
  name: string | null;
  cause: string | null;
} {
  if (!error || typeof error !== 'object') {
    return {
      code: null,
      message: error instanceof Error ? error.message : String(error ?? ''),
      details: null,
      hint: null,
      status: null,
      name: null,
      cause: null,
    };
  }

  const record = error as SupabaseDiagnosticError;
  const cause = record.cause instanceof Error
    ? record.cause.message
    : typeof record.cause === 'string'
      ? record.cause
      : null;

  return {
    code: typeof record.code === 'string' ? record.code : null,
    message: typeof record.message === 'string' ? record.message : null,
    details: typeof record.details === 'string' ? record.details : null,
    hint: typeof record.hint === 'string' ? record.hint : null,
    status: typeof record.status === 'string' || typeof record.status === 'number'
      ? record.status
      : typeof record.statusCode === 'string' || typeof record.statusCode === 'number'
        ? record.statusCode
        : null,
    name: typeof record.name === 'string' ? record.name : null,
    cause,
  };
}

export function getUserExerciseMediaFileKind(file: Pick<File, 'type'>): 'image' | 'video' {
  return file.type.startsWith('video/') ? 'video' : 'image';
}

export function buildUserExerciseMediaStoragePath(userId: string, exerciseId: string, file: Pick<File, 'name'>): string {
  const safeExtension = (() => {
    const raw = file.name.split('.').pop()?.trim().toLowerCase();
    return raw ? `.${raw.replace(/[^a-z0-9]/g, '')}` : '';
  })();

  return `${userId}/${exerciseId}/${crypto.randomUUID()}${safeExtension}`;
}

const mediaExtensionByMime: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
};

async function buildMediaSaveItem(userId: string, exerciseId: string, workoutEntryId: string, file: File) {
  // The same bytes saved to the same entry reuse both identifiers even after a
  // reload. Different owners, entries and exercises never share an identity.
  const contentHash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())));
  const scoped = new TextEncoder().encode(JSON.stringify([userId, exerciseId, workoutEntryId, file.type, contentHash]));
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', scoped));
  bytes[6] = (bytes[6] & 15) | 128; // UUIDv8 (application-defined SHA-256 identity)
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes.slice(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const id = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
  return {
    id,
    file,
    path: `${userId}/${exerciseId}/${id}.${mediaExtensionByMime[file.type]}`,
    fileType: getUserExerciseMediaFileKind(file),
  };
}

export function isExistingStorageObject(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as SupabaseDiagnosticError & { error?: unknown };
  const duplicateCodes = ['duplicate', 'already_exists', 'resourcealreadyexists', 'keyalreadyexists'];
  const values = [record.error, record.code, record.statusCode, record.message].map((value) =>
    String(value ?? '').toLowerCase());
  const statuses = [record.statusCode, record.status].map(String);
  return values.some((value) => duplicateCodes.includes(value))
    || (statuses.some((status) => status === '409' || status === '400')
      && /^(?:the )?(?:asset|object|resource|key) already exists\.?$/i.test(String(record.message ?? '')));
}

export async function mapPersistedWorkoutExerciseMediaItems(
  rows: UserExerciseMedia[],
  createSignedUrl: (path: string) => Promise<string>,
): Promise<PersistedWorkoutExerciseMediaItem[]> {
  const signed = await Promise.all(rows.map(async (row) => {
    try {
      const previewUrl = await withTimeout(
        createSignedUrl(row.file_path),
        USER_EXERCISE_MEDIA_REQUEST_TIMEOUT_MS,
        'user media signed url timeout',
      );
      return previewUrl ? { ...row, kind: row.file_type, previewUrl } : null;
    } catch {
      // A broken object is not proof that the rest of the album is empty.
      return null;
    }
  }));
  return signed.filter((item): item is PersistedWorkoutExerciseMediaItem => item !== null);
}

export function toUserExerciseMediaErrorMessage(mode: 'save' | 'load'): string {
  return mode === 'save' ? 'Не удалось сохранить файлы' : 'Не удалось загрузить сохранённые файлы';
}

export function validateMediaFile(file: Pick<File, 'type' | 'size'>): void {
  if (file.type.startsWith('image/')) {
    if (!USER_EXERCISE_MEDIA_ALLOWED_IMAGE_TYPES.includes(file.type as (typeof USER_EXERCISE_MEDIA_ALLOWED_IMAGE_TYPES)[number])) {
      throw new Error('Неподдерживаемый формат файла');
    }

    if (file.size > USER_EXERCISE_MEDIA_MAX_IMAGE_BYTES) {
      throw new Error('Файл слишком большой');
    }

    return;
  }

  if (file.type.startsWith('video/')) {
    if (!USER_EXERCISE_MEDIA_ALLOWED_VIDEO_TYPES.includes(file.type as (typeof USER_EXERCISE_MEDIA_ALLOWED_VIDEO_TYPES)[number])) {
      throw new Error('Неподдерживаемый формат файла');
    }

    if (file.size > USER_EXERCISE_MEDIA_MAX_VIDEO_BYTES) {
      throw new Error('Файл слишком большой');
    }

    return;
  }

  throw new Error('Неподдерживаемый формат файла');
}

function isPreservedUserExerciseMediaErrorMessage(message: string): boolean {
  return message === 'Файл слишком большой'
    || message === 'Неподдерживаемый формат файла'
    || message.includes('не более 9');
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function decodeJwtSub(accessToken?: string | null): string | null {
  if (!accessToken) return null;

  try {
    const [, payload] = accessToken.split('.');
    if (!payload) return null;
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
    const decoded = JSON.parse(atob(padded)) as { sub?: unknown };
    return typeof decoded.sub === 'string' ? decoded.sub : null;
  } catch {
    return null;
  }
}

function sortPersistedItems(items: PersistedWorkoutExerciseMediaItem[]): PersistedWorkoutExerciseMediaItem[] {
  return items.slice().sort((a, b) => {
    const byDate = b.created_at.localeCompare(a.created_at);
    if (byDate !== 0) return byDate;
    return b.file_path.localeCompare(a.file_path);
  });
}


class SupabaseUserExerciseMediaGateway implements UserExerciseMediaGateway {
  async getSessionUserId(): Promise<string> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }

    const { data, error } = await supabase.auth.getUser();
    if (error || !data?.user?.id) {
      throw new Error('Пользователь не авторизован');
    }

    return data.user.id;
  }

  async listMediaRows(userId: string, workoutEntryId: string): Promise<UserExerciseMedia[]> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }

    const { data, error } = await supabase
      .from('user_exercise_media')
      .select('id, user_id, exercise_id, workout_entry_id, workout_date, file_path, file_type, created_at')
      .eq('user_id', userId)
      .eq('workout_entry_id', workoutEntryId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false });

    if (error) {
      console.error('[userExerciseMediaService] media row list error', {
        table: 'user_exercise_media',
        userId,
        workoutEntryId,
        error: getUserExerciseMediaErrorDiagnostics(error),
      });
      throw new Error(error.message || 'Не удалось загрузить медиа упражнения');
    }

    const rows = (data ?? []) as UserExerciseMedia[];
    console.info('[userExerciseMediaService] media row list result', {
      table: 'user_exercise_media',
      userId,
      workoutEntryId,
      rowCount: rows.length,
      paths: rows.map((row) => row.file_path),
      workoutEntryIds: Array.from(new Set(rows.map((row) => row.workout_entry_id ?? null))),
    });

    return rows;
  }

  async listMediaRowsForWorkoutEntries(userId: string, workoutEntryIds: string[]): Promise<UserExerciseMedia[]> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }

    if (workoutEntryIds.length === 0) {
      return [];
    }

    const { data, error } = await supabase
      .from('user_exercise_media')
      .select('id, user_id, exercise_id, workout_entry_id, workout_date, file_path, file_type, created_at')
      .eq('user_id', userId)
      .in('workout_entry_id', workoutEntryIds)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false });

    if (error) {
      console.error('[userExerciseMediaService] media rows multi-list error', {
        table: 'user_exercise_media',
        userId,
        workoutEntryIds,
        error: getUserExerciseMediaErrorDiagnostics(error),
      });
      throw new Error(error.message || 'Не удалось загрузить медиа упражнения');
    }

    const rows = (data ?? []) as UserExerciseMedia[];
    console.info('[userExerciseMediaService] media rows multi-list result', {
      table: 'user_exercise_media',
      userId,
      requestedWorkoutEntryIds: workoutEntryIds,
      rowCount: rows.length,
      paths: rows.map((row) => row.file_path),
      workoutEntryIds: Array.from(new Set(rows.map((row) => row.workout_entry_id ?? null))),
    });

    return rows;
  }

  async uploadFile(path: string, file: File): Promise<void> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }

    const pathUserId = path.split('/')[0] ?? null;
    const sessionResult = await supabase.auth.getSession();
    const session = sessionResult.data.session;
    const sessionUserId = session?.user?.id ?? null;
    const tokenSub = decodeJwtSub(session?.access_token);
    const uploadOptions = {
      cacheControl: '3600',
      contentType: file.type,
      upsert: false,
    };

    console.info('[userExerciseMediaService] storage upload start', {
      bucket: USER_EXERCISE_MEDIA_BUCKET,
      path,
      pathUserId,
      hasSession: Boolean(session),
      sessionUserId,
      tokenSub,
      pathUserMatchesSession: Boolean(pathUserId && sessionUserId && pathUserId === sessionUserId),
      pathUserMatchesTokenSub: Boolean(pathUserId && tokenSub && pathUserId === tokenSub),
      fileType: file.type,
      fileSize: file.size,
      uploadOptions,
    });

    if (sessionResult.error || !session?.access_token || !sessionUserId) {
      console.error('[userExerciseMediaService] storage upload auth missing', {
        bucket: USER_EXERCISE_MEDIA_BUCKET,
        path,
        pathUserId,
        hasSession: Boolean(session),
        sessionUserId,
        tokenSub,
        error: getUserExerciseMediaErrorDiagnostics(sessionResult.error),
      });
      throw new Error('Пользователь не авторизован');
    }

    if (pathUserId !== sessionUserId || pathUserId !== tokenSub) {
      console.error('[userExerciseMediaService] storage upload auth/path mismatch', {
        bucket: USER_EXERCISE_MEDIA_BUCKET,
        path,
        pathUserId,
        sessionUserId,
        tokenSub,
      });
      throw new Error('Пользователь не авторизован');
    }

    const { error } = await supabase.storage
      .from(USER_EXERCISE_MEDIA_BUCKET)
      .upload(path, file, uploadOptions);

    if (error) {
      // Uploads are non-overwriting. A duplicate on this content-addressed path
      // is a committed upload whose previous reply may have been lost.
      if (isExistingStorageObject(error)) return;
      const diagnostics = getUserExerciseMediaErrorDiagnostics(error);
      console.error('[userExerciseMediaService] storage upload error', {
        bucket: USER_EXERCISE_MEDIA_BUCKET,
        path,
        pathUserId,
        sessionUserId,
        tokenSub,
        pathUserMatchesSession: pathUserId === sessionUserId,
        pathUserMatchesTokenSub: pathUserId === tokenSub,
        fileType: file.type,
        fileSize: file.size,
        uploadOptions,
        code: diagnostics.code,
        message: diagnostics.message,
        details: diagnostics.details,
        hint: diagnostics.hint,
        status: diagnostics.status,
        name: diagnostics.name,
        cause: diagnostics.cause,
        error: diagnostics,
      });
      throw new Error(error.message || 'Не удалось загрузить файл');
    }

    console.info('[userExerciseMediaService] storage upload success', {
      bucket: USER_EXERCISE_MEDIA_BUCKET,
      path,
      pathUserId,
      sessionUserId,
      tokenSub,
      fileType: file.type,
      fileSize: file.size,
    });
  }

  async insertMediaRows(rows: Array<{
    id: string;
    user_id: string;
    exercise_id: string;
    workout_entry_id?: string | null;
    workout_date?: string | null;
    file_path: string;
    file_type: 'image' | 'video';
  }>): Promise<UserExerciseMedia[]> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }

    const { data, error } = await supabase
      .from('user_exercise_media')
      .upsert(rows, { onConflict: 'id', ignoreDuplicates: true })
      .select('id, user_id, exercise_id, workout_entry_id, workout_date, file_path, file_type, created_at');
    if (error) {
      console.error('[userExerciseMediaService] media row insert error', {
        table: 'user_exercise_media',
        rowCount: rows.length,
        paths: rows.map((row) => row.file_path),
        error: getUserExerciseMediaErrorDiagnostics(error),
      });
      throw new Error(error.message || 'Не удалось сохранить медиа упражнения');
    }

    const insertedRows = (data ?? []) as UserExerciseMedia[];
    console.info('[userExerciseMediaService] media row insert result', {
      table: 'user_exercise_media',
      requestedRowCount: rows.length,
      insertedRowCount: insertedRows.length,
      requestedPaths: rows.map((row) => row.file_path),
      insertedPaths: insertedRows.map((row) => row.file_path),
      workoutEntryIds: Array.from(new Set(insertedRows.map((row) => row.workout_entry_id ?? null))),
    });

    return insertedRows;
  }

  async deleteMediaRow(mediaId: string): Promise<void> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }

    const { error } = await supabase.from('user_exercise_media').delete().eq('id', mediaId);
    if (error) {
      console.error('[userExerciseMediaService] media row delete error', {
        table: 'user_exercise_media',
        mediaId,
        error: getUserExerciseMediaErrorDiagnostics(error),
      });
      throw new Error(error.message || 'Не удалось удалить медиа упражнения');
    }
  }

  async restoreMediaRow(row: UserExerciseMedia): Promise<void> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }

    const { error } = await supabase.from('user_exercise_media').insert({
      id: row.id,
      user_id: row.user_id,
      exercise_id: row.exercise_id,
      workout_entry_id: row.workout_entry_id ?? null,
      workout_date: row.workout_date ?? null,
      file_path: row.file_path,
      file_type: row.file_type,
      created_at: row.created_at,
    });

    if (error) {
      throw new Error(error.message || 'Не удалось восстановить запись медиа');
    }
  }

  async createSignedUrl(path: string, expiresIn: number): Promise<string> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }

    const { data, error } = await supabase.storage
      .from(USER_EXERCISE_MEDIA_BUCKET)
      .createSignedUrl(path, expiresIn);

    if (error || !data?.signedUrl) {
      console.error('[userExerciseMediaService] storage signed url error', {
        bucket: USER_EXERCISE_MEDIA_BUCKET,
        path,
        error: getUserExerciseMediaErrorDiagnostics(error),
      });
      throw new Error(error?.message || 'Не удалось подписать ссылку на медиа');
    }

    return data.signedUrl;
  }

  async removeFiles(paths: string[]): Promise<void> {
    if (!supabase || paths.length === 0) {
      return;
    }

    const { error } = await supabase.storage.from(USER_EXERCISE_MEDIA_BUCKET).remove(paths);
    if (error) {
      console.error('[userExerciseMediaService] storage remove error', {
        bucket: USER_EXERCISE_MEDIA_BUCKET,
        paths,
        error: getUserExerciseMediaErrorDiagnostics(error),
      });
      throw new Error(error.message || 'Не удалось удалить медиа из storage');
    }
  }
}

export class UserExerciseMediaService {
  private readonly persistedCache = new Map<string, PersistedWorkoutExerciseMediaItem[]>();
  private readonly imageUploadTimeoutMs: number;
  private readonly videoUploadTimeoutMs: number;

  constructor(
    private readonly gateway: UserExerciseMediaGateway,
    options: UserExerciseMediaServiceOptions = {},
  ) {
    this.imageUploadTimeoutMs = options.imageUploadTimeoutMs ?? USER_EXERCISE_MEDIA_IMAGE_UPLOAD_TIMEOUT_MS;
    this.videoUploadTimeoutMs = options.videoUploadTimeoutMs ?? USER_EXERCISE_MEDIA_VIDEO_UPLOAD_TIMEOUT_MS;
  }

  clearPrivateCache(): void { this.persistedCache.clear(); }

  private mediaCacheKey(userId: string, workoutEntryId: string): string {
    return JSON.stringify([userId, workoutEntryId]);
  }

  private getCachedItems(userId: string, workoutEntryId: string): PersistedWorkoutExerciseMediaItem[] {
    if (!canAccessPrivateDeviceCache(userId)) return [];
    return this.persistedCache.get(this.mediaCacheKey(userId, workoutEntryId)) ?? [];
  }

  private setCachedItems(
    userId: string,
    workoutEntryId: string,
    items: PersistedWorkoutExerciseMediaItem[],
  ): PersistedWorkoutExerciseMediaItem[] {
    const sorted = sortPersistedItems(items);
    if (canAccessPrivateDeviceCache(userId)) this.persistedCache.set(this.mediaCacheKey(userId, workoutEntryId), sorted);
    return sorted;
  }

  private getSessionUserId(): Promise<string> {
    return withTimeout(this.gateway.getSessionUserId(), USER_EXERCISE_MEDIA_REQUEST_TIMEOUT_MS, 'user media session timeout');
  }

  private readEntryRows(userId: string, workoutEntryId: string): Promise<UserExerciseMedia[]> {
    return withTimeout(this.gateway.listMediaRows(userId, workoutEntryId), USER_EXERCISE_MEDIA_REQUEST_TIMEOUT_MS, 'user media list timeout');
  }

  private getPreviews(rows: UserExerciseMedia[]): Promise<PersistedWorkoutExerciseMediaItem[]> {
    return mapPersistedWorkoutExerciseMediaItems(
      rows,
      (path) => this.gateway.createSignedUrl(path, USER_EXERCISE_MEDIA_SIGNED_URL_TTL_SECONDS),
    );
  }

  async listWorkoutExerciseMedia(workoutEntryId: string): Promise<PersistedWorkoutExerciseMediaItem[]> {
    let userId: string | null = null;
    try {
      userId = await this.getSessionUserId();
      const rows = await this.readEntryRows(userId, workoutEntryId);
      const mapped = await this.getPreviews(rows);
      if (rows.length > 0 && mapped.length === 0) throw new Error('no media previews available');
      return this.setCachedItems(userId, workoutEntryId, mapped);
    } catch {
      const cached = userId ? this.getCachedItems(userId, workoutEntryId) : [];
      if (cached.length > 0) return cached;
      throw new Error(toUserExerciseMediaErrorMessage('load'));
    }
  }

  async listWorkoutExerciseMediaForEntries(workoutEntryIds: string[]): Promise<WorkoutExerciseMediaReadResult> {
    if (workoutEntryIds.length === 0) return { status: 'complete', items: [] };

    let userId: string | null = null;
    try {
      userId = await this.getSessionUserId();
      const rows = await withTimeout(
        this.gateway.listMediaRowsForWorkoutEntries(userId, workoutEntryIds),
        USER_EXERCISE_MEDIA_REQUEST_TIMEOUT_MS,
        'user media multi list timeout',
      );
      const mapped = await this.getPreviews(rows);
      if (rows.length > 0 && mapped.length === 0) throw new Error('no media previews available');
      const byEntry = new Map<string, PersistedWorkoutExerciseMediaItem[]>();
      for (const item of mapped) {
        if (!item.workout_entry_id) continue;
        const items = byEntry.get(item.workout_entry_id) ?? [];
        items.push(item);
        byEntry.set(item.workout_entry_id, items);
      }
      for (const entryId of workoutEntryIds) this.setCachedItems(userId, entryId, byEntry.get(entryId) ?? []);
      return {
        status: mapped.length === rows.length ? 'complete' : 'partial',
        items: sortPersistedItems(mapped),
      };
    } catch {
      const owner = userId;
      const cached = owner ? workoutEntryIds.flatMap((entryId) => this.getCachedItems(owner, entryId)) : [];
      if (cached.length > 0) {
        // Cached previews cannot confirm the requested album is complete.
        return { status: 'partial', items: sortPersistedItems(cached) };
      }
      throw new Error(toUserExerciseMediaErrorMessage('load'));
    }
  }

  async deleteWorkoutExerciseMedia(
    item: Pick<UserExerciseMedia, 'id' | 'user_id' | 'exercise_id' | 'workout_entry_id' | 'workout_date' | 'file_path' | 'file_type' | 'created_at'>,
  ): Promise<PersistedWorkoutExerciseMediaItem[]> {
    try {
      await withTimeout(this.gateway.deleteMediaRow(item.id), USER_EXERCISE_MEDIA_REQUEST_TIMEOUT_MS, 'user media delete row timeout');

      try {
        await withTimeout(this.gateway.removeFiles([item.file_path]), USER_EXERCISE_MEDIA_REQUEST_TIMEOUT_MS, 'user media delete file timeout');
      } catch (error) {
        console.error('[userExerciseMediaService] persisted media storage delete failed after db delete', {
          mediaId: item.id,
          filePath: item.file_path,
          exerciseId: item.exercise_id,
          error,
        });

        try {
          await withTimeout(this.gateway.restoreMediaRow(item), USER_EXERCISE_MEDIA_REQUEST_TIMEOUT_MS, 'user media restore row timeout');
        } catch (restoreError) {
          console.error('[userExerciseMediaService] failed to restore media row after storage delete error', {
            mediaId: item.id,
            filePath: item.file_path,
            exerciseId: item.exercise_id,
            restoreError,
          });
        }

        throw new Error('Не удалось удалить файл');
      }

      const cacheKey = item.workout_entry_id ?? item.exercise_id;
      const next = this.getCachedItems(item.user_id, cacheKey).filter((current) => current.id !== item.id);
      return this.setCachedItems(item.user_id, cacheKey, next);
    } catch {
      throw new Error('Не удалось удалить файл');
    }
  }

  async saveWorkoutExerciseMediaDrafts(input: SaveWorkoutExerciseMediaDraftsInput): Promise<PersistedWorkoutExerciseMediaItem[]> {
    const workoutEntryId = input.workoutEntryId;
    if (!workoutEntryId) throw new Error(toUserExerciseMediaErrorMessage('save'));
    if (input.files.length === 0) return this.listWorkoutExerciseMedia(workoutEntryId);

    try {
      input.files.forEach(validateMediaFile);
      const userId = await this.getSessionUserId();
      const existing = await this.readEntryRows(userId, workoutEntryId);
      const plan = new Map<string, Awaited<ReturnType<typeof buildMediaSaveItem>>>();
      // Hash one file at a time; the existing size cap also bounds memory use.
      for (const file of input.files) {
        const item = await buildMediaSaveItem(userId, input.exerciseId, workoutEntryId, file);
        plan.set(item.id, item);
      }

      const alreadySaved = new Map(existing.map((row) => [row.id, row.file_path]));
      const pending = [...plan.values()].filter((item) => alreadySaved.get(item.id) !== item.path);
      if (existing.length + pending.length > 9) {
        throw new Error('Можно сохранить не более 9 фото/видео для одного упражнения');
      }
      if (pending.length === 0) return this.setCachedItems(userId, workoutEntryId, await this.getPreviews(existing));

      for (const item of pending) {
        const timeout = item.fileType === 'video' ? this.videoUploadTimeoutMs : this.imageUploadTimeoutMs;
        await withTimeout(this.gateway.uploadFile(item.path, item.file), timeout, 'user media upload timeout');
      }

      try {
        await withTimeout(
          this.gateway.insertMediaRows(pending.map((item) => ({
            id: item.id,
            user_id: userId,
            exercise_id: input.exerciseId,
            workout_entry_id: workoutEntryId,
            workout_date: input.workoutDate ?? null,
            file_path: item.path,
            file_type: item.fileType,
          }))),
          USER_EXERCISE_MEDIA_REQUEST_TIMEOUT_MS,
          'user media insert timeout',
        );
      } catch {
        // A timeout or transport failure does not tell us if the transaction
        // committed. Never delete its files as a response to an unknown outcome.
      }

      const confirmed = await this.readEntryRows(userId, workoutEntryId);
      const confirmedById = new Map(confirmed.map((row) => [row.id, row.file_path]));
      if ([...plan.values()].some((item) => confirmedById.get(item.id) !== item.path)) {
        throw new Error('user media save not confirmed');
      }
      // Preview availability is independent of persistence; keep every saved file.
      return this.setCachedItems(userId, workoutEntryId, await this.getPreviews(confirmed));
    } catch (error) {
      if (error instanceof Error && isPreservedUserExerciseMediaErrorMessage(error.message)) throw error;
      throw new Error(toUserExerciseMediaErrorMessage('save'));
    }
  }
}

export const userExerciseMediaService = new UserExerciseMediaService(new SupabaseUserExerciseMediaGateway());
