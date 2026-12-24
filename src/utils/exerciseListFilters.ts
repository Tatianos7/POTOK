import type { Exercise, Muscle } from '../types/workout';
import type { ExerciseCategory } from '../types/workout';
import { getExerciseContentForExercise } from './exerciseContentLookup';
import { normalizeExerciseMuscleName, normalizeExerciseMuscleNames } from './muscleNormalizer';
import { getMuscleLabel } from './muscleLabels';
import { matchesExerciseEquipment, type EquipmentKey } from '../data/exerciseEquipment';
import { resolveWorkoutMuscleKeys } from './workoutMuscleKeyResolver';

type CategoryMuscleFilter = {
  id: string;
  name: string;
  muscleKeys: readonly string[];
  muscleNames?: readonly string[];
};

export type ExerciseMuscleScope = 'primary' | 'all';

type ExerciseListFilterOptions = {
  muscleScope?: ExerciseMuscleScope;
  restrictToCategory?: boolean;
  includeArchived?: boolean;
  selectedEquipment?: ReadonlySet<EquipmentKey>;
};

const CATEGORY_MUSCLE_FILTERS: Record<string, readonly CategoryMuscleFilter[]> = {
  arms: [
    { id: 'arms-biceps', name: 'Бицепс', muscleKeys: ['biceps'], muscleNames: ['Бицепс', 'Бицепсы'] },
    { id: 'arms-forearms', name: 'Предплечья', muscleKeys: ['forearms', 'forearms_back'], muscleNames: ['Предплечья'] },
    { id: 'arms-brachialis', name: 'Плечевая мышца (брахиалис)', muscleKeys: ['brachialis'], muscleNames: ['Плечевая мышца (брахиалис)'] },
    { id: 'arms-triceps', name: 'Трицепс', muscleKeys: ['triceps'], muscleNames: ['Трицепс', 'Трицепсы'] },
  ],
  shoulders: [
    { id: 'shoulders-front', name: 'Передние дельты', muscleKeys: ['front_delts'] },
    { id: 'shoulders-middle', name: 'Средние дельты', muscleKeys: ['middle_delts', 'side_delts'], muscleNames: ['Боковые дельты', 'Средняя дельта'] },
    { id: 'shoulders-rear', name: 'Задние дельты', muscleKeys: ['rear_delts'] },
    { id: 'shoulders-rotator-cuff', name: 'Вращательная манжета плеча', muscleKeys: ['rotator_cuff'] },
    { id: 'shoulders-supraspinatus', name: 'Надостная мышца', muscleKeys: ['supraspinatus'] },
    { id: 'shoulders-traps', name: 'Трапециевидные мышцы', muscleKeys: ['traps','trapezoid','trapezius','traps_upper','upper_traps','traps_middle','middle_traps','lower_traps'], muscleNames: ['Трапеция','Трапециевидная мышца','Верх трапеций','Средняя часть трапеций','Нижняя часть трапеций'] },
    { id: 'shoulders-rhomboids', name: 'Ромбовидные мышцы', muscleKeys: ['rhomboids'] },
    { id: 'shoulders-neck', name: 'Передняя поверхность шеи', muscleKeys: ['front_neck'] },
  ],
  chest: [
    {
      id: 'chest-main',
      name: 'Грудные мышцы',
      muscleKeys: ['chest'],
      muscleNames: ['Грудные мышцы', 'Грудь', 'Грудь — середина', 'Грудь (середина)', 'Средний пучок'],
    },
    { id: 'chest-serratus', name: 'Передняя зубчатая мышца', muscleKeys: ['serratus'] },
    {
      id: 'chest-upper',
      name: 'Верх грудных мышц',
      muscleKeys: ['upper_chest'],
      muscleNames: ['Верх грудных мышц', 'Грудь — верх', 'Грудь (верх)', 'Верхний пучок'],
    },
  ],
  back: [
    {
      id: 'back-lats',
      name: 'Широчайшие',
      muscleKeys: ['lats', 'teres_major'],
      muscleNames: ['Широчайшие', 'Широчайшие мышцы спины', 'Большая круглая мышца'],
    },
    {
      id: 'back-trapezius',
      name: 'Трапециевидные',
      muscleKeys: [
        'traps',
        'trapezius',
        'trapezoid',
        'upper_traps',
        'middle_traps',
        'lower_traps',
        'traps_upper',
        'traps_middle',
        'traps_lower',
      ],
      muscleNames: [
        'Трапециевидные',
        'Трапециевидная мышца',
        'Трапеции',
        'Трапеция',
        'Верх трапеций',
        'Средняя часть трапеций',
        'Нижняя часть трапеций',
      ],
    },
    { id: 'back-rhomboids', name: 'Ромбовидные мышцы', muscleKeys: ['rhomboids'] },
    { id: 'back-teres-major', name: 'Большая круглая мышца', muscleKeys: ['teres_major'] },
    { id: 'back-rear-delts', name: 'Задние дельты', muscleKeys: ['rear_delts'] },
    {
      id: 'back-lower-back',
      name: 'Поясница',
      muscleKeys: ['lower_back'],
      muscleNames: ['Поясница'],
    },
    {
      id: 'back-erectors',
      name: 'Разгибатели спины',
      muscleKeys: ['erectors'],
      muscleNames: ['Разгибатели спины'],
    },
  ],
  legs: [
    {
      id: 'legs-quads',
      name: 'Квадрицепс',
      muscleKeys: ['quads'],
      muscleNames: ['Квадрицепс', 'Квадрицепсы'],
    },
    {
      id: 'legs-hamstrings',
      name: 'Задняя поверхность бедра',
      muscleKeys: ['hamstrings'],
      muscleNames: ['Бицепс бедра', 'Бицепсы бедра', 'Задняя поверхность бедра'],
    },
    {
      id: 'legs-glutes',
      name: 'Ягодичные мышцы',
      muscleKeys: ['glutes', 'gluteus_maximus', 'gluteus_medius', 'gluteus_minimus'],
      muscleNames: ['Ягодичные мышцы', 'Ягодицы', 'Ягодичная'],
    },
    { id: 'legs-glute-max', name: 'Большая ягодичная мышца', muscleKeys: ['gluteus_maximus'], muscleNames: ['Большая ягодичная мышца'] },
    { id: 'legs-glute-med', name: 'Средняя ягодичная мышца', muscleKeys: ['gluteus_medius'], muscleNames: ['Средняя ягодичная мышца'] },
    { id: 'legs-glute-min', name: 'Малая ягодичная мышца', muscleKeys: ['gluteus_minimus'], muscleNames: ['Малая ягодичная мышца'] },
    {
      id: 'legs-adductors',
      name: 'Приводящие мышцы',
      muscleKeys: ['adductors'],
      muscleNames: ['Приводящие мышцы', 'Приводящие'],
    },
    {
      id: 'legs-abductors',
      name: 'Отводящие мышцы бедра',
      muscleKeys: ['abductors', 'gluteus_medius', 'gluteus_minimus'],
      muscleNames: ['Отводящие мышцы бедра', 'Отводящие мышцы'],
    },
    {
      id: 'legs-calves',
      name: 'Икроножные мышцы',
      muscleKeys: ['calves', 'gastrocnemius', 'soleus'],
      muscleNames: ['Икроножные мышцы', 'Икроножные'],
    },
    { id: 'legs-hip-flexors', name: 'Сгибатели бедра', muscleKeys: ['hip_flexors'] },
    { id: 'legs-shin', name: 'Передняя поверхность голени', muscleKeys: ['calves_front','tibialis_anterior'] },
    { id: 'legs-gastrocnemius', name: 'Икроножная мышца', muscleKeys: ['gastrocnemius'], muscleNames: ['Икроножная мышца'] },
    { id: 'legs-soleus', name: 'Камбаловидная мышца', muscleKeys: ['soleus'], muscleNames: ['Камбаловидная мышца'] },
  ],
  abs: [
    {
      id: 'abs-abs',
      name: 'Пресс',
      muscleKeys: ['abs', 'core', 'core_muscles', 'core_front', 'lower_abs', 'lower_core'],
      muscleNames: ['Пресс', 'Прямая мышца живота', 'Прямая — верх', 'Прямая — низ', 'Кор', 'Нижний кор'],
    },
    { id: 'abs-hip-flexors', name: 'Сгибатели бедра', muscleKeys: ['hip_flexors'] },
    { id: 'abs-back-erectors', name: 'Разгибатели спины', muscleKeys: ['erectors','lower_back'], muscleNames: ['Поясница'] },
    { id: 'abs-deep', name: 'Поперечная мышца живота', muscleKeys: ['transversus_abdominis'], muscleNames: ['Поперечная мышца живота'] },
    {
      id: 'abs-obliques',
      name: 'Косые мышцы живота',
      muscleKeys: ['obliques', 'obliques_front'],
      muscleNames: ['Косые мышцы живота', 'Косые мышцы', 'Косые'],
    },
  ],
  cardio: [
    { id: 'cardio-conditioning', name: 'Кардио', muscleKeys: ['cardio'] },
    { id: 'cardio-quads', name: 'Квадрицепс', muscleKeys: ['quads'], muscleNames: ['Квадрицепсы'] },
    { id: 'cardio-glutes', name: 'Ягодичные мышцы', muscleKeys: ['glutes','gluteus_maximus','gluteus_medius','gluteus_minimus'], muscleNames: ['Ягодицы','Ягодичная'] },
    { id: 'cardio-hamstrings', name: 'Задняя поверхность бедра', muscleKeys: ['hamstrings'], muscleNames: ['Бицепс бедра', 'Бицепсы бедра', 'Задняя поверхность бедра'] },
    { id: 'cardio-calves', name: 'Икроножные мышцы', muscleKeys: ['calves','gastrocnemius','soleus'], muscleNames: ['Икры'] },
    { id: 'cardio-hip-flexors', name: 'Сгибатели бедра', muscleKeys: ['hip_flexors'] },
    { id: 'cardio-core', name: 'Мышцы кора', muscleKeys: ['core','core_muscles','abs','obliques','transversus_abdominis'], muscleNames: ['Кор','Пресс'] },
  ],
};

