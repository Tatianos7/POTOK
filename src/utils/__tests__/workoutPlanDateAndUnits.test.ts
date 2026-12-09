import assert from 'node:assert/strict';
import test from 'node:test';
import type { SelectedExercise } from '../../types/workout';
import { getLocalWorkoutDate, getPendingWorkoutWriteKind, getWorkoutWriteKind } from '../workoutPlanDate';
import { exceedsWorkoutMetricLimit, validateSelectedWorkoutExercisesForSave } from '../workoutInputValidation';

test('new future entries are plans, unlike current or past entries', () => {
  assert.equal(getLocalWorkoutDate(new Date(2026, 11, 9, 23, 59)), '2026-12-09');
  assert.equal(getWorkoutWriteKind('2026-12-10', '2026-12-09'), 'plan');
  assert.equal(getWorkoutWriteKind('2026-12-09', '2026-12-09'), 'fact');
  assert.equal(getWorkoutWriteKind('2026-12-08', '2026-12-09'), 'fact');
});

test('retry does not change the destination, including when restoring a legacy pending request', () => {
  assert.equal(getPendingWorkoutWriteKind('plan'), 'plan');
  assert.equal(getPendingWorkoutWriteKind('fact'), 'fact');
  assert.equal(getPendingWorkoutWriteKind(undefined), 'fact');
});

const item: SelectedExercise = {
  exercise: { id: 'walk', name: 'Ходьба', category_id: 'cardio', is_custom: false },
  sets: 2, reps: 1, weight: 0,
};

test('editor accepts equivalent meters/kilometers and seconds/minutes', () => {
  for (const [type, pairs] of [
    ['distance', [[600, 'м'], [0.6, 'км']]],
    ['time', [[600, 'сек'], [10, 'мин']]],
  ] as const) {
    for (const [value, unit] of pairs) {
      assert.equal(validateSelectedWorkoutExercisesForSave([{ ...item, weight: value, metricType: type, metricUnit: unit }]), null);
    }
  }
});

test('base-unit bound preserves the earlier larger-unit limit; kilogram limits are unchanged', () => {
  for (const [type, amount, unit] of [
    ['distance', 500_000, 'м'], ['distance', 500, 'км'],
    ['time', 30_000, 'сек'], ['time', 500, 'мин'], ['weight', 500, 'кг'],
  ] as const) {
    assert.equal(exceedsWorkoutMetricLimit(type, amount, unit), false);
    assert.equal(exceedsWorkoutMetricLimit(type, amount + 1, unit), true);
  }
  assert.ok(validateSelectedWorkoutExercisesForSave([{ ...item, weight: 0, metricType: 'distance', metricUnit: 'м' }]));
});
