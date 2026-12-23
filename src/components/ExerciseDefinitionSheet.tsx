import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpFromLine,
  ChevronDown,
  ChevronUp,
  CircleDot,
  Image as ImageIcon,
  Play,
  Shield,
  Wind,
  X,
} from 'lucide-react';
import type { Exercise } from '../types/workout';
import { getExerciseContentForExercise } from '../utils/exerciseContentLookup';
import { getMuscleLabel } from '../utils/muscleLabels';
import MuscleMap from './muscle-map/MuscleMap';
import { normalizeMuscleKeys } from '../data/muscles/types';
import { resolveWorkoutMuscleKeys } from '../utils/workoutMuscleKeyResolver';
import { hasMuscleMapPresentation } from '../data/muscles/muscleMapRegions';
import { useExerciseCardViewport } from '../hooks/useExerciseCardViewport';
import { selectExerciseIllustration } from '../utils/exerciseIllustration';
import type { ExerciseIllustrationSex } from '../data/exerciseIllustrationVariants';

const EXERCISE_DEFINITION_SHEET_ANIMATION_MS = 180;
const SECTION_ICON_CLASS = 'h-4 w-4';
const SECTION_HEADING_ROW_CLASS = 'flex items-center gap-2';
const ICON_COLORS = {
  technique: 'text-violet-500',
  primary: 'text-amber-500',
  secondary: 'text-slate-500',
  start: 'text-cyan-500',
  execution: 'text-indigo-500',
  top: 'text-emerald-500',
  return: 'text-orange-500',
  breathing: 'text-blue-500',
  safety: 'text-green-500',
  mistakes: 'text-red-500',
  notes: 'text-slate-500',
} as const;

interface ExerciseDefinitionSheetProps {
  isOpen: boolean;
  exercise: Exercise | null;
  illustrationSex?: ExerciseIllustrationSex | null;
  isLoading?: boolean;
  error?: string | null;
  isSelected?: boolean;
  canAddToWorkout?: boolean;
  addToWorkoutDisabledLabel?: string;
  onClose: () => void;
  onAddToWorkout: () => void;
}