function normalizeCategoryValue(value?: string | null) {
  return String(value ?? '').trim().toLowerCase();
}

export function getCategoryFilterKey(category?: ExerciseCategory | null): string | null {
  const candidates = [
    normalizeCategoryValue(category?.id),
    normalizeCategoryValue(category?.name),
  ];

  if (candidates.some((value) => value === 'arms' || value === 'руки')) return 'arms';
  if (candidates.some((value) => value === 'chest' || value === 'грудь')) return 'chest';
  if (candidates.some((value) => value === 'back' || value === 'спина')) return 'back';
  if (candidates.some((value) => value === 'legs' || value === 'ноги')) return 'legs';
  if (candidates.some((value) => value === 'shoulders' || value === 'плечи')) return 'shoulders';
  if (candidates.some((value) => value === 'glutes' || value === 'ягодицы' || value === 'ягодичные')) return 'glutes';
  if (candidates.some((value) => value === 'cardio' || value === 'кардио')) return 'cardio';
  if (candidates.some((value) => value === 'abs' || value === 'core' || value === 'пресс')) return 'abs';

  return null;
}

function getExerciseTargetMuscleKeys(exercise: Exercise, scope: ExerciseMuscleScope): string[] {
  const content = getExerciseContentForExercise(exercise);
  if (!content) return [];
  return [...new Set([...(content.primary_muscles ?? []), ...(scope === 'all' ? content.secondary_muscles ?? [] : [])])];
}

