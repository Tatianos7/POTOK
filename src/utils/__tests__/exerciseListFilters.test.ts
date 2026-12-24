import test from 'node:test';
import assert from 'node:assert/strict';

import type { Exercise } from '../../types/workout';
import { exerciseContentMap } from '../../data/exerciseContent';
import { hasMuscleMapPresentation, muscleMapRegions } from '../../data/muscles/muscleMapRegions';
import { MUSCLE_KEYS } from '../../data/muscles/types';
import { deriveAvailableMuscles, filterExercisesForList } from '../exerciseListFilters';
import { EQUIPMENT_OPTIONS, deriveAvailableEquipment, getExerciseEquipmentLabel, getExerciseEquipmentProfile, matchesExerciseEquipment, reviewedEquipmentContentIds, type EquipmentKey } from '../../data/exerciseEquipment';

function createExercise(id: string, name: string, muscles: string[], categoryId = 'category-1'): Exercise {
  return {
    id,
    name,
    category_id: categoryId,
    is_custom: false,
    muscles: muscles.map((muscle) => ({ id: muscle, name: muscle })),
  };
}

function createContentExercise(
  canonicalId: string,
  name: string,
  categoryId: 'arms' | 'back' | 'abs' | 'chest' | 'legs',
  runtimeMuscles: string[] = [],
): Exercise {
  return {
    ...createExercise(`runtime-${canonicalId}`, name, runtimeMuscles, categoryId),
    canonical_exercise_id: canonicalId,
  };
}

test('availableMuscles is derived correctly from exercises with muscles', () => {
  const exercises = [
    createExercise('1', 'Жим лёжа', ['Грудь', 'Грудь (верх)']),
    createExercise('2', 'Скручивания', ['Прямая мышца живота']),
  ];

  const muscles = deriveAvailableMuscles(exercises);

  assert.deepEqual(
    muscles.map((muscle) => muscle.name),
    ['Верхний пучок', 'Прямая — верх', 'Средний пучок'],
  );
});

test('muscle filter narrows exercise list correctly', () => {
  const exercises = [
    createExercise('1', 'Жим лёжа', ['Грудь']),
    createExercise('2', 'Подтягивания', ['Широчайшие']),
  ];

  const filtered = filterExercisesForList(exercises, '', new Set(['Средний пучок']));

  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].name, 'Жим лёжа');
});

test('search and muscle filter coexist correctly', () => {
  const exercises = [
    createExercise('1', 'Жим лёжа', ['Грудь']),
    createExercise('2', 'Жим сидя', ['Плечи']),
    createExercise('3', 'Подтягивания', ['Широчайшие']),
  ];

  const filtered = filterExercisesForList(exercises, 'жим', new Set(['Плечи']));

  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].name, 'Жим сидя');
});

test('selected exercises do not get lost after filter apply because filtering is id-based and non-destructive', () => {
  const exercises = [
    createExercise('1', 'Жим лёжа', ['Грудь']),
    createExercise('2', 'Подтягивания', ['Широчайшие']),
  ];

  const filtered = filterExercisesForList(exercises, '', new Set(['Средний пучок']));
  const selectedIds = new Set(['1', '2']);
  const selected = exercises.filter((exercise) => selectedIds.has(exercise.id));

  assert.equal(filtered.length, 1);
  assert.equal(selected.length, 2);
  assert.deepEqual(
    selected.map((exercise) => exercise.name),
    ['Жим лёжа', 'Подтягивания'],
  );
});

test('no false Нет доступных мышц when muscles exist', () => {
  const exercises = [createExercise('1', 'Жим лёжа', ['Грудь'])];

  const muscles = deriveAvailableMuscles(exercises);

  assert.equal(muscles.length, 1);
  assert.equal(muscles[0].name, 'Средний пучок');
});

test('custom browse filter has muscles when custom exercise carries muscle links', () => {
  const exercises = [
    {
      ...createExercise('custom-1', 'Мой жим в тренажёре', ['Грудь']),
      is_custom: true,
      created_by_user_id: 'user-1',
    },
  ];

  const muscles = deriveAvailableMuscles(exercises);
  const filtered = filterExercisesForList(exercises, '', new Set(['Средний пучок']));

  assert.equal(muscles.length, 1);
  assert.equal(muscles[0].name, 'Средний пучок');
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].name, 'Мой жим в тренажёре');
});

