import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildExerciseMuscleLinkRows,
  canArchiveCustomExercise,
  canDeleteCustomExercise,
  canEditCustomExercise,
  canRestoreCustomExercise,
  exerciseService,
  isActiveExercise,
  isArchivedExercise,
  isExerciseDefinitionSchemaGapError,
} from '../exerciseService';
import type { Exercise, Muscle } from '../../types/workout';

function installLocalStorageMock() {
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value);
      },
      removeItem: (key: string) => {
        storage.delete(key);
      },
      clear: () => {
        storage.clear();
      },
    },
  });
}

function createExercise(name: string, muscles: string[], overrides?: Partial<Exercise>): Exercise {
  return {
    id: overrides?.id ?? `id-${name}-${muscles.join('-') || 'none'}`,
    name,
    category_id: overrides?.category_id ?? 'category-1',
    is_custom: overrides?.is_custom ?? false,
    created_by_user_id: overrides?.created_by_user_id ?? null,
    muscles: muscles.map((muscle) => ({ id: '', name: muscle } as Muscle)),
    ...overrides,
  };
}

test.beforeEach(() => {
  installLocalStorageMock();
});

test('muscles survive category fetch mapping from view rows', () => {
  const service = exerciseService as any;

  const mapped = service.mapExerciseFromViewRow('category-1', {
    id: 'exercise-1',
    exercise_name: 'Жим штанги лёжа',
    canonical_exercise_id: 'exercise-1',
    muscles: ['Грудь', 'Грудь (верх)'],
  }) as Exercise;

  assert.equal(mapped.name, 'Жим штанги лёжа');
  assert.deepEqual(
    mapped.muscles?.map((muscle) => muscle.name),
    ['Средний пучок', 'Верхний пучок'],
  );
});

test('legacy ring pushups row gets canonical_exercise_id mapped to ring_pushups', () => {
  const service = exerciseService as any;

  const mapped = service.mapExerciseFromViewRow('category-chest', {
    id: '2b7b2cf2-3344-4f6f-9f2c-111111111111',
    exercise_name: 'Отжимания на кольцах',
    canonical_exercise_id: null,
    muscles: ['Средний пучок'],
  }) as Exercise;

  assert.equal(mapped.canonical_exercise_id, 'ring_pushups');
});

test('direct fallback path preserves muscles', () => {
  const service = exerciseService as any;

  const mapped = service.mapExerciseFromDirectRow({
    id: 'exercise-2',
    name: 'Скручивания',
    category_id: 'category-2',
    is_custom: false,
    exercise_muscles: [{ muscle: { id: 'm-1', name: 'Прямая мышца живота' } }],
  }) as Exercise;

  assert.equal(mapped.name, 'Скручивания');
  assert.deepEqual(mapped.muscles?.map((muscle) => muscle.name), ['Прямая — верх']);
});

test('dedup keeps version with muscles', () => {
  const service = exerciseService as any;

  const deduplicated = service.mergeExerciseRecords([
    createExercise('Подтягивания', []),
    createExercise('Подтягивания', ['Широчайшие']),
  ]) as Exercise[];

  assert.equal(deduplicated.length, 1);
  assert.deepEqual(deduplicated[0].muscles?.map((muscle) => muscle.name), ['Широчайшие']);
});

test('local fallback returns cached category exercises', () => {
  const service = exerciseService as any;
  const exercises = [createExercise('Жим гантелей', ['Средний пучок'])];

  service.saveExercisesByCategoryToLocalStorage('category-3', exercises);
  const cached = service.getExercisesByCategoryFromLocalStorage('category-3') as Exercise[];

  assert.equal(cached.length, 1);
  assert.equal(cached[0].name, 'Жим гантелей');
  assert.deepEqual(cached[0].muscles?.map((muscle) => muscle.name), ['Средний пучок']);
});

