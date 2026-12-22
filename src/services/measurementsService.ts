import { canAccessPrivateDeviceCache } from './privateDeviceCache';
import { resolvePhotoMutationMode } from './measurementPhotoRollout';
import { PrivatePhotoPreviewCache } from './privatePhotoPreviewCache';
import { measurementGatewayEnabled, readMeasurementPrivateMedia } from './measurementPrivateMediaClient';
import { privateMediaStagePreviewAllowed } from './privateMediaStageEnrollment';
import {PRIVATE_MEDIA_RELEASE_CANDIDATE,getPrivateMediaReleaseMode} from './privateMediaReleaseRuntime';
import { privateOperationDiagnostics } from '../utils/privateOperationDiagnostics';
import { collectMeasurementHistory, MEASUREMENT_HISTORY_PAGE_SIZE } from '../utils/measurementHistoryPaging';
import { supabase } from '../lib/supabaseClient';
import { parseRecordedMeasurement } from '../utils/measurementValues';
import { parseLegacyDay, toIsoDay } from '../utils/dateKey';
import {
  validatePhotoPixelSamples,
  type PhotoPixelValidationResult,
} from '../utils/photoImageValidation';

export interface Measurement {
  id: string;
  name: string;
  value: string;
}

export const mergeCurrentMeasurements = (current: Measurement[], patch: Measurement[]): Measurement[] => {
  const merged = new Map(current.map((item) => [item.id, item]));
  for (const item of patch) {
    if (item.value.trim() !== '') merged.set(item.id, item);
  }
  return Array.from(merged.values());
};

/** Rebuild just the touched metrics; unrelated values and custom field labels are retained. */
export function projectCurrentMeasurementValues(
  affected: Measurement[],
  history: MeasurementHistory[],
  today: string,
): Measurement[] {
  const latest = new Map<string, Measurement>();
  const ordered = history.filter((row) => row.date <= today).sort((a, b) => b.date.localeCompare(a.date));
  for (const row of ordered) {
    for (const item of row.measurements) {
      if (!latest.has(item.id) && parseRecordedMeasurement(item.value) !== null) latest.set(item.id, item);
    }
  }
  return affected.map((item) => latest.get(item.id) ?? { ...item, value: '' });
}

export interface MeasurementHistory {
  id: string;
  date: string; // ISO day key: YYYY-MM-DD
  measurements: Measurement[];
  photos: string[];
  additionalPhotos: string[];
}

export interface PhotoHistory {
  id: string;
  date: string; // ISO day key: YYYY-MM-DD
  photos: string[];
  additionalPhotos: string[];
  _pending?: boolean; // UI-only flag, never persisted
  _uploadError?: boolean; // UI-only flag, never persisted
}

type PhotoUploadStatus = 'idle' | 'uploading' | 'done' | 'error';
type PhotoUploadSource = string | Blob;

type PhotoUploadTask = {
  key: string;
  payload: {
    userId: string;
    day: string;
    id: string;
    photos: string[];
    additionalPhotos: string[];
    photoUploadSources?: PhotoUploadSource[];
    additionalPhotoUploadSources?: PhotoUploadSource[];
  };
  status: PhotoUploadStatus;
  promise: Promise<void> | null;
};

type MeasurementPhotoSlot = 'main_1' | 'main_2' | 'main_3' | 'extra_1' | 'extra_2' | 'extra_3';
type MeasurementPhotoAssetRow = {
  id: string;
  day: string;
  slot: MeasurementPhotoSlot;
  storage_path: string;
  thumb_path: string | null;
  updated_at?: string;
};
type PhotoReadResult = {
  rows: PhotoHistory[];
  failed: boolean;
};
type LegacyProbeCacheEntry = {
  days: string[];
  ts: number;
};
type DeletedPhotoDaysCacheEntry = {
  set: Set<string>;
  ts: number;
};
type LegacyCleanupQueueItem = {
  day: string;
  attempts: number;
  nextTs: number;
};
type PhotoUploadAssetsResult = {
  uploadedSlots: Set<MeasurementPhotoSlot>;
  failedSlots: MeasurementPhotoSlot[];
};
type PhotoCompressionStage = 'main' | 'thumb';
type PhotoCanvasValidationResult = {
  canvas: HTMLCanvasElement;
  validation: PhotoPixelValidationResult;
  targetWidth: number;
  targetHeight: number;
  imageWidth: number;
  imageHeight: number;
  strategy: string;
};

// The staging database already uses the verified immutable-photo cutover.
const STAGING_PHOTO_RETIREMENT = (import.meta.env?.MODE === 'staging-preview' && import.meta.env.VITE_POTOK_STAGING_PREVIEW === 'true'
  || import.meta.env?.MODE === 'mobile')
  && import.meta.env.VITE_SUPABASE_URL === 'https://ozidryfvhkcbtpnulakq.supabase.co';
const PRODUCTION_PHOTO_CLIENT = (import.meta.env?.MODE === 'production' || import.meta.env?.MODE === 'mobile')
  && import.meta.env.VITE_SUPABASE_URL === 'https://dtsdnhbcwpbfrhcazqkb.supabase.co';
const PROTECTED_MEASUREMENT_GATEWAY = measurementGatewayEnabled(import.meta.env);
const PRIVATE_PHOTO_PREVIEWS = STAGING_PHOTO_RETIREMENT || PRODUCTION_PHOTO_CLIENT;


class MeasurementsService {
  private readonly MEASUREMENTS_STORAGE_KEY = 'potok_measurements';
  private readonly HISTORY_STORAGE_KEY = 'potok_measurement_history';
  private readonly HISTORY_DAY_SUPPORT_KEY = 'potok_measurements_day_support';
  private readonly LOCAL_PHOTO_TOMBSTONES_KEY = 'potok_photo_local_tombstones';
  private readonly LEGACY_CLEANUP_QUEUE_KEY = 'potok_photo_legacy_cleanup';
  private readonly CROSS_TAB_EVENT_KEY = 'potok_cross_tab_event';
  private readonly CROSS_TAB_CHANNEL = 'potok';
  private readonly UUID_RE =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  private readonly measurementHistoryCache = new Map<string, MeasurementHistory[]>();
  private readonly photoHistoryCache = new Map<string, PhotoHistory[]>();
  private readonly privatePhotoPreviews = new PrivatePhotoPreviewCache();
  private privatePhotoOwner: string | null | undefined;
  private photoRetirementPreviouslyActivated = false;
  private readonly currentPhotosCache = new Map<string, { photos: string[]; additionalPhotos: string[] }>();
  private readonly blockedLocalStorageBuckets = new Set<string>();
  private readonly photoUploadTasks = new Map<string, PhotoUploadTask>();
  private readonly cancelledPhotoUploadKeys = new Set<string>();
  private readonly legacyPhotoProbeCache = new Map<string, LegacyProbeCacheEntry>();
  private readonly deletedPhotoDaysCache = new Map<string, DeletedPhotoDaysCacheEntry>();
  private readonly PHOTO_BUCKET = 'measurements-photos';
  private readonly PHOTO_SIGNED_TTL_SECONDS = 60 * 60;
  private readonly LEGACY_PROBE_TTL_MS = 5 * 60 * 1000;
  private readonly DELETED_DAYS_TTL_MS = 5 * 60 * 1000;
  private deletionsFeatureUnsupported = false;
  private deletionsFeatureWarned = false;

  private logWarn(message: string, error?: unknown): void {
    if (error === undefined) {
      console.warn(message);
      return;
    }
    console.warn(message, privateOperationDiagnostics(error));
  }

  private logError(message: string, error?: unknown): void {
    if (error === undefined) {
      console.error(message);
      return;
    }
    console.error(message, privateOperationDiagnostics(error));
  }

  private async getSessionUserId(userId?: string): Promise<string | null> {
    if (!supabase) return null;
    const { data, error } = await supabase.auth.getSession();
    if (error || !data.session?.user?.id || (userId && data.session.user.id !== userId)) return null;
    return data.session.user.id;
  }

  private async requireAuthenticatedUserId(userId: string): Promise<string> {
    if (!supabase) throw new Error('measurements_unavailable');
    const { data, error } = await supabase.auth.getSession();
    if (error || !data.session?.user?.id || data.session.user.id !== userId) {
      throw new Error('measurements_user_mismatch');
    }
    return data.session.user.id;
  }

  private normalizeHistoryDay(value: unknown): string {
    if (typeof value !== 'string') return '';
    const parsed = parseLegacyDay(value);
    return parsed ?? '';
  }

  private getDaySupportCacheKey(
    table: 'measurement_history' | 'measurement_photo_history',
    userId: string
  ): string {
    return `${this.HISTORY_DAY_SUPPORT_KEY}_${table}_${userId}`;
  }

  private readDaySupport(
    table: 'measurement_history' | 'measurement_photo_history',
    userId: string
  ): boolean | null {
    try {
      const raw = localStorage.getItem(this.getDaySupportCacheKey(table, userId));
      if (raw === '1') return true;
      if (raw === '0') return false;
      return null;
    } catch {
      return null;
    }
  }

  private safeSetLocalStorage(key: string, value: string, bucket: string): void {
    if (this.blockedLocalStorageBuckets.has(bucket)) return;
    try {
      localStorage.setItem(key, value);
    } catch (error) {
      this.blockedLocalStorageBuckets.add(bucket);
      const reason = error instanceof Error ? error.name : 'storage_error';
      console.warn(`[measurementsService] localStorage disabled for "${bucket}" (${reason})`);
    }
  }

  private writeDaySupport(
    table: 'measurement_history' | 'measurement_photo_history',
    userId: string,
    supported: boolean
  ): void {
    this.safeSetLocalStorage(
      this.getDaySupportCacheKey(table, userId),
      supported ? '1' : '0',
      'day-support'
    );
  }

  private isDaySchemaError(error: unknown): boolean {
    if (!error || typeof error !== 'object') return false;
    const code = String((error as { code?: string }).code ?? '');
    const message = String((error as { message?: string }).message ?? '').toLowerCase();
    const details = String((error as { details?: string }).details ?? '').toLowerCase();
    const hint = String((error as { hint?: string }).hint ?? '').toLowerCase();
    if (code === '42703' || code === '42P10' || code === 'PGRST204') return true;
    return (
      message.includes('day') ||
      details.includes('day') ||
      hint.includes('day') ||
      message.includes('on conflict')
    );
  }

  private isMissingTableError(error: unknown, tableName: string): boolean {
    if (!error || typeof error !== 'object') return false;
    const code = String((error as { code?: string }).code ?? '');
    const message = String((error as { message?: string }).message ?? '').toLowerCase();
    const details = String((error as { details?: string }).details ?? '').toLowerCase();
    return (
      code === 'PGRST205' ||
      code === 'PGRST204' ||
      message.includes('does not exist') ||
      message.includes('not found') ||
      message.includes(tableName.toLowerCase()) ||
      details.includes(tableName.toLowerCase())
    );
  }

