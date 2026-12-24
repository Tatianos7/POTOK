import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpFromLine,
  Camera,
  ChevronDown,
  ChevronUp,
  CircleDot,
  Image as ImageIcon,
  Play,
  Shield,
  Trash2,
  Wind,
  X,
} from 'lucide-react';
import type { Exercise, WorkoutEntry } from '../types/workout';
import { userExerciseMediaService, type PersistedWorkoutExerciseMediaItem, toUserExerciseMediaErrorMessage } from '../services/userExerciseMediaService';
import { formatWorkoutMetricValue, normalizeWorkoutMetricType } from '../utils/workoutEntryMetric';
import { getExerciseContentForExercise } from '../utils/exerciseContentLookup';
import ExerciseMediaViewerOverlay, { type ExerciseMediaViewerItem } from './ExerciseMediaViewerOverlay';
import MuscleMap from './muscle-map/MuscleMap';
import { describeWorkoutMuscleRoles } from '../utils/workoutMuscleKeyResolver';
import { hasMuscleMapPresentation } from '../data/muscles/muscleMapRegions';
import { useExerciseCardViewport } from '../hooks/useExerciseCardViewport';
import { selectExerciseIllustration } from '../utils/exerciseIllustration';
import type { ExerciseIllustrationSex } from '../data/exerciseIllustrationVariants';

export const WORKOUT_EXERCISE_CARD_SUCCESS_MESSAGE = 'Сохранено';
const WORKOUT_EXERCISE_CARD_ANIMATION_MS = 180;
const SECTION_ICON_CLASS = 'h-4 w-4 shrink-0';
const SECTION_HEADING_ROW_CLASS = 'flex min-w-0 items-center gap-1.5';
const ICON_COLORS = {
  technique: 'text-violet-500 dark:text-violet-400',
  primary: 'text-amber-500 dark:text-amber-400',
  secondary: 'text-slate-500 dark:text-slate-400',
  start: 'text-cyan-500 dark:text-cyan-400',
  execution: 'text-indigo-500 dark:text-indigo-400',
  top: 'text-emerald-500 dark:text-emerald-400',
  return: 'text-orange-500 dark:text-orange-400',
  breathing: 'text-blue-500 dark:text-blue-400',
  safety: 'text-green-500 dark:text-green-400',
  mistakes: 'text-red-500 dark:text-red-400',
  notes: 'text-slate-500 dark:text-slate-400',
} as const;

interface WorkoutExerciseCardSheetProps {
  isOpen: boolean;
  entry: WorkoutEntry | null;
  illustrationSex?: ExerciseIllustrationSex | null;
  onClose: () => void;
}

export interface WorkoutExerciseCardDraftMediaItem {
  id: string;
  file: File;
  kind: 'image' | 'video';
  label: string;
  previewUrl: string;
}

function buildTechniqueMuscles(exercise: Exercise | undefined): string[] {
  if (!exercise) return [];
  const mappedMuscles = (exercise.muscles ?? [])
    .map((item) => item.name?.trim())
    .filter((value): value is string => Boolean(value));

  if (mappedMuscles.length > 0) {
    return mappedMuscles;
  }

  return (exercise.primary_muscles ?? []).filter((value): value is string => Boolean(value?.trim()));
}