test('custom exercise without muscle links stays visible in base browse list', () => {
  const exercises = [
    {
      ...createExercise('custom-legacy', 'Старое упражнение без мышц', []),
      is_custom: true,
      created_by_user_id: 'user-1',
    },
    {
      ...createExercise('custom-new', 'Новое упражнение', ['Грудь']),
      is_custom: true,
      created_by_user_id: 'user-1',
    },
  ];

  const filtered = filterExercisesForList(exercises, '', new Set());

  assert.equal(filtered.length, 2);
  assert.deepEqual(
    filtered.map((exercise) => exercise.name),
    ['Старое упражнение без мышц', 'Новое упражнение'],
  );
});

test('muscle filter ignores custom exercises without muscle links but keeps linked ones', () => {
  const exercises = [
    {
      ...createExercise('custom-legacy', 'Старое упражнение без мышц', []),
      is_custom: true,
      created_by_user_id: 'user-1',
    },
    {
      ...createExercise('custom-new', 'Новое упражнение', ['Грудь']),
      is_custom: true,
      created_by_user_id: 'user-1',
    },
  ];

  const filtered = filterExercisesForList(exercises, '', new Set(['Средний пучок']));

  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].name, 'Новое упражнение');
});

test('archived custom exercises are excluded from active muscle filters and results', () => {
  const exercises = [
    {
      ...createExercise('custom-archived', 'Архивный жим', ['Грудь']),
      is_custom: true,
      created_by_user_id: 'user-1',
      archived_at: '2026-09-13T10:00:00.000Z',
    },
    {
      ...createExercise('custom-active', 'Активный жим', ['Грудь']),
      is_custom: true,
      created_by_user_id: 'user-1',
    },
  ];

  const muscles = deriveAvailableMuscles(exercises);
  const filtered = filterExercisesForList(exercises, '', new Set(['Средний пучок']));
  const searchFiltered = filterExercisesForList(exercises, 'жим', new Set());

  assert.deepEqual(muscles.map((muscle) => muscle.name), ['Средний пучок']);
  assert.deepEqual(filtered.map((exercise) => exercise.name), ['Активный жим']);
  assert.deepEqual(searchFiltered.map((exercise) => exercise.name), ['Активный жим']);
});

test('archived custom exercise does not expose a muscle filter by itself', () => {
  const exercises = [
    {
      ...createExercise('custom-archived', 'Архивная тяга', ['Широчайшие']),
      is_custom: true,
      created_by_user_id: 'user-1',
      archived_at: '2026-09-13T10:00:00.000Z',
    },
  ];

  const muscles = deriveAvailableMuscles(exercises);
  const filtered = filterExercisesForList(exercises, '', new Set(['Широчайшие']));

  assert.deepEqual(muscles, []);
  assert.deepEqual(filtered, []);
});

test('edited custom exercise stays discoverable by updated name in browse search', () => {
  const exercises = [
    {
      ...createExercise('custom-1', 'Тяга в наклоне узким хватом', ['Широчайшие']),
      is_custom: true,
      created_by_user_id: 'user-1',
    },
  ];

  const filtered = filterExercisesForList(exercises, 'узким', new Set());

  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].name, 'Тяга в наклоне узким хватом');
});

test('arms category exposes reviewed primary muscles including brachialis and close-grip chest', () => {
  const exercises = [
    createContentExercise('standing_barbell_biceps_curl', 'Подъём штанги на бицепс', 'arms'),
    createContentExercise('close_grip_bench_press', 'Жим узким хватом', 'arms'),
  ];

  const muscles = deriveAvailableMuscles(exercises, { id: 'arms', name: 'Руки', order: 1 });

  assert.deepEqual(muscles.map((muscle) => muscle.name), ['Бицепс', 'Плечевая мышца (брахиалис)', 'Трицепс', 'Грудные мышцы']);
  assert.equal(muscles.some((muscle) => muscle.name === 'Широчайшие'), false);
  assert.equal(muscles.some((muscle) => muscle.name === 'Средний пучок'), false);
});