  private invalidatePhotoReadCaches(userId: string): void {
    this.legacyPhotoProbeCache.delete(userId);
    this.deletedPhotoDaysCache.delete(userId);
  }

  private getLocalPhotoTombstonesKey(userId: string): string {
    return `${this.LOCAL_PHOTO_TOMBSTONES_KEY}_${userId}`;
  }

  private readLocalPhotoTombstones(userId: string): Set<string> {
    try {
      const raw = localStorage.getItem(this.getLocalPhotoTombstonesKey(userId));
      if (!raw) return new Set<string>();
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return new Set<string>();
      return new Set(
        parsed
          .map((value) => this.normalizeHistoryDay(value))
          .filter((day): day is string => day.length > 0)
      );
    } catch {
      return new Set<string>();
    }
  }

  private writeLocalPhotoTombstones(userId: string, tombstones: Set<string>): void {
    this.safeSetLocalStorage(
      this.getLocalPhotoTombstonesKey(userId),
      JSON.stringify(Array.from(tombstones).sort()),
      'photo-local-tombstones'
    );
  }

  private addLocalPhotoTombstone(userId: string, day: string): void {
    const isoDay = this.normalizeHistoryDay(day) || day;
    if (!isoDay) return;
    const tombstones = this.readLocalPhotoTombstones(userId);
    tombstones.add(isoDay);
    this.writeLocalPhotoTombstones(userId, tombstones);
  }

  private removeLocalPhotoTombstone(userId: string, day: string): void {
    const isoDay = this.normalizeHistoryDay(day) || day;
    if (!isoDay) return;
    const tombstones = this.readLocalPhotoTombstones(userId);
    if (!tombstones.delete(isoDay)) return;
    this.writeLocalPhotoTombstones(userId, tombstones);
  }

  private getLegacyCleanupQueueKey(userId: string): string {
    return `${this.LEGACY_CLEANUP_QUEUE_KEY}_${userId}`;
  }

  private readLegacyCleanupQueue(userId: string): LegacyCleanupQueueItem[] {
    try {
      const raw = localStorage.getItem(this.getLegacyCleanupQueueKey(userId));
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed
        .map((item) => {
          const day = this.normalizeHistoryDay((item as { day?: unknown }).day);
          const attempts = Number((item as { attempts?: unknown }).attempts ?? 0);
          const nextTs = Number((item as { nextTs?: unknown }).nextTs ?? 0);
          if (!day) return null;
          return {
            day,
            attempts: Number.isFinite(attempts) ? Math.max(0, Math.floor(attempts)) : 0,
            nextTs: Number.isFinite(nextTs) ? Math.max(0, Math.floor(nextTs)) : 0,
          } as LegacyCleanupQueueItem;
        })
        .filter((item): item is LegacyCleanupQueueItem => item !== null);
    } catch {
      return [];
    }
  }

  private writeLegacyCleanupQueue(userId: string, queue: LegacyCleanupQueueItem[]): void {
    this.safeSetLocalStorage(
      this.getLegacyCleanupQueueKey(userId),
      JSON.stringify(queue),
      'photo-legacy-cleanup'
    );
  }

  private nextLegacyCleanupDelayMs(attempts: number): number {
    const schedule = [5_000, 30_000, 120_000, 600_000];
    const index = Math.min(Math.max(attempts, 0), schedule.length - 1);
    return schedule[index];
  }

  private enqueueLegacyCleanup(userId: string, day: string): void {
    const isoDay = this.normalizeHistoryDay(day) || day;
    if (!isoDay) return;
    const queue = this.readLegacyCleanupQueue(userId);
    const now = Date.now();
    const existing = queue.find((item) => item.day === isoDay);
    if (existing) {
      existing.nextTs = Math.min(existing.nextTs, now);
    } else {
      queue.push({ day: isoDay, attempts: 0, nextTs: now });
    }
    this.writeLegacyCleanupQueue(userId, queue);
  }

  private removeLegacyCleanupQueueEntry(userId: string, day: string): void {
    const isoDay = this.normalizeHistoryDay(day) || day;
    if (!isoDay) return;
    const queue = this.readLegacyCleanupQueue(userId);
    const next = queue.filter((item) => item.day !== isoDay);
    if (next.length === queue.length) return;
    this.writeLegacyCleanupQueue(userId, next);
  }

  private async processLegacyCleanupQueue(userId: string): Promise<void> {
    if (!supabase) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const sessionUserId = await this.getSessionUserId(userId);
    if (!sessionUserId) return;

    const queue = this.readLegacyCleanupQueue(sessionUserId);
    if (queue.length === 0) return;

    const now = Date.now();
    const nextQueue: LegacyCleanupQueueItem[] = [];

    for (const item of queue) {
      if (item.nextTs > now) {
        nextQueue.push(item);
        continue;
      }

      try {
        await this.deleteLegacyPhotoHistoryDay(sessionUserId, item.day);
      } catch (error) {
        const attempts = item.attempts + 1;
        const delayMs = this.nextLegacyCleanupDelayMs(item.attempts);
        nextQueue.push({
          day: item.day,
          attempts,
          nextTs: now + delayMs,
        });
        if (import.meta.env.DEV) {
          this.logWarn('[measurementsService] legacy cleanup retry deferred', {
            ...privateOperationDiagnostics(error),
            attempts,
            nextInMs: delayMs,
            day: item.day,
          });
        }
      }
    }

    this.writeLegacyCleanupQueue(sessionUserId, nextQueue);
  }

