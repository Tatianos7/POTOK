import { useState, useEffect, useMemo, useRef, type MouseEvent, type KeyboardEvent, type CSSProperties } from 'react';
import { Archive, RotateCcw, X, Search, Check, Filter, Edit, Dumbbell } from 'lucide-react';
import { Exercise, ExerciseCategory } from '../types/workout';
import { deriveAvailableMuscles, filterExercisesForList, getCategoryFilterKey, matchesExerciseBrowseCategory, type ExerciseMuscleScope } from '../utils/exerciseListFilters';
import { dedupeExercisesForUi } from '../utils/exerciseDedup';
import { getExerciseContentForExercise } from '../utils/exerciseContentLookup';
import { describeWorkoutMuscleRoles } from '../utils/workoutMuscleKeyResolver';
import ExerciseDefinitionSheet from './ExerciseDefinitionSheet';
import { exerciseService } from '../services/exerciseService';
import { deriveAvailableEquipment, getExerciseEquipmentLabel, type EquipmentKey } from '../data/exerciseEquipment';
import { useExerciseCardViewport } from '../hooks/useExerciseCardViewport';
import { exerciseIllustrationVariants, exerciseIllustrationRowVariants, type ExerciseIllustrationSex } from '../data/exerciseIllustrationVariants';
import { selectExerciseIllustration } from '../utils/exerciseIllustration';
import exerciseThumbnailCrops from '../data/exerciseThumbnailCrops.json';
import { getExerciseThumbnailFill, sampleExerciseThumbnailFill } from '../utils/exerciseThumbnailBackground';

interface ExerciseListSheetProps {
  isOpen: boolean;
  onClose: () => void;
  category: ExerciseCategory | null;
  exercises: Exercise[];
  illustrationSex?: ExerciseIllustrationSex | null;
  onExercisesSelect: (exercises: Exercise[]) => void;
  onEditExercise?: (exercise: Exercise) => void;
  onArchiveExercise?: (exercise: Exercise) => Promise<void> | void;
  onRestoreExercise?: (exercise: Exercise) => Promise<void> | void;
  customExerciseView?: 'active' | 'archived';
  onCustomExerciseViewChange?: (view: 'active' | 'archived') => void;
  searchTerm?: string;
  onSearchChange?: (term: string) => void;
}

export const toggleExerciseSelection = (selected: Set<string>, exerciseId: string) => {
  const next = new Set(selected);
  if (next.has(exerciseId)) {
    next.delete(exerciseId);
  } else {
    next.add(exerciseId);
  }
  return next;
};

export const addExerciseSelectionFromCard = (selected: Set<string>, exerciseId: string) => {
  if (selected.has(exerciseId)) {
    return new Set(selected);
  }

  const next = new Set(selected);
  next.add(exerciseId);
  return next;
};

export const removeExerciseSelection = (selected: Set<string>, exerciseId: string) => {
  const next = new Set(selected);
  next.delete(exerciseId);
  return next;
};

export function dedupeExercisesForList(exercises: Exercise[]) {
  return dedupeExercisesForUi(exercises);
}

export function getExerciseMusclesForList(exercise: Exercise) {
  const content = getExerciseContentForExercise(exercise);

  const primaryMuscles = content ? describeWorkoutMuscleRoles(content.primary_muscles, content.secondary_muscles).primaryLabels : undefined;

  if (primaryMuscles?.length) {
    return primaryMuscles.join(', ');
  }

  return (exercise.muscles ?? [])
    .map((muscle) => muscle.name)
    .filter((name): name is string => Boolean(name?.trim()))
    .join(', ');
}

// Only reviewed, project-owned static assets are allowed as list thumbnails.
// Never dereference a personal media URL or fetch exercise definitions per row.
const reviewedListIllustrationPaths = new Set([...Object.values(exerciseIllustrationVariants), ...Object.values(exerciseIllustrationRowVariants)]
  .flatMap(pair => Object.values(pair)));

