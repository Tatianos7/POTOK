import test from 'node:test';
import assert from 'node:assert/strict';

import { resolveWorkoutMuscleKeys } from '../workoutMuscleKeyResolver';

test('resolveWorkoutMuscleKeys maps glute labels and legacy aliases to glutes', () => {
  const aliases = [
    'Ягодичные мышцы',
    'Ягодичная',
    'Ягодицы',
    'Ягодицы — большая',
    'Ягодицы — средняя',
    'Ягодицы — малая',
    'Ягодицы - большая',
    'Ягодицы - средняя',
    'Ягодицы - малая',
    'Ягодицы-большая',
    'Ягодицы-средняя',
    'Ягодицы-малая',
    'Большая ягодичная',
    'Средняя ягодичная',
    'Малая ягодичная',
    'glutes',
  ];

  aliases.forEach((alias) => {
    assert.deepEqual(resolveWorkoutMuscleKeys([alias]), ['glutes'], `${alias} should resolve to glutes`);
  });
});

test('resolveWorkoutMuscleKeys dedupes glute aliases', () => {
  assert.deepEqual(resolveWorkoutMuscleKeys(['Ягодичные мышцы', 'Большая ягодичная', 'glutes']), ['glutes']);
});

test('resolveWorkoutMuscleKeys maps middle delt labels and ids to side_delts', () => {
  const aliases = [
    'Средняя дельта',
    'Средние дельты',
    'Средний пучок дельт',
    'Средняя дельтовидная',
    'middle_delts',
    'middle delts',
    'middle_deltoid',
    'middle deltoid',
    'lateral_delts',
    'lateral delts',
    'lateral_deltoid',
    'lateral deltoid',
    'deltoids middle',
    'shoulders lateral',
    'side_delts',
  ];

  aliases.forEach((alias) => {
    assert.deepEqual(resolveWorkoutMuscleKeys([alias]), ['side_delts'], `${alias} should resolve to side_delts`);
  });
});

test('explicit detailed muscle names resolve without changing legacy aliases', () => {
  assert.deepEqual(
    resolveWorkoutMuscleKeys(['Большая ягодичная', 'Большая ягодичная мышца', 'gluteus_medius', 'Малая ягодичная мышца', 'Поперечная мышца живота', 'Камбаловидная мышца']),
    ['glutes', 'gluteus_maximus', 'gluteus_medius', 'gluteus_minimus', 'transversus_abdominis', 'soleus'],
  );
});

test('hamstrings broad label and legacy synonyms agree; role aliases are not repeated', async () => {
  const { describeWorkoutMuscleRoles } = await import('../workoutMuscleKeyResolver');
  const roles = describeWorkoutMuscleRoles(['hamstrings','gluteus_maximus','middle_delts'], ['Бицепс бедра','Задняя поверхность бедра','side_delts','erectors']);
  assert.deepEqual(roles.primaryLabels,['Задняя поверхность бедра','Большая ягодичная мышца','Средние дельты']);
  assert.deepEqual(roles.secondaryKeys,['erectors']);
  assert.deepEqual(roles.secondaryLabels,['Разгибатели спины']);
});

test('cardio label maps to conditioning, not a muscle region; exact trap aliases do not overlap roles', async () => {
  const { describeWorkoutMuscleRoles } = await import('../workoutMuscleKeyResolver');
  const { hasMuscleMapPresentation } = await import('../../data/muscles/muscleMapRegions');
  assert.deepEqual(resolveWorkoutMuscleKeys(['Сердечно-сосудистая система']), ['cardio']);
  assert.equal(hasMuscleMapPresentation('cardio'),false);
  const roles = describeWorkoutMuscleRoles(['upper_traps','middle_delts'], ['traps_upper','side_delts','middle_traps']);
  assert.deepEqual(roles.primaryKeys,['traps_upper','side_delts']);
  assert.deepEqual(roles.secondaryKeys,['traps_middle']);
});
