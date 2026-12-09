import type { SelectedExercise } from '../types/workout';
import { getWorkoutMetricComparableValue, normalizeWorkoutMetricType, normalizeWorkoutMetricValue } from './workoutEntryMetric';

const MAX_WORKOUT_EDITOR_SETS = 50;
const MAX_WORKOUT_EDITOR_REPS = 200;
const MAX_WORKOUT_EDITOR_METRIC_VALUE = 500;

// Keep the existing maximum of 500 kg, km, or min, regardless of the display unit.
export function exceedsWorkoutMetricLimit(metricType: SelectedExercise['metricType'], value: number, unit?: SelectedExercise['metricUnit']): boolean {
  const type = normalizeWorkoutMetricType(metricType);
  const ceiling = MAX_WORKOUT_EDITOR_METRIC_VALUE * (type === 'distance' ? 1000 : type === 'time' ? 60 : 1);
  return getWorkoutMetricComparableValue(type, value, unit) > ceiling;
}

export function validateSelectedWorkoutExercisesForSave(items: SelectedExercise[]): string | null {
  for (const item of items) {
    const exerciseName = item.exercise.name || 'Упражнение';
    const metricType = normalizeWorkoutMetricType(item.metricType);
    const metricValue = normalizeWorkoutMetricValue(metricType, item.weight);

    if (!Number.isFinite(item.sets) || item.sets < 1) {
      return `${exerciseName}: укажите минимум 1 подход`;
    }

    if (item.sets > MAX_WORKOUT_EDITOR_SETS) {
      return `${exerciseName}: слишком много подходов`;
    }

    if (!Number.isFinite(item.reps) || item.reps < 1) {
      return `${exerciseName}: укажите минимум 1 повтор`;
    }

    if (item.reps > MAX_WORKOUT_EDITOR_REPS) {
      return `${exerciseName}: слишком много повторов`;
    }

    if (!Number.isFinite(metricValue) || metricValue < 0) {
      return `${exerciseName}: проверьте значение метрики`;
    }

    if (exceedsWorkoutMetricLimit(metricType, metricValue, item.metricUnit)) {
      return `${exerciseName}: слишком большое значение метрики`;
    }

    if (
      metricType !== 'none' &&
      metricType !== 'bodyweight' &&
      metricValue <= 0
    ) {
      return `${exerciseName}: укажите значение метрики больше 0`;
    }
  }

  return null;
}