test('custom exercises local read path returns only user-owned custom exercises', () => {
  const service = exerciseService as any;
  const userExercises = [
    createExercise('Мой жим в тренажере', ['Средний пучок'], {
      is_custom: true,
      created_by_user_id: 'user-1',
    }),
  ];
  const otherUserExercises = [
    createExercise('Чужое упражнение', ['Широчайшие'], {
      is_custom: true,
      created_by_user_id: 'user-2',
    }),
  ];

  service.saveCustomExercisesToLocalStorage('user-1', userExercises);
  service.saveCustomExercisesToLocalStorage('user-2', otherUserExercises);

  const cached = service.getCustomExercisesFromLocalStorage('user-1') as Exercise[];

  assert.equal(cached.length, 1);
  assert.equal(cached[0].name, 'Мой жим в тренажере');
  assert.equal(cached[0].created_by_user_id, 'user-1');
});

test('custom exercises local read path filters archived exercises', () => {
  const service = exerciseService as any;
  service.saveCustomExercisesToLocalStorage('user-1', [
    createExercise('Активное упражнение', ['Средний пучок'], {
      is_custom: true,
      created_by_user_id: 'user-1',
      archived_at: null,
    }),
    createExercise('Архивное упражнение', ['Широчайшие'], {
      is_custom: true,
      created_by_user_id: 'user-1',
      archived_at: '2026-07-27T10:00:00Z',
    }),
  ]);

  const cached = service.getCustomExercisesFromLocalStorage('user-1') as Exercise[];

  assert.deepEqual(cached.map((exercise) => exercise.name), ['Активное упражнение']);
});

test('archived custom exercises local read path returns only archived exercises', () => {
  const service = exerciseService as any;
  service.saveCustomExercisesToLocalStorage('user-1', [
    createExercise('Активное упражнение', ['Средний пучок'], {
      is_custom: true,
      created_by_user_id: 'user-1',
      archived_at: null,
    }),
    createExercise('Архивное упражнение', ['Широчайшие'], {
      is_custom: true,
      created_by_user_id: 'user-1',
      archived_at: '2026-07-27T10:00:00Z',
    }),
  ]);

  const cached = service.getArchivedCustomExercisesFromLocalStorage('user-1') as Exercise[];

  assert.deepEqual(cached.map((exercise) => exercise.name), ['Архивное упражнение']);
});

test('archived custom exercises local read path can be scoped by category', () => {
  const service = exerciseService as any;
  service.saveCustomExercisesToLocalStorage('user-1', [
    createExercise('Архивная грудь', ['Средний пучок'], {
      category_id: 'chest',
      is_custom: true,
      created_by_user_id: 'user-1',
      archived_at: '2026-07-27T10:00:00Z',
    }),
    createExercise('Архивная спина', ['Широчайшие'], {
      category_id: 'back',
      is_custom: true,
      created_by_user_id: 'user-1',
      archived_at: '2026-07-27T10:00:00Z',
    }),
  ]);

  const cached = service.getArchivedCustomExercisesFromLocalStorage('user-1', 'back') as Exercise[];

  assert.deepEqual(cached.map((exercise) => exercise.name), ['Архивная спина']);
});

test('category and search local fallback filter archived exercises', () => {
  const service = exerciseService as any;
  service.saveExercisesByCategoryToLocalStorage('category-1', [
    createExercise('Активный жим', ['Средний пучок'], { archived_at: null }),
    createExercise('Архивный жим', ['Средний пучок'], { archived_at: '2026-07-27T10:00:00Z' }),
  ]);

  const categoryCached = service.getExercisesByCategoryFromLocalStorage('category-1') as Exercise[];
  const searchCached = service.searchExercisesFromLocalStorage('жим', 'category-1') as Exercise[];

  assert.deepEqual(categoryCached.map((exercise) => exercise.name), ['Активный жим']);
  assert.deepEqual(searchCached.map((exercise) => exercise.name), ['Активный жим']);
});

