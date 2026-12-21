import { canAccessPrivateDeviceCache } from './privateDeviceCache';
import { supabase } from '../lib/supabaseClient';
import {
  WorkoutDay,
  WorkoutEntry,
  WorkoutEntryMuscleSnapshot,
  SelectedExercise,
  WorkoutHistoryDaySummary,
  WorkoutProgressObservation,
  WorkoutMetricType,
  WorkoutMetricUnit,
  Exercise,
} from '../types/workout';
import { aiTrainingPlansService, TrainingDayContext } from './aiTrainingPlansService';
import { goalService } from './goalService';
import { userStateService } from './userStateService';
import { convertWeightToKg } from '../utils/workoutUnits';
import { aggregateWorkoutEntries, calculateVolume } from '../utils/workoutMetrics';
import { coachRuntime } from './coachRuntime';
import { updateWorkoutEntryInList } from '../utils/workoutDiaryMutations';
import {
  getWorkoutMetricUnit,
  normalizeWorkoutMetricType,
  normalizeWorkoutMetricUnit,
  normalizeWorkoutMetricValue,
} from '../utils/workoutEntryMetric';
import { getExerciseContentForExercise } from '../utils/exerciseContentLookup';
import { getMuscleLabel } from '../data/muscles/muscleLabels';
import { normalizeMuscleKeys, type MuscleKey } from '../data/muscles/types';
import { resolveWorkoutMuscleKeys } from '../utils/workoutMuscleKeyResolver';
import { exceedsWorkoutMetricLimit } from '../utils/workoutInputValidation';
import type { WorkoutWriteKind } from '../utils/workoutPlanDate';
import { readWorkoutHistoryEntryBatches, readWorkoutHistoryPages, WORKOUT_HISTORY_PAGE_SIZE } from '../utils/workoutHistoryPagination';

const WORKOUT_DAY_ENTRIES_SELECT = `*, exercise:exercises(
  *, category:exercise_categories(*), exercise_muscles(muscle:muscles(*))
)`;

type WorkoutWriteTable = 'workout_entries' | 'workout_planned_entries';
const workoutWriteTable = (kind: WorkoutWriteKind): WorkoutWriteTable =>
  kind === 'plan' ? 'workout_planned_entries' : 'workout_entries';

export type WorkoutPlanItemVersion = { id: string; version: string };

export class WorkoutPlanChangedError extends Error {}

function getStrengthVolume(row: WorkoutEntryWriteRow): number {
  const metric = normalizeWorkoutMetricType(row.metric_type);
  return metric === 'weight' || metric === 'bodyweight' ? calculateVolume(row.sets, row.reps, row.weight) : 0;
}

type WorkoutHistoryAggregateRow = {
  workout_day_id: string;
  date: string;
  sets: number;
  reps: number;
  weight: number;
  exercise_id?: string | null;
};

type WorkoutEntryUpdatePatch = {
  sets?: number;
  reps?: number;
  weight?: number;
  base_unit?: string | null;
  display_amount?: number;
  display_unit?: string | null;
  metric_type?: WorkoutMetricType;
};

type WorkoutProgressObservationRow = {
  id?: string | null;
  workout_day_id?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  deleted_at?: string | null;
  exercise_id?: string | null;
  exercise_name_snapshot?: string | null;
  metric_type?: WorkoutMetricType | null;
  display_unit?: WorkoutMetricUnit | string | null;
  display_amount?: number | string | null;
  sets?: number | string | null;
  reps?: number | string | null;
  weight?: number | string | null;
  exercise?: {
    id?: string | null;
    name?: string | null;
    canonical_exercise_id?: string | null;
    is_custom?: boolean | null;
  } | null;
};

type WorkoutEntryWriteRow = {
  workout_day_id: string;
  exercise_id: string;
  metric_type?: WorkoutMetricType;
  sets: number;
  reps: number;
  weight: number;
  base_unit: string | null;
  display_unit: string | null;
  display_amount: number;
  idempotency_key: string;
  exercise_name_snapshot?: string | null;
  exercise_category_id_snapshot?: string | null;
  exercise_category_name_snapshot?: string | null;
  canonical_exercise_id_snapshot?: string | null;
  primary_muscles_snapshot?: string[];
  secondary_muscles_snapshot?: string[];
  muscles_snapshot?: WorkoutEntryMuscleSnapshot[];
};

type PersistedWorkoutEntryResult = {
  data: any[] | null;
  error: { code?: string | null; message?: string | null; details?: string | null } | null;
};

type WorkoutMetricTypeSchemaCapabilityCache = {
  available: boolean;
  checkedAt: number;
};

type WorkoutAddOptions = {
  operationId?: string;
  writeKind?: WorkoutWriteKind;
};

function isArchivedCustomExercise(exercise?: Pick<Exercise, 'is_custom' | 'archived_at' | 'name'> | null): boolean {
  return exercise?.is_custom === true && Boolean(exercise.archived_at);
}

function getArchivedCustomExerciseNames(exercises: Array<Pick<Exercise, 'is_custom' | 'archived_at' | 'name'> | undefined | null>): string[] {
  return Array.from(new Set(
    exercises
      .filter(isArchivedCustomExercise)
      .map((exercise) => exercise?.name?.trim() || 'Архивное упражнение'),
  ));
}

export class WorkoutArchivedExerciseError extends Error {}

function assertNoArchivedCustomExercises(
  exercises: Array<Pick<Exercise, 'is_custom' | 'archived_at' | 'name'> | undefined | null>,
  action: 'add' | 'repeat',
): void {
  const names = getArchivedCustomExerciseNames(exercises);
  if (names.length === 0) return;

  const suffix = names.length === 1 ? `: ${names[0]}` : `: ${names.join(', ')}`;
  throw new WorkoutArchivedExerciseError(
    action === 'repeat'
      ? `Нельзя повторить тренировку с архивным пользовательским упражнением${suffix}. Сначала восстановите упражнение.`
      : `Нельзя добавить архивное пользовательское упражнение${suffix}. Сначала восстановите упражнение.`,
  );
}

const WORKOUT_METRIC_TYPE_SCHEMA_CACHE_KEY = 'potok_workout_metric_type_schema_capability';
const WORKOUT_METRIC_TYPE_SCHEMA_CACHE_TTL_MS = 10 * 60 * 1000;

export function isMetricTypeSchemaCacheError(error: { message?: string | null; details?: string | null } | null | undefined): boolean {
  const message = `${error?.message ?? ''} ${error?.details ?? ''}`.toLowerCase();
  return message.includes('metric_type') && (
    message.includes('schema cache') ||
    message.includes('could not find') ||
    message.includes('column')
  );
}

export function isWorkoutMetricReadSchemaError(error: { message?: string | null; details?: string | null } | null | undefined): boolean {
  const message = `${error?.message ?? ''} ${error?.details ?? ''}`.toLowerCase();
  const referencesMetricColumns = (
    message.includes('metric_type') ||
    message.includes('display_unit') ||
    message.includes('display_amount') ||
    message.includes('base_unit')
  );

  return referencesMetricColumns && (
    message.includes('schema cache') ||
    message.includes('could not find') ||
    message.includes('column')
  );
}

// Source schemas without catalogue columns predate this migration. PostgREST's
// embedded star reads both versions without treating a missing column as an outage.
const WORKOUT_PROGRESS_EXERCISE_EMBED = 'exercise:exercises(*)';
export function getWorkoutProgressEntryDetailsSelectClause(metricSchemaAvailable: boolean): string {
  const metricColumns = metricSchemaAvailable
    ? `
        metric_type,
        base_unit,
        display_unit,
        display_amount,
      `
    : '';

  return `
        id,
        workout_day_id,
        exercise_id,
        exercise_name_snapshot,
        exercise_category_id_snapshot,
        exercise_category_name_snapshot,
        canonical_exercise_id_snapshot,
        primary_muscles_snapshot,
        secondary_muscles_snapshot,
        muscles_snapshot,
        ${metricColumns}
        sets,
        reps,
        weight,
        idempotency_key,
        created_at,
        updated_at,
        ${WORKOUT_PROGRESS_EXERCISE_EMBED},
        workout_day:workout_days(id,date)
      `;
}

function getWorkoutProgressObservationsSelectClause(metricSchemaAvailable: boolean): string {
  const metricColumns = metricSchemaAvailable
    ? `
        metric_type,
        display_unit,
        display_amount,
      `
    : '';

  return `
        id,
        workout_day_id,
        created_at,
        updated_at,
        exercise_id,
        exercise_name_snapshot,
        ${metricColumns}
        sets,
        reps,
        weight,
        ${WORKOUT_PROGRESS_EXERCISE_EMBED}
      `;
}

export function stripMetricTypeFromLegacyWorkoutWriteRows(rows: WorkoutEntryWriteRow[]): Array<Omit<WorkoutEntryWriteRow, 'metric_type'>> {
  return rows.map(({ metric_type: _metricType, ...row }) => {
    const fallbackValue = Number(row.display_amount ?? row.weight ?? 0) || 0;

    return {
      ...row,
      weight: fallbackValue,
      base_unit: 'кг',
      display_unit: 'кг',
      display_amount: fallbackValue,
    };
  });
}

export function stripMetricTypeFromLegacyWorkoutUpdatePatch(patch: WorkoutEntryUpdatePatch): WorkoutEntryUpdatePatch {
  const { metric_type: _metricType, ...rest } = patch;
  const fallbackValue = Number(rest.display_amount ?? rest.weight ?? 0) || 0;

  return {
    ...rest,
    weight: fallbackValue,
    display_amount: fallbackValue,
    display_unit: 'кг',
  };
}

