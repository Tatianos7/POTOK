import type { SelectedExercise, WorkoutEntry } from '../types/workout';
import type { WorkoutWriteKind } from './workoutPlanDate';

export function createWorkoutOperationId() {
  return globalThis.crypto?.randomUUID?.() ?? `workout-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export type WorkoutAddDraft = { exercises: SelectedExercise[]; operationId?: string; writeKind?: WorkoutWriteKind };
export type WorkoutRepeatIntent = {
  sourceDate: string;
  targetDate: string;
  exerciseIds: string[];
  sourceEntries: WorkoutEntry[];
  operationId: string;
  writeKind?: WorkoutWriteKind;
};

export type WorkoutPlanCompletionIntent = {
  operationId: string;
  entries: Array<{ id: string; version: string }>;
  timeZone: string;
};

export function workoutPlanCompletionKey(userId: string, date: string) {
  return `potok:workout-complete-plan:v1:${userId}:${date}`;
}

export function readWorkoutPlanCompletionIntent(key: string): WorkoutPlanCompletionIntent | null {
  const intent = readStored(key);
  if (!intent || typeof intent.operationId !== 'string' || typeof intent.timeZone !== 'string' ||
      !Array.isArray(intent.entries) || intent.entries.length === 0 || intent.entries.length > 1000 ||
      !intent.entries.every((e: unknown) => e && typeof (e as { id?: unknown }).id === 'string' &&
        typeof (e as { version?: unknown }).version === 'string')) return null;
  return intent;
}

// Tab-local: survives reload without sharing unsent data or replay IDs between devices or tabs.
export function workoutDraftKey(userId: string, date: string) {
  return `potok:workout-add:v1:${userId}:${date}`;
}

export function workoutRepeatKey(userId: string) {
  return `potok:workout-repeat:v1:${userId}`;
}

function isWriteKind(value: unknown): boolean {
  return value === undefined || value === 'plan' || value === 'fact';
}

function readStored(key: string) {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

export function readWorkoutAddDraft(key: string): WorkoutAddDraft | null {
  const draft = readStored(key);
  if (!Array.isArray(draft?.exercises) || draft.exercises.length === 0 ||
      !draft.exercises.every((item: SelectedExercise) => typeof item?.exercise?.id === 'string' &&
        Number.isFinite(item.sets) && Number.isFinite(item.reps) && Number.isFinite(item.weight)) ||
      !isWriteKind(draft.writeKind) ||
      (draft.operationId !== undefined && typeof draft.operationId !== 'string')) return null;
  return draft;
}

export function readWorkoutRepeatIntent(key: string): WorkoutRepeatIntent | null {
  const intent = readStored(key);
  const isDate = (date: unknown) => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date);
  if (!intent || !isWriteKind(intent.writeKind) || !isDate(intent.sourceDate) || !isDate(intent.targetDate) ||
      typeof intent.operationId !== 'string' || !intent.operationId ||
      !Array.isArray(intent.exerciseIds) || intent.exerciseIds.length === 0 ||
      !intent.exerciseIds.every((id: unknown) => typeof id === 'string') ||
      !Array.isArray(intent.sourceEntries) || intent.sourceEntries.length === 0 ||
      !intent.sourceEntries.every((row: WorkoutEntry) => typeof row?.id === 'string' &&
        typeof row.exercise_id === 'string')) return null;
  return intent;
}

export function writeWorkoutPendingAction(key: string, value: WorkoutAddDraft | WorkoutRepeatIntent | WorkoutPlanCompletionIntent): boolean {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function clearWorkoutPendingAction(key: string, operationId?: string) {
  try {
    if (operationId === undefined || readStored(key)?.operationId === operationId) sessionStorage.removeItem(key);
  } catch {
    // A replay of this key is safe even if cleanup failed.
  }
}