test('muscles are preserved for custom exercises in local read path', () => {
  const service = exerciseService as any;
  const customExercises = [
    createExercise('Махи в кроссовере', ['Задний пучок', 'Средний пучок'], {
      is_custom: true,
      created_by_user_id: 'user-1',
      category_id: 'category-shoulders',
    }),
  ];

  service.saveCustomExercisesToLocalStorage('user-1', customExercises);
  const cached = service.getCustomExercisesFromLocalStorage('user-1') as Exercise[];

  assert.deepEqual(
    cached[0].muscles?.map((muscle) => muscle.name),
    ['Задний пучок', 'Средний пучок'],
  );
});

test('custom browse list still shows user-owned custom exercise when muscle links are missing', () => {
  const service = exerciseService as any;
  const customExercises = [
    createExercise('Старое пользовательское упражнение', [], {
      id: 'custom-old',
      is_custom: true,
      created_by_user_id: 'user-1',
    }),
    createExercise('Новое пользовательское упражнение', ['Широчайшие'], {
      id: 'custom-new',
      is_custom: true,
      created_by_user_id: 'user-1',
    }),
  ];

  const merged = service.mergeExerciseRecords(customExercises) as Exercise[];

  assert.equal(merged.length, 2);
  assert.deepEqual(
    merged.map((exercise) => exercise.name),
    ['Старое пользовательское упражнение', 'Новое пользовательское упражнение'],
  );
});

test('only owner can edit custom exercise', () => {
  assert.equal(
    canEditCustomExercise({ is_custom: true, created_by_user_id: 'user-1' }, 'user-1'),
    true,
  );
  assert.equal(
    canEditCustomExercise({ is_custom: true, created_by_user_id: 'user-2' }, 'user-1'),
    false,
  );
});

test('system exercise cannot be edited through custom edit path', () => {
  assert.equal(
    canEditCustomExercise({ is_custom: false, created_by_user_id: null }, 'user-1'),
    false,
  );
});

test('only owner can delete custom exercise', () => {
  assert.equal(
    canDeleteCustomExercise({ is_custom: true, created_by_user_id: 'user-1' }, 'user-1'),
    true,
  );
  assert.equal(
    canDeleteCustomExercise({ is_custom: true, created_by_user_id: 'user-2' }, 'user-1'),
    false,
  );
});

test('only owner can archive and restore custom exercise', () => {
  assert.equal(
    canArchiveCustomExercise({ is_custom: true, created_by_user_id: 'user-1' }, 'user-1'),
    true,
  );
  assert.equal(
    canArchiveCustomExercise({ is_custom: true, created_by_user_id: 'user-2' }, 'user-1'),
    false,
  );
  assert.equal(
    canRestoreCustomExercise({ is_custom: true, created_by_user_id: 'user-1' }, 'user-1'),
    true,
  );
  assert.equal(
    canRestoreCustomExercise({ is_custom: false, created_by_user_id: 'user-1' }, 'user-1'),
    false,
  );
});

test('archived exercise state is derived from archived_at', () => {
  assert.equal(isArchivedExercise({ archived_at: '2026-07-27T10:00:00Z' }), true);
  assert.equal(isActiveExercise({ archived_at: '2026-07-27T10:00:00Z' }), false);
  assert.equal(isArchivedExercise({ archived_at: null }), false);
  assert.equal(isActiveExercise({ archived_at: null }), true);
});

test('system exercise cannot be deleted through custom delete path', () => {
  assert.equal(
    canDeleteCustomExercise({ is_custom: false, created_by_user_id: null }, 'user-1'),
    false,
  );
});

test('editing custom exercise replaces muscle links correctly', () => {
  assert.deepEqual(buildExerciseMuscleLinkRows('exercise-1', ['m-1', 'm-2']), [
    { exercise_id: 'exercise-1', muscle_id: 'm-1' },
    { exercise_id: 'exercise-1', muscle_id: 'm-2' },
  ]);
});