test('back category exposes all vetted primary targets including deadlift glutes, not secondary biceps', () => {
  const exercises = [
    createContentExercise('barbell_row', 'Тяга штанги в наклоне', 'back'),
    createContentExercise('barbell_shrug', 'Шраги со штангой', 'back'),
    createContentExercise('deadlift_classic', 'Становая тяга', 'back'),
    createContentExercise('machine_hyperextension', 'Гиперэкстензия в тренажёре', 'back'),
    createExercise('back-lower-back-custom', 'Разгибание корпуса', ['Поясница'], 'back'),
  ];

  const muscles = deriveAvailableMuscles(exercises, { id: 'back', name: 'Спина', order: 2 });

  assert.deepEqual(muscles.map((muscle) => muscle.name), [
    'Широчайшие',
    'Трапециевидные',
    'Ромбовидные мышцы',
    'Поясница',
    'Большая ягодичная мышца',
    'Задняя поверхность бедра',
    'Квадрицепсы',
  ]);
  assert.equal(muscles.some((muscle) => muscle.name === 'Бицепс'), false);
  assert.equal(muscles.some((muscle) => muscle.name === 'Большая ягодичная мышца'), true);
});

test('legs category exposes abductors filter', () => {
  const exercises = [
    createContentExercise('quadruped_side_leg_raise', 'Отведение ноги в сторону на четвереньках', 'legs'),
  ];

  const muscles = deriveAvailableMuscles(exercises, { id: 'legs', name: 'Ноги', order: 4 });
  const filtered = filterExercisesForList(
    exercises,
    '',
    new Set(['Отводящие мышцы бедра']),
    { id: 'legs', name: 'Ноги', order: 4 },
  );

  assert.ok(muscles.some((muscle) => muscle.name === 'Отводящие мышцы бедра'));
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].name, 'Отведение ноги в сторону на четвереньках');
});

test('chest category does not expose lats or triceps as muscle filters', () => {
  const exercises = [
    createExercise('chest-custom', 'Жим с вторичными мышцами', ['Грудь', 'Широчайшие', 'Трицепс'], 'chest'),
  ];

  const muscles = deriveAvailableMuscles(exercises, { id: 'chest', name: 'Грудь', order: 5 });

  assert.deepEqual(muscles.map((muscle) => muscle.name), ['Грудные мышцы']);
  assert.equal(muscles.some((muscle) => muscle.name === 'Широчайшие'), false);
  assert.equal(muscles.some((muscle) => muscle.name === 'Трицепс'), false);
});

test('abs category exposes user-facing abs filters without core technical labels', () => {
  const exercises = [
    createContentExercise('crunch', 'Скручивания', 'abs'),
    createContentExercise('side_plank', 'Боковая планка', 'abs'),
  ];

  const muscles = deriveAvailableMuscles(exercises, { id: 'abs', name: 'Пресс', order: 3 });

  assert.deepEqual(muscles.map((muscle) => muscle.name), ['Пресс', 'Поперечная мышца живота', 'Косые мышцы живота']);
  assert.equal(muscles.some((muscle) => muscle.name === 'Кор'), false);
  assert.equal(muscles.some((muscle) => muscle.name === 'Нижний кор'), false);
});

test('curated category filters use primary muscles and do not expose secondary muscles automatically', () => {
  const exercises = [
    createContentExercise('barbell_row', 'Тяга штанги в наклоне', 'back'),
  ];

  const muscles = deriveAvailableMuscles(exercises, { id: 'back', name: 'Спина', order: 2 });
  const filteredByLats = filterExercisesForList(
    exercises,
    '',
    new Set(['Широчайшие']),
    { id: 'back', name: 'Спина', order: 2 },
  );
  const filteredByBiceps = filterExercisesForList(
    exercises,
    '',
    new Set(['Бицепс']),
    { id: 'back', name: 'Спина', order: 2 },
  );

  assert.deepEqual(muscles.map((muscle) => muscle.name), ['Широчайшие', 'Трапециевидные', 'Ромбовидные мышцы']);
  assert.equal(filteredByLats.length, 1);
  assert.equal(filteredByBiceps.length, 0);
});