function muscleKeyMatches(keys: readonly string[], targetKeys: readonly string[]) {
  // Match exact or equivalent legacy keys, never infer a precise muscle from a broad group.
  const match = new Set([...targetKeys, ...resolveWorkoutMuscleKeys(targetKeys)]);
  return [...keys, ...resolveWorkoutMuscleKeys(keys)].some(key => match.has(key));
}

function getCuratedFiltersForCategory(category?: ExerciseCategory | null) {
  const categoryKey = getCategoryFilterKey(category);
  return categoryKey === 'glutes'
    ? CATEGORY_MUSCLE_FILTERS.legs.filter(filter => filter.id.startsWith('legs-glut'))
    : categoryKey ? CATEGORY_MUSCLE_FILTERS[categoryKey] : undefined;
}

function isActiveExerciseForList(exercise: Exercise) {
  return !exercise.archived_at;
}

function exerciseMatchesCuratedFilter(exercise: Exercise, filter: CategoryMuscleFilter, scope: ExerciseMuscleScope = 'primary') {
  const targetKeys = getExerciseTargetMuscleKeys(exercise, scope);
  if (targetKeys.length > 0) return muscleKeyMatches(targetKeys, filter.muscleKeys);

  const filterNames = new Set([filter.name, ...filter.muscleKeys.map(getMuscleLabel), ...(filter.muscleNames ?? [])].map(normalizeExerciseMuscleName));
  return (exercise.muscles ?? []).some((muscle) => filterNames.has(normalizeExerciseMuscleName(muscle.name || ''))
    || muscleKeyMatches([muscle.name || ''], filter.muscleKeys));
}