type WorkoutEntrySnapshotWriteFields = Pick<
  WorkoutEntryWriteRow,
  | 'exercise_name_snapshot'
  | 'exercise_category_id_snapshot'
  | 'exercise_category_name_snapshot'
  | 'canonical_exercise_id_snapshot'
  | 'primary_muscles_snapshot'
  | 'secondary_muscles_snapshot'
  | 'muscles_snapshot'
>;

function buildMuscleSnapshotRows(
  primaryMuscles: readonly MuscleKey[],
  secondaryMuscles: readonly MuscleKey[],
  customSource = false,
): WorkoutEntryMuscleSnapshot[] {
  const rows: WorkoutEntryMuscleSnapshot[] = [];

  primaryMuscles.forEach((key) => {
    rows.push({
      key,
      label: getMuscleLabel(key),
      source: customSource ? 'custom' : 'primary',
    });
  });

  secondaryMuscles.forEach((key) => {
    rows.push({
      key,
      label: getMuscleLabel(key),
      source: 'secondary',
    });
  });

  return rows;
}

function getExerciseLinkedMuscleCandidates(exercise?: Exercise | null): string[] {
  return (exercise?.muscles ?? []).flatMap((muscle) => [
    muscle.canonical_muscle_id ?? '',
    muscle.id ?? '',
    muscle.name ?? '',
  ]);
}

function toUuidSnapshot(value?: string | null): string | null {
  const trimmed = String(value ?? '').trim();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(trimmed)
    ? trimmed
    : null;
}

export function buildWorkoutEntrySnapshotFields(exercise: Exercise): WorkoutEntrySnapshotWriteFields {
  const content = getExerciseContentForExercise(exercise);

  const primaryMuscles = content
    ? normalizeMuscleKeys(content.primary_muscles)
    : normalizeMuscleKeys(resolveWorkoutMuscleKeys(
        exercise.primary_muscles && exercise.primary_muscles.length > 0
          ? exercise.primary_muscles
          : getExerciseLinkedMuscleCandidates(exercise),
      ));
  const primarySet = new Set(primaryMuscles);
  const secondaryMuscles = content
    ? normalizeMuscleKeys(content.secondary_muscles).filter((key) => !primarySet.has(key))
    : normalizeMuscleKeys(resolveWorkoutMuscleKeys(exercise.secondary_muscles ?? []))
        .filter((key) => !primarySet.has(key));

  return {
    exercise_name_snapshot: exercise.name || null,
    exercise_category_id_snapshot: toUuidSnapshot(exercise.category_id),
    exercise_category_name_snapshot: exercise.category?.name || null,
    canonical_exercise_id_snapshot: toUuidSnapshot(exercise.is_custom ? exercise.id : exercise.canonical_exercise_id) ?? toUuidSnapshot(exercise.id),
    primary_muscles_snapshot: primaryMuscles,
    secondary_muscles_snapshot: secondaryMuscles,
    muscles_snapshot: buildMuscleSnapshotRows(primaryMuscles, secondaryMuscles, !content),
  };
}

export function readCachedMetricTypeSchemaCapability(
  rawValue: string | null,
  now = Date.now(),
  ttlMs = WORKOUT_METRIC_TYPE_SCHEMA_CACHE_TTL_MS,
): boolean | null {
  if (!rawValue) return null;

  try {
    const parsed = JSON.parse(rawValue) as WorkoutMetricTypeSchemaCapabilityCache;
    if (
      typeof parsed.available !== 'boolean' ||
      typeof parsed.checkedAt !== 'number' ||
      now - parsed.checkedAt > ttlMs
    ) {
      return null;
    }
    return parsed.available;
  } catch {
    return null;
  }
}

export function serializeMetricTypeSchemaCapability(
  available: boolean,
  checkedAt = Date.now(),
): string {
  return JSON.stringify({ available, checkedAt });
}

export function buildWorkoutHistoryDaySummaries(rows: WorkoutHistoryAggregateRow[]): WorkoutHistoryDaySummary[] {
  const dayMap = new Map<string, WorkoutHistoryDaySummary & { exerciseIds: Set<string> }>();

  rows.forEach((row) => {
    if (!row.workout_day_id || !row.date) return;

    const current = dayMap.get(row.workout_day_id) ?? {
      workout_day_id: row.workout_day_id,
      date: row.date,
      exercise_count: 0,
      total_sets: 0,
      total_volume: 0,
      exerciseIds: new Set<string>(),
    };

    const sets = Number(row.sets) || 0;
    const reps = Number(row.reps) || 0;
    const weight = Number(row.weight) || 0;
    const exerciseId = row.exercise_id || null;

    current.total_sets += sets;
    current.total_volume += calculateVolume(sets, reps, weight);

    if (exerciseId && !current.exerciseIds.has(exerciseId)) {
      current.exerciseIds.add(exerciseId);
      current.exercise_count += 1;
    }

    dayMap.set(row.workout_day_id, current);
  });

  return Array.from(dayMap.values())
    .map(({ exerciseIds: _exerciseIds, ...summary }) => summary)
    .sort((a, b) => b.date.localeCompare(a.date));
}

export function buildWorkoutEntryUpdatePatch(
  updates: { sets?: number; reps?: number; weight?: number; metricType?: WorkoutMetricType; metricUnit?: WorkoutMetricUnit },
): WorkoutEntryUpdatePatch {
  const patch: WorkoutEntryUpdatePatch = {};
  const metricType = normalizeWorkoutMetricType(updates.metricType);
  if (updates.sets !== undefined) {
    patch.sets = updates.sets;
  }
  if (updates.reps !== undefined) {
    patch.reps = updates.reps;
  }
  if (updates.weight !== undefined) {
    const value = normalizeWorkoutMetricValue(metricType, updates.weight);
    patch.weight = value;
    patch.display_amount = value;
  }
  if (updates.metricType !== undefined) {
    patch.metric_type = metricType;
    patch.base_unit = getWorkoutMetricUnit(metricType, updates.metricUnit) || null;
    patch.display_unit = getWorkoutMetricUnit(metricType, updates.metricUnit) || null;
    if (metricType === 'none') {
      patch.weight = 0;
      patch.display_amount = 0;
    }
  } else if (updates.metricUnit !== undefined) {
    patch.base_unit = getWorkoutMetricUnit(metricType, updates.metricUnit) || null;
    patch.display_unit = getWorkoutMetricUnit(metricType, updates.metricUnit) || null;
  }
  return patch;
}

export function buildWorkoutProgressObservations(
  rows: WorkoutProgressObservationRow[],
  dayDateMap: Map<string, string>,
): WorkoutProgressObservation[] {
  const observations: WorkoutProgressObservation[] = [];

  rows.forEach((row) => {
    if (row.deleted_at) {
      return;
    }

    const exerciseId = String(row.exercise?.id ?? row.exercise_id ?? '').trim();
    const exerciseName = String(row.exercise_name_snapshot ?? row.exercise?.name ?? 'Unknown').trim() || 'Unknown';
    const canonicalExerciseId = row.exercise?.is_custom === false
      ? toUuidSnapshot(row.exercise.canonical_exercise_id)
      : null;
    const entryId = String(row.id ?? '').trim();
    const workoutDayId = typeof row.workout_day_id === 'string' ? row.workout_day_id : '';
    const date = dayDateMap.get(workoutDayId) ?? '';
    const exerciseGroupKey = canonicalExerciseId || exerciseId || exerciseName;
    const metricType = normalizeWorkoutMetricType(row.metric_type);
    const metricUnit = normalizeWorkoutMetricUnit(metricType, row.display_unit ?? null) ?? undefined;
    const weight = Number(row.weight) || 0;

    if (!exerciseGroupKey || !exerciseId || !entryId || !date) {
      return;
    }

    observations.push({
      exerciseGroupKey,
      exerciseId,
      exerciseName,
      date,
      entryId,
      createdAt: typeof row.created_at === 'string' ? row.created_at : undefined,
      updatedAt: typeof row.updated_at === 'string' ? row.updated_at : undefined,
      metricType,
      metricUnit,
      displayAmount: normalizeWorkoutMetricValue(metricType, Number(row.display_amount ?? weight)),
      sets: Number(row.sets) || 0,
      reps: Number(row.reps) || 0,
      weight,
    });
  });

  return observations.sort((a, b) =>
    a.date.localeCompare(b.date) ||
    (a.createdAt ?? '').localeCompare(b.createdAt ?? '') ||
    a.entryId.localeCompare(b.entryId),
  );
}

class WorkoutService {
  private readonly WORKOUTS_STORAGE_KEY = 'potok_workout_entries';
  private readonly MAX_REPS = 200;
  private readonly MAX_SETS = 50;
  private readonly MAX_VOLUME = 1000000;
  private schemaWarned = false;
  private metricTypeSchemaAvailable: boolean | null = null;
  private metricTypeFallbackWarned = false;

  private isSoftDeletedWorkoutEntry(entry: Pick<WorkoutEntry, 'deletedAt'> & { deleted_at?: string | null }): boolean {
    return Boolean(entry.deletedAt ?? entry.deleted_at ?? null);
  }

  private filterActiveWorkoutEntries(entries: WorkoutEntry[]): WorkoutEntry[] {
    return entries.filter((entry) => !this.isSoftDeletedWorkoutEntry(entry));
  }

  private markLocalWorkoutEntryDeleted(entries: WorkoutEntry[], entryId: string, userId?: string): WorkoutEntry[] {
    const deletedAt = new Date().toISOString();
    return entries.map((entry) =>
      entry.id === entryId && !this.isSoftDeletedWorkoutEntry(entry)
        ? { ...entry, deletedAt, deletedByUserId: userId ?? null, updated_at: deletedAt }
        : entry,
    );
  }