const ExerciseDefinitionSheet = ({
  isOpen,
  exercise,
  illustrationSex,
  isLoading = false,
  error = null,
  isSelected = false,
  canAddToWorkout = true,
  addToWorkoutDisabledLabel = 'Добавить в тренировку',
  onClose,
  onAddToWorkout,
}: ExerciseDefinitionSheetProps) => {
  const [isRendered, setIsRendered] = useState(isOpen);
  const viewportRef = useExerciseCardViewport(isRendered);
  const [isVisible, setIsVisible] = useState(false);
  const [renderExercise, setRenderExercise] = useState<Exercise | null>(exercise);
  const [isTechniqueExpanded, setIsTechniqueExpanded] = useState(false);

  useEffect(() => {
    let openFrame = 0;
    let closeTimer: number | null = null;

    if (isOpen && exercise) {
      setRenderExercise(exercise);
      setIsRendered(true);
      openFrame = window.requestAnimationFrame(() => {
        setIsVisible(true);
      });
    } else {
      setIsVisible(false);
      closeTimer = window.setTimeout(() => {
        setIsRendered(false);
        setRenderExercise(null);
        setIsTechniqueExpanded(false);
      }, EXERCISE_DEFINITION_SHEET_ANIMATION_MS);
    }

    return () => {
      window.cancelAnimationFrame(openFrame);
      if (closeTimer) {
        window.clearTimeout(closeTimer);
      }
    };
  }, [exercise, isOpen]);

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    }

    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  if (!isRendered) return null;

  const isUserCreatedExercise = renderExercise?.is_custom === true;
  const techniqueContent = isUserCreatedExercise
    ? undefined
    : getExerciseContentForExercise(renderExercise);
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
  const fallbackReferenceImageUrl = renderExercise?.media
    ?.slice()
    .sort((left, right) => left.order - right.order)
    .find((mediaItem) => mediaItem.type === 'image' && mediaItem.url.trim() !== '')
    ?.url
    .trim() ?? '';
  const illustration = selectExerciseIllustration(renderExercise, techniqueContent?.exercise_id, illustrationSex, techniqueImageUrl || fallbackReferenceImageUrl);
  const referenceImageUrl = illustration.url;
  const exercisePrimaryMuscles = (renderExercise?.primary_muscles ?? []).filter((value): value is string => Boolean(value?.trim()));
  const exerciseSecondaryMuscles = (renderExercise?.secondary_muscles ?? []).filter((value): value is string => Boolean(value?.trim()));
  const exerciseLinkedMuscles = (renderExercise?.muscles ?? [])
    .map((muscle) => muscle.name)
    .filter((value): value is string => Boolean(value?.trim()));
  const primaryMuscles = techniqueContent
    ? techniqueContent.primary_muscles
    : exercisePrimaryMuscles.length > 0
      ? exercisePrimaryMuscles
      : exerciseLinkedMuscles;
  const secondaryMuscles = techniqueContent
    ? techniqueContent.secondary_muscles
    : exerciseSecondaryMuscles;
  const primaryMuscleKeys = normalizeMuscleKeys(resolveWorkoutMuscleKeys(primaryMuscles));
  const secondaryMuscleKeys = normalizeMuscleKeys(resolveWorkoutMuscleKeys(secondaryMuscles));
  const shouldRenderMuscleMap = [...primaryMuscleKeys, ...secondaryMuscleKeys].some(hasMuscleMapPresentation);
  const exerciseDescription = renderExercise?.description?.trim() ?? '';
  const exerciseMistakesText = renderExercise?.mistakes?.trim() ?? '';
  const shouldRenderPrimaryMuscles = !isUserCreatedExercise || primaryMuscles.length > 0;
  const shouldRenderSecondaryMuscles = secondaryMuscles.length > 0;
  const shouldRenderFallbackTechniqueText = !isUserCreatedExercise || Boolean(exerciseDescription || exerciseMistakesText);
  const shouldRenderTechniqueBlock = hasStructuredTechniqueText || shouldRenderFallbackTechniqueText;

  return (
    <>
      <div
        className={`fixed inset-0 z-[80] bg-black/50 transition-opacity duration-200 ease-out ${isVisible ? 'opacity-100' : 'opacity-0'}`}
        onClick={onClose}
      />
      <div ref={viewportRef} className="exercise-card-viewport z-[80] flex items-center justify-center">
        <div
          className={`exercise-card-panel flex w-full max-w-md flex-col overflow-x-hidden rounded-[24px] bg-white shadow-2xl transition-all duration-200 ease-out ${
            isVisible ? 'translate-y-0 scale-100 opacity-100' : 'translate-y-2 scale-[0.985] opacity-0'
          }`}
          role="dialog"
          aria-modal="true"
          aria-label="Карточка упражнения"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="flex shrink-0 items-center justify-between border-b border-emerald-100 bg-emerald-50/60 px-3 py-2">
            <div className="w-11 shrink-0" aria-hidden="true" />
            <h2 className="min-w-0 flex-1 text-center text-[13px] font-semibold uppercase tracking-[0.08em] [overflow-wrap:anywhere] text-emerald-950">
              Карточка упражнения
            </h2>
            <button
              onClick={onClose}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-white/70"
              aria-label="Закрыть карточку упражнения"
            >
              <X className="h-5 w-5 text-emerald-900" />
            </button>
          </div>

          <div className="exercise-card-body min-w-0 flex-1 overflow-y-auto overscroll-contain bg-white px-3 py-4 min-[376px]:px-5">
            {isLoading ? (
              <div className="flex items-center justify-center py-12">
                <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-green-500" />
              </div>
            ) : renderExercise ? (
              <div className="space-y-4">
                <section className="space-y-4 rounded-xl border border-emerald-100 bg-emerald-50/45 px-4 py-4">
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-emerald-700">
                      Упражнение
                    </div>
                    <h3 className="mt-1 text-xl font-semibold leading-6 text-emerald-950">{renderExercise.name}</h3>
                  </div>

                  {referenceImageUrl ? (
                    <div className="overflow-hidden rounded-xl border border-white bg-white shadow-sm">
                      <img
                        src={referenceImageUrl}
                        alt={renderExercise.name}
                        onError={(event) => {
                          if (import.meta.env.DEV) {
                            console.warn('image failed', referenceImageUrl);
                          }
                          event.currentTarget.style.display = 'none';
                        }}
                        className="w-full object-contain"
                      />
                      {illustration.isUnreviewedFallback && <p className="px-3 py-2 text-xs text-gray-600">Пока показана исходная иллюстрация.</p>}
                    </div>
                  ) : !isUserCreatedExercise ? (
                    <div className="flex items-center gap-3 rounded-xl border border-dashed border-emerald-200 bg-white/75 px-4 py-4 text-sm leading-5 text-emerald-800">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                        <ImageIcon className="h-4 w-4" />
                      </span>
                      <span>Изображение техники пока не добавлено.</span>
                    </div>
                  ) : null}
                </section>

                {shouldRenderPrimaryMuscles ? (
                  <section className="space-y-2 rounded-xl border border-amber-100 bg-amber-50/60 px-4 py-3">
                    <h4 className={`${SECTION_HEADING_ROW_CLASS} text-sm font-bold uppercase text-amber-950`}>
                      <Activity className={`${SECTION_ICON_CLASS} ${ICON_COLORS.primary}`} />
                      <span>Основные мышцы</span>
                    </h4>
                    <p className="text-sm leading-6 text-amber-900">
                      {primaryMuscles.length > 0
                        ? primaryMuscles.map(getMuscleLabel).join(', ')
                        : 'Не указаны'}
                    </p>
                  </section>
                ) : null}

                {shouldRenderSecondaryMuscles ? (
                  <section className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                    <h4 className={`${SECTION_HEADING_ROW_CLASS} text-sm font-bold uppercase text-slate-900`}>
                      <CircleDot className={`${SECTION_ICON_CLASS} ${ICON_COLORS.secondary}`} />
                      <span>Второстепенные мышцы</span>
                    </h4>
                    <p className="text-sm leading-6 text-slate-700">
                      {secondaryMuscles.length > 0
                        ? secondaryMuscles.map(getMuscleLabel).join(', ')
                        : 'Не указаны'}
                    </p>
                  </section>
                ) : null}

                {shouldRenderMuscleMap ? (
                  <section className="space-y-3 rounded-xl border border-emerald-100 bg-white px-4 py-4 shadow-sm">
                    <h4 className="text-sm font-bold uppercase text-emerald-950">Карта мышц</h4>
                    <MuscleMap
                      primaryMuscles={primaryMuscleKeys}
                      secondaryMuscles={secondaryMuscleKeys}
                      size="compact"
                    />
                  </section>
                ) : null}

                {shouldRenderTechniqueBlock ? (
                <section className="space-y-5 rounded-xl border border-violet-100 bg-violet-50/35 px-4 py-4">
                  <button
                    type="button"
                    onClick={() => setIsTechniqueExpanded((current) => !current)}
                    className="flex w-full items-center justify-between text-left"
                    aria-expanded={isTechniqueExpanded}
                  >
                    <h4 className={`${SECTION_HEADING_ROW_CLASS} text-sm font-bold uppercase text-violet-950`}>
                      <Activity className={`${SECTION_ICON_CLASS} ${ICON_COLORS.technique}`} />
                      <span>Техника</span>
                    </h4>
                    {isTechniqueExpanded ? (
                      <ChevronUp className="h-4 w-4 text-gray-500" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-gray-500" />
                    )}
                  </button>

                  <div
                    className={`grid transition-all duration-200 ease-out ${isTechniqueExpanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}
                  >
                    <div className="overflow-hidden">
                      <div className="space-y-5 pt-1">
                        {hasStructuredTechniqueText ? (
                          <>
                            {techniqueSections.map((section) => (
                              <div key={section.label} className="space-y-2 rounded-lg bg-white/75 px-3 py-3 shadow-sm">
                                <div className={`${SECTION_HEADING_ROW_CLASS} text-xs font-bold uppercase text-violet-900`}>
                                  {section.label === 'Исходное положение' ? <ArrowUpFromLine className={`${SECTION_ICON_CLASS} ${ICON_COLORS.start}`} /> : null}
                                  {section.label === 'Выполнение' ? <Play className={`${SECTION_ICON_CLASS} ${ICON_COLORS.execution}`} /> : null}
                                  {section.label === 'Верхняя точка' ? <ArrowUp className={`${SECTION_ICON_CLASS} ${ICON_COLORS.top}`} /> : null}
                                  {section.label === 'Возврат' ? <ArrowDown className={`${SECTION_ICON_CLASS} ${ICON_COLORS.return}`} /> : null}
                                  {section.label === 'Дыхание' ? <Wind className={`${SECTION_ICON_CLASS} ${ICON_COLORS.breathing}`} /> : null}
                                  {section.label === 'Безопасность' ? <Shield className={`${SECTION_ICON_CLASS} ${ICON_COLORS.safety}`} /> : null}
                                  {section.label === 'Примечания' ? <CircleDot className={`${SECTION_ICON_CLASS} ${ICON_COLORS.notes}`} /> : null}
                                  <span>{section.label}</span>
                                </div>
                                <p className="max-w-[68ch] whitespace-pre-wrap text-[15px] leading-7 text-gray-700">
                                  {section.value}
                                </p>
                              </div>
                            ))}

                            {techniqueMistakes.length > 0 ? (
                              <div className="space-y-2 rounded-lg border border-red-100 bg-white px-3 py-3 shadow-sm">
                                <div className={`${SECTION_HEADING_ROW_CLASS} text-xs font-bold uppercase text-red-900`}>
                                  <AlertTriangle className={`${SECTION_ICON_CLASS} ${ICON_COLORS.mistakes}`} />
                                  <span>Ошибки</span>
                                </div>
                                <ul className="max-w-[68ch] list-disc space-y-2 pl-5 text-[15px] leading-7 text-gray-700 marker:text-gray-400">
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
                              <section className="space-y-2 rounded-lg bg-white/75 px-3 py-3 shadow-sm">
                                <h4 className={`${SECTION_HEADING_ROW_CLASS} text-sm font-bold uppercase text-violet-950`}>
                                  <Activity className={`${SECTION_ICON_CLASS} ${ICON_COLORS.technique}`} />
                                  <span>{isUserCreatedExercise ? 'Описание упражнения' : 'Техника'}</span>
                                </h4>
                                <p className="max-w-[68ch] whitespace-pre-wrap text-[15px] leading-7 text-gray-700">
                                  {exerciseDescription || 'Описание техники пока не заполнено.'}
                                </p>
                              </section>
                            ) : null}

                            {exerciseMistakesText ? (
                              <section className="space-y-2 rounded-lg border border-red-100 bg-white px-3 py-3 shadow-sm">
                                <h4 className={`${SECTION_HEADING_ROW_CLASS} text-sm font-bold uppercase text-red-900`}>
                                  <AlertTriangle className={`${SECTION_ICON_CLASS} ${ICON_COLORS.mistakes}`} />
                                  <span>Основные рекомендации и ошибки</span>
                                </h4>
                                <p className="max-w-[68ch] whitespace-pre-wrap text-[15px] leading-7 text-gray-700">
                                  {exerciseMistakesText}
                                </p>
                              </section>
                            ) : null}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </section>
                ) : null}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-emerald-200 bg-emerald-50/50 px-4 py-10 text-center text-sm text-emerald-800">
                {error || 'Не удалось загрузить карточку упражнения'}
              </div>
            )}
          </div>

          <div className="shrink-0 border-t border-emerald-100 bg-white px-3 py-3 min-[376px]:px-5">
            <button
              type="button"
              onClick={onAddToWorkout}
              disabled={!renderExercise || isLoading || isSelected || !canAddToWorkout}
              className="w-full rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold uppercase text-white [overflow-wrap:anywhere] shadow-sm transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-500"
            >
              {isSelected ? 'Уже добавлено' : canAddToWorkout ? 'Добавить в тренировку' : addToWorkoutDisabledLabel}
            </button>
          </div>
        </div>
      </div>
    </>
  );
};

export default ExerciseDefinitionSheet;