test('trapezius curated filter matches trapezius primary aliases', () => {
  const exercises = [
    createContentExercise('barbell_shrug', 'Шраги со штангой', 'back'),
    createContentExercise('barbell_row', 'Тяга штанги в наклоне', 'back'),
  ];

  const filtered = filterExercisesForList(
    exercises,
    '',
    new Set(['Трапециевидные']),
    { id: 'back', name: 'Спина', order: 2 },
  );

  assert.deepEqual(filtered.map(exercise => exercise.name), ['Шраги со штангой','Тяга штанги в наклоне']);
});

test('all shown curated category muscle filters return at least one exercise from content catalog', () => {
  const categories = [
    { id: 'arms', name: 'Руки', order: 1 },
    { id: 'back', name: 'Спина', order: 2 },
    { id: 'abs', name: 'Пресс', order: 3 },
    { id: 'chest', name: 'Грудь', order: 4 },
    { id: 'legs', name: 'Ноги', order: 5 },
  ];
  const exercises = Object.entries(exerciseContentMap).map(([canonicalId, content]) => ({
    id: `runtime-${canonicalId}`,
    name: content.exercise_name || canonicalId,
    category_id: content.category,
    canonical_exercise_id: canonicalId,
    is_custom: false,
    muscles: [],
  }));

  categories.forEach((category) => {
    const categoryExercises = exercises.filter((exercise) => exercise.category_id === category.id);
    const filters = deriveAvailableMuscles(categoryExercises, category);

    assert.ok(categoryExercises.length > 0, `${category.id} should have exercises`);
    assert.ok(filters.length > 0, `${category.id} should expose filters`);

    filters.forEach((filter) => {
      const filtered = filterExercisesForList(categoryExercises, '', new Set([filter.name]), category);
      assert.ok(filtered.length > 0, `${category.id}/${filter.name} should return exercises`);
    });
  });
});

test('exercise content muscle mappings have surface regions or explicit deep-muscle presentation', () => {
  const supportedKeys = new Set<string>(MUSCLE_KEYS);
  const missingKeys: string[] = [];
  const keysWithoutRegions: string[] = [];

  Object.entries(exerciseContentMap).forEach(([canonicalId, content]) => {
    [...content.primary_muscles, ...content.secondary_muscles].forEach((muscleKey) => {
      if (!supportedKeys.has(muscleKey)) {
        missingKeys.push(`${canonicalId}:${muscleKey}`);
        return;
      }

      const regions = muscleMapRegions[muscleKey as keyof typeof muscleMapRegions];
      if (
        muscleKey !== 'cardio' &&
        (regions?.front?.length ?? 0) === 0 &&
        (regions?.back?.length ?? 0) === 0 &&
        !hasMuscleMapPresentation(muscleKey as keyof typeof muscleMapRegions)
      ) {
        keysWithoutRegions.push(`${canonicalId}:${muscleKey}`);
      }
    });
  });

  assert.deepEqual(missingKeys, []);
  assert.deepEqual(keysWithoutRegions, []);
});

test('all catalog cards with known primary targets remain reachable by category filters, including shoulders and cardio', () => {
  const names: Record<string,string> = {
    arms: 'Руки', back: 'Спина', abs: 'Пресс', chest: 'Грудь',
    legs: 'Ноги', shoulders: 'Плечи', cardio: 'Кардио',
  };
  // The actual catalog stores glutes cards under Legs.
  for (const [categoryKey,name] of Object.entries(names)) {
    const category = { id: 'runtime-' + categoryKey, name, order: 1 };
    const fixtures = Object.entries(exerciseContentMap)
      .filter(([,content]) => content.category === categoryKey || categoryKey === 'legs' && content.category === 'glutes')
      .map(([id,content]) => ({
        ...createExercise('runtime-' + id, content.exercise_name, [], category.id),
        catalog_content_id: id,
        canonical_exercise_id: 'runtime-' + id,
      }));
    const options = deriveAvailableMuscles(fixtures,category);
    assert.ok(options.length > 0, name);
    for (const option of options) {
      assert.ok(filterExercisesForList(fixtures,'',new Set([option.name]),category).length > 0,
        name + ': ' + option.name);
    }
    const ids = new Set(filterExercisesForList(fixtures,'',new Set(options.map(option=>option.name)),category).map(row=>row.id));
    for (const fixture of fixtures) {
      assert.ok(ids.has(fixture.id), name + ': ' + fixture.name);
    }
  }
});