export function getExerciseListThumbnailUrl(exercise: Exercise, illustrationSex?: ExerciseIllustrationSex | null): string {
  if (exercise.is_custom || exercise.created_by_user_id) return '';
  const content = getExerciseContentForExercise(exercise);
  if (!content) return '';
  const selection = selectExerciseIllustration(exercise, content.exercise_id, illustrationSex, content.technique_image_url ?? '');
  const base = (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  const prefix = base.replace(/\/$/, '');
  const path = selection.url.startsWith(prefix + '/') ? selection.url.slice(prefix.length) : '';
  return !selection.isUnreviewedFallback && reviewedListIllustrationPaths.has(path) ? selection.url : '';
}

const SHORT_MUSCLE_LABELS: Readonly<Record<string, string>> = {
  'Передняя поверхность шеи': 'Мышцы шеи',
  'Широчайшие мышцы спины': 'Широчайшие',
  'Ромбовидные мышцы': 'Ромбовидные',
  'Трапециевидная мышца': 'Трапеция',
  'Средняя часть трапеций': 'Средняя трапеция',
  'Нижняя часть трапеций': 'Нижняя трапеция',
  'Грудные мышцы': 'Грудные',
  'Верх грудных мышц': 'Верх груди',
  'Ягодичные мышцы': 'Ягодичные',
  'Большая ягодичная мышца': 'Большая ягодичная',
  'Средняя ягодичная мышца': 'Средняя ягодичная',
  'Малая ягодичная мышца': 'Малая ягодичная',
  'Задняя поверхность бедра': 'Задняя часть бедра',
  'Плечевая мышца (брахиалис)': 'Брахиалис',
  'Приводящие мышцы бедра': 'Приводящие бедра',
  'Отводящие мышцы бедра': 'Отводящие бедра',
  'Косые мышцы живота': 'Косые мышцы',
  'Поперечная мышца живота': 'Поперечная мышца',
  'Мышцы кора': 'Кор',
  'Вращательная манжета плеча': 'Манжета плеча',
  'Передняя зубчатая мышца': 'Передняя зубчатая',
  'Передняя поверхность голени': 'Передняя часть голени',
  'Передняя большеберцовая мышца': 'Передняя большеберцовая',
  'Икроножная мышца': 'Икроножная',
  'Камбаловидная мышца': 'Камбаловидная',
  'Большая круглая мышца': 'Большая круглая',
  'Надостная мышца': 'Надостная',
};

export function getCompactExerciseMuscleSummary(exercise: Exercise): string {
  const content = getExerciseContentForExercise(exercise);
  const reviewedLabels = content ? describeWorkoutMuscleRoles(content.primary_muscles, content.secondary_muscles).primaryLabels : [];
  const labels = reviewedLabels.length ? reviewedLabels : (exercise.muscles ?? []).map(muscle => muscle.name).filter(Boolean);
  const short = [...new Set(labels.map(label => Object.prototype.hasOwnProperty.call(SHORT_MUSCLE_LABELS, label) ? SHORT_MUSCLE_LABELS[label] : label))];
  if (!short.length) return 'Мышцы не указаны';
  const remaining = short.length - 2;
  return short.slice(0, 2).join(' · ') + (remaining > 0 ? ` +${remaining}` : '');
}

/** A badge means the active category/muscle filter admits the card via its
 * secondary targets, not merely that the exercise also has secondary muscles. */
export function isSecondaryExerciseListMatch(
  exercise: Exercise,
  category: ExerciseCategory | null,
  selectedMuscles: Set<string>,
  scope: ExerciseMuscleScope,
  searchTerm = '',
): boolean {
  if (scope !== 'all' || !getCategoryFilterKey(category) || !getExerciseContentForExercise(exercise)) return false;
  return filterExercisesForList([exercise], searchTerm, selectedMuscles, category, {restrictToCategory: true, muscleScope: 'all'}).length > 0
    && filterExercisesForList([exercise], searchTerm, selectedMuscles, category, {restrictToCategory: true, muscleScope: 'primary'}).length === 0;
}

// Crop coordinates are manually reviewed against each original static image.
type ThumbnailCrop = readonly [number, number, number, number, number, number];
export function getReviewedExerciseThumbnailCrop(url: string): ThumbnailCrop | null {
  const base = (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  const prefix = base.replace(/\/$/, '');
  const path = url.startsWith(prefix + '/') ? url.slice(prefix.length) : '';
  if (!reviewedListIllustrationPaths.has(path) || !Object.prototype.hasOwnProperty.call(exerciseThumbnailCrops, path)) return null;
  const bounds = (exerciseThumbnailCrops as Readonly<Record<string, number[]>>)[path];
  if (!Array.isArray(bounds) || bounds.length !== 6 || !bounds.every(Number.isSafeInteger)) return null;
  const [width, height, left, top, right, bottom] = bounds;
  if (width <= 0 || height <= 0 || left < 0 || top < 0 || right > width || bottom > height || left >= right || top >= bottom) return null;
  return [width, height, left, top, right, bottom];
}

export function getExerciseThumbnailCropGeometry([width, height, left, top, right, bottom]: ThumbnailCrop) {
  const cropWidth = right - left;
  const cropHeight = bottom - top;
  return {
    aspectRatio: cropWidth / cropHeight,
    imageWidth: 100 * width / cropWidth + '%',
    imageHeight: 100 * height / cropHeight + '%',
    imageLeft: -100 * left / cropWidth + '%',
    imageTop: -100 * top / cropHeight + '%',
  };
}

function ExerciseListThumbnail({exercise, illustrationSex}: {exercise: Exercise; illustrationSex?: ExerciseIllustrationSex | null}) {
  const url = getExerciseListThumbnailUrl(exercise, illustrationSex);
  const crop = getReviewedExerciseThumbnailCrop(url);
  const geometry = crop && getExerciseThumbnailCropGeometry(crop);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [sample, setSample] = useState<{url: string; colors: ReturnType<typeof sampleExerciseThumbnailFill>} | null>(null);
  const colors = sample?.url === url && failedUrl !== url ? sample.colors : null;
  const fill = colors && geometry ? getExerciseThumbnailFill(colors, geometry.aspectRatio) : null;
  return (
    <span aria-hidden="true" data-exercise-list-thumbnail
      data-exercise-thumbnail-fill={fill ? "matched" : "neutral"}
      className="relative flex h-12 w-[58px] min-[376px]:h-[54px] min-[376px]:w-[70px] shrink-0 items-center justify-center overflow-hidden rounded-lg border border-transparent bg-gray-100 dark:bg-gray-800 [--exercise-thumb-inner-height:46px] min-[376px]:[--exercise-thumb-inner-height:52px] [background-image:var(--exercise-thumb-fill-compact)] min-[376px]:[background-image:var(--exercise-thumb-fill-large)]"
      style={fill ? { "--exercise-thumb-fill-compact": fill.compact, "--exercise-thumb-fill-large": fill.large } as CSSProperties : undefined}>
      {url && crop && geometry && failedUrl !== url ? (
        <span data-exercise-thumbnail-crop className="relative block shrink-0 overflow-hidden"
          style={{width: `min(100%, calc(${geometry.aspectRatio} * var(--exercise-thumb-inner-height)))`, aspectRatio: geometry.aspectRatio}}>
          <img key={url} src={url} alt="" loading="lazy" decoding="async" width={crop[0]} height={crop[1]}
            className="absolute block max-w-none"
            style={{width: geometry.imageWidth, height: geometry.imageHeight, left: geometry.imageLeft, top: geometry.imageTop}}
            onLoad={event => {
              // A stale crop must not be used if the original image has changed size.
              const image = event.currentTarget;
              if (image.naturalWidth !== crop[0] || image.naturalHeight !== crop[1]) { setFailedUrl(url); return; }
              // Sample ONLY the same-origin, reviewed static artwork already loaded for this row.
              // Extending its background preserves the entire selected pose and equipment.
              setSample({url, colors: sampleExerciseThumbnailFill(image, crop)});
            }}
            onError={() => setFailedUrl(url)} />
        </span>
      ) : <Dumbbell className="h-5 w-5 text-gray-400" />}
    </span>
  );
}

export function buildClearedExerciseListFilterState() {
  return {
    localSearchTerm: '',
    selectedMuscles: new Set<string>(),
    tempSelectedMuscles: new Set<string>(),
    selectedEquipment: new Set<EquipmentKey>(),
    tempSelectedEquipment: new Set<EquipmentKey>(),
    isFilterOpen: false,
  };
}

const ExerciseListSheet = ({
  isOpen,
  onClose,
  category,
  exercises,
  illustrationSex,
  onExercisesSelect,
  onEditExercise,
  onArchiveExercise,
  onRestoreExercise,
  customExerciseView,
  onCustomExerciseViewChange,
  searchTerm = '',
  onSearchChange,
}: ExerciseListSheetProps) => {
  const [selectedExercises, setSelectedExercises] = useState<Set<string>>(new Set());
  const [localSearchTerm, setLocalSearchTerm] = useState(searchTerm);
  const [selectedMuscles, setSelectedMuscles] = useState<Set<string>>(new Set());
  const [muscleScope, setMuscleScope] = useState<ExerciseMuscleScope>('primary');
  const [tempSelectedMuscles, setTempSelectedMuscles] = useState<Set<string>>(new Set());
  const [selectedEquipment, setSelectedEquipment] = useState<Set<EquipmentKey>>(new Set());
  const [tempSelectedEquipment, setTempSelectedEquipment] = useState<Set<EquipmentKey>>(new Set());
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [filterSection, setFilterSection] = useState<'muscles' | 'equipment'>('muscles');
  const filterViewport = useExerciseCardViewport(isOpen && isFilterOpen);
  const filterTrigger = useRef<HTMLButtonElement>(null);
  const cardRequest = useRef(0);
  const filterDialog = useRef<HTMLDivElement>(null);
  const filterDialogWasOpen = useRef(false);
  const [activeExercise, setActiveExercise] = useState<Exercise | null>(null);
  const [activeExerciseDefinition, setActiveExerciseDefinition] = useState<Exercise | null>(null);
  const [isDefinitionLoading, setIsDefinitionLoading] = useState(false);
  const [definitionError, setDefinitionError] = useState<string | null>(null);
  const [exercisePendingArchive, setExercisePendingArchive] = useState<Exercise | null>(null);
  const [isArchivingExercise, setIsArchivingExercise] = useState(false);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [restoringExerciseId, setRestoringExerciseId] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const isArchivedCustomView = customExerciseView === 'archived';
  const showCustomExerciseTabs = Boolean(customExerciseView && onCustomExerciseViewChange);

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      const clearedFilters = buildClearedExerciseListFilterState();
      document.body.style.overflow = '';
      setIsFilterOpen(clearedFilters.isFilterOpen);
      setLocalSearchTerm(clearedFilters.localSearchTerm);
      setSelectedMuscles(clearedFilters.selectedMuscles);
      setTempSelectedMuscles(clearedFilters.tempSelectedMuscles);
      setMuscleScope('primary');
      setSelectedEquipment(clearedFilters.selectedEquipment);
      setTempSelectedEquipment(clearedFilters.tempSelectedEquipment);
      cardRequest.current += 1;
      setActiveExercise(null);
      setActiveExerciseDefinition(null);
      setDefinitionError(null);
      setIsDefinitionLoading(false);
      setExercisePendingArchive(null);
      setIsArchivingExercise(false);
      setArchiveError(null);
      setRestoringExerciseId(null);
      setRestoreError(null);
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  // A canceled filter edit must not change the applied choices.
  useEffect(() => {
    if (isFilterOpen) {
      setTempSelectedMuscles(new Set(selectedMuscles));
      setTempSelectedEquipment(new Set(selectedEquipment));
      setFilterSection('muscles');
    }
  }, [isFilterOpen, selectedMuscles, selectedEquipment]);

  useEffect(() => {
    if (isOpen && isFilterOpen) {
      filterDialogWasOpen.current = true;
      filterDialog.current?.focus();
    } else if (filterDialogWasOpen.current) {
      filterDialogWasOpen.current = false;
      if (isOpen) filterTrigger.current?.focus();
    }
  }, [isOpen, isFilterOpen]);


  useEffect(() => {
    setLocalSearchTerm(searchTerm);
  }, [searchTerm]);
  const restrictToCategory = getCategoryFilterKey(category) !== null;
  const availableMuscles = useMemo(
    () => deriveAvailableMuscles(exercises, category, { includeArchived: isArchivedCustomView, muscleScope: muscleScope, restrictToCategory }),
    [category, exercises, isArchivedCustomView, muscleScope, restrictToCategory],
  );
  const availableEquipment = useMemo(() => deriveAvailableEquipment(exercises.filter(exercise =>
    !restrictToCategory || matchesExerciseBrowseCategory(exercise, category, muscleScope)), isArchivedCustomView),
    [category, exercises, isArchivedCustomView, muscleScope, restrictToCategory]);
  const appliedFilterCount = selectedMuscles.size + selectedEquipment.size;
  const tempFilterCount = tempSelectedMuscles.size + tempSelectedEquipment.size;

  const filteredExercises = useMemo(
    () => dedupeExercisesForList(filterExercisesForList(
      exercises,
      localSearchTerm,
      selectedMuscles,
      category,
      { includeArchived: isArchivedCustomView, selectedEquipment, muscleScope, restrictToCategory },
    )),
    [category, exercises, isArchivedCustomView, localSearchTerm, selectedMuscles, selectedEquipment, muscleScope, restrictToCategory],
  );

  const handleToggleExercise = (exerciseId: string) => {
    if (isArchivedCustomView) return;
    setSelectedExercises((current) => toggleExerciseSelection(current, exerciseId));
  };

  const handleEditExercise = (event: MouseEvent, exercise: Exercise) => {
    event.stopPropagation();
    onEditExercise?.(exercise);
  };

  const handleRequestArchiveExercise = (event: MouseEvent, exercise: Exercise) => {
    event.stopPropagation();
    setArchiveError(null);
    setExercisePendingArchive(exercise);
  };

  const handleRestoreExercise = async (event: MouseEvent, exercise: Exercise) => {
    event.stopPropagation();
    if (!onRestoreExercise || restoringExerciseId) return;

    setRestoreError(null);
    setRestoringExerciseId(exercise.id);

    try {
      await onRestoreExercise(exercise);
      setSelectedExercises((current) => removeExerciseSelection(current, exercise.id));
      if (activeExercise?.id === exercise.id) {
        handleCloseExerciseCard();
      }
    } catch (error: any) {
      setRestoreError(error?.message || 'Не удалось восстановить упражнение');
    } finally {
      setRestoringExerciseId(null);
    }
  };

  const handleCancelArchiveExercise = () => {
    if (isArchivingExercise) return;
    setExercisePendingArchive(null);
    setArchiveError(null);
  };

  const handleConfirmArchiveExercise = async () => {
    if (!exercisePendingArchive || !onArchiveExercise || isArchivingExercise) return;

    setIsArchivingExercise(true);
    setArchiveError(null);

    try {
      await onArchiveExercise(exercisePendingArchive);
      setSelectedExercises((current) => removeExerciseSelection(current, exercisePendingArchive.id));
      if (activeExercise?.id === exercisePendingArchive.id) {
        handleCloseExerciseCard();
      }
      setExercisePendingArchive(null);
    } catch (error: any) {
      setArchiveError(error?.message || 'Не удалось архивировать упражнение');
    } finally {
      setIsArchivingExercise(false);
    }
  };

  const handleOpenExerciseCard = async (exercise: Exercise) => {
    const request = ++cardRequest.current;
    setActiveExercise(exercise);
    setActiveExerciseDefinition(exercise);
    setDefinitionError(null);
    setIsDefinitionLoading(true);

    try {
      const definition = await exerciseService.getExerciseDefinitionCard(exercise.id);
      if (request !== cardRequest.current) return;
      setActiveExerciseDefinition(definition ? {
        ...definition,
        // The catalogue's vetted binding wins over legacy definition rows.
        catalog_content_id: exercise.catalog_content_id === undefined
          ? definition.catalog_content_id
          : exercise.catalog_content_id,
        category: definition.category ?? exercise.category,
      } : exercise);
    } catch (error: any) {
      if (request !== cardRequest.current) return;
      console.error('Ошибка загрузки карточки упражнения:', error);
      setDefinitionError(error?.message || 'Не удалось загрузить карточку упражнения');
      setActiveExerciseDefinition(exercise);
    } finally {
      if (request === cardRequest.current) setIsDefinitionLoading(false);
    }
  };

  const handleSelect = () => {
    const selected = exercises.filter(ex => selectedExercises.has(ex.id) && !ex.archived_at);
    onExercisesSelect(selected);
    setSelectedExercises(new Set());
    setLocalSearchTerm('');
  };

  const handleSearchChange = (value: string) => {
    setLocalSearchTerm(value);
    if (onSearchChange) {
      onSearchChange(value);
    }
  };

  const handleToggleMuscleScope = () => {
    const nextScope: ExerciseMuscleScope = muscleScope === 'primary' ? 'all' : 'primary';
    const nextMuscles = new Set(deriveAvailableMuscles(exercises, category, { includeArchived: isArchivedCustomView, muscleScope: nextScope, restrictToCategory }).map(x => x.name));
    const nextEquipment = new Set(deriveAvailableEquipment(exercises.filter(exercise => matchesExerciseBrowseCategory(exercise, category, nextScope)), isArchivedCustomView).map(x => x.id));
    setMuscleScope(nextScope);
    setSelectedMuscles(current => new Set([...current].filter(x => nextMuscles.has(x))));
    setSelectedEquipment(current => new Set([...current].filter(x => nextEquipment.has(x))));
  };

  const handleToggleMuscle = (muscleName: string) => {
    const newSelected = new Set(tempSelectedMuscles);
    if (newSelected.has(muscleName)) {
      newSelected.delete(muscleName);
    } else {
      newSelected.add(muscleName);
    }
    setTempSelectedMuscles(newSelected);
  };

  const handleToggleEquipment = (key: EquipmentKey) => {
    setTempSelectedEquipment((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleApplyFilter = () => {
    const currentMuscles = new Set(availableMuscles.map(m => m.name));
    const currentEquipment = new Set(availableEquipment.map(e => e.id));
    setSelectedMuscles(new Set([...tempSelectedMuscles].filter(m => currentMuscles.has(m))));
    setSelectedEquipment(new Set([...tempSelectedEquipment].filter(e => currentEquipment.has(e))));
    setIsFilterOpen(false);
  };

  const handleCancelFilter = () => {
    setTempSelectedMuscles(new Set(selectedMuscles));
    setTempSelectedEquipment(new Set(selectedEquipment));
    setIsFilterOpen(false);
  };

  const handleFilterDialogKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      handleCancelFilter();
    } else if (event.key === 'Tab') {
      const buttons = Array.from(filterDialog.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') ?? []);
      if (buttons.length === 0) return;
      const current = document.activeElement;
      if (event.shiftKey && (current === buttons[0] || current === filterDialog.current)) {
        event.preventDefault();
        buttons[buttons.length - 1].focus();
      } else if (!event.shiftKey && current === buttons[buttons.length - 1]) {
        event.preventDefault();
        buttons[0].focus();
      }
    }
  };

  const handleClearTempFilters = () => {
    setTempSelectedMuscles(new Set());
    setTempSelectedEquipment(new Set());
  };

  const handleClearAppliedFilters = () => {
    const clearedFilters = buildClearedExerciseListFilterState();
    setLocalSearchTerm(clearedFilters.localSearchTerm);
    setSelectedMuscles(clearedFilters.selectedMuscles);
    setTempSelectedMuscles(clearedFilters.tempSelectedMuscles);
    setMuscleScope('primary');
    setSelectedEquipment(clearedFilters.selectedEquipment);
    setTempSelectedEquipment(clearedFilters.tempSelectedEquipment);
    setIsFilterOpen(clearedFilters.isFilterOpen);
    onSearchChange?.(clearedFilters.localSearchTerm);
  };

  const handleCloseExerciseCard = () => {
    cardRequest.current += 1;
    setActiveExercise(null);
    setActiveExerciseDefinition(null);
    setDefinitionError(null);
    setIsDefinitionLoading(false);
  };

  const handleAddToWorkoutFromCard = () => {
    if (!activeExercise) return;
    if (activeExercise.archived_at) {
      handleCloseExerciseCard();
      return;
    }
    if (!selectedExercises.has(activeExercise.id)) {
      setSelectedExercises((current) => addExerciseSelectionFromCard(current, activeExercise.id));
    }
    handleCloseExerciseCard();
  };

  if (!isOpen) return null;

  return (
    <>
      {/* Overlay */}
      <div
        className="fixed inset-0 bg-black bg-opacity-50 z-[70] transition-opacity"
        onClick={onClose}
      />

      {/* Modal - Centered */}
      <div className="fixed inset-0 z-[70] flex items-center justify-center p-2 min-[376px]:p-4">
        <div
          className="bg-white dark:bg-gray-900 rounded-xl shadow-2xl w-full max-w-md max-h-[90vh] overflow-hidden flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >

          {/* Header */}
          <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between flex-shrink-0">
            <div className="flex-1">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white uppercase">
                {category?.name || 'Упражнения'}
              </h2>
              {selectedExercises.size > 0 && (
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                  Выбрано: {selectedExercises.size}
                </p>
              )}
            </div>
            <button
              onClick={onClose}
              className="p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors ml-2"
              aria-label="Закрыть"
            >
              <X className="w-5 h-5 text-gray-700 dark:text-gray-300" />
            </button>
          </div>

          {showCustomExerciseTabs && (
            <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-700 flex-shrink-0">
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-gray-100 p-1 dark:bg-gray-800">
                {(['active', 'archived'] as const).map((view) => {
                  const isActive = customExerciseView === view;
                  return (
                    <button
                      key={view}
                      type="button"
                      onClick={() => {
                        setSelectedExercises(new Set());
                        setSelectedMuscles(new Set());
                        setTempSelectedMuscles(new Set());
                        setMuscleScope('primary');
                        setSelectedEquipment(new Set());
                        setTempSelectedEquipment(new Set());
                        setRestoreError(null);
                        setArchiveError(null);
                        onCustomExerciseViewChange?.(view);
                      }}
                      className={`rounded-md px-3 py-2 text-sm font-semibold transition-colors ${
                        isActive
                          ? 'bg-white text-gray-900 shadow-sm dark:bg-gray-900 dark:text-white'
                          : 'text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white'
                      }`}
                    >
                      {view === 'active' ? 'Активные' : 'Архивные'}
                    </button>
                  );
                })}
              </div>
              {restoreError && (
                <p className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
                  {restoreError}
                </p>
              )}
            </div>
          )}

          {/* Search */}
          <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-700 flex-shrink-0">
            <div className="relative flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-gray-400" />
                <input
                  type="text"
                  placeholder="Поиск упражнений..."
                  value={localSearchTerm}
                  onChange={(e) => handleSearchChange(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder:text-gray-500 dark:placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-green-500 text-sm"
                />
              </div>
              
              {/* Filter Button */}
              <div className="relative flex-shrink-0">
                <button
                  data-filter-button
                  ref={filterTrigger}
                  type="button"
                  onClick={() => setIsFilterOpen(!isFilterOpen)}
                  className={`p-2.5 rounded-xl border-2 transition-colors flex items-center justify-center relative ${
                    appliedFilterCount > 0
                      ? 'border-green-500 bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-300'
                      : 'border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
                  }`}
                  aria-label="Фильтр по мышцам и инвентарю"
                  aria-expanded={isFilterOpen}
                  aria-controls={isFilterOpen ? 'exercise-list-filters' : undefined}
                  title={appliedFilterCount > 0 ? `Выбрано фильтров: ${appliedFilterCount}` : 'Фильтр по мышцам и инвентарю'}
                >
                  <Filter className="w-5 h-5" />
                  {appliedFilterCount > 0 && (
                    <span className="absolute -top-1 -right-1 bg-green-500 text-white text-xs font-bold rounded-full w-5 h-5 flex items-center justify-center">
                      {appliedFilterCount}
                    </span>
                  )}
                </button>

                {/* Filter Modal - Centered */}
                {isFilterOpen && (
                  <>
                    <div
                      data-filter-dropdown
                      ref={filterViewport}
                      className="exercise-card-viewport z-[90] flex items-center justify-center bg-black bg-opacity-30"
                      onClick={(event) => {
                        event.stopPropagation();
                        if (event.target === event.currentTarget) handleCancelFilter();
                      }}
                    >
                      <div
                        id="exercise-list-filters"
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="exercise-list-filter-heading"
                        ref={filterDialog}
                        tabIndex={-1}
                        onKeyDown={handleFilterDialogKeyDown}
                        className="exercise-card-panel bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-2xl w-full max-w-sm flex flex-col focus:outline-none"
                      >
                        <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between flex-shrink-0">
                          <h3 id="exercise-list-filter-heading" className="text-base font-semibold text-gray-900 dark:text-white">
                            Фильтры упражнений
                          </h3>
                          <button
                            type="button"
                            onClick={handleCancelFilter}
                            className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors"
                            aria-label="Закрыть фильтры"
                          >
                            <X className="w-5 h-5 text-gray-700 dark:text-gray-300" />
                          </button>
                        </div>
                        <div className="px-3 py-2 flex gap-2 flex-shrink-0 border-b border-gray-200 dark:border-gray-700">
                          {(['muscles','equipment'] as const).map((section) => (
                            <button
                              key={section}
                              type="button"
                              aria-pressed={section === filterSection}
                              onClick={() => setFilterSection(section)}
                              className={`min-h-11 flex-1 min-w-0 px-2 py-2 rounded-lg text-sm font-medium border transition-colors break-words ${section === filterSection
                                ? 'border-green-500 bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-300'
                                : 'border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-300'}`}
                            >
                              {section === 'muscles' ? 'Мышцы' : 'Инвентарь'}
                              {(section === 'muscles' ? tempSelectedMuscles.size : tempSelectedEquipment.size) > 0 && (
                                <span aria-hidden="true"> ({section === 'muscles' ? tempSelectedMuscles.size : tempSelectedEquipment.size})</span>
                              )}
                            </button>
                          ))}
                        </div>

                        <div key={filterSection} className="exercise-card-body min-h-0 overflow-y-auto flex-1 p-3">
                          <p className="text-xs leading-relaxed text-gray-500 dark:text-gray-400 mb-2">
                            {filterSection === 'equipment'
                              ? 'Выберите всё, что у вас есть. Покажем упражнения, для которых достаточно выбранного инвентаря. Свой вес без инвентаря можно выбрать отдельно.'
                              : 'Выберите одну или несколько мышц. Подойдёт упражнение, которое задействует хотя бы одну из выбранных мышц.'}
                          </p>
                          {(filterSection === 'muscles' ? availableMuscles : availableEquipment).length === 0 ? (
                            <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-4">
                              {filterSection === 'muscles' ? 'Нет доступных мышц' : 'Нет доступного инвентаря'}
                            </p>
                          ) : (
                            <div className="space-y-1">
                              {(filterSection === 'muscles' ? availableMuscles : availableEquipment).map((option) => {
                                const isSelected = filterSection === 'muscles' ? tempSelectedMuscles.has(option.name) : tempSelectedEquipment.has(option.id as EquipmentKey);
                                return (
                                  <button
                                    key={option.id}
                                    type="button"
                                    aria-pressed={isSelected}
                                    onClick={() => filterSection === 'muscles'
                                      ? handleToggleMuscle(option.name) : handleToggleEquipment(option.id as EquipmentKey)}
                                    className={`w-full min-h-11 px-3 py-2.5 text-left rounded-lg transition-colors flex items-center gap-2 ${isSelected
                                      ? 'bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-300'
                                      : 'hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300'}`}
                                  >
                                    <span
                                      aria-hidden="true"
                                      className={`flex-shrink-0 w-5 h-5 rounded border-2 flex items-center justify-center ${isSelected
                                        ? 'bg-green-500 border-green-500'
                                        : 'border-gray-300 dark:border-gray-600'}`}
                                    >
                                      {isSelected && <Check className="w-3 h-3 text-white" />}
                                    </span>
                                    <span className="min-w-0 text-sm break-words overflow-wrap-anywhere">{option.name}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {/* Footer */}
                        <div className="px-4 py-3 border-t border-gray-200 dark:border-gray-700 flex-shrink-0 space-y-2">
                          {tempFilterCount > 0 && (
                            <button
                              onClick={handleClearTempFilters}
                              className="w-full px-4 py-2.5 text-sm font-medium text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 transition-colors bg-gray-100 dark:bg-gray-700 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600"
                            >
                              Сбросить фильтры
                            </button>
                          )}
                          <div className="flex gap-2">
                            <button
                              onClick={handleCancelFilter}
                              className="flex-1 px-4 py-2.5 text-sm font-semibold uppercase bg-gray-100 dark:bg-gray-700 text-gray-900 dark:text-white rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
                            >
                              Отмена
                            </button>
                            <button
                              onClick={handleApplyFilter}
                              className="flex-1 px-4 py-2.5 text-sm font-semibold uppercase bg-gray-900 dark:bg-white text-white dark:text-gray-900 rounded-lg hover:bg-gray-800 dark:hover:bg-gray-100 transition-colors"
                            >
                              ОК
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
            {restrictToCategory && (
              <button type="button" role="checkbox" aria-checked={muscleScope === 'all'}
                onClick={handleToggleMuscleScope}
                className="mt-2 flex min-h-11 w-full items-center gap-2 text-left text-xs text-gray-700 dark:text-gray-300">
                <span aria-hidden="true" className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border-2 ${muscleScope === 'all' ? 'border-green-500 bg-green-500 text-white' : 'border-gray-300 dark:border-gray-600'}`}>
                  {muscleScope === 'all' && <Check className="h-3 w-3" />}
                </span>
                Учитывать вспомогательные мышцы
              </button>
            )}
          </div>

          {/* Exercises List */}
          <div className="overflow-y-auto flex-1">
          {filteredExercises.length === 0 ? (
            <div className="px-4 py-12 text-center">
              <p className="text-sm text-gray-500 dark:text-gray-400">
                {localSearchTerm || appliedFilterCount > 0
                  ? 'Упражнения не найдены'
                  : isArchivedCustomView
                    ? 'Архивных упражнений пока нет'
                    : 'Нет упражнений в этой категории'}
              </p>
              {(localSearchTerm || appliedFilterCount > 0) && (
                <button
                  onClick={handleClearAppliedFilters}
                  className="mt-3 text-sm text-green-600 dark:text-green-400 hover:underline"
                >
                  Сбросить фильтры
                </button>
              )}
            </div>
          ) : (
            <div className="px-2 min-[376px]:px-3 py-2 space-y-1.5">
              {filteredExercises.map((exercise, index) => {
                const isSelected = selectedExercises.has(exercise.id);
                const exerciseMuscles = getExerciseMusclesForList(exercise);
                const summary = getCompactExerciseMuscleSummary(exercise);
                const isSecondaryMatch = isSecondaryExerciseListMatch(exercise, category, selectedMuscles, muscleScope, localSearchTerm);
                const isExerciseArchived = Boolean(exercise.archived_at);
                const summaryId = `exercise-list-summary-${index}`;
                const equipmentLabel = selectedEquipment.size > 0 ? getExerciseEquipmentLabel(exercise) : '';

                return (
                  <div
                    key={exercise.id}
                    data-exercise-list-row
                    className={`w-full min-w-0 px-1.5 py-1.5 text-left rounded-xl transition-colors flex items-center gap-1 ${
                      isSelected
                        ? 'bg-green-50 dark:bg-green-900/20 border-2 border-green-500'
                        : isExerciseArchived
                          ? 'bg-gray-50 dark:bg-gray-800 border-2 border-gray-200 dark:border-gray-700'
                          : 'bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 border-2 border-transparent'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void handleOpenExerciseCard(exercise)}
                      className="flex min-h-[56px] min-w-0 flex-1 items-center gap-2 rounded-lg text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-500"
                      aria-label={`Открыть карточку упражнения ${exercise.name}`}
                      aria-describedby={summaryId}
                    >
                      <ExerciseListThumbnail exercise={exercise} illustrationSex={illustrationSex} />
                      <span className="block flex-1 min-w-0 py-0.5">
                        <span className="block text-sm font-medium leading-[1.25] text-gray-900 dark:text-white break-words [overflow-wrap:anywhere]">
                          {exercise.name}
                        </span>
                        <span className="mt-0.5 block text-xs leading-[1.25] text-gray-500 dark:text-gray-400 break-words [overflow-wrap:anywhere] line-clamp-2"
                          title={exerciseMuscles || 'Мышцы не указаны'}>
                          {summary}
                        </span>
                        {equipmentLabel && <span className="mt-0.5 block text-[11px] leading-[1.25] text-gray-500 dark:text-gray-400 break-words [overflow-wrap:anywhere]">{equipmentLabel}</span>}
                        {isSecondaryMatch && (
                          <span data-secondary-match className="mt-0.5 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[10px] leading-3 font-medium text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                            Вспомогательные мышцы
                          </span>
                        )}
                        <span id={summaryId} className="sr-only">{exerciseMuscles || 'Мышцы не указаны'}{equipmentLabel ? '. Инвентарь: ' + equipmentLabel : ''}{isSecondaryMatch ? '. Совпадение по вспомогательным мышцам.' : ''}</span>
                      </span>
                    </button>
                    {isExerciseArchived ? (
                      <span
                        className="flex h-11 w-10 shrink-0 items-center justify-center text-gray-400 dark:text-gray-500"
                        title="Архивное упражнение нельзя добавить до восстановления"
                      >
                        <Archive className="h-4 w-4" />
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleToggleExercise(exercise.id)}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-500"
                        aria-label={`${isSelected ? 'Убрать' : 'Выбрать'} ${exercise.name}`}
                        aria-pressed={isSelected}
                      >
                        <span aria-hidden="true" className={`flex h-5 w-5 items-center justify-center rounded border-2 ${isSelected ? 'bg-green-500 border-green-500' : 'border-gray-300 dark:border-gray-600'}`}>
                          {isSelected && <Check className="h-3.5 w-3.5 text-white" />}
                        </span>
                      </button>
                    )}
                    {exercise.is_custom && (onEditExercise || onArchiveExercise || onRestoreExercise) && (
                      <div className="flex flex-shrink-0 flex-col items-center gap-1">
                        {!isExerciseArchived && onEditExercise && (
                          <button
                            type="button"
                            onClick={(event) => handleEditExercise(event, exercise)}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-white/80 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-900/60 dark:hover:text-white"
                            aria-label={`Редактировать ${exercise.name}`}
                            title="Редактировать упражнение"
                          >
                            <Edit className="w-4 h-4" />
                          </button>
                        )}
                        {!isExerciseArchived && onArchiveExercise && (
                          <button
                            type="button"
                            onClick={(event) => handleRequestArchiveExercise(event, exercise)}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-red-50 hover:text-red-600 dark:text-gray-400 dark:hover:bg-red-950/30 dark:hover:text-red-300"
                            aria-label={`Архивировать ${exercise.name}`}
                            title="Архивировать упражнение"
                          >
                            <Archive className="w-4 h-4" />
                          </button>
                        )}
                        {isExerciseArchived && onRestoreExercise && (
                          <button
                            type="button"
                            onClick={(event) => handleRestoreExercise(event, exercise)}
                            disabled={restoringExerciseId === exercise.id}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-green-50 hover:text-green-700 disabled:opacity-50 dark:text-gray-400 dark:hover:bg-green-950/30 dark:hover:text-green-300"
                            aria-label={`Восстановить ${exercise.name}`}
                            title="Восстановить упражнение"
                          >
                            <RotateCcw className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

          {/* Footer with Select Button */}
          {!isArchivedCustomView && (
            <div className="px-4 py-4 border-t border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 flex-shrink-0">
            <button
              onClick={handleSelect}
              disabled={selectedExercises.size === 0}
              className="w-full py-3 min-[376px]:py-4 px-4 rounded-xl font-semibold text-sm min-[376px]:text-base uppercase bg-gray-900 dark:bg-white text-white dark:text-gray-900 hover:bg-gray-800 dark:hover:bg-gray-100 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              <span>Далее</span>
              {selectedExercises.size > 0 && (
                <span className="bg-white dark:bg-gray-900 text-gray-900 dark:text-white rounded-full px-2 py-0.5 text-xs font-bold">
                  {selectedExercises.size}
                </span>
              )}
            </button>
            </div>
          )}
        </div>
      </div>

      <ExerciseDefinitionSheet
        isOpen={activeExercise !== null}
        exercise={activeExerciseDefinition}
        illustrationSex={illustrationSex}
        isLoading={isDefinitionLoading}
        error={definitionError}
        isSelected={activeExercise ? selectedExercises.has(activeExercise.id) : false}
        canAddToWorkout={!activeExercise?.archived_at}
        addToWorkoutDisabledLabel="Сначала восстановите"
        onClose={handleCloseExerciseCard}
        onAddToWorkout={handleAddToWorkoutFromCard}
      />

      {exercisePendingArchive && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4">
          <div
            className="w-full max-w-sm rounded-xl bg-white p-4 shadow-2xl dark:bg-gray-900"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-gray-900 dark:text-white">
              Архивировать упражнение?
            </h3>
            <p className="mt-2 text-sm leading-5 text-gray-600 dark:text-gray-300">
              Упражнение исчезнет из списка "Мои упражнения" и выбора для новых тренировок. История тренировок и медиа останутся доступны.
            </p>
            {archiveError && (
              <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
                {archiveError}
              </p>
            )}
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={handleCancelArchiveExercise}
                disabled={isArchivingExercise}
                className="flex-1 rounded-lg bg-gray-100 px-4 py-2.5 text-sm font-semibold uppercase text-gray-900 transition-colors hover:bg-gray-200 disabled:opacity-50 dark:bg-gray-800 dark:text-white dark:hover:bg-gray-700"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={handleConfirmArchiveExercise}
                disabled={isArchivingExercise}
                className="flex-1 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold uppercase text-white transition-colors hover:bg-red-700 disabled:opacity-50"
              >
                {isArchivingExercise ? 'Архивация...' : 'Архивировать'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default ExerciseListSheet;