test('direct-row muscle mapping preserves muscle ids for custom exercise editing', () => {
  const service = exerciseService as any;

  const mapped = service.mapExerciseFromDirectRow({
    id: 'exercise-3',
    name: 'Разведение в тренажёре',
    category_id: 'category-3',
    is_custom: true,
    created_by_user_id: 'user-1',
    exercise_muscles: [{ muscle: { id: 'm-rear-delt', name: 'Задние дельты' } }],
  }) as Exercise;

  assert.equal(mapped.muscles?.[0]?.id, 'm-rear-delt');
  assert.ok(mapped.muscles?.[0]?.name);
});

test('exercise definition card read path treats missing definition schema as non-fatal', () => {
  assert.equal(
    isExerciseDefinitionSchemaGapError({
      message: 'relation "public.exercise_definition_cards" does not exist',
    }),
    true,
  );
  assert.equal(
    isExerciseDefinitionSchemaGapError({
      message: 'column exercise_muscles.role does not exist',
    }),
    true,
  );
});

test('custom exercise fallback does not require exercise_muscles.role contract', () => {
  const service = exerciseService as any;

  const mapped = service.mapExerciseFromDirectRow({
    id: 'custom-4',
    name: 'Мой супермен',
    category_id: 'category-4',
    is_custom: true,
    created_by_user_id: 'user-1',
    exercise_muscles: [{ muscle: { id: 'm-core', name: 'Прямая мышца живота' } }],
  }) as Exercise;

  assert.equal(mapped.name, 'Мой супермен');
  assert.equal(mapped.is_custom, true);
  assert.deepEqual(mapped.muscles?.map((muscle) => muscle.name), ['Прямая — верх']);
});

test('opening exercise definition card can safely render missing content placeholders', () => {
  const service = exerciseService as any;

  const mapped = service.mapExerciseDefinitionCardRow({
    id: 'exercise-10',
    name: 'Жим гантелей сидя',
    primary_muscles: [],
    secondary_muscles: [],
    media: [],
  }) as Exercise;

  assert.equal(mapped.name, 'Жим гантелей сидя');
  assert.equal(mapped.description, null);
  assert.equal(mapped.mistakes, null);
  assert.deepEqual(mapped.primary_muscles, []);
  assert.deepEqual(mapped.secondary_muscles, []);
});

test('shared catalog canonical IDs, not display names, define identity across categories', () => {
  const service = exerciseService as any;
  const a = createExercise('Жим', ['Грудь'], {id:'row-a',canonical_exercise_id:'row-a',catalog_content_id:'bench_press'});
  const b = createExercise('Жим', ['Трицепс'], {id:'row-b',canonical_exercise_id:'row-b',catalog_content_id:'close_grip_bench_press'});
  assert.deepEqual((service.mergeExerciseRecords([a,b,a]) as Exercise[]).map(x => x.id), ['row-a','row-b']);
});

test('cross-category fallback refuses old incomplete cache; verified cache never returns custom rows', () => {
  const service = exerciseService as any;
  const own = createExercise('Пользовательский',[],{is_custom:true,created_by_user_id:'owner'});
  const shared = createExercise('Румынская тяга',['Ягодицы']);
  service.saveExercisesByCategoryToLocalStorage('legs', [shared]);
  assert.throws(() => service.verifiedBrowseCacheOrUnavailable('legs'),/Не удалось загрузить каталог/);
  service.saveVerifiedBrowseCategoryCache('legs',[own,shared]);
  assert.deepEqual(service.verifiedBrowseCacheOrUnavailable('legs').map((x:Exercise)=>x.id),[shared.id]);
  service.saveVerifiedBrowseCategoryCache('empty',[]);
  assert.deepEqual(service.verifiedBrowseCacheOrUnavailable('empty'),[]);
});