  private publishPhotoDayDeleted(userId: string, day: string): void {
    const payload = {
      type: 'photo_day_deleted',
      userId,
      day,
      ts: Date.now(),
    };

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const channel = new BroadcastChannel(this.CROSS_TAB_CHANNEL);
        channel.postMessage(payload);
        channel.close();
      } catch {
        // no-op fallback below
      }
    }

    this.safeSetLocalStorage(
      this.CROSS_TAB_EVENT_KEY,
      JSON.stringify(payload),
      'cross-tab'
    );
  }

  private disableDeletionsFeature(): void {
    this.deletionsFeatureUnsupported = true;
    if (!this.deletionsFeatureWarned && import.meta.env.DEV) {
      console.warn('[measurementsService] photo deletions feature unavailable, continuing without tombstones');
    }
    this.deletionsFeatureWarned = true;
  }

  private getEntryIsoDay(entry: Pick<MeasurementHistory, 'date'> | Pick<PhotoHistory, 'date'>): string {
    return this.normalizeHistoryDay(entry.date) || toIsoDay(new Date());
  }

  private makeUuid(value?: string): string {
    if (value && this.UUID_RE.test(value)) return value;
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    const hex = () => Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0');
    const a = hex();
    const b = hex().slice(0, 4);
    const c = `4${hex().slice(1, 4)}`;
    const d = `${(8 + Math.floor(Math.random() * 4)).toString(16)}${hex().slice(1, 4)}`;
    const e = `${hex()}${hex().slice(0, 4)}`;
    return `${a}-${b}-${c}-${d}-${e}`;
  }

  getMeasurementHistoryCache(userId: string): MeasurementHistory[] | null {
    if (!canAccessPrivateDeviceCache(userId)) return null;
    const cached = this.measurementHistoryCache.get(userId);
    return cached ? [...cached] : null;
  }

  getMeasurementsHistoryCache(userId: string): MeasurementHistory[] | null {
    return this.getMeasurementHistoryCache(userId);
  }

  setMeasurementHistoryCache(userId: string, history: MeasurementHistory[]): void {
    if (!canAccessPrivateDeviceCache(userId)) return;
    this.measurementHistoryCache.set(userId, [...history]);
  }

  setMeasurementsHistoryCache(userId: string, history: MeasurementHistory[]): void {
    this.setMeasurementHistoryCache(userId, history);
  }

  private async photoRetirementEnabled(): Promise<boolean> {
    if (STAGING_PHOTO_RETIREMENT) return true;
    if (!PRODUCTION_PHOTO_CLIENT) return false;
    if (!supabase) throw new Error('measurements_unavailable');
    const { data, error } = await supabase.rpc('measurement_photo_retirement_enabled_v1');
    const mode = resolvePhotoMutationMode({ data, error }, this.photoRetirementPreviouslyActivated);
    if (mode === 'retirement') { this.photoRetirementPreviouslyActivated = true; return true; }
    if (mode === 'legacy') return false;
    throw new Error('measurement_photo_mutation_temporarily_unavailable');
  }

  bindPrivatePhotoAccount(userId: string | null): void {
    if (this.privatePhotoOwner === userId) return;
    this.privatePhotoOwner = userId;
    this.privatePhotoPreviews.bind(userId);
    this.photoHistoryCache.clear();
    this.measurementHistoryCache.clear();
    this.currentPhotosCache.clear();
    this.legacyPhotoProbeCache.clear();
    this.deletedPhotoDaysCache.clear();
  }

  getPhotoHistoryCache(userId: string): PhotoHistory[] | null {
    if (!canAccessPrivateDeviceCache(userId) || (PRIVATE_PHOTO_PREVIEWS && this.privatePhotoOwner !== userId)) return null;
    const cached = this.photoHistoryCache.get(userId);
    return cached ? [...cached] : null;
  }

  setPhotoHistoryCache(userId: string, history: PhotoHistory[]): void {
    if (!canAccessPrivateDeviceCache(userId) || (PRIVATE_PHOTO_PREVIEWS && this.privatePhotoOwner !== userId)) return;
    this.photoHistoryCache.set(userId, [...history]);
  }

  protectPendingDaysFromServer(serverRows: PhotoHistory[], cachedRows: PhotoHistory[]): PhotoHistory[] {
    const pendingByDay = new Map<string, PhotoHistory>();
    for (const row of cachedRows) {
      const day = this.normalizeHistoryDay(row.date) || row.date;
      if (row._pending) {
        pendingByDay.set(day, row);
      }
    }

    if (pendingByDay.size === 0) {
      return serverRows;
    }

    const merged = serverRows.map((row) => {
      const day = this.normalizeHistoryDay(row.date) || row.date;
      return pendingByDay.get(day) ?? row;
    });

    for (const [day, pendingRow] of pendingByDay.entries()) {
      if (!merged.some((row) => (this.normalizeHistoryDay(row.date) || row.date) === day)) {
        merged.push(pendingRow);
      }
    }

    return merged;
  }

  private makePhotoUploadTaskKey(userId: string, day: string): string {
    return `${userId}:${this.normalizeHistoryDay(day) || day}`;
  }

  private getSlotForIndex(group: 'main' | 'extra', index: number): MeasurementPhotoSlot {
    if (group === 'main') {
      return (`main_${Math.min(index + 1, 3)}`) as MeasurementPhotoSlot;
    }
    return (`extra_${Math.min(index + 1, 3)}`) as MeasurementPhotoSlot;
  }

  private getSlotSortIndex(slot: MeasurementPhotoSlot): number {
    const order: MeasurementPhotoSlot[] = ['main_1', 'main_2', 'main_3', 'extra_1', 'extra_2', 'extra_3'];
    return order.indexOf(slot);
  }

  private filterUploadedPhotoPayload(
    photos: string[],
    additionalPhotos: string[],
    uploadedSlots: Set<MeasurementPhotoSlot>
  ): { photos: string[]; additionalPhotos: string[] } {
    return {
      photos: photos.filter((_, index) => uploadedSlots.has(this.getSlotForIndex('main', index))),
      additionalPhotos: additionalPhotos.filter((_, index) => uploadedSlots.has(this.getSlotForIndex('extra', index))),
    };
  }

  private async sourceToBlob(source: PhotoUploadSource): Promise<Blob> {
    if (source instanceof Blob) {
      return source;
    }
    const response = await fetch(source);
    return response.blob();
  }

  private validatePhotoBlob(blob: Blob): void {
    if (!blob || blob.size < 512) {
      throw new Error('photo_processing_failed');
    }
  }

  private getPhotoTargetSize(width: number, height: number, maxSide: number): { targetWidth: number; targetHeight: number } {
    const longSide = Math.max(width, height) || 1;
    const scale = Math.min(1, maxSide / longSide);
    return {
      targetWidth: Math.max(1, Math.round(width * scale)),
      targetHeight: Math.max(1, Math.round(height * scale)),
    };
  }

  private validateRenderedPhotoCanvas(params: {
    drawable: CanvasImageSource;
    imageWidth: number;
    imageHeight: number;
    targetWidth: number;
    targetHeight: number;
    strategy: string;
  }): PhotoCanvasValidationResult | null {
    const canvas = document.createElement('canvas');
    canvas.width = params.targetWidth;
    canvas.height = params.targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(params.drawable, 0, 0, params.targetWidth, params.targetHeight);
    const imageData = ctx.getImageData(0, 0, params.targetWidth, params.targetHeight);
    const validation = validatePhotoPixelSamples(imageData.data, params.targetWidth, params.targetHeight);
    return {
      canvas,
      validation,
      targetWidth: params.targetWidth,
      targetHeight: params.targetHeight,
      imageWidth: params.imageWidth,
      imageHeight: params.imageHeight,
      strategy: params.strategy,
    };
  }

  private async photoCanvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
    return new Promise<Blob | null>((resolve) => {
      canvas.toBlob((result) => resolve(result), 'image/jpeg', quality);
    });
  }

  private logInvalidPhotoDiagnostics(params: {
    source: Blob;
    context: {
      slot: MeasurementPhotoSlot;
      stage: PhotoCompressionStage;
    };
    renderResult: PhotoCanvasValidationResult;
  }): void {
    if (!import.meta.env.DEV) return;
    console.warn('[measurementsService] invalid photo slot diagnostics', {
      slot: params.context.slot,
      stage: params.context.stage,
      strategy: params.renderResult.strategy,
      reason: params.renderResult.validation.reason ?? 'invalid_image',
      sourceBlobSize: params.source.size,
      sourceBlobType: params.source.type || 'unknown',
      imageWidth: params.renderResult.imageWidth,
      imageHeight: params.renderResult.imageHeight,
      targetWidth: params.renderResult.targetWidth,
      targetHeight: params.renderResult.targetHeight,
      darkRatio: params.renderResult.validation.darkRatio,
      maxBrightness: params.renderResult.validation.maxBrightness,
      brightnessVariance: params.renderResult.validation.brightnessVariance,
      transparentRatio: params.renderResult.validation.transparentRatio,
      timestamp: new Date().toISOString(),
    });
  }

  private async buildValidatedPhotoBlobFromCanvas(
    renderResult: PhotoCanvasValidationResult,
    quality: number
  ): Promise<Blob | null> {
    const blob = await this.photoCanvasToBlob(renderResult.canvas, quality);
    return blob && blob.type === 'image/jpeg' && blob.size >= 512 ? blob : null;
  }

  private async tryCreateImageBitmapFallback(params: {
    source: Blob;
    maxSide: number;
    quality: number;
    context: {
      slot: MeasurementPhotoSlot;
      stage: PhotoCompressionStage;
    };
  }): Promise<Blob | null> {
    if (typeof createImageBitmap !== 'function') return null;

    let bitmap: ImageBitmap | null = null;
    try {
      bitmap = await createImageBitmap(params.source, {
        imageOrientation: 'from-image',
      });
      const { targetWidth, targetHeight } = this.getPhotoTargetSize(bitmap.width, bitmap.height, params.maxSide);
      const renderResult = this.validateRenderedPhotoCanvas({
        drawable: bitmap,
        imageWidth: bitmap.width,
        imageHeight: bitmap.height,
        targetWidth,
        targetHeight,
        strategy: 'createImageBitmap',
      });
      if (!renderResult) return null;

      if (!renderResult.validation.valid) {
        this.logInvalidPhotoDiagnostics({
          source: params.source,
          context: params.context,
          renderResult,
        });
        return null;
      }

      if (import.meta.env.DEV) {
        console.debug('[measurementsService] photo validation fallback recovered slot', {
          slot: params.context.slot,
          stage: params.context.stage,
          strategy: renderResult.strategy,
          targetWidth: renderResult.targetWidth,
          targetHeight: renderResult.targetHeight,
        });
      }
      return this.buildValidatedPhotoBlobFromCanvas(renderResult, params.quality);
    } catch (error) {
      if (import.meta.env.DEV) {
        this.logWarn('[measurementsService] createImageBitmap photo fallback failed', error);
      }
      return null;
    } finally {
      bitmap?.close();
    }
  }

  private async tryNaturalSizeFallback(params: {
    source: Blob;
    image: HTMLImageElement;
    quality: number;
    context: {
      slot: MeasurementPhotoSlot;
      stage: PhotoCompressionStage;
    };
  }): Promise<Blob | null> {
    const imageWidth = params.image.naturalWidth || params.image.width;
    const imageHeight = params.image.naturalHeight || params.image.height;
    if (imageWidth <= 0 || imageHeight <= 0) return null;

    const renderResult = this.validateRenderedPhotoCanvas({
      drawable: params.image,
      imageWidth,
      imageHeight,
      targetWidth: imageWidth,
      targetHeight: imageHeight,
      strategy: 'natural-size-canvas',
    });
    if (!renderResult) return null;

    if (!renderResult.validation.valid) {
      this.logInvalidPhotoDiagnostics({
        source: params.source,
        context: params.context,
        renderResult,
      });
      return null;
    }

    if (import.meta.env.DEV) {
      console.debug('[measurementsService] photo validation fallback recovered slot', {
        slot: params.context.slot,
        stage: params.context.stage,
        strategy: renderResult.strategy,
        targetWidth: renderResult.targetWidth,
        targetHeight: renderResult.targetHeight,
      });
    }
    return this.buildValidatedPhotoBlobFromCanvas(renderResult, params.quality);
  }

  private async compressImageBlob(
    source: Blob,
    maxSide: number,
    quality: number,
    context: {
      slot: MeasurementPhotoSlot;
      stage: PhotoCompressionStage;
    }
  ): Promise<Blob> {
    this.validatePhotoBlob(source);
    if (typeof document === 'undefined') throw new Error('photo_processing_failed:canvas_unavailable');

    const objectUrl = URL.createObjectURL(source);
    try {
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('image_decode_failed'));
        img.src = objectUrl;
      });

      const imageWidth = image.naturalWidth || image.width;
      const imageHeight = image.naturalHeight || image.height;
      const { targetWidth, targetHeight } = this.getPhotoTargetSize(imageWidth, imageHeight, maxSide);
      const primaryRender = this.validateRenderedPhotoCanvas({
        drawable: image,
        imageWidth,
        imageHeight,
        targetWidth,
        targetHeight,
        strategy: 'html-image-resized-canvas',
      });
      if (primaryRender?.validation.valid) {
        const encoded = await this.buildValidatedPhotoBlobFromCanvas(primaryRender, quality);
        if (encoded) return encoded;
      } else if (primaryRender) {
        this.logInvalidPhotoDiagnostics({ source, context, renderResult: primaryRender });
        if (primaryRender.validation.reason !== 'black_placeholder') {
          throw new Error('photo_processing_failed:' + (primaryRender.validation.reason ?? 'invalid_image'));
        }
      }

      // Never send the source file when local encoding fails: it can contain
      // EXIF (including location) and is not guaranteed to be JPEG.
      const bitmapFallback = await this.tryCreateImageBitmapFallback({ source, maxSide, quality, context });
      if (bitmapFallback) return bitmapFallback;
      const naturalFallback = await this.tryNaturalSizeFallback({ source, image, quality, context });
      if (naturalFallback) return naturalFallback;
      throw new Error('photo_processing_failed:encode_unavailable');
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  private async uploadAssetForSlot(params: {
    sessionUserId: string;
    day: string;
    slot: MeasurementPhotoSlot;
    source: PhotoUploadSource;
    retirementEnabled: boolean;
  }): Promise<{ storagePath: string; thumbPath: string }> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }

    const originalBlob = await this.sourceToBlob(params.source);
    const mainBlob = await this.compressImageBlob(originalBlob, 1280, 0.8, {
      slot: params.slot,
      stage: 'main',
    });
    const thumbBlob = await this.compressImageBlob(originalBlob, 320, 0.7, {
      slot: params.slot,
      stage: 'thumb',
    });
    const basePath = `user/${params.sessionUserId}/measurements/${params.day}`;
    const assetName = params.retirementEnabled ? `v2/${params.slot}_${crypto.randomUUID()}.jpg` : `${params.slot}.jpg`;
    const storagePath = `${basePath}/${assetName}`;
    const thumbPath = params.retirementEnabled
      ? `${basePath}/v2/thumb_${assetName.slice(3)}` : `${basePath}/thumb_${params.slot}.jpg`;

    const storageApi = supabase.storage.from(this.PHOTO_BUCKET);
    const uploads = await Promise.allSettled([
      storageApi.upload(storagePath, mainBlob, { upsert: !params.retirementEnabled, contentType: 'image/jpeg', ...(params.retirementEnabled ? { cacheControl: '0' } : {}) }),
      storageApi.upload(thumbPath, thumbBlob, { upsert: !params.retirementEnabled, contentType: 'image/jpeg', ...(params.retirementEnabled ? { cacheControl: '0' } : {}) }),
    ]);
    const failure = uploads.find((result) => result.status === 'rejected' || result.value.error);
    if (failure) {
      if (params.retirementEnabled) await this.retireUncommittedPhotoPaths(params.sessionUserId, [storagePath, thumbPath]);
      throw failure.status === 'rejected' ? failure.reason : failure.value.error;
    }

    return { storagePath, thumbPath };
  }

  private async upsertPhotoAssetsForDay(params: {
    sessionUserId: string;
    day: string;
    photos: string[];
    additionalPhotos: string[];
    photoUploadSources?: PhotoUploadSource[];
    additionalPhotoUploadSources?: PhotoUploadSource[];
    retirementEnabled: boolean;
  }): Promise<PhotoUploadAssetsResult> {
    if (!supabase) return { uploadedSlots: new Set(), failedSlots: [] };

    const expected = params.retirementEnabled ? await this.readPhotoAssetSnapshot(params.sessionUserId, params.day) : null;

    const mainEntries = (params.photoUploadSources ?? params.photos)
      .slice(0, 3)
      .filter((source) => (typeof source === 'string' ? source !== '' : Boolean(source)))
      .map((source, index) => ({
        slot: this.getSlotForIndex('main', index),
        source,
      }));
    const extraEntries = (params.additionalPhotoUploadSources ?? params.additionalPhotos)
      .slice(0, 3)
      .filter((source) => (typeof source === 'string' ? source !== '' : Boolean(source)))
      .map((source, index) => ({
        slot: this.getSlotForIndex('extra', index),
        source,
      }));
    const entries = [...mainEntries, ...extraEntries];

    const uploadOutcomes = await Promise.allSettled(
      entries.map(async (entry) => {
        try {
          const { storagePath, thumbPath } = await this.uploadAssetForSlot({
            sessionUserId: params.sessionUserId,
            day: params.day,
            slot: entry.slot,
            source: entry.source,
            retirementEnabled: params.retirementEnabled,
          });
          return {
            ok: true as const,
            row: {
              user_id: params.sessionUserId,
              day: params.day,
              slot: entry.slot,
              storage_path: storagePath,
              thumb_path: thumbPath,
              updated_at: new Date().toISOString(),
            },
          };
        } catch (error) {
          if (!(error instanceof Error) || !error.message.startsWith('photo_processing_failed')) {
            throw error;
          }
          if (import.meta.env.DEV) {
            this.logWarn('[measurementsService] skipped invalid photo slot', error);
          }
          return {
            ok: false as const,
            slot: entry.slot,
          };
        }
      })
    );
    const failedUpload = uploadOutcomes.find((result) => result.status === 'rejected');
    const uploadResults = uploadOutcomes.flatMap((result) => result.status === 'fulfilled' ? [result.value] : []);
    const uploaded = uploadResults.filter((result): result is Extract<(typeof uploadResults)[number], { ok: true }> => result.ok).map((result) => result.row);
    const failedSlots = uploadResults.filter((result): result is Extract<(typeof uploadResults)[number], { ok: false }> => !result.ok).map((result) => result.slot);

    if (expected) {
      const paths = uploaded.flatMap(row => [row.storage_path, row.thumb_path]);
      if (failedUpload?.status === 'rejected') {
        await this.retireUncommittedPhotoPaths(params.sessionUserId, paths);
        throw failedUpload.reason;
      }
      if (this.cancelledPhotoUploadKeys.has(this.makePhotoUploadTaskKey(params.sessionUserId, params.day))) {
        await this.retireUncommittedPhotoPaths(params.sessionUserId, paths);
        return { uploadedSlots: new Set(), failedSlots: [] };
      }
      const accepted = await this.replacePhotoAssetSnapshot(params.day, expected, uploaded, failedSlots.length === 0);
      if (!accepted) {
        await this.retireUncommittedPhotoPaths(params.sessionUserId, paths);
        throw new Error('measurement_photo_album_changed');
      }
      await this.processPhotoRetirements(params.sessionUserId);
      return { uploadedSlots: new Set(uploaded.map(row => row.slot)), failedSlots };
    }
    if (failedUpload?.status === 'rejected') throw failedUpload.reason;

    if (uploaded.length > 0) {
      const { data: confirmed, error: upsertError } = await supabase
        .from('measurement_photo_assets')
        .upsert(uploaded, { onConflict: 'user_id,day,slot' })
        .select('slot, storage_path, thumb_path');
      if (upsertError) throw upsertError;
      if (!uploaded.every((row) => confirmed?.some((receipt) =>
        receipt.slot === row.slot && receipt.storage_path === row.storage_path && receipt.thumb_path === row.thumb_path
      ))) throw new Error('measurement_photo_write_unconfirmed');
    }

    const keepSlots = uploaded.map((row) => row.slot);
    if (failedSlots.length > 0) return { uploadedSlots: new Set(keepSlots), failedSlots };
    const { data: existingRows, error: existingError } = await supabase
      .from('measurement_photo_assets')
      .select('id, slot')
      .eq('user_id', params.sessionUserId)
      .eq('day', params.day);
    if (existingError) throw existingError;

    const removeIds =
      (existingRows ?? [])
        .filter((row) => !keepSlots.includes(row.slot as MeasurementPhotoSlot))
        .map((row) => row.id);

    if (removeIds.length > 0) {
      const { error: deleteError } = await supabase
        .from('measurement_photo_assets')
        .delete()
        .in('id', removeIds);
      if (deleteError) throw deleteError;
    }

    return {
      uploadedSlots: new Set(uploaded.map((row) => row.slot)),
      failedSlots,
    };
  }

  private async readPhotoAssetSnapshot(sessionUserId: string, day: string) {
    if (!supabase) throw new Error('photo_upload_auth_required');
    // Read revision first so a newer committed write never looks like our expected revision.
    const head = await supabase.from('measurement_photo_album_revisions').select('revision')
      .eq('user_id', sessionUserId).eq('day', day).maybeSingle();
    if (head.error) throw head.error;
    const { data, error } = await supabase.from('measurement_photo_assets')
      .select('slot,storage_path,thumb_path,updated_at').eq('user_id', sessionUserId).eq('day', day);
    if (error) throw error;
    return {
      revision: head.data?.revision ?? null,
      rows: (data ?? []).sort((a, b) => a.slot < b.slot ? -1 : a.slot > b.slot ? 1 : 0),
    };
  }

  private async replacePhotoAssetSnapshot(day: string,
    expected: Awaited<ReturnType<MeasurementsService['readPhotoAssetSnapshot']>>,
    rows: Array<{ slot: string; storage_path: string; thumb_path: string }>, removeMissing: boolean,
  ): Promise<boolean> {
    if (!supabase) throw new Error('photo_upload_auth_required');
    const { data, error } = await supabase.rpc('replace_measurement_photo_assets_v2', {
      p_day: day, p_expected_revision: expected.revision, p_expected: expected.rows,
      p_upserts: rows.map(({ slot, storage_path, thumb_path }) => ({slot, storage_path, thumb_path})),
      p_remove_missing: removeMissing,
    });
    // With no reply the write may have committed; never retire these new paths on that error.
    if (error) throw error;
    return data === true;
  }

  private async retireUncommittedPhotoPaths(sessionUserId: string, paths: string[]): Promise<void> {
    if (!supabase || !paths.length) return;
    const { error } = await supabase.from('measurement_photo_retirements')
      .upsert(paths.map(object_path => ({user_id: sessionUserId, object_path})), {
        onConflict: 'user_id,object_path', ignoreDuplicates: true,
      });
    if (error) throw error;
    await this.processPhotoRetirements(sessionUserId);
  }

  private async processPhotoRetirements(sessionUserId: string): Promise<void> {
    if (!supabase) return;
    const client = supabase;
    try {
      const { data, error } = await client.from('measurement_photo_retirements').select('object_path')
        .eq('user_id', sessionUserId).is('confirmed_at', null).order('retired_at').limit(12);
      if (error || !data?.length) return;
      const prefix = `user/${sessionUserId}/measurements/`;
      const paths = data.map(row => row.object_path as string).filter(path =>
        path.startsWith(prefix) && /^\d{4}-\d{2}-\d{2}\/(v2\/(thumb_)?(main|extra)_[1-3]_[0-9a-f-]{36}|(thumb_)?(main|extra)_[1-3])\.jpg$/.test(path.slice(prefix.length))
      );
      if (!paths.length) return;
      const active = await client.from('measurement_photo_assets').select('storage_path,thumb_path')
        .eq('user_id', sessionUserId).or(`storage_path.in.(${paths.join(',')}),thumb_path.in.(${paths.join(',')})`);
      if (active.error || !active.data) return;
      const retained = new Set(active.data.flatMap(row => [row.storage_path, row.thumb_path]));
      const deletable = paths.filter(path => !retained.has(path));
      if (!deletable.length) return;
      const storage = client.storage.from(this.PHOTO_BUCKET);
      const { error: removeError } = await storage.remove(deletable);
      if (removeError) return;
      const absent = (await Promise.all(deletable.map(async path => {
        try {
          const { data: exists, error: existsError } = await storage.exists(path);
          const cause = (existsError as { originalError?: { status?: number } } | null)?.originalError;
          return exists === false && (!existsError || cause?.status === 404 || cause?.status === 400) ? path : null;
        } catch { return null; }
      }))).filter((path): path is string => path !== null);
      if (absent.length) {
        this.privatePhotoPreviews.retire(sessionUserId, absent);
        await Promise.all(absent.map(p_object_path => client.rpc('ack_own_measurement_photo_cleanup_v1', { p_object_path })));
      }
    } catch { /* Retry unconfirmed paths on next album visit. */ }
  }

  replacePhotoHistoryDay(
    history: PhotoHistory[],
    day: string,
    patch: Partial<PhotoHistory> & Pick<PhotoHistory, 'id' | 'date'>
  ): PhotoHistory[] {
    const isoDay = this.normalizeHistoryDay(day);
    const normalizedDay = isoDay || day;
    const nextEntry: PhotoHistory = {
      id: patch.id,
      date: this.normalizeHistoryDay(patch.date) || normalizedDay,
      photos: patch.photos ?? [],
      additionalPhotos: patch.additionalPhotos ?? [],
      _pending: patch._pending,
      _uploadError: patch._uploadError,
    };

    return [nextEntry, ...history.filter((entry) => this.normalizeHistoryDay(entry.date) !== normalizedDay)];
  }

  private async fetchHistoryRows(
    table: 'measurement_history' | 'measurement_photo_history',
    sessionUserId: string,
    limit: number
  ): Promise<{ data: any[] | null; error: unknown | null }> {
    const client = supabase;
    if (!client) {
      return { data: null, error: new Error('Supabase не инициализирован') };
    }

    const daySupport = this.readDaySupport(table, sessionUserId);
    if (daySupport !== false) {
      const byDay = await client
        .from(table)
        .select('*')
        .eq('user_id', sessionUserId)
        .order('day', { ascending: false })
        .limit(limit);

      if (!byDay.error) {
        this.writeDaySupport(table, sessionUserId, true);
        return { data: byDay.data as any[], error: null };
      }

      if (this.isDaySchemaError(byDay.error)) {
        this.writeDaySupport(table, sessionUserId, false);
      } else {
        return { data: null, error: byDay.error };
      }
    }

    const byLegacyDate = await client
      .from(table)
      .select('*')
      .eq('user_id', sessionUserId)
      .order('date', { ascending: false })
      .limit(limit);

    if (!byLegacyDate.error) {
      this.writeDaySupport(table, sessionUserId, false);
    }

    return { data: byLegacyDate.data as any[], error: byLegacyDate.error };
  }

  async getCurrentMeasurements(userId: string): Promise<Measurement[]> {
    const emptyMeasurements: Measurement[] = [
      { id: 'weight', name: 'ВЕС', value: '0' },
      { id: 'neck', name: 'ШЕЯ', value: '0' },
      { id: 'shoulders', name: 'ПЛЕЧИ', value: '0' },
      { id: 'chest', name: 'ГРУДЬ', value: '0' },
      { id: 'back', name: 'СПИНА', value: '0' },
    ];

    const sessionUserId = await this.getSessionUserId(userId);
    if (!sessionUserId) {
      return emptyMeasurements;
    }

    if (supabase) {
      try {
        const { data, error } = await supabase
          .from('user_measurements')
          .select('measurements')
          .eq('user_id', sessionUserId)
          .maybeSingle();

        if (error) {
          if (error.code !== 'PGRST116') {
            this.logError('[measurementsService] Supabase error', error);
          }
        } else if (data && data.measurements) {
          const measurements: Measurement[] = data.measurements as Measurement[];
          this.saveMeasurementsToLocalStorage(sessionUserId, measurements);
          return measurements;
        }
      } catch (err) {
        this.logError('[measurementsService] Supabase connection error', err);
      }
    }

    try {
      const stored = localStorage.getItem(`${this.MEASUREMENTS_STORAGE_KEY}_${sessionUserId}`);
      if (stored) {
        return JSON.parse(stored);
      }
    } catch (error) {
      this.logError('[measurementsService] Error loading from localStorage', error);
    }

    return emptyMeasurements;
  }

  async saveCurrentMeasurements(
    userId: string,
    measurements: Measurement[],
    photos: string[],
    additionalPhotos: string[]
  ): Promise<void> {
    const sessionUserId = await this.getSessionUserId(userId);
    if (!sessionUserId) return;

    if (supabase) {
      try {
        const preparedPhotos = photos.filter((p) => p !== '');
        const preparedAdditional = additionalPhotos.filter((p) => p !== '');
        const { error } = await supabase.from('user_measurements').upsert(
          {
            user_id: sessionUserId,
            measurements,
            photos: preparedPhotos,
            additional_photos: preparedAdditional,
            updated_at: new Date().toISOString(),
          },
          {
            onConflict: 'user_id',
          }
        );

        if (error) {
          this.logError('[measurementsService] Supabase save error', error);
        }

        if (canAccessPrivateDeviceCache(sessionUserId)) this.currentPhotosCache.set(sessionUserId, {
          photos: preparedPhotos,
          additionalPhotos: preparedAdditional,
        });
        this.saveMeasurementsToLocalStorage(sessionUserId, measurements);
      } catch (err) {
        this.logError('[measurementsService] Supabase save connection error', err);
      }
    }
  }

  // The protected Stage preview never reads or writes inline legacy images.
  // Enrollment is proved freshly for every media operation; other builds use
  // their unchanged existing path. Pending local drafts are not erased.
  private async requireStagePhotoAccess(owner: string): Promise<boolean> {
    if (PRIVATE_MEDIA_RELEASE_CANDIDATE) {
      const mode=await getPrivateMediaReleaseMode(owner);
      if(this.privatePhotoOwner===owner&&canAccessPrivateDeviceCache(owner)){
        if(mode==='legacy')return false;
        if(mode==='protected')return true;
      }
    } else {
      if (!PROTECTED_MEASUREMENT_GATEWAY) return false;
      if (await privateMediaStagePreviewAllowed(supabase, owner) && this.privatePhotoOwner === owner && canAccessPrivateDeviceCache(owner)) return true;
    }
    if (this.privatePhotoOwner === owner && canAccessPrivateDeviceCache(owner)) {
      this.privatePhotoPreviews.bind(null);
      this.privatePhotoPreviews.bind(owner);
      const cached = this.getPhotoHistoryCache(owner) ?? [];
      this.setPhotoHistoryCache(owner, cached.filter(row => row._pending || row._uploadError));
    }
    this.currentPhotosCache.delete(owner);
    throw new Error('photo_history_unavailable');
  }

  async saveCurrentPhotos(
    userId: string,
    photos: string[],
    additionalPhotos: string[]
  ): Promise<void> {
    const sessionUserId = await this.getSessionUserId(userId);
    if (!sessionUserId) return;
    if (await this.requireStagePhotoAccess(sessionUserId)) {
      throw new Error('photo_inline_write_disabled');
    }

    if (!supabase) return;
    try {
      const preparedPhotos = photos.filter((p) => p !== '');
      const preparedAdditional = additionalPhotos.filter((p) => p !== '');

      const { error } = await supabase
        .from('user_measurements')
        .upsert(
          {
            user_id: sessionUserId,
            photos: preparedPhotos,
            additional_photos: preparedAdditional,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'user_id' }
        );

      if (error) {
        this.logError('[measurementsService] Supabase save photos error', error);
      }

      if (canAccessPrivateDeviceCache(sessionUserId)) this.currentPhotosCache.set(sessionUserId, {
        photos: preparedPhotos,
        additionalPhotos: preparedAdditional,
      });
    } catch (err) {
      this.logError('[measurementsService] Supabase save photos connection error', err);
    }
  }

  async saveCurrentMeasurementsValues(
    userId: string,
    measurements: Measurement[],
    options?: { replaceEmptyValues: boolean },
  ): Promise<void> {
    const sessionUserId = await this.requireAuthenticatedUserId(userId);
    if (!supabase) throw new Error('measurements_unavailable');
    try {
      const current = await supabase.from('user_measurements')
        .select('measurements').eq('user_id', sessionUserId).maybeSingle();
      if (current.error) throw current.error;
      const previous = (current.data?.measurements as Measurement[] | null) ?? [];
      const replacedIds = options?.replaceEmptyValues ? new Set(measurements.map((item) => item.id)) : null;
      const merged = replacedIds
        ? [...previous.filter((item) => !replacedIds.has(item.id)), ...measurements]
        : mergeCurrentMeasurements(previous, measurements);
      const { data: saved, error } = await supabase.from('user_measurements').upsert(
        {
          user_id: sessionUserId,
          measurements: merged,
          updated_at: new Date().toISOString(),
        },
        {
          onConflict: 'user_id',
        }
      ).select('user_id').maybeSingle();

      if (error || saved?.user_id !== sessionUserId) {
        throw error ?? new Error('measurements_write_unconfirmed');
      }
      this.saveMeasurementsToLocalStorage(sessionUserId, merged);
    } catch (err) {
      this.logError('[measurementsService] Supabase save values connection error', err);
      throw new Error('measurements_save_failed');
    }
  }

  async getCurrentPhotos(userId: string): Promise<{ photos: string[]; additionalPhotos: string[] }> {
    const sessionUserId = await this.getSessionUserId(userId);
    if (!sessionUserId) {
      return { photos: ['', '', ''], additionalPhotos: [] };
    }

    if (await this.requireStagePhotoAccess(sessionUserId)) {
      return {photos: ['', '', ''], additionalPhotos: []};
    }
    if (supabase) {
      try {
        const { data, error } = await supabase
          .from('user_measurements')
          .select('photos, additional_photos')
          .eq('user_id', sessionUserId)
          .maybeSingle();

        if (error) {
          if (error.code !== 'PGRST116') {
            this.logError('[measurementsService] Supabase error', error);
          }
        } else if (data) {
          const photos = (data.photos as string[]) || [];
          const additionalPhotos = (data.additional_photos as string[]) || [];
          if (PRIVATE_MEDIA_RELEASE_CANDIDATE && await this.requireStagePhotoAccess(sessionUserId)) throw Error('photo_history_unavailable');
          if (canAccessPrivateDeviceCache(sessionUserId)) this.currentPhotosCache.set(sessionUserId, { photos, additionalPhotos });
          return { photos, additionalPhotos };
        }
      } catch (err) {
        this.logError('[measurementsService] Supabase connection error', err);
      }
    }

    if(PRIVATE_MEDIA_RELEASE_CANDIDATE)throw Error('photo_history_unavailable');
    return this.currentPhotosCache.get(sessionUserId) ?? { photos: ['', '', ''], additionalPhotos: [] };
  }

  private async fetchCompleteMeasurementHistory(userId: string, canonical = true) {
    const client = supabase;
    if (!client) throw new Error('measurements_unavailable');
    const columns = canonical ? 'id,day,date,measurements' : 'id,date,measurements';
    return collectMeasurementHistory<Record<string, unknown>, { code?: string; message?: string }>(
      async (cursor) => {
        let query = client.from('measurement_history').select(columns).eq('user_id', userId)
          .order('id', { ascending: true }).limit(MEASUREMENT_HISTORY_PAGE_SIZE);
        if (cursor !== null) query = query.gt('id', cursor);
        const result = await query;
        return { data: result.data as unknown as Record<string, unknown>[] | null, error: result.error };
      },
    );
  }

  async getMeasurementHistory(userId: string, requireRemote = false): Promise<MeasurementHistory[]> {
    const sessionUserId = requireRemote
      ? await this.requireAuthenticatedUserId(userId)
      : await this.getSessionUserId(userId);
    if (!sessionUserId) {
      return [];
    }

    if (supabase) {
      try {
        const daySupport = this.readDaySupport('measurement_history', sessionUserId);
        let result = await this.fetchCompleteMeasurementHistory(sessionUserId, daySupport !== false);
        if (daySupport !== false && result.error && this.isDaySchemaError(result.error)) {
          result = await this.fetchCompleteMeasurementHistory(sessionUserId, false);
          if (!result.error) this.writeDaySupport('measurement_history', sessionUserId, false);
        } else if (daySupport !== false && !result.error) {
          this.writeDaySupport('measurement_history', sessionUserId, true);
        }
        const { data, error } = result;

        if (error) {
          if (requireRemote) throw error;
          this.logError('[measurementsService] Supabase error', error);
        } else if (data) {
          const history: MeasurementHistory[] = data
            .map((entry) => ({
              id: String(entry.id ?? entry.id_uuid ?? this.makeUuid()),
              date: this.normalizeHistoryDay(entry.day) || this.normalizeHistoryDay(entry.date),
              measurements: (entry.measurements as Measurement[]) || [],
              photos: (entry.photos as string[]) || [],
              additionalPhotos: (entry.additional_photos as string[]) || [],
            }))
            .filter((entry) => entry.date.length > 0)
            .sort((a, b) => b.date.localeCompare(a.date));

          this.saveHistoryToLocalStorage(sessionUserId, history);
          this.setMeasurementHistoryCache(sessionUserId, history);
          return history;
        }
      } catch (err) {
        this.logError('[measurementsService] Supabase connection error', err);
        if (requireRemote) throw new Error('measurements_history_unavailable');
      }
    }

    if (requireRemote) throw new Error('measurements_history_unavailable');

    try {
      const stored = localStorage.getItem(`${this.HISTORY_STORAGE_KEY}_${sessionUserId}`);
      if (stored) {
        const parsed = JSON.parse(stored) as MeasurementHistory[];
        const normalized = parsed
          .map((entry) => ({
            ...entry,
            id: this.makeUuid(entry.id),
            date: this.normalizeHistoryDay(entry.date),
          }))
          .filter((entry) => entry.date.length > 0);
        this.setMeasurementHistoryCache(sessionUserId, normalized);
        return normalized;
      }
    } catch (error) {
      this.logError('[measurementsService] Error loading history from localStorage', error);
    }

    return this.getMeasurementHistoryCache(userId) ?? [];
  }

  async mutateMeasurementDay(
    userId: string,
    day: string,
    mode: 'patch' | 'edit' | 'delete',
    values: Measurement[],
    expected?: MeasurementHistory,
  ): Promise<MeasurementHistory> {
    const sessionUserId = await this.requireAuthenticatedUserId(userId);
    if (!supabase) throw new Error('measurements_unavailable');
    const isoDay = this.getEntryIsoDay({ date: day });
    const { data, error } = await supabase.rpc('mutate_measurement_day_v1', {
      p_day: isoDay,
      p_as_of: toIsoDay(new Date()),
      p_mode: mode,
      p_values: values,
      p_expected_id: expected?.id ?? null,
      p_expected_values: expected?.measurements ?? null,
    });
    if (error) {
      if (error.code === '40001') throw new Error('measurement_history_changed');
      this.logError('[measurementsService] Confirmed measurement write failed', error);
      throw new Error('measurements_write_failed');
    }
    if (!data || data.user_id !== sessionUserId || data.day !== isoDay ||
        data.deleted !== (mode === 'delete') || typeof data.id !== 'string' ||
        !Array.isArray(data.measurements) || !Array.isArray(data.current)) {
      throw new Error('measurements_write_unconfirmed');
    }
    const entry: MeasurementHistory = {
      id: data.id, date: isoDay, measurements: data.measurements, photos: [], additionalPhotos: [],
    };
    this.saveMeasurementsToLocalStorage(sessionUserId, data.current);
    const cached = this.getMeasurementHistoryCache(sessionUserId);
    if (cached) {
      const next = cached.filter((row) => row.date !== isoDay);
      if (mode !== 'delete') next.push(entry);
      next.sort((a, b) => b.date.localeCompare(a.date));
      this.saveHistoryToLocalStorage(sessionUserId, next);
      this.setMeasurementHistoryCache(sessionUserId, next);
    }
    return entry;
  }

  async getPhotoHistory(userId: string): Promise<PhotoHistory[]> {
    const sessionUserId = await this.getSessionUserId(userId);
    if (!sessionUserId) {
      return [];
    }

    const protectedGateway = await this.requireStagePhotoAccess(sessionUserId);
    const retirementMode = await this.photoRetirementEnabled().catch(() => null);
    if (retirementMode === false) void this.processLegacyCleanupQueue(sessionUserId);
    if (retirementMode === true) void this.processPhotoRetirements(sessionUserId);
    const localDeletedDaysSet = this.readLocalPhotoTombstones(sessionUserId);
    const serverDeletedDaysSet = this.deletionsFeatureUnsupported
      ? new Set<string>()
      : await this.getDeletedPhotoDays(sessionUserId);
    const deletedDaysSet = new Set<string>([...localDeletedDaysSet, ...serverDeletedDaysSet]);
    const assetsResult = await this.readPhotoHistoryFromAssets(sessionUserId);
    // Enrollment rejects all nonempty legacy data, and server guards block
    // new inline writes. Empty historic placeholders must not hide valid assets.
    const legacyProbeDays = protectedGateway ? [] : await this.readLegacyPhotoDaysProbe(sessionUserId);
    const filteredAssetsRows = assetsResult.rows.filter(
      (row) => !deletedDaysSet.has(this.normalizeHistoryDay(row.date) || row.date)
    );
    const assetDays = new Set(filteredAssetsRows.map((row) => this.normalizeHistoryDay(row.date) || row.date));
    const shouldReadLegacy = legacyProbeDays.some((day) => !deletedDaysSet.has(day) && !assetDays.has(day));
    if (import.meta.env.DEV) {
      console.debug('[measurementsService] photo dual-read decision', {
        assetDays: assetDays.size,
        legacyProbeDays: legacyProbeDays.length,
        deletedDaysCount: deletedDaysSet.size,
        shouldReadLegacy,
      });
    }
    // Legacy URL-only records cannot be safely served by the new gateway.
    // The rollout must prove reconciliation before this flag is enabled.
    const legacyResult = shouldReadLegacy
      ? protectedGateway ? { rows: [], failed: true } : await this.readPhotoHistoryFromLegacy(sessionUserId)
      : { rows: [], failed: false };
    const filteredLegacyRows = legacyResult.rows.filter(
      (row) => !deletedDaysSet.has(this.normalizeHistoryDay(row.date) || row.date)
    );
    const cached = this.getPhotoHistoryCache(sessionUserId) ?? [];
    if ((protectedGateway || PRIVATE_MEDIA_RELEASE_CANDIDATE) && (assetsResult.failed || legacyResult.failed)) {
      // Do not turn a denied/network failure into a previously cached success.
      this.privatePhotoPreviews.bind(null);
      this.privatePhotoPreviews.bind(sessionUserId);
      this.setPhotoHistoryCache(sessionUserId, cached.filter(row => row._pending || row._uploadError));
      throw new Error('photo_history_unavailable');
    }

    const byDay = new Map<string, PhotoHistory>();
    for (const row of filteredLegacyRows) {
      byDay.set(row.date, row);
    }
    for (const row of filteredAssetsRows) {
      byDay.set(row.date, row);
    }
    for (const row of cached) {
      const day = this.normalizeHistoryDay(row.date) || row.date;
      if (row._pending && !deletedDaysSet.has(day)) {
        byDay.set(row.date, row);
      }
    }

    const merged = Array.from(byDay.values()).sort((a, b) => b.date.localeCompare(a.date));
    if (
      merged.length === 0 &&
      cached.length === 0 &&
      assetsResult.failed &&
      (!shouldReadLegacy || legacyResult.failed)
    ) {
      throw new Error('photo_history_unavailable');
    }

    if(await this.requireStagePhotoAccess(sessionUserId)!==protectedGateway)throw Error('photo_history_unavailable');
    if (PRIVATE_PHOTO_PREVIEWS && (!(await this.getSessionUserId(sessionUserId)) || this.privatePhotoOwner !== sessionUserId)) return [];
    const protectedHistory = this.protectPendingDaysFromServer(merged, cached);
    this.setPhotoHistoryCache(sessionUserId, protectedHistory);
    return protectedHistory;
  }

  async markPhotoDayDeleted(userId: string, day: string): Promise<void> {
    if (this.deletionsFeatureUnsupported) return;
    if (!supabase) return;
    const sessionUserId = await this.getSessionUserId(userId);
    if (!sessionUserId) return;
    const isoDay = this.normalizeHistoryDay(day) || day;

    const { error } = await supabase
      .from('measurement_photo_deletions')
      .upsert(
        {
          user_id: sessionUserId,
          day: isoDay,
          deleted_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,day' }
      );
    if (error) {
      if (this.isMissingTableError(error, 'measurement_photo_deletions')) {
        this.disableDeletionsFeature();
        return;
      }
      throw error;
    }

    const current = this.deletedPhotoDaysCache.get(sessionUserId)?.set ?? new Set<string>();
    current.add(isoDay);
    this.deletedPhotoDaysCache.set(sessionUserId, { set: current, ts: Date.now() });
  }

  async clearPhotoDayDeleted(userId: string, day: string): Promise<void> {
    if (this.deletionsFeatureUnsupported) return;
    if (!supabase) return;
    const sessionUserId = await this.getSessionUserId(userId);
    if (!sessionUserId) return;
    const isoDay = this.normalizeHistoryDay(day) || day;

    const { error } = await supabase
      .from('measurement_photo_deletions')
      .delete()
      .eq('user_id', sessionUserId)
      .eq('day', isoDay);
    if (error) {
      if (this.isMissingTableError(error, 'measurement_photo_deletions')) {
        this.disableDeletionsFeature();
        return;
      }
      throw error;
    }

    const current = this.deletedPhotoDaysCache.get(sessionUserId)?.set;
    if (current) {
      current.delete(isoDay);
      this.deletedPhotoDaysCache.set(sessionUserId, { set: current, ts: Date.now() });
    }
  }

  async getDeletedPhotoDays(userId: string): Promise<Set<string>> {
    const sessionUserId = await this.getSessionUserId(userId);
    if (!sessionUserId || !supabase) return new Set<string>();
    if (this.deletionsFeatureUnsupported) return new Set<string>();

    const now = Date.now();
    const cached = this.deletedPhotoDaysCache.get(sessionUserId);
    if (cached && now - cached.ts < this.DELETED_DAYS_TTL_MS) {
      return new Set(cached.set);
    }

    const { data, error } = await supabase
      .from('measurement_photo_deletions')
      .select('day')
      .eq('user_id', sessionUserId)
      .order('day', { ascending: false })
      .limit(3650);

    if (error) {
      if (this.isMissingTableError(error, 'measurement_photo_deletions')) {
        this.disableDeletionsFeature();
        return new Set(cached?.set ?? []);
      }
      return new Set(cached?.set ?? []);
    }

    const set = new Set(
      (data ?? [])
        .map((row) => this.normalizeHistoryDay((row as { day?: string }).day ?? ''))
        .filter((day) => day.length > 0)
    );
    this.deletedPhotoDaysCache.set(sessionUserId, { set, ts: now });
    if (import.meta.env.DEV) {
      console.debug('[measurementsService] deleted photo days loaded', {
        deletedDaysCount: set.size,
      });
    }
    return new Set(set);
  }

  private async cleanupPhotoAssetsOnly(sessionUserId: string, isoDay: string, retirementEnabled: boolean): Promise<'deleted' | 'pending'> {
    if (!supabase) throw new Error('measurements_unavailable');

    if (retirementEnabled) {
      const expected = await this.readPhotoAssetSnapshot(sessionUserId, isoDay);
      if (!(await this.replacePhotoAssetSnapshot(isoDay, expected, [], true))) {
        throw new Error('measurement_photo_album_changed');
      }
      await this.processPhotoRetirements(sessionUserId);
      const { data, error } = await supabase.from('measurement_photo_retirements').select('object_path')
        .eq('user_id', sessionUserId).is('confirmed_at', null).like('object_path', `user/${sessionUserId}/measurements/${isoDay}/%`);
      return error || data?.length ? 'pending' : 'deleted';
    }

    const { data: assets, error: selectError } = await supabase
      .from('measurement_photo_assets')
      .select('storage_path, thumb_path')
      .eq('user_id', sessionUserId)
      .eq('day', isoDay);
    if (selectError) throw selectError;

    const paths = Array.from(
      new Set(
        (assets ?? [])
          .flatMap((row) => [row.storage_path, row.thumb_path])
          .filter((value): value is string => typeof value === 'string' && value.length > 0)
      )
    );

    if (paths.length > 0) {
      const { error: storageError } = await supabase.storage.from(this.PHOTO_BUCKET).remove(paths);
      if (storageError) throw storageError;
      if (PRIVATE_PHOTO_PREVIEWS) this.privatePhotoPreviews.retire(sessionUserId, paths);
    }

    const { error: deleteError } = await supabase
      .from('measurement_photo_assets')
      .delete()
      .eq('user_id', sessionUserId)
      .eq('day', isoDay);
    if (deleteError) throw deleteError;
    return 'deleted';
  }

  private async deleteLegacyPhotoHistoryDay(sessionUserId: string, isoDay: string): Promise<void> {
    if (!supabase) return;

    let error: unknown = null;
    const daySupport = this.readDaySupport('measurement_photo_history', sessionUserId);

    if (daySupport !== false) {
      const byDay = await supabase
        .from('measurement_photo_history')
        .delete()
        .eq('user_id', sessionUserId)
        .eq('day', isoDay);
      error = byDay.error;
      if (!error) {
        this.writeDaySupport('measurement_photo_history', sessionUserId, true);
      } else if (this.isDaySchemaError(error)) {
        this.writeDaySupport('measurement_photo_history', sessionUserId, false);
      }
    }

    if (daySupport === false || (error && this.isDaySchemaError(error))) {
      const byLegacyDate = await supabase
        .from('measurement_photo_history')
        .delete()
        .eq('user_id', sessionUserId)
        .eq('date', isoDay);
      error = byLegacyDate.error;
    }

    if (error) {
      throw error;
    }
  }

  private async readLegacyPhotoDaysProbe(userId: string): Promise<string[]> {
    const now = Date.now();
    const cached = this.legacyPhotoProbeCache.get(userId);
    if (cached && now - cached.ts < this.LEGACY_PROBE_TTL_MS) {
      return cached.days;
    }

    if (!supabase) return [];

    const uniqDays = (rows: Array<{ day?: string | null; date?: string | null }>) =>
      Array.from(
        new Set(
          rows
            .map((row) => this.normalizeHistoryDay(row.day ?? row.date ?? ''))
            .filter((day) => day.length > 0)
        )
      );

    try {
      const daySupport = this.readDaySupport('measurement_photo_history', userId);
      if (daySupport !== false) {
        const byDay = await supabase
          .from('measurement_photo_history')
          .select('day')
          .eq('user_id', userId)
          .order('day', { ascending: false })
          .limit(60);

        if (!byDay.error) {
          const days = uniqDays((byDay.data ?? []) as Array<{ day?: string | null }>);
          this.writeDaySupport('measurement_photo_history', userId, true);
          this.legacyPhotoProbeCache.set(userId, { days, ts: now });
          return days;
        }

        if (this.isDaySchemaError(byDay.error)) {
          this.writeDaySupport('measurement_photo_history', userId, false);
        } else {
          this.legacyPhotoProbeCache.set(userId, { days: [], ts: now });
          return [];
        }
      }

      const byDate = await supabase
        .from('measurement_photo_history')
        .select('date')
        .eq('user_id', userId)
        .order('date', { ascending: false })
        .limit(60);

      if (byDate.error) {
        this.legacyPhotoProbeCache.set(userId, { days: [], ts: now });
        return [];
      }

      const days = uniqDays((byDate.data ?? []) as Array<{ date?: string | null }>);
      this.legacyPhotoProbeCache.set(userId, { days, ts: now });
      return days;
    } catch {
      this.legacyPhotoProbeCache.set(userId, { days: [], ts: now });
      return [];
    }
  }

  private async readPhotoHistoryFromAssets(userId: string): Promise<PhotoReadResult> {
    if (!supabase) {
      return { rows: [], failed: true };
    }

    try {
      const sessionUserId = await this.getSessionUserId(userId);
      if (!sessionUserId) {
        return { rows: [], failed: false };
      }
      const protectedGateway=await this.requireStagePhotoAccess(sessionUserId);
      const { data, error } = await supabase
        .from('measurement_photo_assets')
        .select('id, day, slot, storage_path, thumb_path, updated_at')
        .eq('user_id', sessionUserId)
        .order('day', { ascending: false });

      if (error) {
        this.logError('[measurementsService] Supabase photo assets error', error);
        return { rows: [], failed: true };
      }

      const rows = (data ?? []) as MeasurementPhotoAssetRow[];
      if (rows.length === 0) {
        return { rows: [], failed: false };
      }

      const previewByPath = new Map<string, string>();
      if (PRIVATE_PHOTO_PREVIEWS) {
        const client = supabase;
        const storage = client.storage.from(this.PHOTO_BUCKET);
        // Keep bounded parallelism: the gateway reads/validates bytes before returning.
        const batchSize = protectedGateway ? 4 : rows.length;
        for (let i = 0; i < rows.length; i += batchSize) {
          await Promise.all(rows.slice(i, i + batchSize).map(async row => {
            const path = row.thumb_path || row.storage_path;
            const url = await this.privatePhotoPreviews.read(sessionUserId, path, row.updated_at ?? '', async () => {
              if (protectedGateway) {
                return readMeasurementPrivateMedia({
                  async session() { const {data,error}=await client.auth.getSession(); return error ? null : data.session; },
                  ownerAllowed: owner => canAccessPrivateDeviceCache(owner) && this.privatePhotoOwner === owner,
                  fetch: globalThis.fetch.bind(globalThis),
                  anonKey: import.meta.env.VITE_SUPABASE_ANON_KEY ?? '',
                }, sessionUserId, row.id, row.thumb_path ? 'thumbnail' : 'original');
              }
              const { data, error } = await storage.download(path);
              return error ? null : data;
            }, protectedGateway || PRIVATE_MEDIA_RELEASE_CANDIDATE).catch(() => null);
            if (url) previewByPath.set(path, url);
          }));
        }
        if (!(await this.getSessionUserId(sessionUserId)) || !this.privatePhotoPreviews.isBound(sessionUserId) || await this.requireStagePhotoAccess(sessionUserId)!==protectedGateway) {
          return { rows: [], failed: true };
        }
        if (!previewByPath.size || (protectedGateway && previewByPath.size !== new Set(rows.map(r => r.thumb_path || r.storage_path)).size)) return { rows: [], failed: true };
      } else {
        const paths = rows.map(row => row.thumb_path || row.storage_path).filter(Boolean);
        const { data: signedData, error: signedError } = await supabase.storage
          .from(this.PHOTO_BUCKET).createSignedUrls(paths, this.PHOTO_SIGNED_TTL_SECONDS);
        if (signedError) {
          this.logError('[measurementsService] Supabase signed URL error', signedError);
          return { rows: [], failed: true };
        }
        for (const signed of signedData ?? []) {
          if (signed.path && signed.signedUrl) previewByPath.set(signed.path, signed.signedUrl);
        }
      }

      const byDay = new Map<string, { id: string; photos: Array<{ slot: MeasurementPhotoSlot; url: string }>; extras: Array<{ slot: MeasurementPhotoSlot; url: string }> }>();
      for (const row of rows) {
        const day = this.normalizeHistoryDay(row.day);
        if (!day) continue;
        const previewPath = row.thumb_path || row.storage_path;
        const previewUrl = previewByPath.get(previewPath);
        if (!previewUrl) continue;

        const current = byDay.get(day) ?? { id: String(row.id ?? this.makeUuid()), photos: [], extras: [] };
        if (row.slot.startsWith('main_')) {
          current.photos.push({ slot: row.slot, url: previewUrl });
        } else {
          current.extras.push({ slot: row.slot, url: previewUrl });
        }
        byDay.set(day, current);
      }

      const fromAssets: PhotoHistory[] = Array.from(byDay.entries())
        .map(([day, value]) => ({
          id: value.id,
          date: day,
          photos: value.photos.sort((a, b) => this.getSlotSortIndex(a.slot) - this.getSlotSortIndex(b.slot)).map((item) => item.url),
          additionalPhotos: value.extras.sort((a, b) => this.getSlotSortIndex(a.slot) - this.getSlotSortIndex(b.slot)).map((item) => item.url),
        }))
        .sort((a, b) => b.date.localeCompare(a.date));

      return { rows: fromAssets, failed: false };
    } catch (err) {
      this.logError('[measurementsService] Supabase photo assets connection error', err);
      return { rows: [], failed: true };
    }
  }

  private async readPhotoHistoryFromLegacy(userId: string): Promise<PhotoReadResult> {
    const limit = 365;
    if (!supabase) return { rows: [], failed: true };

    try {
      const sessionUserId = await this.getSessionUserId(userId);
      if (!sessionUserId) {
        return { rows: [], failed: false };
      }
      const { data, error } = await this.fetchHistoryRows('measurement_photo_history', sessionUserId, limit);

      if (error) {
        this.logError('[measurementsService] Supabase legacy photo history read error', error);
        return { rows: [], failed: true };
      }

      const historyFromServer: PhotoHistory[] = (data ?? [])
        .map((entry) => ({
          id: String(entry.id ?? entry.id_uuid ?? this.makeUuid()),
          date: this.normalizeHistoryDay(entry.day) || this.normalizeHistoryDay(entry.date),
          photos: (entry.photos as string[]) || [],
          additionalPhotos: (entry.additional_photos as string[]) || [],
        }))
        .filter((entry) => entry.date.length > 0);

      return { rows: historyFromServer, failed: false };
    } catch (err) {
      this.logError('[measurementsService] Supabase legacy photo history connection error', err);
      return { rows: [], failed: true };
    }
  }

  async getPhotoHistoryFromAssets(userId: string): Promise<PhotoHistory[]> {
    const result = await this.readPhotoHistoryFromAssets(userId);
    if ((PROTECTED_MEASUREMENT_GATEWAY || PRIVATE_MEDIA_RELEASE_CANDIDATE) && result.failed) throw new Error('photo_history_unavailable');
    return result.rows;
  }

  async getPhotoHistoryFromLegacy(userId: string): Promise<PhotoHistory[]> {
    if (await this.requireStagePhotoAccess(userId)) throw new Error('photo_history_unavailable');
    const result = await this.readPhotoHistoryFromLegacy(userId);
    if(PRIVATE_MEDIA_RELEASE_CANDIDATE && (result.failed || await this.requireStagePhotoAccess(userId)))throw Error('photo_history_unavailable');
    return result.rows;
  }

  enqueuePhotoUpload(taskPayload: {
    userId: string;
    day: string;
    id: string;
    photos: string[];
    additionalPhotos: string[];
    photoUploadSources?: PhotoUploadSource[];
    additionalPhotoUploadSources?: PhotoUploadSource[];
  }): Promise<void> {
    const key = this.makePhotoUploadTaskKey(taskPayload.userId, taskPayload.day);
    this.cancelledPhotoUploadKeys.delete(key);
    const existing = this.photoUploadTasks.get(key);
    if (existing?.status === 'uploading' && existing.promise) {
      return existing.promise;
    }

    const task: PhotoUploadTask = {
      key,
      payload: taskPayload,
      status: 'uploading',
      promise: null,
    };
    this.photoUploadTasks.set(key, task);

    const run = async () => {
      const sessionUserId = await this.getSessionUserId(taskPayload.userId);
      if (!sessionUserId) {
        task.status = 'error';
        throw new Error('photo_upload_auth_required');
      }
      const day = this.normalizeHistoryDay(taskPayload.day) || taskPayload.day;
      const taskKey = this.makePhotoUploadTaskKey(sessionUserId, day);
      if (this.cancelledPhotoUploadKeys.has(taskKey)) {
        task.status = 'done';
        return;
      }

      const withPending = this.replacePhotoHistoryDay(
        this.getPhotoHistoryCache(sessionUserId) ?? [],
        day,
        {
          id: taskPayload.id,
          date: day,
          photos: taskPayload.photos,
          additionalPhotos: taskPayload.additionalPhotos,
          _pending: true,
          _uploadError: false,
        }
      );
      this.setPhotoHistoryCache(sessionUserId, withPending);
      window.dispatchEvent(
        new CustomEvent('potok:measurements:saved', {
          detail: { userId: sessionUserId, day, phase: 'photos_pending' },
        })
      );

      try {
        const protectedGateway=await this.requireStagePhotoAccess(sessionUserId);
        const retirementEnabled = await this.photoRetirementEnabled();
        if (protectedGateway && !retirementEnabled) throw new Error('photo_retirement_required');
        const uploadResult = await this.upsertPhotoAssetsForDay({
          retirementEnabled,
          sessionUserId,
          day,
          photos: taskPayload.photos,
          additionalPhotos: taskPayload.additionalPhotos,
          photoUploadSources: taskPayload.photoUploadSources,
          additionalPhotoUploadSources: taskPayload.additionalPhotoUploadSources,
        });
        if (this.cancelledPhotoUploadKeys.has(taskKey)) {
          try {
            if (!retirementEnabled) await this.cleanupPhotoAssetsOnly(sessionUserId, day, false);
          } catch (error) {
            if (import.meta.env.DEV) {
              this.logWarn('[measurementsService] cleanup after cancelled upload failed', error);
            }
          }
          task.status = 'done';
          return;
        }
        this.removeLocalPhotoTombstone(sessionUserId, day);
        this.removeLegacyCleanupQueueEntry(sessionUserId, day);
        if (!retirementEnabled) await this.clearPhotoDayDeleted(sessionUserId, day);
        if (this.cancelledPhotoUploadKeys.has(taskKey)) {
          task.status = 'done';
          return;
        }
        const finalizedPayload = this.filterUploadedPhotoPayload(
          taskPayload.photos,
          taskPayload.additionalPhotos,
          uploadResult.uploadedSlots
        );
        const finalized = this.replacePhotoHistoryDay(
          this.getPhotoHistoryCache(sessionUserId) ?? [],
          day,
          {
          id: taskPayload.id,
          date: day,
          photos: finalizedPayload.photos,
          additionalPhotos: finalizedPayload.additionalPhotos,
          _pending: false,
          _uploadError: uploadResult.failedSlots.length > 0,
          }
        );
        this.setPhotoHistoryCache(sessionUserId, finalized);
        task.status = uploadResult.failedSlots.length > 0 ? 'error' : 'done';
        window.dispatchEvent(
          new CustomEvent('potok:measurements:saved', {
            detail: {
              userId: sessionUserId,
              day,
              phase: 'photos_finalized',
              finalized: uploadResult.failedSlots.length === 0,
              error: uploadResult.failedSlots.length > 0,
              failedSlots: uploadResult.failedSlots,
            },
          })
        );
        if (uploadResult.failedSlots.length > 0) {
          throw new Error(`photo_processing_failed:${uploadResult.failedSlots.join(',')}`);
        }
      } catch (error) {
        if (error instanceof Error && error.message.startsWith('photo_processing_failed:')) {
          throw error;
        }
        task.status = 'error';
        const withError = this.replacePhotoHistoryDay(
          this.getPhotoHistoryCache(sessionUserId) ?? [],
          day,
          {
            id: taskPayload.id,
            date: day,
            photos: taskPayload.photos,
            additionalPhotos: taskPayload.additionalPhotos,
            _pending: false,
            _uploadError: true,
          }
        );
        this.setPhotoHistoryCache(sessionUserId, withError);
        window.dispatchEvent(
          new CustomEvent('potok:measurements:saved', {
            detail: { userId: sessionUserId, day, phase: 'photos_finalized', finalized: false, error: true },
          })
        );
        throw new Error('photo_upload_failed');
      }
    };

    task.promise = run().finally(() => {
      if (task.status !== 'error') {
        this.photoUploadTasks.delete(key);
      }
    });

    return task.promise;
  }

  retryPhotoUpload(userId: string, day: string): Promise<void> | null {
    const key = this.makePhotoUploadTaskKey(userId, day);
    const task = this.photoUploadTasks.get(key);
    if (!task || task.status !== 'error') {
      return null;
    }
    return this.enqueuePhotoUpload(task.payload);
  }

  async flushPhotoUploads(timeoutMs = 4000): Promise<void> {
    const active = Array.from(this.photoUploadTasks.values())
      .filter((task) => task.status === 'uploading' && task.promise)
      .map((task) => task.promise as Promise<void>);

    if (active.length === 0) return;

    await Promise.race([
      Promise.allSettled(active).then(() => undefined),
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, timeoutMs);
      }),
    ]);
  }

  async deletePhotoAssetsDay(userId: string, day: string): Promise<'deleted' | 'pending'> {
    if (!supabase) throw new Error('measurements_unavailable');
    const isoDay = this.normalizeHistoryDay(day) || day;
    const sessionUserId = await this.getSessionUserId(userId);
    if (!sessionUserId) throw new Error('measurements_user_mismatch');
    const protectedGateway=await this.requireStagePhotoAccess(sessionUserId);
    const taskKey = this.makePhotoUploadTaskKey(sessionUserId, isoDay);
    const inFlightTask = this.photoUploadTasks.get(taskKey);
    if (inFlightTask?.status === 'uploading' && inFlightTask.promise) {
      await Promise.race([
        inFlightTask.promise.catch(() => undefined),
        new Promise<void>((resolve) => window.setTimeout(resolve, 5000)),
      ]);
    }

    this.cancelledPhotoUploadKeys.add(taskKey);
    this.photoUploadTasks.delete(taskKey);

    const retirementEnabled = await this.photoRetirementEnabled();
    if (protectedGateway && !retirementEnabled) throw new Error('photo_retirement_required');
    const outcome = await this.cleanupPhotoAssetsOnly(sessionUserId, isoDay, retirementEnabled);
    this.addLocalPhotoTombstone(sessionUserId, isoDay);
    this.publishPhotoDayDeleted(sessionUserId, isoDay);

    try {
      if (!retirementEnabled) await this.markPhotoDayDeleted(sessionUserId, isoDay);
    } catch {
      if (import.meta.env.DEV && !this.deletionsFeatureUnsupported) {
        console.warn('[measurementsService] failed to persist tombstone for photo day deletion');
      }
    }

    try {
      if (!retirementEnabled) await this.deleteLegacyPhotoHistoryDay(sessionUserId, isoDay);
    } catch (error) {
      this.enqueueLegacyCleanup(sessionUserId, isoDay);
      if (import.meta.env.DEV) {
        this.logWarn('[measurementsService] legacy photo cleanup failed (non-fatal)', error);
      }
    }

    const current = this.getPhotoHistoryCache(sessionUserId) ?? [];
    const updated = current.filter((row) => (this.normalizeHistoryDay(row.date) || row.date) !== isoDay);
    this.setPhotoHistoryCache(sessionUserId, updated);
    this.invalidatePhotoReadCaches(sessionUserId);
    return outcome;
  }

  async deletePhotoHistory(userId: string, entryId: string): Promise<void> {
    const sessionUserId = await this.getSessionUserId(userId);
    if (!sessionUserId) return;

    const history = this.getPhotoHistoryCache(userId) ?? [];
    const target = history.find((h) => h.id === entryId);
    if (target?.date) await this.deletePhotoAssetsDay(sessionUserId, target.date);
  }

  private saveMeasurementsToLocalStorage(userId: string, measurements: Measurement[]): void {
    if (!canAccessPrivateDeviceCache(userId)) return;
    this.safeSetLocalStorage(
      `${this.MEASUREMENTS_STORAGE_KEY}_${userId}`,
      JSON.stringify(measurements),
      'measurements'
    );
  }

  private saveHistoryToLocalStorage(userId: string, history: MeasurementHistory[]): void {
    if (!canAccessPrivateDeviceCache(userId)) return;
    this.safeSetLocalStorage(
      `${this.HISTORY_STORAGE_KEY}_${userId}`,
      JSON.stringify(history),
      'history'
    );
  }
}

export const measurementsService = new MeasurementsService();