function renderMediaTile(item: ExerciseMediaViewerItem, onOpen?: () => void, onRemove?: () => void) {
  return (
    <div key={item.id} className="overflow-hidden rounded-2xl border border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-800">
      <div className="relative">
        <button
          type="button"
          onClick={onOpen}
          aria-label={item.kind === 'video' ? 'Открыть видео упражнения' : 'Открыть фото упражнения'}
          className="block w-full text-left"
        >
          {item.kind === 'video' ? (
            <div className="relative flex h-28 w-full items-center justify-center bg-gray-900 text-white">
              <div className="absolute inset-0 bg-gradient-to-br from-gray-800 via-gray-900 to-black" />
              <div className="relative flex flex-col items-center gap-2">
                <span className="rounded-full bg-white/10 px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-white">
                  Видео
                </span>
                <span className="text-xs text-white/70">Открыть</span>
              </div>
            </div>
          ) : (
            <img src={item.previewUrl} alt="Медиа упражнения" className="h-28 w-full object-cover" />
          )}
        </button>
        {onRemove ? (
          <button
            type="button"
            aria-label="Удалить черновик"
            onClick={(event) => {
              event.stopPropagation();
              onRemove();
            }}
            className="absolute right-2 top-2 rounded-full bg-black/60 p-1 text-white transition-colors hover:bg-black/75"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function buildWorkoutExerciseCardDraftMediaItems(
  files: File[],
  createObjectUrl: (file: File) => string,
): WorkoutExerciseCardDraftMediaItem[] {
  return files.map((file, index) => ({
    id: `${file.name}-${file.lastModified}-${index}`,
    file,
    kind: file.type.startsWith('video/') ? 'video' : 'image',
    label: file.name,
    previewUrl: createObjectUrl(file),
  }));
}

export function removeWorkoutExerciseCardDraftMedia(
  items: WorkoutExerciseCardDraftMediaItem[],
  itemId: string,
  revokeObjectUrl?: (url: string) => void,
): WorkoutExerciseCardDraftMediaItem[] {
  const target = items.find((item) => item.id === itemId);
  if (target && revokeObjectUrl) {
    revokeObjectUrl(target.previewUrl);
  }
  return items.filter((item) => item.id !== itemId);
}

export function getWorkoutExerciseCardMediaSectionOrder(hasDraftMedia: boolean, hasPersistedMedia: boolean): Array<'draft' | 'persisted'> {
  const order: Array<'draft' | 'persisted'> = [];

  if (hasDraftMedia) {
    order.push('draft');
  }

  if (hasPersistedMedia) {
    order.push('persisted');
  }

  return order;
}

export function getWorkoutExerciseCardViewerLabel(kind: 'image' | 'video') {
  return kind === 'video' ? 'Открыть видео упражнения' : 'Открыть фото упражнения';
}

const WorkoutExerciseCardSheet = ({ isOpen, entry, illustrationSex, onClose }: WorkoutExerciseCardSheetProps) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [draftItems, setDraftItems] = useState<WorkoutExerciseCardDraftMediaItem[]>([]);
  const [persistedItems, setPersistedItems] = useState<PersistedWorkoutExerciseMediaItem[]>([]);
  const [isLoadingPersisted, setIsLoadingPersisted] = useState(false);
  const [isSavingPersisted, setIsSavingPersisted] = useState(false);
  const [deletingPersistedMediaId, setDeletingPersistedMediaId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [viewerItem, setViewerItem] = useState<ExerciseMediaViewerItem | null>(null);
  const [isTechniqueExpanded, setIsTechniqueExpanded] = useState(false);
  const [isRendered, setIsRendered] = useState(isOpen);
  const viewportRef = useExerciseCardViewport(isRendered);
  const [isVisible, setIsVisible] = useState(false);
  const [renderEntry, setRenderEntry] = useState<WorkoutEntry | null>(entry);

  useEffect(() => {
    let openFrame = 0;
    let closeTimer: number | null = null;

    if (isOpen && entry) {
      setRenderEntry(entry);
      setIsRendered(true);
      openFrame = window.requestAnimationFrame(() => {
        setIsVisible(true);
      });
    } else {
      setIsVisible(false);
      closeTimer = window.setTimeout(() => {
        setIsRendered(false);
        setRenderEntry(null);
      }, WORKOUT_EXERCISE_CARD_ANIMATION_MS);
    }

    return () => {
      window.cancelAnimationFrame(openFrame);
      if (closeTimer) {
        window.clearTimeout(closeTimer);
      }
    };
  }, [entry, isOpen]);

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    }

    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isRendered) {
      setDraftItems((current) => {
        current.forEach((item) => URL.revokeObjectURL(item.previewUrl));
        return [];
      });
      setPersistedItems([]);
      setErrorMessage(null);
      setSuccessMessage(null);
      setIsSavingPersisted(false);
      setDeletingPersistedMediaId(null);
      setIsLoadingPersisted(false);
      setViewerItem(null);
      setIsTechniqueExpanded(false);
      return;
    }

    if (!entry) return;

    let cancelled = false;
    setIsLoadingPersisted(true);
    setErrorMessage(null);

    void userExerciseMediaService
      .listWorkoutExerciseMedia(entry.id)
      .then((items) => {
        if (!cancelled) {
          setPersistedItems(items);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPersistedItems([]);
          setErrorMessage(toUserExerciseMediaErrorMessage('load'));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingPersisted(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [entry?.id, isOpen, isRendered]);

  const hasDraftMedia = draftItems.length > 0;
  const mediaSectionOrder = getWorkoutExerciseCardMediaSectionOrder(draftItems.length > 0, persistedItems.length > 0);

  const fallbackReferenceImageUrl = useMemo(
    () => renderEntry?.exercise?.media
      ?.slice()
      .sort((left, right) => left.order - right.order)
      .find((mediaItem) => mediaItem.type === 'image' && mediaItem.url.trim() !== '')
      ?.url
      .trim() ?? '',
    [renderEntry?.exercise?.media],
  );
  const isUserCreatedExercise = renderEntry?.exercise?.is_custom === true;
  const techniqueContent = useMemo(() => {
    if (isUserCreatedExercise) return undefined;
    if (!renderEntry?.exercise_id && !renderEntry?.exercise?.name?.trim()) return undefined;

    return getExerciseContentForExercise(renderEntry);
  }, [
    isUserCreatedExercise,
    renderEntry?.canonical_exercise_id,
    renderEntry?.exercise,
    renderEntry?.exercise_id,
  ]);

  if (!isRendered || !renderEntry) return null;

  const exercise = renderEntry.exercise;
  const primaryMuscles = techniqueContent
    ? techniqueContent.primary_muscles
    : buildTechniqueMuscles(exercise);
  const secondaryMuscles = techniqueContent
    ? techniqueContent.secondary_muscles
    : (exercise?.secondary_muscles ?? []).filter((value): value is string => Boolean(value?.trim()));
  const { primaryKeys: primaryMuscleKeys, secondaryKeys: secondaryMuscleKeys, primaryLabels, secondaryLabels } = describeWorkoutMuscleRoles(primaryMuscles, secondaryMuscles);
  const shouldRenderMuscleMap = [...primaryMuscleKeys, ...secondaryMuscleKeys].some(hasMuscleMapPresentation);
  const techniqueSections = [
    { label: 'Оборудование', value: techniqueContent?.equipment },
    { label: 'Исходное положение', value: techniqueContent?.start_position },
    { label: 'Выполнение', value: techniqueContent?.execution },
    { label: 'Верхняя точка', value: techniqueContent?.top_position },
    { label: 'Возврат', value: techniqueContent?.return_phase },
    { label: 'Дыхание', value: techniqueContent?.breathing },
    { label: 'Безопасность', value: techniqueContent?.safety },
    { label: 'Примечания', value: techniqueContent?.notes },
  ].filter((section) => Boolean(section.value?.trim()));
  const techniqueMistakes = techniqueContent?.mistakes?.filter((item) => Boolean(item.trim())) ?? [];
  const hasStructuredTechniqueText = techniqueSections.length > 0 || techniqueMistakes.length > 0;
  const techniqueImageUrl = techniqueContent?.technique_image_url?.trim() ?? '';
  const illustration = selectExerciseIllustration(renderEntry, techniqueContent?.exercise_id, illustrationSex, techniqueImageUrl || fallbackReferenceImageUrl);
  const referenceImageUrl = illustration.url;
  const exerciseDescription = exercise?.description?.trim() ?? '';
  const exerciseMistakesText = exercise?.mistakes?.trim() ?? '';
  const shouldRenderMyWorkoutSection = !isUserCreatedExercise || draftItems.length > 0 || persistedItems.length > 0;
  const shouldRenderPrimaryMuscles = !isUserCreatedExercise || primaryLabels.length > 0;
  const shouldRenderSecondaryMuscles = secondaryLabels.length > 0;
  const shouldRenderFallbackTechniqueText = !isUserCreatedExercise || Boolean(exerciseDescription || exerciseMistakesText);
  const shouldRenderTechniqueBlock = hasStructuredTechniqueText || shouldRenderFallbackTechniqueText;
  const shouldRenderExerciseDetailsSection = !isUserCreatedExercise
    || Boolean(referenceImageUrl)
    || shouldRenderPrimaryMuscles
    || shouldRenderSecondaryMuscles
    || shouldRenderTechniqueBlock;

  return (
    <>
      <div
        className={`fixed inset-0 z-[90] bg-black/50 transition-opacity duration-200 ease-out ${isVisible ? 'opacity-100' : 'opacity-0'}`}
        onClick={onClose}
      />
      <div ref={viewportRef} className="exercise-card-viewport z-[90] flex items-center justify-center">
        <div
          className={`exercise-card-panel flex w-full max-w-lg flex-col overflow-x-hidden rounded-2xl bg-white shadow-2xl transition-all duration-200 ease-out dark:bg-gray-900 ${
            isVisible ? 'translate-y-0 scale-100 opacity-100' : 'translate-y-2 scale-[0.985] opacity-0'
          }`}
          role="dialog"
          aria-modal="true"
          aria-label="Карточка тренировки"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="flex shrink-0 items-center justify-between border-b border-emerald-100 bg-emerald-50/60 px-3 py-1 dark:border-emerald-900/40 dark:bg-emerald-950/20">
            <div className="w-11 shrink-0" aria-hidden="true" />
            <h2 className="min-w-0 flex-1 text-center text-[13px] font-semibold uppercase tracking-[0.08em] [overflow-wrap:anywhere] text-emerald-950 dark:text-emerald-100">
              Карточка тренировки
            </h2>
            <button
              onClick={onClose}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-white/70 dark:hover:bg-emerald-900/40"
              aria-label="Закрыть карточку тренировки"
            >
              <X className="h-5 w-5 text-emerald-900 dark:text-emerald-100" />
            </button>
          </div>

          <div className="exercise-card-body min-w-0 flex-1 space-y-3 overflow-y-auto overscroll-contain bg-white px-3 py-2.5 min-[376px]:px-4 dark:bg-gray-900">
            <section className="min-w-0 space-y-1" data-exercise-detail-layout="compact">
              <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-emerald-700 dark:text-emerald-300">
                Выполненное упражнение
              </div>
              <h3 className="text-lg font-semibold leading-6 text-emerald-950 [overflow-wrap:anywhere] dark:text-white">
                {exercise?.name || 'Упражнение'}
              </h3>
              <p className="inline-flex max-w-full rounded-lg bg-emerald-50 px-2 py-1 text-sm font-medium text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-100">
                {renderEntry.sets} × {renderEntry.reps} × {formatWorkoutMetricValue(renderEntry.displayAmount ?? renderEntry.weight, normalizeWorkoutMetricType(renderEntry.metricType), renderEntry.metricUnit ?? renderEntry.displayUnit)}
              </p>
            </section>

            {shouldRenderMyWorkoutSection ? (
            <section className="space-y-2 border-t border-slate-100 pt-2.5 dark:border-gray-800">
              <div className={`${SECTION_HEADING_ROW_CLASS} text-sm font-semibold text-emerald-950 dark:text-emerald-100`}>
                <Camera className="h-4 w-4 text-emerald-600 dark:text-emerald-300" />
                <span>Моя тренировка</span>
              </div>
              {!isUserCreatedExercise ? (
                <>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full rounded-lg border border-emerald-200 bg-emerald-50/80 px-3 py-2.5 text-sm font-semibold text-emerald-900 transition-colors hover:bg-emerald-100 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-100"
                  >
                    Загрузить фото/видео
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,video/*"
                    multiple
                    className="hidden"
                    onChange={(event) => {
                      const selected = Array.from(event.target.files ?? []);
                      if (selected.length === 0) return;
                      setDraftItems((current) => [
                        ...current,
                        ...buildWorkoutExerciseCardDraftMediaItems(selected, (file) => URL.createObjectURL(file)),
                      ]);
                      setErrorMessage(null);
                      setSuccessMessage(null);
                      event.currentTarget.value = '';
                    }}
                  />
                </>
              ) : null}

              {isLoadingPersisted ? (
                <div className="rounded-lg bg-emerald-50/50 px-3 py-2 text-center text-sm text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/20 dark:text-emerald-200">
                  Загрузка медиа...
                </div>
              ) : null}

              {mediaSectionOrder.map((section) => (section === 'draft' ? (
                <div key="draft" className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-500 dark:text-gray-400">Новые</div>
                  <div className="grid grid-cols-2 gap-3" data-testid="workout-exercise-card-draft-grid">
                    {draftItems.map((item) => renderMediaTile(item, () => {
                      setViewerItem(item);
                    }, () => {
                      setDraftItems((current) => removeWorkoutExerciseCardDraftMedia(current, item.id, (url) => URL.revokeObjectURL(url)));
                      setErrorMessage(null);
                      setSuccessMessage(null);
                    }))}
                  </div>
                </div>
              ) : (
                <div key="persisted" className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-500 dark:text-gray-400">Сохранено</div>
                  <div className="grid grid-cols-2 gap-3" data-testid="workout-exercise-card-persisted-grid">
                    {persistedItems.map((item) => renderMediaTile(item, () => {
                      setViewerItem(item);
                    }, () => {
                      if (deletingPersistedMediaId) return;
                      setDeletingPersistedMediaId(item.id);
                      setErrorMessage(null);
                      setSuccessMessage(null);
                      void userExerciseMediaService
                        .deleteWorkoutExerciseMedia(item)
                        .then((items) => {
                          setPersistedItems(items);
                        })
                        .catch((error: unknown) => {
                          setErrorMessage(error instanceof Error ? error.message : 'Не удалось удалить файл');
                        })
                        .finally(() => {
                          setDeletingPersistedMediaId(null);
                        });
                    }))}
                  </div>
                </div>
              )))}

              {!isLoadingPersisted && persistedItems.length === 0 && draftItems.length === 0 ? (
                <div className="flex items-center gap-2 rounded-lg bg-emerald-50/50 px-2 py-2 text-xs text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/20 dark:text-emerald-200">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white text-emerald-700 dark:bg-gray-900 dark:text-emerald-300">
                    <Camera className="h-4 w-4" />
                  </span>
                  <span>Фото и видео для этого упражнения ещё не добавлены.</span>
                </div>
              ) : null}

              {deletingPersistedMediaId ? (
                <p className="text-xs text-gray-500 dark:text-gray-400">Удаление...</p>
              ) : null}
              {errorMessage ? (
                <p className="text-xs text-red-600 dark:text-red-400">{errorMessage}</p>
              ) : null}
              {successMessage ? (
                <p className="text-xs text-green-600 dark:text-green-400">{successMessage}</p>
              ) : null}
            </section>
            ) : null}

            {shouldRenderExerciseDetailsSection ? (
            <section className="min-w-0 space-y-2.5 border-t border-slate-100 pt-2.5 dark:border-gray-800">
              {referenceImageUrl ? (
                <div className="overflow-hidden rounded-lg bg-white dark:bg-gray-950">
                  <img
                    src={referenceImageUrl}
                    onError={(e) => {
                      if (import.meta.env.DEV) {
                        console.warn('image failed', referenceImageUrl);
                      }
                      e.currentTarget.style.display = 'none';
                    }}
                    alt={exercise?.name || techniqueContent?.exercise_name || 'Изображение упражнения'}
                    className="mx-auto block h-auto max-h-[240px] max-w-full object-contain" data-exercise-technique-image
                  />
                  {illustration.isUnreviewedFallback && <p className="px-1 pt-1 text-xs text-gray-600 dark:text-gray-300">Пока показана исходная иллюстрация.</p>}
                </div>
              ) : !isUserCreatedExercise ? (
                <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-2 text-sm leading-5 text-slate-700 dark:bg-gray-950 dark:text-gray-300">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                    <ImageIcon className="h-4 w-4" />
                  </span>
                  <span>Изображение техники пока не добавлено.</span>
                </div>
              ) : null}

              {shouldRenderPrimaryMuscles ? (
              <div className="space-y-1">
                <div className={`${SECTION_HEADING_ROW_CLASS} text-xs font-semibold text-amber-950 dark:text-amber-100`}>
                  <Activity className={`${SECTION_ICON_CLASS} ${ICON_COLORS.primary}`} />
                  <span>Основные работающие мышцы</span>
                </div>
                <p className="text-sm leading-5 text-amber-900 dark:text-amber-100">
                  {primaryLabels.length > 0 ? primaryLabels.join(', ') : 'Не указаны'}
                </p>
              </div>
              ) : null}

              {shouldRenderSecondaryMuscles ? (
              <div className="space-y-1">
                <div className={`${SECTION_HEADING_ROW_CLASS} text-xs font-semibold text-slate-800 dark:text-gray-200`}>
                  <CircleDot className={`${SECTION_ICON_CLASS} ${ICON_COLORS.secondary}`} />
                  <span>Второстепенные мышцы</span>
                </div>
                <p className="text-sm leading-5 text-slate-700 dark:text-gray-200">
                    {secondaryLabels.length > 0 ? secondaryLabels.join(', ') : 'Не указаны'}
                </p>
              </div>
              ) : null}

              {techniqueContent?.safety?.trim() ? (
                <div className="flex min-w-0 items-start gap-2 rounded-lg bg-amber-50 px-2.5 py-2 text-amber-950 dark:bg-amber-950/30 dark:text-amber-100" data-exercise-safety>
                  <Shield className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold">Безопасность</div>
                    <p className="mt-0.5 whitespace-pre-wrap text-sm leading-5">{techniqueContent.safety}</p>
                  </div>
                </div>
              ) : null}

              {shouldRenderMuscleMap ? (
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-emerald-950 dark:text-emerald-100">
                  Карта мышц
                </div>
                <MuscleMap
                  primaryMuscles={primaryMuscleKeys}
                  secondaryMuscles={secondaryMuscleKeys}
                  size="detail"
                />
              </div>
              ) : null}

              {shouldRenderTechniqueBlock ? (
              <div className="min-w-0 border-t border-slate-100 dark:border-gray-800">
              <button
                type="button"
                onClick={() => setIsTechniqueExpanded((current) => !current)}
                className="flex min-h-[44px] w-full items-center justify-between gap-2 text-left"
                aria-expanded={isTechniqueExpanded}
              >
                <div className={`${SECTION_HEADING_ROW_CLASS} text-sm font-semibold text-violet-950 dark:text-violet-100`}>
                  <Activity className={`${SECTION_ICON_CLASS} ${ICON_COLORS.technique}`} />
                  <span>Техника</span>
                </div>
                {isTechniqueExpanded ? (
                  <ChevronUp className="h-4 w-4 text-gray-500 dark:text-gray-400" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-gray-500 dark:text-gray-400" />
                )}
              </button>

              <div
                className={`grid transition-all duration-200 ease-out ${isTechniqueExpanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}
              >
                <div className="overflow-hidden">
                  <div className="space-y-2.5 pb-1">
                    {hasStructuredTechniqueText ? (
                      <>
                        {techniqueSections.filter((section) => section.label !== 'Безопасность').map((section) => (
                          <div key={section.label} className="space-y-1 border-t border-slate-100 pt-2.5 dark:border-gray-800">
                            <div className={`${SECTION_HEADING_ROW_CLASS} text-xs font-semibold text-violet-900 dark:text-violet-100`}>
                              {section.label === 'Исходное положение' ? <ArrowUpFromLine className={`${SECTION_ICON_CLASS} ${ICON_COLORS.start}`} /> : null}
                              {section.label === 'Выполнение' ? <Play className={`${SECTION_ICON_CLASS} ${ICON_COLORS.execution}`} /> : null}
                              {section.label === 'Верхняя точка' ? <ArrowUp className={`${SECTION_ICON_CLASS} ${ICON_COLORS.top}`} /> : null}
                              {section.label === 'Возврат' ? <ArrowDown className={`${SECTION_ICON_CLASS} ${ICON_COLORS.return}`} /> : null}
                              {section.label === 'Дыхание' ? <Wind className={`${SECTION_ICON_CLASS} ${ICON_COLORS.breathing}`} /> : null}
                              {section.label === 'Примечания' ? <CircleDot className={`${SECTION_ICON_CLASS} ${ICON_COLORS.notes}`} /> : null}
                              <span>{section.label}</span>
                            </div>
                            <p className="max-w-[68ch] whitespace-pre-wrap text-sm leading-6 text-gray-700 dark:text-gray-200">
                              {section.value}
                            </p>
                          </div>
                        ))}

                        {techniqueMistakes.length > 0 ? (
                          <div className="space-y-1 border-t border-red-100 pt-2.5 dark:border-red-900/30">
                            <div className={`${SECTION_HEADING_ROW_CLASS} text-xs font-semibold text-red-900 dark:text-red-100`}>
                              <AlertTriangle className={`${SECTION_ICON_CLASS} ${ICON_COLORS.mistakes}`} />
                              <span>Ошибки</span>
                            </div>
                            <ul className="max-w-[68ch] list-disc space-y-1 pl-4 text-sm leading-6 text-gray-700 marker:text-gray-400 dark:text-gray-200 dark:marker:text-gray-500">
                              {techniqueMistakes.map((item) => (
                                <li key={item} className="whitespace-pre-wrap">{item}</li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                      </>
                    ) : (
                      <>
                        {exerciseDescription || !isUserCreatedExercise ? (
                          <div className="space-y-1 border-t border-slate-100 pt-2.5 dark:border-gray-800">
                            <div className={`${SECTION_HEADING_ROW_CLASS} text-xs font-semibold text-violet-900 dark:text-violet-100`}>
                              <Activity className={`${SECTION_ICON_CLASS} ${ICON_COLORS.technique}`} />
                              <span>{isUserCreatedExercise ? 'Описание упражнения' : 'Описание техники'}</span>
                            </div>
                            <p className="max-w-[68ch] whitespace-pre-wrap text-sm leading-6 text-gray-700 dark:text-gray-200">
                              {exerciseDescription || 'Описание техники пока не заполнено.'}
                            </p>
                          </div>
                        ) : null}

                        {exerciseMistakesText ? (
                          <div className="space-y-1 border-t border-red-100 pt-2.5 dark:border-red-900/30">
                            <div className={`${SECTION_HEADING_ROW_CLASS} text-xs font-semibold text-red-900 dark:text-red-100`}>
                              <AlertTriangle className={`${SECTION_ICON_CLASS} ${ICON_COLORS.mistakes}`} />
                              <span>Рекомендации и ошибки</span>
                            </div>
                            <p className="max-w-[68ch] whitespace-pre-wrap text-sm leading-6 text-gray-700 dark:text-gray-200">
                              {exerciseMistakesText}
                            </p>
                          </div>
                        ) : null}
                      </>
                    )}
                  </div>
                </div>
              </div>
              </div>
              ) : null}
            </section>
            ) : null}
          </div>

          {!isUserCreatedExercise || hasDraftMedia ? (
          <div className="shrink-0 border-t border-emerald-100 bg-white px-3 py-2 min-[376px]:px-4 dark:border-emerald-900/40 dark:bg-gray-900">
            <button
              type="button"
              disabled={!hasDraftMedia || isSavingPersisted}
              onClick={() => {
                if (!hasDraftMedia || isSavingPersisted) return;
                setIsSavingPersisted(true);
                setErrorMessage(null);
                setSuccessMessage(null);
                void userExerciseMediaService
                  .saveWorkoutExerciseMediaDrafts({
                    exerciseId: renderEntry.exercise_id,
                    workoutEntryId: renderEntry.id,
                    workoutDate: renderEntry.workout_day?.date ?? null,
                    files: draftItems.map((item) => item.file),
                  })
                  .then((items) => {
                    setPersistedItems(items);
                    setDraftItems((current) => {
                      current.forEach((item) => URL.revokeObjectURL(item.previewUrl));
                      return [];
                    });
                    setSuccessMessage(WORKOUT_EXERCISE_CARD_SUCCESS_MESSAGE);
                  })
                  .catch(() => {
                    setErrorMessage(toUserExerciseMediaErrorMessage('save'));
                    setSuccessMessage(null);
                  })
                  .finally(() => {
                    setIsSavingPersisted(false);
                  });
              }}
              className="w-full rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold uppercase text-white [overflow-wrap:anywhere] shadow-sm transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-500 dark:disabled:bg-gray-800 dark:disabled:text-gray-500"
            >
              {isSavingPersisted ? 'Сохранение...' : 'Сохранить'}
            </button>
          </div>
          ) : null}
        </div>
      </div>
      <ExerciseMediaViewerOverlay item={viewerItem} onClose={() => setViewerItem(null)} />
    </>
  );
};

export default WorkoutExerciseCardSheet;