// Add vetted targets in the selected scope not covered by familiar filters.
// Unbound legacy cards have no reliable roles: retain their linked names.
function getUncoveredPrimaryMuscleLabels(
  exercise: Exercise,
  filters: readonly CategoryMuscleFilter[],
  scope: ExerciseMuscleScope = 'primary',
  scopedCategory?: ExerciseCategory | null,
): string[] {
  const keys = getExerciseTargetMuscleKeys(exercise, scope);
  const notAGroupTarget = (nameOrKey: string) => !Object.values(CATEGORY_MUSCLE_FILTERS)
    .some(entries => entries.some(filter => muscleKeyMatches([nameOrKey], filter.muscleKeys)
      || (filter.muscleNames ?? []).includes(nameOrKey)));
  const hasOrigin = !scopedCategory || exercise.category_id === scopedCategory.id;
  if (keys.length) {
    return [...new Set(keys
      .filter((key) => !filters.some((filter) => muscleKeyMatches([key], filter.muscleKeys)))
      // A section should not show chips belonging to other sections. Only
      // unknown target labels on the original card remain reachable here.
      .filter(key => !scopedCategory || (hasOrigin && notAGroupTarget(key)))
      .map(getMuscleLabel))];
  }
  if (!scopedCategory && filters.some((filter) => exerciseMatchesCuratedFilter(exercise, filter, scope))) return [];
  return [...new Set((exercise.muscles ?? [])
    .map((muscle) => normalizeExerciseMuscleName(muscle.name || '')).filter(Boolean)
    .filter(name => !scopedCategory || (hasOrigin && notAGroupTarget(name))))];
}

/** Browse sections derive from the same vetted muscles as the card, not
 * its single storage category. Cardio is a modality, not a strength target.
 * Custom and unvetted cards preserve original placement; never guess their roles. */
export function matchesExerciseBrowseCategory(
  exercise: Exercise,
  category?: ExerciseCategory | null,
  scope: ExerciseMuscleScope = 'primary',
): boolean {
  if (!category) return true;
  const key = getCategoryFilterKey(category);
  const ownKey = getCategoryFilterKey(exercise.category ?? { id: exercise.category_id, name: '', order: 0 });
  const origin = exercise.category_id === category.id || (key !== null && key === ownKey);
  if (!key || exercise.is_custom || exercise.created_by_user_id) return origin;
  const content = getExerciseContentForExercise(exercise);
  if (!content) return origin;
  const trainingCategory = (content as typeof content & { reviewed_training_category?: string }).reviewed_training_category ?? content.category;
  const reviewedKey = getCategoryFilterKey({id: trainingCategory, name: trainingCategory, order: 0});
  if (reviewedKey === 'cardio' || key === 'cardio') return reviewedKey === 'cardio' && key === 'cardio';
  const keys = getExerciseTargetMuscleKeys(exercise, scope);
  const filters = getCuratedFiltersForCategory(category) ?? [];
  if (filters.some(filter => muscleKeyMatches(keys, filter.muscleKeys))) return true;
  // Unknown targets must remain reachable under their original category.
  const hasAnyKnownTarget = Object.entries(CATEGORY_MUSCLE_FILTERS)
    .some(([group, entries]) => group !== 'cardio' && entries.some(filter => muscleKeyMatches(keys, filter.muscleKeys)));
  return !hasAnyKnownTarget && (reviewedKey ? reviewedKey === key : origin);
}