test('shoulders show distinct deltas, rhomboids and rotator cuff from primary keys, not raw database aliases', () => {
  const category = { id: 'runtime-shoulders', name: 'Плечи', order: 1 };
  const make = (id: string) => ({
    ...createExercise('runtime-'+id,exerciseContentMap[id].exercise_name,[],category.id),
    catalog_content_id:id,
  });
  const fixtures = [
    make('arnold_press'),make('standing_band_pull_apart'),make('band_external_rotation'),
  ];
  const filters=deriveAvailableMuscles(fixtures, category);
  for(const name of ['Передние дельты','Средние дельты','Задние дельты','Вращательная манжета плеча','Ромбовидные мышцы'])
    assert.ok(filters.some(filter=>filter.name===name), name);
  assert.deepEqual(filterExercisesForList(fixtures,'',new Set(['Вращательная манжета плеча']),category).map(row=>row.catalog_content_id),
    ['band_external_rotation']);
});

test('mixed primary groups and entirely foreign primary groups are offered; secondary groups remain excluded', () => {
  const category = { id: 'runtime-back', name:'Спина', order:1 };
  const fixtures=['deadlift_classic','reverse_hyperextension','barbell_row','band_face_pull'].map(id=>({
    ...createExercise('runtime-'+id,exerciseContentMap[id].exercise_name,[],category.id),
    catalog_content_id:id,
  }));
  const options = deriveAvailableMuscles(fixtures,category);
  assert.ok(options.some(option=>option.name==='Большая ягодичная мышца'));
  assert.ok(options.some(option=>option.name==='Ромбовидные мышцы'));
  assert.ok(!options.some(option=>option.name==='Бицепсы'));
  assert.deepEqual(filterExercisesForList(fixtures,'',new Set(['Большая ягодичная мышца']),category).map(row=>row.catalog_content_id),
    ['deadlift_classic','reverse_hyperextension']);
  assert.deepEqual(filterExercisesForList(fixtures,'',new Set(['Ромбовидные мышцы']),category).map(row=>row.catalog_content_id),
    ['barbell_row','band_face_pull']);
});

function equipmentFixture(contentId:string, name = exerciseContentMap[contentId]?.exercise_name ?? contentId, id = 'runtime-'+contentId): Exercise {
  return {...createExercise(id,name,[]),catalog_content_id:contentId,canonical_exercise_id:id};
}

test('every standard content card has reviewed equipment or an explicit unknown, no dangling IDs',()=>{
  const keys=Object.keys(exerciseContentMap);
  assert.deepEqual([...reviewedEquipmentContentIds].sort(),keys.sort());
  const legal=new Set(EQUIPMENT_OPTIONS.map(option=>option.id));
  const unknown=[];
  for(const id of keys){
    const fixture=equipmentFixture(id);
    const profile=getExerciseEquipmentProfile(fixture);
    if(!profile){unknown.push(id);continue;}
    assert.ok(profile.length>0,id);
    for(const setup of profile){
      assert.ok(setup.length>0,id);
      assert.equal(new Set(setup).size,setup.length,id);
      for(const requirement of setup)assert.ok(legal.has(requirement),id+': '+requirement);
      assert.ok(matchesExerciseEquipment(fixture,new Set<EquipmentKey>(setup)),id);
    }
    assert.ok(!matchesExerciseEquipment(fixture,new Set<EquipmentKey>(['unknown'])),id);
  }
  assert.deepEqual(unknown.sort(),['circuit_training_cardio','plank_with_board']);
});

