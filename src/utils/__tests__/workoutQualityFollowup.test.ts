import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultSelectedExercise } from '../../components/SelectedExercisesEditor';
import { filterExercisesForList } from '../exerciseListFilters';
import { buildWorkoutProgressList } from '../workoutProgress';
import type { Exercise, WorkoutProgressObservation } from '../../types/workout';

const cardio = { id: 'cardio-fixture', name: 'Кардио', order: 0 };
const bike: Exercise = { id: 'bike', name: 'Велотренажёр', category_id: cardio.id, category: cardio, is_custom: false };
const press: Exercise = { id: 'press', name: 'Жим гантелей стоя', category_id: 'shoulders', is_custom: false };

test('only new cardio selections start with duration in minutes and without an invented result', () => {
  const running = createDefaultSelectedExercise({ ...bike, name: 'Бег на дорожке', catalog_content_id: 'treadmill_running' });
  assert.deepEqual([running.metricType, running.metricUnit, running.weight], ['time', 'мин', 0]);
  assert.equal(createDefaultSelectedExercise(press).metricType, 'weight');
});

test('exercise search folds е/ё and keeps a same-name custom exercise separate', () => {
  const copy = { ...bike, id: 'own-bike', is_custom: true };
  for (const q of ['велотренажер', ' ВЕЛОТРЕНАЖЁР ']) {
    assert.deepEqual(filterExercisesForList([bike, copy], q, new Set()).map(x => x.id), ['bike', 'own-bike']);
  }
});

const observed = (date: string, value: number, metricType: WorkoutProgressObservation['metricType'], metricUnit: WorkoutProgressObservation['metricUnit']): WorkoutProgressObservation => ({
  exerciseGroupKey: 'one', exerciseId: 'one', exerciseName: 'Одна тренировка', date, entryId: date,
  metricType, metricUnit, displayAmount: value, weight: value, sets: 1, reps: 1,
});

test('progress treats 600 m as 0.6 km and 600 s as 10 min', () => {
  for (const [first, second] of [
    [observed('2026-12-01', 600, 'distance', 'м'), observed('2026-12-03', 0.6, 'distance', 'км')],
    [observed('2026-12-01', 600, 'time', 'сек'), observed('2026-12-03', 10, 'time', 'мин')],
  ]) {
    assert.equal(buildWorkoutProgressList([first, second])[0].weightTrend, 'neutral');
  }
});

test('weight and duration do not pollute distance trend; increments still show', () => {
  const rows = [
    observed('2026-12-01', 600, 'distance', 'м'),
    observed('2026-12-02', 70, 'weight', 'кг'),
    observed('2026-12-03', 30, 'time', 'мин'),
    observed('2026-12-04', 0.7, 'distance', 'км'),
  ];
  assert.equal(buildWorkoutProgressList(rows)[0].weightTrend, 'up');
  assert.equal(buildWorkoutProgressList(rows.slice(1))[0].weightTrend, 'neutral');
});