function browseCandidates(exercises: Exercise[], category: ExerciseCategory | null | undefined, options: ExerciseListFilterOptions) {
  return exercises.filter(exercise => (options.includeArchived || isActiveExerciseForList(exercise)) &&
    (!options.restrictToCategory || !getCategoryFilterKey(category) ||
      matchesExerciseBrowseCategory(exercise, category, options.muscleScope)));
}

export function deriveAvailableMuscles(
  exercises: Exercise[],
  category?: ExerciseCategory | null,
  options: ExerciseListFilterOptions = {},
): Muscle[] {
  const curatedFilters = getCuratedFiltersForCategory(category);
  const activeExercises = browseCandidates(exercises, category, options);
  const scope = options.muscleScope ?? 'primary';

  if (curatedFilters) {
    const available = curatedFilters
      .filter((filter) => activeExercises.some((exercise) => exerciseMatchesCuratedFilter(exercise, filter, scope)))
      .map((filter) => ({ id: filter.id, name: filter.name }));
    const fallback = new Set(activeExercises.flatMap((exercise) => getUncoveredPrimaryMuscleLabels(exercise, curatedFilters, scope, options.restrictToCategory ? category : undefined)));
    for (const name of [...fallback].sort((a,b) => a.localeCompare(b,'ru'))) {
      if (!available.some((filter) => filter.name === name)) available.push({ id: 'primary:' + name, name });
    }
    return available;
  }

  const musclesMap = new Map<string, Muscle>();

  activeExercises.forEach((exercise) => {
    exercise.muscles?.forEach((muscle) => {
      const normalizedName = normalizeExerciseMuscleName(muscle.name || '');
      if (!normalizedName) return;
      if (!musclesMap.has(normalizedName)) {
        musclesMap.set(normalizedName, { id: normalizedName, name: normalizedName });
      }
    });
  });

  return Array.from(musclesMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}

export function dedupeExercisesForList(exercises: Exercise[]): Exercise[] {
  const exercisesMap = new Map<string, Exercise>();

  exercises.forEach((exercise) => {
    const exerciseName = exercise.name.trim();
    if (!exerciseName) return;

    const currentMuscles = exercise.muscles ?? [];
    const key = exercise.is_custom || exercise.catalog_content_id !== undefined
      ? 'id:' + (exercise.is_custom ? exercise.id : exercise.canonical_exercise_id ?? exercise.id)
      : 'legacy:' + exercise.category_id + ':' + exerciseName;
    const existing = exercisesMap.get(key);
    if (!existing) {
      exercisesMap.set(key, exercise);
      return;
    }

    const existingMuscles = existing.muscles ?? [];
    const existingHasMuscles = existingMuscles.length > 0;
    const currentHasMuscles = currentMuscles.length > 0;

    if (currentHasMuscles && !existingHasMuscles) {
      exercisesMap.set(key, exercise);
      return;
    }

    if (!currentHasMuscles && existingHasMuscles) {
      return;
    }

    const mergedMuscles = normalizeExerciseMuscleNames([
      ...existingMuscles.map((muscle) => muscle.name),
      ...currentMuscles.map((muscle) => muscle.name),
    ]).map((name) => ({ id: name, name }));

    exercisesMap.set(key, {
      ...existing,
      muscles: mergedMuscles,
    });
  });

  return Array.from(exercisesMap.values());
}

// These exact legacy row IDs were reviewed as duplicate browse aliases, not
// identities to migrate. Every workout/history ID remains distinct. Prefer the
// original row in its own section, even when both are eligible in that section.
const BROWSE_ALIAS_GROUPS = [
  [{id:'28a45398-b157-4cc9-ac8b-552cb6bd12d1',content:'close_grip_bench_press',name:'Жим штанги лёжа узким хватом'},
   {id:'ae86d718-e26c-4428-93b6-c0aee328419b',content:'close_grip_bench_press',name:'Жим лёжа узким хватом'}],
  [{id:'981e7fd3-5ef7-4abd-b21f-cc81c948f900',content:'dumbbell_pullover',name:'Пулловер с гантелью лёжа'},
   {id:'be8dcd3e-d131-4997-b10e-1dc924794e93',content:'dumbbell_pullover',name:'Пулловер с гантелью лёжа'}],
  [{id:'45db4309-56a5-48ae-aee6-ceef58d485be',content:'chin_ups_underhand',name:'Подтягивания обратным хватом'},
   {id:'f1c697f3-2bb7-4617-838b-80cb223f18f7',content:'chin_ups_underhand_back',name:'Подтягивания обратным хватом'}],
] as const;

function getReviewedBrowseAlias(exercise: Exercise) {
  if (exercise.is_custom || exercise.created_by_user_id || exercise.archived_at) return undefined;
  return BROWSE_ALIAS_GROUPS.find(group => group.some(row => row.id === exercise.id && row.content === exercise.catalog_content_id));
}

function dedupeReviewedBrowseAliases(exercises: Exercise[], category?: ExerciseCategory | null) {
  const representatives = new Map<string, Exercise>();
  const aliasKeys = new Map<string, string>();
  for (const exercise of exercises) {
    const group = getReviewedBrowseAlias(exercise);
    if (!group) continue;
    const key = group[0].id;
    aliasKeys.set(exercise.id, key);
    const current = representatives.get(key);
    const own = category?.id === exercise.category_id;
    const currentOwn = category?.id === current?.category_id;
    if (!current || (own && !currentOwn) || (own === currentOwn && exercise.id < current.id)) representatives.set(key, exercise);
  }
  return exercises.filter(exercise => {
    const key = aliasKeys.get(exercise.id);
    return !key || representatives.get(key)?.id === exercise.id;
  });
}

const normalizeExerciseSearch = (value: string) => value.normalize('NFC').trim().toLowerCase().replace(/ё/g, 'е');

export function filterExercisesForList(
  exercises: Exercise[],
  searchTerm: string,
  selectedMuscles: Set<string>,
  category?: ExerciseCategory | null,
  options: ExerciseListFilterOptions = {},
): Exercise[] {
  let filtered = dedupeExercisesForList(browseCandidates(exercises, category, options));
  if (options.restrictToCategory && getCategoryFilterKey(category)) filtered = dedupeReviewedBrowseAliases(filtered, category);
  const scope = options.muscleScope ?? 'primary';

  if (searchTerm.trim()) {
    const term = normalizeExerciseSearch(searchTerm);
    filtered = filtered.filter(
      (exercise) =>
        normalizeExerciseSearch(exercise.name).includes(term) ||
        (options.restrictToCategory && getReviewedBrowseAlias(exercise)?.some(row => normalizeExerciseSearch(row.name).includes(term))) ||
        (Boolean(exercise.catalog_content_id) && !exercise.is_custom
          && getExerciseContentForExercise(exercise)?.aliases?.some((alias) => normalizeExerciseSearch(alias).includes(term))) ||
        getExerciseTargetMuscleKeys(exercise, scope).some(key => normalizeExerciseSearch(getMuscleLabel(key)).includes(term)
          || (key === 'hamstrings' && ['бицепс бедра','бицепсы бедра'].some(alias => alias.includes(term)))) ||
        (!getExerciseContentForExercise(exercise) && exercise.muscles?.some((muscle) => normalizeExerciseSearch(muscle.name || '').includes(term))),
    );
  }

  if (selectedMuscles.size > 0) {
    const curatedFilters = getCuratedFiltersForCategory(category);

    if (curatedFilters) {
      const selectedFilters = curatedFilters.filter((filter) => selectedMuscles.has(filter.name));
      filtered = filtered.filter((exercise) =>
        selectedFilters.some((filter) => exerciseMatchesCuratedFilter(exercise, filter, scope))
        || getUncoveredPrimaryMuscleLabels(exercise, curatedFilters, scope, options.restrictToCategory ? category : undefined).some((label) => selectedMuscles.has(label)),
      );
    } else {
      filtered = filtered.filter((exercise) => {
        if (!exercise.muscles || exercise.muscles.length === 0) return false;
        return exercise.muscles.some((muscle) => {
          const normalizedName = normalizeExerciseMuscleName(muscle.name || '');
          return selectedMuscles.has(muscle.name) || selectedMuscles.has(normalizedName);
        });
      });
    }
  }

  if (options.selectedEquipment?.size) {
    const equipment = options.selectedEquipment;
    filtered = filtered.filter((exercise) => matchesExerciseEquipment(exercise, equipment));
  }
  return filtered;
}