test('equipment availability requires the complete setup and distinguishes mini loop, long band and anchored variations',()=>{
  const withEquipment=(id:string,...equipment:EquipmentKey[])=>matchesExerciseEquipment(equipmentFixture(id),new Set(equipment));
  assert.ok(withEquipment('mini_band_clamshell','mini_loop'));
  assert.ok(!withEquipment('mini_band_clamshell','long_band'));
  assert.ok(!withEquipment('band_lat_pulldown','long_band'));
  assert.ok(withEquipment('band_lat_pulldown','long_band','band_anchor'));
  assert.ok(withEquipment('seated_band_row','long_band')); // self-anchoring technique
  assert.ok(!withEquipment('seated_mini_band_hip_abduction','mini_loop'));
  assert.ok(withEquipment('seated_mini_band_hip_abduction','mini_loop','stable_support'));
  assert.ok(!withEquipment('standing_band_hamstring_curl','mini_loop'));
  assert.ok(withEquipment('standing_band_hamstring_curl','mini_loop','stable_support'));
  assert.ok(!withEquipment('dumbbell_bench_press_flat','dumbbells'));
  assert.ok(withEquipment('dumbbell_bench_press_flat','dumbbells','bench'));
  assert.ok(!withEquipment('barbell_bench_press_flat','barbell','bench'));
  assert.ok(withEquipment('barbell_bench_press_flat','barbell','bench','rack'));
  assert.ok(!withEquipment('assisted_pull_up','bodyweight'));
  assert.ok(withEquipment('assisted_pull_up','assisted_machine'));
  assert.ok(withEquipment('bodyweight_squat','bodyweight'));
  assert.ok(!withEquipment('bodyweight_squat','dumbbells'));
  assert.ok(withEquipment('single_leg_rdl','bodyweight'));
  assert.ok(withEquipment('single_leg_rdl','dumbbells'));
});

test('same shared content binds separate gym variants without wrong matches',()=>{
  const dumbbell=equipmentFixture('military_press_with_a_kettlebell','Армейский жим с гантелью (одной рукой)','a32965da-8596-4457-ac8e-2da7a056e8bd');
  const kettlebell=equipmentFixture('military_press_with_a_kettlebell','Армейский жим с гирей (одной рукой)','0078e768-1afd-4824-9f99-b4b8f3628982');
  const dumbbellPush=equipmentFixture('push_press_with_a_barbell','Подъёмы на грудь (Push Press) с гантелями','c3fc0e3c-6295-4ac1-afec-4845c5cdb0bb');
  const barbellPush=equipmentFixture('push_press_with_a_barbell','Подъёмы на грудь (Push Press) со штангой','4fd1e5c3-0bce-4236-9568-03b094441e78');
  const fixtures=[dumbbell,kettlebell,dumbbellPush,barbellPush];
  const filter=(...keys:EquipmentKey[])=>filterExercisesForList(fixtures,'',new Set(),undefined,{selectedEquipment:new Set(keys)}).map(row=>row.id);
  assert.deepEqual(filter('kettlebell'),[kettlebell.id]);
  assert.deepEqual(filter('dumbbells'),[dumbbell.id,dumbbellPush.id]);
  assert.deepEqual(filter('barbell','rack'),[barbellPush.id]);
  assert.deepEqual(filter('kettlebell','dumbbells'),[dumbbell.id,kettlebell.id,dumbbellPush.id]);
});

test('unbound and custom exercises stay unknown, never classified from a name or guessed equipment',()=>{
  const custom={...equipmentFixture('bodyweight_squat'),is_custom:true};
  const owned={...equipmentFixture('bodyweight_squat'),created_by_user_id:'owner'};
  const unbound={...equipmentFixture('bodyweight_squat'),catalog_content_id:null};
  const noBinding=createExercise('random-uuid','Приседания (классические)',[]);
  const malicious=equipmentFixture('__proto__','name');
  for(const fixture of [custom,owned,unbound,noBinding,malicious]){
    assert.equal(getExerciseEquipmentProfile(fixture),undefined);
    assert.ok(!matchesExerciseEquipment(fixture,new Set<EquipmentKey>(['bodyweight'])));
    assert.ok(matchesExerciseEquipment(fixture,new Set<EquipmentKey>(['unknown'])));
    assert.ok(matchesExerciseEquipment(fixture,new Set<EquipmentKey>()));
  }
  assert.deepEqual(deriveAvailableEquipment([custom]).map(option=>option.id),['unknown']);
});