  private markLocalWorkoutEntriesDeletedForDay(entries: WorkoutEntry[], userId?: string): WorkoutEntry[] {
    const deletedAt = new Date().toISOString();
    return entries.map((entry) =>
      this.isSoftDeletedWorkoutEntry(entry)
        ? entry
        : { ...entry, deletedAt, deletedByUserId: userId ?? null, updated_at: deletedAt },
    );
  }

  private warnMetricTypeSchemaFallback() {
    if (this.metricTypeFallbackWarned) return;
    console.warn('[workoutService] metric_type column is not available yet; falling back to legacy weight save contract');
    this.metricTypeFallbackWarned = true;
  }

  private getCachedMetricTypeSchemaCapability(): boolean | null {
    if (this.metricTypeSchemaAvailable !== null) {
      return this.metricTypeSchemaAvailable;
    }

    try {
      const cached = readCachedMetricTypeSchemaCapability(
        localStorage.getItem(WORKOUT_METRIC_TYPE_SCHEMA_CACHE_KEY),
      );
      this.metricTypeSchemaAvailable = cached;
      return cached;
    } catch {
      return this.metricTypeSchemaAvailable;
    }
  }

  private persistMetricTypeSchemaCapability(available: boolean) {
    this.metricTypeSchemaAvailable = available;

    try {
      localStorage.setItem(
        WORKOUT_METRIC_TYPE_SCHEMA_CACHE_KEY,
        serializeMetricTypeSchemaCapability(available),
      );
    } catch {
      // ignore cache persistence failures
    }
  }

  private async upsertWorkoutEntriesWithMetricFallback(
    rows: WorkoutEntryWriteRow[],
    selectClause: string,
    table: WorkoutWriteTable,
  ): Promise<PersistedWorkoutEntryResult> {
    if (!supabase) {
      return { data: null, error: { message: 'Supabase не инициализирован' } };
    }
    const supabaseClient = supabase;

    const usesLegacyWrite = table === 'workout_entries' && this.getCachedMetricTypeSchemaCapability() === false;
    const writeRows = usesLegacyWrite ? stripMetricTypeFromLegacyWorkoutWriteRows(rows) : rows;

    const attempt = async (payload: typeof writeRows) =>
      await this.withRetry(async () =>
        await supabaseClient
          .from(table)
          .upsert(payload, { onConflict: 'workout_day_id,idempotency_key', ignoreDuplicates: true })
          .select(selectClause),
      );

    let result = await attempt(writeRows);
    if (!result.error) {
      if (table === 'workout_entries' && !usesLegacyWrite) {
        this.persistMetricTypeSchemaCapability(true);
      }
      return result;
    }

    if (table === 'workout_entries' && isMetricTypeSchemaCacheError(result.error) && this.getCachedMetricTypeSchemaCapability() !== false) {
      this.persistMetricTypeSchemaCapability(false);
      this.warnMetricTypeSchemaFallback();
      result = await attempt(stripMetricTypeFromLegacyWorkoutWriteRows(rows));
    }

    return result;
  }

  // A replay must acknowledge the original write, not overwrite a later edit or revive a deleted row.
  private async confirmWorkoutWrite(
    rows: WorkoutEntryWriteRow[],
    selectClause: string,
    customExerciseIds: string[],
    action: 'add' | 'repeat',
    table: WorkoutWriteTable,
  ): Promise<WorkoutEntry[]> {
    const keys = rows.map((row) => row.idempotency_key);
    const confirmsAll = (confirmed: any[] | null) => {
      const confirmedKeys = new Set((confirmed ?? []).map((row) => row.idempotency_key));
      return keys.every((key) => confirmedKeys.has(key));
    };
    const readConfirmation = () => supabase!
      .from(table)
      .select(selectClause)
      .eq('workout_day_id', rows[0].workout_day_id)
      .in('idempotency_key', keys);

    // Check an existing receipt first: the exercise could have been archived after the original commit.
    if (customExerciseIds.length > 0) {
      const receipt = await readConfirmation();
      if (receipt.error) throw receipt.error;
      if (confirmsAll(receipt.data)) return (receipt.data ?? []).map((entry) => this.mapWorkoutEntryRow(entry));
      const { data: exercises, error } = await supabase!.from('exercises')
        .select('id,name,is_custom,archived_at')
        .in('id', customExerciseIds)
        .eq('is_custom', true);
      if (error) throw error;
      if ((exercises ?? []).length !== customExerciseIds.length) {
        throw new WorkoutArchivedExerciseError('Выбранное упражнение больше недоступно.');
      }
      assertNoArchivedCustomExercises(exercises ?? [], action);
    }

    const { data, error } = await this.upsertWorkoutEntriesWithMetricFallback(rows, selectClause, table);
    if (error) throw new Error('Не удалось подтвердить сохранение. Попробуйте ещё раз.');
    if (confirmsAll(data)) return (data ?? []).map((entry) => this.mapWorkoutEntryRow(entry));

    const replay = await readConfirmation();
    if (replay.error || !confirmsAll(replay.data)) {
      throw new Error('Не удалось подтвердить сохранение. Попробуйте ещё раз.');
    }
    return (replay.data ?? []).map((entry) => this.mapWorkoutEntryRow(entry));
  }

  private async updateWorkoutEntryWithMetricFallback(
    entryId: string,
    patch: WorkoutEntryUpdatePatch,
    selectClause: string,
    expectedUpdatedAt?: string,
  ): Promise<{ data: any | null; error: { code?: string | null; message?: string | null; details?: string | null } | null }> {
    if (!supabase) {
      return { data: null, error: { message: 'Supabase не инициализирован' } };
    }
    const supabaseClient = supabase;

    const usesLegacyWrite = this.getCachedMetricTypeSchemaCapability() === false;
    const writePatch = usesLegacyWrite ? stripMetricTypeFromLegacyWorkoutUpdatePatch(patch) : patch;

    const attempt = async (payload: WorkoutEntryUpdatePatch) => {
      let request = supabaseClient.from('workout_entries').update(payload)
        .eq('id', entryId).is('deleted_at', null);
      if (expectedUpdatedAt) request = request.eq('updated_at', expectedUpdatedAt);
      return request.select(selectClause).maybeSingle();
    };

    let result = await attempt(writePatch);
    if (!result.error) {
      if (!usesLegacyWrite) {
        this.persistMetricTypeSchemaCapability(true);
      }
      return result;
    }

    if (isMetricTypeSchemaCacheError(result.error) && this.getCachedMetricTypeSchemaCapability() !== false) {
      this.persistMetricTypeSchemaCapability(false);
      this.warnMetricTypeSchemaFallback();
      result = await attempt(stripMetricTypeFromLegacyWorkoutUpdatePatch(patch));
    }

    return result;
  }

