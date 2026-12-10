import test from 'node:test';
import assert from 'node:assert/strict';
import { getExerciseContentForExercise } from '../exerciseContentLookup';
import { dedupeExercisesForUi } from '../exerciseDedup';
import { getWorkoutExerciseProgressGroupKey } from '../workoutExerciseProgress';
import { buildWorkoutEntrySnapshotFields, buildWorkoutProgressObservations } from '../../services/workoutService';
import type { Exercise } from '../../types/workout';

const canonical = '00000000-0000-4000-8000-000000000001';
const duplicate = '00000000-0000-4000-8000-000000000002';
const customId = '00000000-0000-4000-8000-000000000003';
const categoryId = '00000000-0000-4000-8000-000000000005';

test('explicit content overrides ambiguous names, unresolved cards never borrow content', () => {
  assert.equal(getExerciseContentForExercise({
    name: '«Велосипед»', category: 'Пресс', catalog_content_id: 'bicycle_crunch',
  })?.category, 'abs');
  assert.equal(getExerciseContentForExercise({
    name: '«Велосипед»', category: 'Пресс',
  })?.exercise_id, 'bicycle_crunch');
  assert.equal(getExerciseContentForExercise({
    name: 'Велотренажёр', category: 'Кардио',
  })?.exercise_id, 'stationary_bike');
  assert.equal(getExerciseContentForExercise({
    name: 'Отжимания на брусьях (без отягощения)', category: 'Руки',
  })?.exercise_id, 'bodyweight_dips');
  assert.equal(getExerciseContentForExercise({
    name: 'Гакк-присед', category: 'Ноги', catalog_content_id: null,
  }), undefined);
});

test('same-name custom exercise never inherits standard technique or muscles', () => {
  const exercise: Exercise = {
    id: customId, name: 'Жим гантелей стоя', category_id: categoryId, is_custom: true,
    muscles: [{ id: 'foreign-muscle-id', name: 'Квадрицепс' }],
  };
  assert.equal(getExerciseContentForExercise(exercise), undefined);
  const snapshot = buildWorkoutEntrySnapshotFields(exercise);
  assert.deepEqual(snapshot.primary_muscles_snapshot, ['quads']);
  assert.deepEqual(snapshot.secondary_muscles_snapshot, []);
  assert.equal(snapshot.canonical_exercise_id_snapshot, customId);
});

test('shared reference content never merges different variants or the user exercise', () => {
  const name = 'Армейский жим';
  const content = 'military_press_with_a_kettlebell';
  assert.equal(dedupeExercisesForUi([
    { id: canonical, name, canonical_exercise_id: canonical, catalog_content_id: content },
    { id: duplicate, name, canonical_exercise_id: duplicate, catalog_content_id: content },
    { id: customId, name, is_custom: true },
  ]).length, 3);
});

test('progress consolidates approved standard IDs only, preserving all workout entry IDs', () => {
  const rows = [
    { id: 'row1', exercise_id: canonical, exercise: { id: canonical, canonical_exercise_id: canonical, is_custom: false } },
    { id: 'row2', exercise_id: duplicate, exercise: { id: duplicate, canonical_exercise_id: canonical, is_custom: false } },
    { id: 'row3', exercise_id: customId, exercise: { id: customId, canonical_exercise_id: canonical, is_custom: true } },
    { id: 'row4', exercise_id: 'unknown', exercise: null },
  ].map(row => ({ ...row, workout_day_id: 'day', exercise_name_snapshot: 'Жим гантелей стоя' }));
  const items = buildWorkoutProgressObservations(rows, new Map([['day', '2026-12-01']]));
  assert.deepEqual(items.map(item => [item.entryId, item.exerciseId, item.exerciseGroupKey]), [
    ['row1', canonical, canonical], ['row2', duplicate, canonical],
    ['row3', customId, customId], ['row4', 'unknown', 'unknown'],
  ]);
  assert.equal(getWorkoutExerciseProgressGroupKey({ exercise_id: duplicate, canonical_exercise_id: canonical }), items[1].exerciseGroupKey);
});

test('all migrated reference bindings resolve to an existing bundled card', async () => {
  const { readFileSync } = await import('node:fs');
  const sql = readFileSync(new URL('../../../supabase/migrations/20261209143519_workout_catalog_identity_v1.sql', import.meta.url), 'utf8');
  const rows = [...sql.matchAll(/^  \('(?:[^']|'')*', '(?:[^']|'')*', '([\w-]+)'\)[,]?$/gm)];
  assert.ok(rows.length > 150);
  for (const [, id] of rows) {
    assert.equal(getExerciseContentForExercise({ catalog_content_id: id })?.exercise_id, id);
  }
});

test('reviewed links reuse the matching bundled cards and leave an ambiguous bridge unbound', async () => {
  const { readFileSync, existsSync } = await import('node:fs');
  const sql = readFileSync(new URL('../../../supabase/migrations/20261210031354_workout_catalog_reviewed_technique_v1.sql', import.meta.url), 'utf8');
  const rows = [...sql.matchAll(/^    \('([^']*)', '([^']*)', '([\w-]+)'\)[,]?$/gm)];
  assert.equal(rows.length, 6);
  assert.ok(!rows.some(([, , name]) => name === 'Мостик'));
  for (const [, category, name, id] of rows) {
    const card = getExerciseContentForExercise({ category, name, catalog_content_id: id });
    assert.equal(card?.exercise_id, id);
    assert.ok(card?.start_position && card?.execution && card?.return_phase);
    if (card.technique_image_url) assert.ok(existsSync(new URL('../../../public' + card.technique_image_url, import.meta.url)));
  }
  assert.equal(getExerciseContentForExercise({ name: 'Мостик', category: 'Пресс', catalog_content_id: null }), undefined);
});