test('equipment, aliases, category and muscles work together; archived custom remains excluded by default',()=>{
  const category={id:'runtime-legs',name:'Ноги',order:1};
  const fixtures=[
    equipmentFixture('mini_band_clamshell'),
    equipmentFixture('side_lying_clamshell'),
    equipmentFixture('mini_band_squat'),
    {...equipmentFixture('mini_band_clamshell','Архивная ракушка','archived'),is_custom:true,archived_at:'2026-01-01'},
  ];
  const filter=(search:string,muscles:string[],...equipment:EquipmentKey[])=>filterExercisesForList(fixtures,search,new Set(muscles),category,{selectedEquipment:new Set(equipment)});
  assert.deepEqual(filter('ракушка',['Средняя ягодичная мышца'],'mini_loop').map(row=>row.catalog_content_id),['mini_band_clamshell']);
  assert.deepEqual(filter('ракушка',['Средняя ягодичная мышца'],'bodyweight').map(row=>row.catalog_content_id),['side_lying_clamshell']);
  assert.equal(filter('ракушка',['Квадрицепс'],'mini_loop').length,0);
  assert.deepEqual(deriveAvailableEquipment(fixtures).map(option=>option.id),['bodyweight','mini_loop']);
  assert.deepEqual(deriveAvailableEquipment(fixtures,true).map(option=>option.id),['bodyweight','mini_loop','unknown']);
  assert.match(getExerciseEquipmentLabel(equipmentFixture('band_lat_pulldown')),/Резинка \(длинная\).*Надёжное крепление/);
});

test('Romanian deadlift is a leg target, available in Back only with secondary scope, same identity', () => {
  const back = { id: 'legacy-back-id', name: 'Спина', order: 4 };
  const legs = { id: 'legs-id', name: 'Ноги', order: 5 };
  const rdl = createExercise('d7bd1c61-07cb-489f-8eb8-14db6602862b', 'Румынская становая тяга', ['Поясница', 'Ягодицы'], back.id);
  rdl.catalog_content_id = 'romanian_deadlift';
  rdl.canonical_exercise_id = rdl.id;
  rdl.category = back;
  const options = { restrictToCategory: true };
  assert.deepEqual(filterExercisesForList([rdl], '', new Set(), legs, options), [rdl]);
  assert.equal(filterExercisesForList([rdl], '', new Set(['Ягодичные мышцы']), legs, options).length, 1);
  assert.equal(filterExercisesForList([rdl], '', new Set(['Задняя поверхность бедра']), legs, options).length, 1);
  assert.equal(filterExercisesForList([rdl], '', new Set(), back, options).length, 0);
  assert.deepEqual(filterExercisesForList([rdl], '', new Set(['Разгибатели спины']), back, {...options, muscleScope: 'all'}), [rdl]);
  assert.equal(rdl.category_id, back.id);
  assert.equal(rdl.id, rdl.canonical_exercise_id);
});

test('secondary scope is optional, broad and detailed glutes are not conflated, and filters combine with equipment', () => {
  const legs = { id: 'legs-id', name: 'Ноги', order: 5 };
  const broad = {...createExercise('legacy-unbound', 'Старая карточка', ['Ягодицы'], legs.id), category:legs, catalog_content_id:null};
  const dumbbell = {...createExercise('dumbbell', 'Румынская тяга с гантелями', [], legs.id), category:legs, catalog_content_id:'dumbbell_romanian_deadlift'};
  const candidates = [broad,dumbbell];
  const options = { restrictToCategory: true };
  assert.deepEqual(filterExercisesForList(candidates, '', new Set(['Ягодичные мышцы']), legs, options), candidates);
  assert.deepEqual(filterExercisesForList(candidates, '', new Set(['Большая ягодичная мышца']), legs, options), [dumbbell]);
  assert.equal(filterExercisesForList(candidates, '', new Set(['Большая ягодичная мышца']), legs, {...options, selectedEquipment:new Set<EquipmentKey>(['barbell'])}).length, 0);
  assert.deepEqual(filterExercisesForList(candidates, '', new Set(['Большая ягодичная мышца']), legs, {...options, selectedEquipment:new Set<EquipmentKey>(['dumbbells'])}), [dumbbell]);
});