  private async withRetry<T>(fn: () => Promise<T>, attempts = 2, delayMs = 200): Promise<T> {
    let lastError: any;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        return await fn();
      } catch (error: any) {
        lastError = error;
        // Stop retrying for schema-related errors (missing table/column/index); return error payload for graceful fallback
        try {
          const { isSchemaError } = await import('./dbUtils');
          if (isSchemaError(error)) {
            if (!this.schemaWarned) {
              console.warn('[workoutService] Schema error detected — operations will degrade until migration is applied');
              this.schemaWarned = true;
            }
            return { data: null, error } as unknown as T;
          }
        } catch (e) {
          // ignore
        }
        if (attempt === attempts) break;
        await new Promise((resolve) => setTimeout(resolve, delayMs * attempt));
      }
    }
    throw lastError;
  }

  private async getSessionUserId(userId?: string): Promise<string> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован. Проверьте переменные окружения VITE_SUPABASE_URL и VITE_SUPABASE_ANON_KEY');
    }

    const { data, error } = await supabase.auth.getUser();
    if (error || !data?.user?.id) {
      throw new Error('Пользователь не авторизован');
    }

    if (userId && userId !== data.user.id) {
      throw new Error('Аккаунт изменился. Откройте дневник снова.');
    }

    return data.user.id;
  }

  private createWorkoutAddOperationId(): string {
    return `add-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  private buildIdempotencyKey(date: string, exerciseId: string, operationId: string, rowIndex: number): string {
    const safeExerciseId = exerciseId || 'unknown';
    const safeOperationId = operationId || 'unknown-operation';
    return `add:${date}:${safeOperationId}:${rowIndex}:${safeExerciseId}`;
  }

  private buildRepeatIdempotencyKey(targetDate: string, sourceEntryId: string, exerciseId: string, operationId: string): string {
    const safeSourceEntryId = sourceEntryId || 'unknown-source';
    const safeExerciseId = exerciseId || 'unknown-exercise';
    return `repeat:${targetDate}:${safeSourceEntryId}:${safeExerciseId}:${operationId}`;
  }

  private saveWorkoutsToLocalStorage(userId: string, date: string, entries: WorkoutEntry[]): void {
    if (!canAccessPrivateDeviceCache(userId)) return;
    try {
      const stored = localStorage.getItem(`${this.WORKOUTS_STORAGE_KEY}_${userId}`);
      const allEntries: Record<string, WorkoutEntry[]> = stored ? JSON.parse(stored) : {};
      const incomingIds = new Set(entries.map((entry) => entry.id));
      const preservedDeletedEntries = (allEntries[date] || [])
        .filter((entry) => this.isSoftDeletedWorkoutEntry(entry) && !incomingIds.has(entry.id));
      allEntries[date] = [...preservedDeletedEntries, ...entries];
      localStorage.setItem(`${this.WORKOUTS_STORAGE_KEY}_${userId}`, JSON.stringify(allEntries));
    } catch (error) {
      console.error('[workoutService] Error saving workouts to localStorage:', error);
    }
  }

  private getAllWorkoutsFromLocalStorage(userId: string, date: string): WorkoutEntry[] | null {
    if (!canAccessPrivateDeviceCache(userId)) return null;
    try {
      const stored = localStorage.getItem(`${this.WORKOUTS_STORAGE_KEY}_${userId}`);
      if (!stored) return null;
      const allEntries: Record<string, WorkoutEntry[]> = JSON.parse(stored);
      return allEntries[date] || null;
    } catch (error) {
      console.error('[workoutService] Error loading workouts from localStorage:', error);
      return null;
    }
  }

  private getWorkoutsFromLocalStorage(userId: string, date: string): WorkoutEntry[] | null {
    const entries = this.getAllWorkoutsFromLocalStorage(userId, date);
    return entries ? this.filterActiveWorkoutEntries(entries) : null;
  }

  private emitWorkoutsSynced(userId: string, date: string, entries: WorkoutEntry[]): void {
    try {
      window.dispatchEvent(new CustomEvent('workouts-synced', { detail: { userId, date, entries } }));
    } catch {
      // ignore if window is not available
    }
  }

  private updateLocalWorkoutEntries(userId: string, date: string, updater: (entries: WorkoutEntry[]) => WorkoutEntry[]): WorkoutEntry[] {
    const current = this.getAllWorkoutsFromLocalStorage(userId, date) || [];
    const next = updater(current);
    this.saveWorkoutsToLocalStorage(userId, date, next);
    const activeEntries = this.filterActiveWorkoutEntries(next);
    this.emitWorkoutsSynced(userId, date, activeEntries);
    return activeEntries;
  }

  private mapWorkoutEntryRow(entry: any): WorkoutEntry {
    const metricType = normalizeWorkoutMetricType(entry.metric_type);
    const metricValue = normalizeWorkoutMetricValue(metricType, Number(entry.weight) || 0);
    const metricUnit = normalizeWorkoutMetricUnit(metricType, entry.display_unit ?? entry.base_unit ?? null) ?? undefined;
    const exerciseNameSnapshot = typeof entry.exercise_name_snapshot === 'string' && entry.exercise_name_snapshot.trim()
      ? entry.exercise_name_snapshot.trim()
      : null;
    const exerciseCategoryIdSnapshot = typeof entry.exercise_category_id_snapshot === 'string' && entry.exercise_category_id_snapshot.trim()
      ? entry.exercise_category_id_snapshot.trim()
      : null;
    const exerciseCategoryNameSnapshot = typeof entry.exercise_category_name_snapshot === 'string' && entry.exercise_category_name_snapshot.trim()
      ? entry.exercise_category_name_snapshot.trim()
      : null;
    const canonicalExerciseIdSnapshot = typeof entry.canonical_exercise_id_snapshot === 'string' && entry.canonical_exercise_id_snapshot.trim()
      ? entry.canonical_exercise_id_snapshot.trim()
      : null;
    const primaryMusclesSnapshot = Array.isArray(entry.primary_muscles_snapshot)
      ? entry.primary_muscles_snapshot.filter((value: unknown): value is string => typeof value === 'string' && value.trim() !== '')
      : [];
    const secondaryMusclesSnapshot = Array.isArray(entry.secondary_muscles_snapshot)
      ? entry.secondary_muscles_snapshot.filter((value: unknown): value is string => typeof value === 'string' && value.trim() !== '')
      : [];
    const musclesSnapshot = Array.isArray(entry.muscles_snapshot)
      ? entry.muscles_snapshot
          .map((item: any) => ({
            key: typeof item?.key === 'string' ? item.key : '',
            label: typeof item?.label === 'string' ? item.label : '',
            source: item?.source === 'secondary' ? 'secondary' : item?.source === 'custom' ? 'custom' : 'primary',
          }))
          .filter((item: WorkoutEntryMuscleSnapshot) => item.key !== '')
      : [];
    const liveExercise = Array.isArray(entry.exercise) ? entry.exercise[0] : entry.exercise;
    const exerciseName = exerciseNameSnapshot ?? liveExercise?.name;
    const exerciseCategoryId = exerciseCategoryIdSnapshot ?? liveExercise?.category_id ?? '';
    const exerciseCategoryName = exerciseCategoryNameSnapshot ?? liveExercise?.category?.name;
    // The catalog mapping supersedes stale IDs used before consolidation.
    // User exercises and unavailable catalog links remain under their own IDs.
    const progressExerciseId = liveExercise?.is_custom === false
      ? toUuidSnapshot(liveExercise.canonical_exercise_id) ?? entry.exercise_id
      : entry.exercise_id;
    return {
      id: entry.id,
      workout_day_id: entry.workout_day_id,
      exercise_id: entry.exercise_id,
      canonical_exercise_id: progressExerciseId ?? null,
      exercise_name_snapshot: exerciseNameSnapshot,
      exercise_category_id_snapshot: exerciseCategoryIdSnapshot,
      exercise_category_name_snapshot: exerciseCategoryNameSnapshot,
      canonical_exercise_id_snapshot: canonicalExerciseIdSnapshot,
      primary_muscles_snapshot: primaryMusclesSnapshot,
      secondary_muscles_snapshot: secondaryMusclesSnapshot,
      muscles_snapshot: musclesSnapshot,
      metricType,
      metricUnit,
      sets: Number(entry.sets) || 0,
      reps: Number(entry.reps) || 0,
      weight: metricValue,
      baseUnit: entry.base_unit ?? getWorkoutMetricUnit(metricType, metricUnit) ?? 'кг',
      displayUnit: metricUnit,
      displayAmount: normalizeWorkoutMetricValue(metricType, Number(entry.display_amount ?? entry.weight ?? 0)),
      idempotencyKey: entry.idempotency_key ?? undefined,
      deletedAt: entry.deleted_at ?? null,
      deletedByUserId: entry.deleted_by_user_id ?? null,
      created_at: entry.created_at,
      updated_at: entry.updated_at,
      exercise: liveExercise || exerciseName
        ? {
            ...(liveExercise ?? {}),
            id: liveExercise?.id ?? entry.exercise_id,
            name: exerciseName ?? 'Неизвестное упражнение',
            category_id: exerciseCategoryId,
            is_custom: liveExercise?.is_custom ?? false,
            canonical_exercise_id: progressExerciseId ?? null,
            primary_muscles: primaryMusclesSnapshot.length > 0 ? primaryMusclesSnapshot : liveExercise?.primary_muscles,
            secondary_muscles: secondaryMusclesSnapshot.length > 0 ? secondaryMusclesSnapshot : liveExercise?.secondary_muscles,
            category: liveExercise?.category ?? (exerciseCategoryName
              ? { id: exerciseCategoryId, name: exerciseCategoryName, order: 0 }
              : undefined),
            muscles: liveExercise?.exercise_muscles?.map((em: any) => em.muscle).filter(Boolean) || [],
          }
        : undefined,
      workout_day: entry.workout_day,
    };
  }

  private assertEntryNumbers(entry: { sets?: number; reps?: number; weight?: number; metricType?: WorkoutMetricType; metricUnit?: WorkoutMetricUnit }): void {
    const { sets, reps, weight } = entry;
    if (sets !== undefined && (!Number.isFinite(sets) || sets < 1)) {
      throw new Error('[workoutService] Invalid sets value');
    }
    if (reps !== undefined && (!Number.isFinite(reps) || reps < 0)) {
      throw new Error('[workoutService] Invalid reps value');
    }
    if (weight !== undefined && (!Number.isFinite(weight) || weight < 0)) {
      throw new Error('[workoutService] Invalid weight value');
    }
    if (sets !== undefined && sets > this.MAX_SETS) {
      throw new Error('[workoutService] Suspicious sets value');
    }
    if (reps !== undefined && reps > this.MAX_REPS) {
      throw new Error('[workoutService] Suspicious reps value');
    }
    if (weight !== undefined && exceedsWorkoutMetricLimit(entry.metricType, weight, entry.metricUnit)) {
      throw new Error('[workoutService] Suspicious weight value');
    }
  }

  private buildTrainingDayContext(date: string, entries: WorkoutEntry[], goals?: Awaited<ReturnType<typeof goalService.getUserGoal>>): TrainingDayContext {
    const totals = aggregateWorkoutEntries(entries);

    return {
      date,
      totals: {
        volume: totals.volume,
        sets: totals.sets,
        reps: totals.reps,
        exercises: totals.exercises,
      },
      exercises: entries.map((entry) => ({
        canonical_exercise_id: entry.canonical_exercise_id ?? entry.exercise?.canonical_exercise_id ?? entry.exercise_id,
        movement_pattern: entry.exercise?.movement_pattern ?? null,
        energy_system: entry.exercise?.energy_system ?? null,
        sets: entry.sets,
        reps: entry.reps,
        weight: entry.weight,
        volume: calculateVolume(entry.sets, entry.reps, entry.weight),
        muscles: entry.exercise?.muscles?.map((m) => m.name) || [],
      })),
      goals: goals ? {
        calories: goals.calories,
        protein: goals.protein,
        fat: goals.fat,
        carbs: goals.carbs,
      } : null,
    };
  }

  async closeDay(userId: string, date: string): Promise<void> {
    const entries = await this.getWorkoutEntries(userId, date);
    const goals = await goalService.getUserGoal(userId);
    const periodEnd = date;
    const periodStart = new Date(new Date(date).getTime() - 29 * 86400000).toISOString().split('T')[0];
    const userState = await userStateService.buildState(userId, { fromDate: periodStart, toDate: periodEnd });
    const context = {
      ...this.buildTrainingDayContext(date, entries, goals),
      user_state: (userState ?? {}) as unknown as Record<string, unknown>,
    };
    await aiTrainingPlansService.queueTrainingPlan(userId, context);

    await coachRuntime.handleUserEvent(
      {
        type: 'WorkoutCompleted',
        timestamp: new Date().toISOString(),
        payload: { date, entries: entries.length },
        confidence: 0.8,
        safetyClass: 'normal',
        trustImpact: 1,
      },
      {
        screen: 'Today',
        userMode: 'Manual',
        subscriptionState: 'Free',
      }
    );
  }
  /**
   * Получить или создать день тренировки
   */
  async getOrCreateWorkoutDay(userId: string, date: string): Promise<WorkoutDay> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован. Проверьте переменные окружения VITE_SUPABASE_URL и VITE_SUPABASE_ANON_KEY');
    }

    const sessionUserId = await this.getSessionUserId(userId);
    const supabaseClient = supabase!;

    // UPSERT (user_id, date) — устраняет гонки при создании дня
    const { data: newDay, error: createError } = await this.withRetry(async () =>
      await supabaseClient
        .from('workout_days')
        .upsert(
          {
            user_id: sessionUserId,
            date: date,
          },
          { onConflict: 'user_id,date' }
        )
        .select('*')
        .single()
    );

    if (createError || !newDay) {
      const errorMessage = createError?.message || 'Ошибка создания дня тренировки';
      console.error('[workoutService] Error creating workout day:', createError);

      try {
        const { isSchemaError } = await import('./dbUtils');
        if (createError && isSchemaError(createError)) {
          if (!this.schemaWarned) {
            console.warn('[workoutService] Schema error while creating workout day — falling back to local-only mode');
            this.schemaWarned = true;
          }
          return { id: `local-${date}`, user_id: sessionUserId, date } as unknown as WorkoutDay;
        }
      } catch (e) {
        // ignore import errors
      }

      if (createError?.code === '42501' || errorMessage.includes('row-level security')) {
        throw new Error('Ошибка доступа: обновите RLS политики в Supabase SQL Editor. Выполните команды из файла supabase/workout_schema.sql (строки 135-145)');
      }

      throw new Error(errorMessage);
    }

    return newDay;
  }

  async getWorkoutDay(userId: string, date: string): Promise<WorkoutDay | null> {
    if (!supabase) {
      return null;
    }

    const sessionUserId = await this.getSessionUserId(userId);

    const { data, error } = await supabase
      .from('workout_days')
      .select('*')
      .eq('user_id', sessionUserId)
      .eq('date', date)
      .maybeSingle();

    if (error) throw error;

    return data ?? null;
  }

  async getOrCreatePersistedWorkoutDay(userId: string, date: string): Promise<WorkoutDay> {
    const workoutDay = await this.getOrCreateWorkoutDay(userId, date);
    if (!workoutDay?.id || String(workoutDay.id).startsWith('local-')) {
      throw new Error('Не удалось сохранить день тренировки. Попробуйте ещё раз.');
    }
    return workoutDay;
  }

  /**
   * Получить все записи тренировки за день
   */
  async getWorkoutEntries(userId: string, date: string): Promise<WorkoutEntry[]> {
    // Приоритет: localStorage для мгновенного UI
    const local = this.getWorkoutsFromLocalStorage(userId, date);
    if (local) {
      // Фоновая синхронизация с Supabase
      void this.getWorkoutEntriesFromSupabase(userId, date).catch(() => undefined);
      return local;
    }

    return this.getWorkoutEntriesFromSupabase(userId, date);
  }

  async getWorkoutEntriesPersisted(userId: string, date: string): Promise<WorkoutEntry[]> {
    return this.getWorkoutEntriesFromSupabase(userId, date);
  }

  private async getWorkoutHistoryDaysPaginated(userId: string, fromDate: string, toDate: string) {
    if (!supabase) return [];
    const client = supabase;
    const { data, error } = await readWorkoutHistoryPages<{ id: string; date: string }>((afterId) => {
      const query = client.from('workout_days')
        .select('id, date')
        .eq('user_id', userId)
        .gte('date', fromDate)
        .lte('date', toDate)
        .order('id', { ascending: true })
        .limit(WORKOUT_HISTORY_PAGE_SIZE);
      return afterId === null ? query : query.gt('id', afterId);
    });
    if (error) throw error;
    return data ?? [];
  }

  async getWorkoutHistoryDays(
    userId: string,
    fromDate: string,
    toDate: string,
  ): Promise<WorkoutHistoryDaySummary[]> {
    if (!supabase) {
      console.warn('[workoutService] Supabase not available, history day summaries require persisted source');
      return [];
    }

    const sessionUserId = await this.getSessionUserId(userId);

    const workoutDays = await this.getWorkoutHistoryDaysPaginated(sessionUserId, fromDate, toDate);

    const dayIds = (workoutDays || []).map((day) => day.id).filter(Boolean);
    if (dayIds.length === 0) {
      return [];
    }

    const dayDateMap = new Map<string, string>(
      (workoutDays || [])
        .filter((day): day is { id: string; date: string } => Boolean(day?.id && day?.date))
        .map((day) => [day.id, day.date]),
    );

    const client = supabase;
    const { data: entryRows, error: entriesError } = await readWorkoutHistoryEntryBatches<{
      id: string; workout_day_id: string; exercise_id: string | null; sets: number; reps: number; weight: number;
    }>(dayIds, (batch, afterId) => {
      const query = client.from('workout_entries')
        .select('id, workout_day_id, exercise_id, sets, reps, weight')
        .in('workout_day_id', batch)
        .is('deleted_at', null)
        .order('id', { ascending: true })
        .limit(WORKOUT_HISTORY_PAGE_SIZE);
      return afterId === null ? query : query.gt('id', afterId);
    });

    if (entriesError) throw entriesError;

    const aggregateRows: WorkoutHistoryAggregateRow[] = (entryRows || [])
      .map((row: any) => ({
        workout_day_id: row.workout_day_id,
        date: dayDateMap.get(row.workout_day_id) || '',
        exercise_id: row.exercise_id,
        sets: Number(row.sets) || 0,
        reps: Number(row.reps) || 0,
        weight: Number(row.weight) || 0,
      }))
      .filter((row) => row.date !== '');

    return buildWorkoutHistoryDaySummaries(aggregateRows);
  }

  async getWorkoutProgressObservations(
    userId: string,
    fromDate: string,
    toDate: string,
  ): Promise<WorkoutProgressObservation[]> {
    if (!supabase) {
      console.warn('[workoutService] Supabase not available, workout progress observations require persisted source');
      return [];
    }
    const supabaseClient = supabase;

    const sessionUserId = await this.getSessionUserId(userId);

    const workoutDays = await this.getWorkoutHistoryDaysPaginated(sessionUserId, fromDate, toDate);

    const dayIds = (workoutDays || []).map((day) => day.id).filter(Boolean);
    if (dayIds.length === 0) {
      return [];
    }

    const dayDateMap = new Map<string, string>(
      (workoutDays || [])
        .filter((day): day is { id: string; date: string } => Boolean(day?.id && day?.date))
        .map((day) => [day.id, day.date]),
    );

    const attempt = (metricSchemaAvailable: boolean) =>
      readWorkoutHistoryEntryBatches<WorkoutProgressObservationRow>(dayIds, (batch, afterId) => {
        const query = supabaseClient.from('workout_entries')
          .select(getWorkoutProgressObservationsSelectClause(metricSchemaAvailable))
          .in('workout_day_id', batch)
          .is('deleted_at', null)
          .order('id', { ascending: true })
          .limit(WORKOUT_HISTORY_PAGE_SIZE);
        return (afterId === null ? query : query.gt('id', afterId))
          .overrideTypes<WorkoutProgressObservationRow[], { merge: false }>();
      });

    const usesLegacyRead = this.getCachedMetricTypeSchemaCapability() === false;
    let result = await attempt(!usesLegacyRead);

    if (result.error && isWorkoutMetricReadSchemaError(result.error) && this.getCachedMetricTypeSchemaCapability() !== false) {
      this.persistMetricTypeSchemaCapability(false);
      this.warnMetricTypeSchemaFallback();
      result = await attempt(false);
    } else if (!result.error && !usesLegacyRead) {
      this.persistMetricTypeSchemaCapability(true);
    }

    if (result.error) throw result.error;

    const rows = Array.isArray(result.data) ? (result.data as WorkoutProgressObservationRow[]) : [];
    return buildWorkoutProgressObservations(rows, dayDateMap);
  }

  async getStandardWorkoutProgressGroupId(exerciseId: string): Promise<string | null> {
    if (!supabase || !toUuidSnapshot(exerciseId)) return null;

    // Read the original standard row by exact ID, including old duplicate rows.
    // The catalog's canonical-only view hides those IDs; names and media IDs are not identity.
    const { data, error } = await supabase.from('exercises')
      .select('canonical_exercise_id')
      .eq('id', exerciseId)
      .eq('is_custom', false)
      .is('created_by_user_id', null)
      .maybeSingle();
    if (error) {
      // Older compatible schemas have no catalog identity and use the exact URL ID.
      if ((error.code === '42703' || error.code === 'PGRST204') && /canonical_exercise_id/i.test(error.message)) return null;
      throw error;
    }
    return toUuidSnapshot(data?.canonical_exercise_id);
  }

  async getWorkoutProgressEntryDetails(
    userId: string,
    fromDate: string,
    toDate: string,
  ): Promise<WorkoutEntry[]> {
    if (!supabase) {
      console.warn('[workoutService] Supabase not available, workout progress entry details require persisted source');
      return [];
    }
    const supabaseClient = supabase;

    const sessionUserId = await this.getSessionUserId(userId);

    const workoutDays = await this.getWorkoutHistoryDaysPaginated(sessionUserId, fromDate, toDate);

    const dayIds = (workoutDays || []).map((day) => day.id).filter(Boolean);
    if (dayIds.length === 0) {
      return [];
    }

    const attempt = (metricSchemaAvailable: boolean) =>
      readWorkoutHistoryEntryBatches<{ id: string; created_at?: string | null }>(dayIds, (batch, afterId) => {
        const query = supabaseClient.from('workout_entries')
          .select(getWorkoutProgressEntryDetailsSelectClause(metricSchemaAvailable))
          .in('workout_day_id', batch)
          .is('deleted_at', null)
          .order('id', { ascending: true })
          .limit(WORKOUT_HISTORY_PAGE_SIZE);
        return (afterId === null ? query : query.gt('id', afterId))
          .overrideTypes<{ id: string; created_at?: string | null }[], { merge: false }>();
      });

    const usesLegacyRead = this.getCachedMetricTypeSchemaCapability() === false;
    let result = await attempt(!usesLegacyRead);

    if (result.error && isWorkoutMetricReadSchemaError(result.error) && this.getCachedMetricTypeSchemaCapability() !== false) {
      this.persistMetricTypeSchemaCapability(false);
      this.warnMetricTypeSchemaFallback();
      result = await attempt(false);
    } else if (!result.error && !usesLegacyRead) {
      this.persistMetricTypeSchemaCapability(true);
    }

    if (result.error) throw result.error;

    return (result.data ?? [])
      .sort((left, right) => (left.created_at ?? '').localeCompare(right.created_at ?? '') || left.id.localeCompare(right.id))
      .map((entry) => this.mapWorkoutEntryRow(entry));
  }

  private async getWorkoutEntriesFromSupabase(userId: string, date: string): Promise<WorkoutEntry[]> {
    if (!supabase) {
      return this.getWorkoutsFromLocalStorage(userId, date) ?? [];
    }

    const sessionUserId = await this.getSessionUserId(userId);

    const { data: workoutDay, error: dayError } = await supabase
      .from('workout_days')
      .select('id')
      .eq('user_id', sessionUserId)
      .eq('date', date)
      .maybeSingle();

    if (dayError) throw dayError;

    if (!workoutDay?.id) {
      return [];
    }

    const { data, error } = await supabase
      .from('workout_entries')
      .select(`
        *,
        exercise:exercises(
          *,
          category:exercise_categories(*),
          exercise_muscles(
            muscle:muscles(*)
          )
        ),
        workout_day:workout_days(*)
      `)
      .eq('workout_day_id', workoutDay.id)
      .is('deleted_at', null)
      .order('created_at', { ascending: true });

    if (error) throw error;

    // Преобразуем данные
    const entries: WorkoutEntry[] = (data || []).map((entry: any) => this.mapWorkoutEntryRow(entry));

    this.saveWorkoutsToLocalStorage(sessionUserId, date, entries);

    return entries;
  }

  async getWorkoutPlannedEntries(userId: string, date: string): Promise<WorkoutEntry[]> {
    if (!supabase) return [];
    const day = await this.getWorkoutDay(userId, date);
    if (!day) return [];
    const { data, error } = await supabase.from('workout_planned_entries')
      .select(WORKOUT_DAY_ENTRIES_SELECT).eq('workout_day_id', day.id)
      .is('deleted_at', null).is('completed_at', null)
      .order('created_at', { ascending: true }).order('id', { ascending: true });
    if (error) throw error;
    return (data ?? []).map((entry) => this.mapWorkoutEntryRow(entry));
  }

  async changePlannedWorkoutEntry(
    userId: string,
    date: string,
    entry: WorkoutEntry,
    updates: { sets?: number; reps?: number; weight?: number; metricType?: WorkoutMetricType; metricUnit?: WorkoutMetricUnit } | null,
  ): Promise<void> {
    if (!supabase || !entry.updated_at) throw new Error('Не удалось проверить версию плана.');
    const day = await this.getWorkoutDay(userId, date);
    if (!day || day.id !== entry.workout_day_id) throw new WorkoutPlanChangedError('План изменился. Обновите день.');
    if (updates) this.assertEntryNumbers(updates);
    const patch = updates
      ? buildWorkoutEntryUpdatePatch(updates)
      : { deleted_at: new Date().toISOString(), deleted_by_user_id: userId };
    const { data, error } = await supabase.from('workout_planned_entries').update(patch)
      .eq('workout_day_id', day.id).eq('id', entry.id).eq('updated_at', entry.updated_at)
      .is('deleted_at', null).is('completed_at', null).select('id').maybeSingle();
    if (error) throw error;
    if (!data) throw new WorkoutPlanChangedError('План уже изменён. Обновите день.');
  }

  async completeWorkoutPlan(userId: string, date: string, entries: WorkoutPlanItemVersion[], timeZone: string): Promise<void> {
    if (!supabase) throw new Error('Нет соединения с сервером.');
    await this.getSessionUserId(userId);
    const { data, error } = await supabase.rpc('complete_workout_plan_v1', {
      p_date: date, p_time_zone: timeZone, p_entries: entries,
    });
    if (error && ['40001', 'P0002'].includes(error.code)) {
      throw new WorkoutPlanChangedError('План изменился на другом устройстве. Проверьте обновлённый список.');
    }
    if (error || data !== entries.length) throw new Error('Выполнение не подтверждено. Можно повторить без дублей.');
    // Invalidate only the facts cache, not the separate plan receipts.
    try {
      const storageKey = `${this.WORKOUTS_STORAGE_KEY}_${userId}`;
      const cached = JSON.parse(localStorage.getItem(storageKey) ?? '{}');
      delete cached[date];
      localStorage.setItem(storageKey, JSON.stringify(cached));
    } catch { /* Do not turn a confirmed write into an error. */ }
    this.emitWorkoutsSynced(userId, date, []);
  }

  /**
   * Добавить упражнения в тренировку
   */
  async addExercisesToWorkout(
    userId: string,
    date: string,
    exercises: SelectedExercise[],
    options: WorkoutAddOptions = {},
  ): Promise<WorkoutEntry[]> {
    assertNoArchivedCustomExercises(exercises.map((item) => item.exercise), 'add');

    const operationId = options.operationId || this.createWorkoutAddOperationId();
    const kind = options.writeKind ?? 'fact';
    if (exercises.length === 0) throw new Error('Не выбраны упражнения.');
    if (!supabase) {
      if (kind === 'plan') throw new Error('Нет соединения с сервером для сохранения плана.');
      const localExisting = this.getWorkoutsFromLocalStorage(userId, date) || [];
      const withKeys = exercises.map((ex, index) => {
        const metricType = normalizeWorkoutMetricType(ex.metricType);
        const metricValue = normalizeWorkoutMetricValue(metricType, ex.weight);
        this.assertEntryNumbers({ sets: ex.sets, reps: ex.reps, weight: metricValue, metricType, metricUnit: ex.metricUnit });
        const key = this.buildIdempotencyKey(date, ex.exercise.id, operationId, index);
        const displayUnit = normalizeWorkoutMetricUnit(metricType, ex.metricUnit) ?? undefined;
        const displayAmount = metricValue;
        const baseWeight = metricType === 'weight'
          ? convertWeightToKg(displayAmount, 'кг')
          : metricValue;
        const existing = localExisting.find((entry) => entry.idempotencyKey === key);
        const snapshot = buildWorkoutEntrySnapshotFields(ex.exercise);
        return {
          id: existing?.id || `local-${key}`,
          workout_day_id: existing?.workout_day_id || `local-${date}`,
          exercise_id: ex.exercise.id,
          canonical_exercise_id: snapshot.canonical_exercise_id_snapshot,
          exercise_name_snapshot: snapshot.exercise_name_snapshot,
          exercise_category_id_snapshot: snapshot.exercise_category_id_snapshot,
          exercise_category_name_snapshot: snapshot.exercise_category_name_snapshot,
          canonical_exercise_id_snapshot: snapshot.canonical_exercise_id_snapshot,
          primary_muscles_snapshot: snapshot.primary_muscles_snapshot,
          secondary_muscles_snapshot: snapshot.secondary_muscles_snapshot,
          muscles_snapshot: snapshot.muscles_snapshot,
          metricType,
          metricUnit: displayUnit,
          sets: ex.sets,
          reps: ex.reps,
          weight: baseWeight,
          baseUnit: displayUnit,
          displayUnit,
          displayAmount,
          idempotencyKey: key,
          exercise: ex.exercise,
        } as WorkoutEntry;
      });

      const merged = [...localExisting];
      withKeys.forEach((entry) => {
        const index = merged.findIndex((e) => e.idempotencyKey === entry.idempotencyKey);
        if (index >= 0) {
          merged[index] = entry;
        } else {
          merged.push(entry);
        }
      });
      this.saveWorkoutsToLocalStorage(userId, date, merged);

      return merged;
    }
    const workoutDay = await this.getOrCreatePersistedWorkoutDay(userId, date);

    // Создаем записи (UUID для каждой записи сгенерируется в БД через DEFAULT gen_random_uuid())
    exercises.forEach((ex) => {
      const metricType = normalizeWorkoutMetricType(ex.metricType);
      this.assertEntryNumbers({ sets: ex.sets, reps: ex.reps, weight: normalizeWorkoutMetricValue(metricType, ex.weight), metricType, metricUnit: ex.metricUnit });
    });

    const entries = exercises.map((ex, index) => {
      const metricType = normalizeWorkoutMetricType(ex.metricType);
      const metricValue = normalizeWorkoutMetricValue(metricType, ex.weight);
      const metricUnit = normalizeWorkoutMetricUnit(metricType, ex.metricUnit) ?? null;
      const snapshot = buildWorkoutEntrySnapshotFields(ex.exercise);
      return {
        workout_day_id: workoutDay.id,
        exercise_id: ex.exercise.id,
        metric_type: metricType,
        sets: ex.sets,
        reps: ex.reps,
        weight: metricType === 'weight' ? convertWeightToKg(metricValue, 'кг') : metricValue,
        base_unit: metricUnit,
        display_unit: metricUnit,
        display_amount: metricValue,
        idempotency_key: this.buildIdempotencyKey(date, ex.exercise.id, operationId, index),
        ...snapshot,
      };
    });
    const totalVolume = entries.reduce((sum, entry) => sum + getStrengthVolume(entry), 0);
    if (totalVolume > this.MAX_VOLUME) {
      throw new Error('[workoutService] Suspicious volume spike');
    }

    const workoutEntries = await this.confirmWorkoutWrite(entries, `
        *,
        exercise:exercises(
          *, category:exercise_categories(*), exercise_muscles(muscle:muscles(*))
        )
      `, [...new Set(exercises.filter((item) => item.exercise.is_custom).map((item) => item.exercise.id))], 'add', workoutWriteTable(kind));
    if (kind === 'plan') return workoutEntries;

    this.updateLocalWorkoutEntries(userId, date, (current) => {
      const confirmedKeys = new Set(workoutEntries.map((entry) => entry.idempotencyKey));
      return [...current.filter((entry) => !confirmedKeys.has(entry.idempotencyKey)), ...workoutEntries];
    });

    void aiTrainingPlansService.markTrainingPlanOutdated(userId, workoutDay.date).catch((error) => {
      console.error('[workoutService] Error marking AI training plan outdated:', error);
    });

    return workoutEntries;
  }

  async copyWorkoutEntriesToDate(
    userId: string,
    sourceDate: string,
    targetDate: string,
    exerciseIds: string[],
    options: WorkoutAddOptions & { sourceEntries?: WorkoutEntry[] } = {},
  ): Promise<WorkoutEntry[]> {
    const selectedExerciseIds = new Set(exerciseIds.filter(Boolean));
    if (selectedExerciseIds.size === 0) {
      throw new Error('Не выбраны упражнения для повторения');
    }

    const sourceEntries = options.sourceEntries ?? await this.getWorkoutEntriesPersisted(userId, sourceDate);

    const entriesToCopy = sourceEntries.filter((entry) => selectedExerciseIds.has(entry.exercise_id));
    if (entriesToCopy.length === 0) {
      throw new Error('Не удалось найти выбранные упражнения в исходной тренировке');
    }
    assertNoArchivedCustomExercises(entriesToCopy.map((entry) => entry.exercise), 'repeat');

    const operationId = options.operationId ?? this.createWorkoutAddOperationId();

    const kind = options.writeKind ?? 'fact';
    if (!supabase) {
      if (kind === 'plan') throw new Error('Нет соединения с сервером для сохранения плана.');
      const existingTargetEntries = this.getWorkoutsFromLocalStorage(userId, targetDate) || [];
      const copiedEntries = entriesToCopy.map((entry, index) => ({
        ...entry,
        id: `local-repeat-${operationId}-${index}`,
        workout_day_id: `local-${targetDate}`,
        idempotencyKey: this.buildRepeatIdempotencyKey(targetDate, entry.id, entry.exercise_id, operationId),
      }));
      const keys = new Set(existingTargetEntries.map((entry) => entry.idempotencyKey));
      const nextEntries = [...existingTargetEntries, ...copiedEntries.filter((entry) => !keys.has(entry.idempotencyKey))];
      this.saveWorkoutsToLocalStorage(userId, targetDate, nextEntries);
      this.emitWorkoutsSynced(userId, targetDate, nextEntries);
      return nextEntries;
    }

    const workoutDay = await this.getOrCreatePersistedWorkoutDay(userId, targetDate);
    const rows = entriesToCopy.map((entry) => {
      const metricType = normalizeWorkoutMetricType(entry.metricType);
      const displayAmount = normalizeWorkoutMetricValue(metricType, entry.displayAmount ?? entry.weight);
      const displayUnit = normalizeWorkoutMetricUnit(metricType, entry.metricUnit ?? entry.displayUnit ?? null) ?? null;
      const fallbackSnapshot = (
        (entry.primary_muscles_snapshot?.length ?? 0) > 0 ||
        (entry.secondary_muscles_snapshot?.length ?? 0) > 0 ||
        (entry.muscles_snapshot?.length ?? 0) > 0 ||
        !entry.exercise
      )
        ? null
        : buildWorkoutEntrySnapshotFields(entry.exercise);
      return {
        workout_day_id: workoutDay.id,
        exercise_id: entry.exercise_id,
        metric_type: metricType,
        sets: entry.sets,
        reps: entry.reps,
        weight: metricType === 'weight' ? convertWeightToKg(displayAmount, 'кг') : displayAmount,
        base_unit: displayUnit,
        display_unit: displayUnit,
        display_amount: displayAmount,
        idempotency_key: this.buildRepeatIdempotencyKey(targetDate, entry.id, entry.exercise_id, operationId),
        exercise_name_snapshot: entry.exercise_name_snapshot ?? fallbackSnapshot?.exercise_name_snapshot ?? entry.exercise?.name ?? null,
        exercise_category_id_snapshot: entry.exercise_category_id_snapshot ?? fallbackSnapshot?.exercise_category_id_snapshot ?? toUuidSnapshot(entry.exercise?.category_id),
        exercise_category_name_snapshot: entry.exercise_category_name_snapshot ?? fallbackSnapshot?.exercise_category_name_snapshot ?? entry.exercise?.category?.name ?? null,
        canonical_exercise_id_snapshot: entry.canonical_exercise_id_snapshot ?? fallbackSnapshot?.canonical_exercise_id_snapshot ?? toUuidSnapshot(entry.canonical_exercise_id ?? entry.exercise?.canonical_exercise_id),
        primary_muscles_snapshot: entry.primary_muscles_snapshot ?? fallbackSnapshot?.primary_muscles_snapshot ?? [],
        secondary_muscles_snapshot: entry.secondary_muscles_snapshot ?? fallbackSnapshot?.secondary_muscles_snapshot ?? [],
        muscles_snapshot: entry.muscles_snapshot ?? fallbackSnapshot?.muscles_snapshot ?? [],
      };
    });

    const totalVolume = rows.reduce((sum, row) => sum + getStrengthVolume(row), 0);
    if (totalVolume > this.MAX_VOLUME) {
      throw new Error('[workoutService] Suspicious volume spike');
    }

    const confirmed = await this.confirmWorkoutWrite(rows, `
        *,
        exercise:exercises(
          *, category:exercise_categories(*), exercise_muscles(muscle:muscles(*))
        ),
        workout_day:workout_days(*)
      `, [...new Set(entriesToCopy.filter((entry) => entry.exercise?.is_custom).map((entry) => entry.exercise_id))], 'repeat', workoutWriteTable(kind));
    if (kind === 'plan') return confirmed;
    const targetEntries = this.updateLocalWorkoutEntries(userId, targetDate, (current) => {
      const confirmedKeys = new Set(confirmed.map((entry) => entry.idempotencyKey));
      return [...current.filter((entry) => !confirmedKeys.has(entry.idempotencyKey)), ...confirmed];
    });
    void aiTrainingPlansService.markTrainingPlanOutdated(userId, targetDate).catch((error) => {
      console.error('[workoutService] Error marking AI training plan outdated:', error);
    });

    return targetEntries;
  }

  /**
   * Обновить запись тренировки
   */
  async updateWorkoutEntry(
    entryId: string,
    updates: { sets?: number; reps?: number; weight?: number; metricType?: WorkoutMetricType; metricUnit?: WorkoutMetricUnit },
    expectedUpdatedAt?: string,
    context?: { userId?: string; date?: string }
  ): Promise<WorkoutEntry> {
    if (!supabase) {
      if (context?.userId && context?.date) {
        const localEntries = this.getWorkoutsFromLocalStorage(context.userId, context.date) || [];
        const currentEntry = localEntries.find((entry) => entry.id === entryId);
        if (!currentEntry) {
          throw new Error('Запись тренировки не найдена');
        }
        const mergedEntry: WorkoutEntry = {
          ...currentEntry,
          metricType: normalizeWorkoutMetricType(updates.metricType ?? currentEntry.metricType),
          metricUnit: normalizeWorkoutMetricUnit(
            normalizeWorkoutMetricType(updates.metricType ?? currentEntry.metricType),
            updates.metricUnit ?? currentEntry.metricUnit ?? currentEntry.displayUnit ?? null,
          ) || undefined,
          sets: updates.sets ?? currentEntry.sets,
          reps: updates.reps ?? currentEntry.reps,
          weight: normalizeWorkoutMetricValue(
            normalizeWorkoutMetricType(updates.metricType ?? currentEntry.metricType),
            updates.weight ?? currentEntry.weight,
          ),
          displayAmount: normalizeWorkoutMetricValue(
            normalizeWorkoutMetricType(updates.metricType ?? currentEntry.metricType),
            updates.weight ?? currentEntry.displayAmount ?? currentEntry.weight,
          ),
          baseUnit: getWorkoutMetricUnit(
            normalizeWorkoutMetricType(updates.metricType ?? currentEntry.metricType),
            updates.metricUnit ?? currentEntry.metricUnit ?? currentEntry.displayUnit ?? null,
          ) || undefined,
          displayUnit: getWorkoutMetricUnit(
            normalizeWorkoutMetricType(updates.metricType ?? currentEntry.metricType),
            updates.metricUnit ?? currentEntry.metricUnit ?? currentEntry.displayUnit ?? null,
          ) || undefined,
        };
        this.updateLocalWorkoutEntries(context.userId, context.date, (entries) =>
          updateWorkoutEntryInList(entries, entryId, {
            sets: mergedEntry.sets,
            reps: mergedEntry.reps,
            weight: mergedEntry.weight,
            displayAmount: mergedEntry.displayAmount ?? mergedEntry.weight,
            displayUnit: mergedEntry.displayUnit,
            metricType: mergedEntry.metricType,
            metricUnit: mergedEntry.metricUnit,
          }),
        );
        return mergedEntry;
      }
      throw new Error('Supabase не инициализирован');
    }

    try {
      const sessionUserId = await this.getSessionUserId(context?.userId);
      this.assertEntryNumbers(updates);
      const patch = buildWorkoutEntryUpdatePatch(updates);
      const { data, error } = await this.updateWorkoutEntryWithMetricFallback(
        entryId,
        patch,
        `
          *,
          workout_day:workout_days(date),
          exercise:exercises(
            *,
            category:exercise_categories(*),
            exercise_muscles(
              muscle:muscles(*)
            )
          )
        `,
        expectedUpdatedAt,
      );

      if (error) throw new Error('Не удалось сохранить изменения. Попробуйте ещё раз.');
      if (!data) throw new Error('Запись уже изменена или удалена. Закройте форму и проверьте актуальные данные.');

      if (data.workout_day?.date) {
        try {
          await aiTrainingPlansService.markTrainingPlanOutdated(sessionUserId, data.workout_day.date);
        } catch (aiError) {
          console.error('[workoutService] Error marking AI training plan outdated:', aiError);
        }
      }

      const mapped = this.mapWorkoutEntryRow(data);

      const workoutDate = Array.isArray(data.workout_day) ? data.workout_day?.[0]?.date : data.workout_day?.date;
      if (sessionUserId && workoutDate) {
        this.updateLocalWorkoutEntries(sessionUserId, workoutDate, (entries) =>
          updateWorkoutEntryInList(entries, entryId, {
            sets: mapped.sets,
            reps: mapped.reps,
            weight: mapped.weight,
            displayAmount: mapped.displayAmount ?? mapped.weight,
            displayUnit: mapped.displayUnit,
            metricType: mapped.metricType,
            metricUnit: mapped.metricUnit,
          }),
        );
      }

      return mapped;
    } catch (error) {
      console.error('[workoutService] Error:', error);
      throw error;
    }
  }

  /**
   * Получить прогресс по упражнениям за период
   */
  async getWorkoutProgress(
    userId: string,
    fromDate: string,
    toDate: string
  ): Promise<
    Array<{
      exercise_id: string;
      exercise_name: string;
      total_sets: number;
      total_reps: number;
      total_volume: number;
      last_date: string;
    }>
  > {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }
    const sessionUserId = await this.getSessionUserId(userId);
    const { data: workoutDays, error: workoutDaysError } = await supabase
      .from('workout_days')
      .select('id, date')
      .eq('user_id', sessionUserId)
      .gte('date', fromDate)
      .lte('date', toDate)
      .order('date', { ascending: true });

    if (workoutDaysError) {
      if (workoutDaysError.code !== 'PGRST205') {
        console.error('[workoutService] Error fetching workout days:', workoutDaysError);
      }
      return [];
    }

    const dayIds = (workoutDays || []).map((day) => day.id).filter(Boolean);
    if (dayIds.length === 0) {
      return [];
    }

    const { data, error } = await supabase
      .from('workout_entries')
      .select(`
        sets,
        reps,
        weight,
        exercise_name_snapshot,
        exercise:exercises(id,name),
        workout_day:workout_days(date)
      `)
      .in('workout_day_id', dayIds);

    if (error) {
      if (error.code !== 'PGRST205') {
        console.error('[workoutService] Error fetching workout progress:', error);
      }
      return [];
    }

    const progress = new Map<
      string,
      {
        exercise_id: string;
        exercise_name: string;
        total_sets: number;
        total_reps: number;
        total_volume: number;
        last_date: string;
      }
    >();

    (data || []).forEach((row: any) => {
      const exerciseName = row.exercise_name_snapshot || row.exercise?.name || 'Unknown';
      const exerciseId = row.exercise?.id || exerciseName;
      const date = row.workout_day?.date || '';
      const sets = Number(row.sets) || 0;
      const reps = Number(row.reps) || 0;
      const weight = Number(row.weight) || 0;
      const volume = sets * reps * weight;

      const existing = progress.get(exerciseId);
      if (existing) {
        existing.total_sets += sets;
        existing.total_reps += reps;
        existing.total_volume += volume;
        if (date && date > existing.last_date) {
          existing.last_date = date;
        }
      } else {
        progress.set(exerciseId, {
          exercise_id: exerciseId,
          exercise_name: exerciseName,
          total_sets: sets,
          total_reps: reps,
          total_volume: volume,
          last_date: date,
        });
      }
    });

    return Array.from(progress.values());
  }

  /**
   * Удалить запись тренировки
   */
  async deleteWorkoutEntry(entryId: string, userId?: string, date?: string): Promise<void> {
    if (!supabase) {
      if (userId && date) {
        this.updateLocalWorkoutEntries(userId, date, (entries) => this.markLocalWorkoutEntryDeleted(entries, entryId, userId));
        return;
      }
      throw new Error('Supabase не инициализирован. Проверьте переменные окружения VITE_SUPABASE_URL и VITE_SUPABASE_ANON_KEY');
    }

    const sessionUserId = await this.getSessionUserId(userId);

    const deletedAt = new Date().toISOString();
    const { data, error } = await supabase
      .from('workout_entries')
      .update({
        deleted_at: deletedAt,
        deleted_by_user_id: sessionUserId,
      })
      .eq('id', entryId)
      .is('deleted_at', null)
      .select('workout_day_id, workout_day:workout_days(date)')
      .single();

    if (error) {
      const errorMessage = error.message || 'Ошибка удаления записи';
      console.error('[workoutService] Error deleting entry:', error);
      
      if (error.code === '42501' || errorMessage.includes('row-level security')) {
        throw new Error('Ошибка доступа: обновите RLS политики в Supabase SQL Editor. Выполните команды из файла supabase/workout_schema.sql (строки 135-145)');
      }
      
      throw new Error(errorMessage);
    }

    const workoutDayData = (data as any)?.workout_day;
    const workoutDate = Array.isArray(workoutDayData)
      ? workoutDayData?.[0]?.date
      : workoutDayData?.date;
    if (sessionUserId && workoutDate) {
      this.updateLocalWorkoutEntries(sessionUserId, workoutDate, (entries) => this.markLocalWorkoutEntryDeleted(entries, entryId, sessionUserId));
    }
    if (workoutDate) {
      try {
        await aiTrainingPlansService.markTrainingPlanOutdated(sessionUserId, workoutDate);
      } catch (aiError) {
        console.error('[workoutService] Error marking AI training plan outdated:', aiError);
      }
    }
  }

  async deleteWorkoutDay(userId: string, date: string): Promise<void> {
    if (!supabase) {
      this.updateLocalWorkoutEntries(userId, date, (entries) => this.markLocalWorkoutEntriesDeletedForDay(entries, userId));
      return;
    }

    const sessionUserId = await this.getSessionUserId(userId);

    const { data: workoutDay, error: workoutDayError } = await supabase
      .from('workout_days')
      .select('id')
      .eq('user_id', sessionUserId)
      .eq('date', date)
      .maybeSingle();

    if (workoutDayError) {
      const errorMessage = workoutDayError.message || 'Ошибка удаления тренировки';
      console.error('[workoutService] Error fetching workout day for delete:', workoutDayError);
      if (workoutDayError.code === '42501' || errorMessage.includes('row-level security')) {
        throw new Error('Ошибка доступа: обновите RLS политики в Supabase SQL Editor. Выполните команды из файла supabase/workout_schema.sql (строки 135-145)');
      }
      throw new Error(errorMessage);
    }

    if (!workoutDay?.id) {
      this.updateLocalWorkoutEntries(sessionUserId, date, (entries) => this.markLocalWorkoutEntriesDeletedForDay(entries, sessionUserId));
      return;
    }

    const deletedAt = new Date().toISOString();
    const { error: workoutDayDeleteError } = await supabase
      .from('workout_entries')
      .update({
        deleted_at: deletedAt,
        deleted_by_user_id: sessionUserId,
      })
      .eq('workout_day_id', workoutDay.id)
      .is('deleted_at', null);

    if (workoutDayDeleteError) {
      const errorMessage = workoutDayDeleteError.message || 'Ошибка удаления тренировки';
      console.error('[workoutService] Error soft-deleting workout day entries:', workoutDayDeleteError);
      if (workoutDayDeleteError.code === '42501' || errorMessage.includes('row-level security')) {
        throw new Error('Ошибка доступа: обновите RLS политики в Supabase SQL Editor. Выполните команды из файла supabase/workout_schema.sql (строки 135-145)');
      }
      throw new Error(errorMessage);
    }

    this.updateLocalWorkoutEntries(sessionUserId, date, (entries) => this.markLocalWorkoutEntriesDeletedForDay(entries, sessionUserId));

    try {
      await aiTrainingPlansService.markTrainingPlanOutdated(sessionUserId, date);
    } catch (aiError) {
      console.error('[workoutService] Error marking AI training plan outdated:', aiError);
    }
  }

}

export const workoutService = new WorkoutService();