test('cardio remains a separate modality and unvetted/custom exercises retain original category', () => {
  const cardio = {id:'cardio-id',name:'Кардио',order:7};
  const legs = {id:'legs-id',name:'Ноги',order:5};
  const bike = {...createExercise('bike','Велосипед',[],cardio.id),category:cardio,catalog_content_id:'outdoor_cycling'};
  const legacy = {...createExercise('old','Старое упражнение',[],legs.id),category:legs,catalog_content_id:null};
  const custom = {...createExercise('custom','Мой велосипед',['Ягодицы'],cardio.id),category:cardio,is_custom:true};
  const options = {restrictToCategory:true,muscleScope:'all' as const};
  assert.deepEqual(filterExercisesForList([bike,legacy,custom],'',new Set(),legs,options),[legacy]);
  assert.deepEqual(filterExercisesForList([bike,legacy,custom],'',new Set(),cardio,options),[bike,custom]);
});

test('reviewed duplicate browse aliases pick the stored category representative and preserve all history IDs', () => {
  const chest = {id:'chest-id',name:'Грудь',order:1};
  const arms = {id:'arms-id',name:'Руки',order:2};
  const a = {...createExercise('28a45398-b157-4cc9-ac8b-552cb6bd12d1','Жим штанги лёжа узким хватом',[],chest.id),category:chest,catalog_content_id:'close_grip_bench_press'};
  const b = {...createExercise('ae86d718-e26c-4428-93b6-c0aee328419b','Жим лёжа узким хватом',[],arms.id),category:arms,catalog_content_id:'close_grip_bench_press'};
  const unrelated = {...createExercise('not-reviewed-id','Жим лёжа узким хватом',[],arms.id),category:arms,catalog_content_id:'close_grip_bench_press'};
  const opts = {restrictToCategory:true};
  assert.deepEqual(filterExercisesForList([a,b],'жим лёжа узким',new Set(),chest,opts).map(x=>x.id), [a.id]);
  assert.deepEqual(filterExercisesForList([a,b],'жим штанги лёжа узким',new Set(),arms,opts).map(x=>x.id), [b.id]);
  assert.deepEqual(filterExercisesForList([a,b,unrelated],'',new Set(),arms,opts).map(x=>x.id), [b.id,unrelated.id]);
  assert.deepEqual(filterExercisesForList([a,b],'',new Set(),undefined).map(x=>x.id), [a.id,b.id]);
  assert.equal(a.category_id,chest.id); assert.equal(b.category_id,arms.id);
});

test('scoped Back chips omit unrelated leg and arm targets while secondary RDL remains available', () => {
  const back = {id:'back-id',name:'Спина',order:1};
  const rdl = {...createExercise('rdl','Румынская тяга',[],back.id),category:back,catalog_content_id:'romanian_deadlift'};
  const row = {...createExercise('row','Тяга штанги в наклоне',[],back.id),category:back,catalog_content_id:'barbell_row'};
  const legacy = {...createExercise('unknown','Старое упражнение',['Неуточнённая мышца'],back.id),category:back,catalog_content_id:null};
  const filters = deriveAvailableMuscles([rdl,row,legacy],back,{restrictToCategory:true,muscleScope:'all'}).map(x=>x.name);
  assert.ok(filters.includes('Разгибатели спины'));
  assert.ok(filters.includes('Неуточнённая мышца'));
  assert.ok(!filters.includes('Задняя поверхность бедра'));
  assert.ok(!filters.includes('Большая ягодичная мышца'));
  assert.ok(!filters.includes('Бицепсы'));
  assert.ok(filterExercisesForList([rdl,row,legacy],'',new Set(['Разгибатели спины']),back,{restrictToCategory:true,muscleScope:'all'}).some(row=>row.id === rdl.id));
});
