import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { X, Calendar, Trash2, Clock, Plus, StickyNote, TrendingUp } from 'lucide-react';
import InlineCalendar from '../components/InlineCalendar';
import ExerciseCategorySheet from '../components/ExerciseCategorySheet';
import ExerciseListSheet from '../components/ExerciseListSheet';
import SelectedExercisesEditor from '../components/SelectedExercisesEditor';
import CreateExerciseModal, { FULL_BODY_CATEGORY_NAME } from '../components/CreateExerciseModal';
import EditWorkoutEntryModal from '../components/EditWorkoutEntryModal';
import MealNoteModal from '../components/MealNoteModal';
import WorkoutDayNoteBlock from '../components/WorkoutDayNoteBlock';
import WorkoutEntryNoteComposer from '../components/WorkoutEntryNoteComposer';
import WorkoutEntryInlineNote from '../components/WorkoutEntryInlineNote';
import WorkoutExerciseCardSheet from '../components/WorkoutExerciseCardSheet';
import MuscleMap from '../components/muscle-map/MuscleMap';
import { exerciseService } from '../services/exerciseService';
import { WorkoutArchivedExerciseError, WorkoutPlanChangedError, workoutService } from '../services/workoutService';
import { workoutEntryNotesService } from '../services/workoutEntryNotesService';
import { workoutDayNotesService } from '../services/workoutDayNotesService';
import { uiRuntimeAdapter, type RuntimeStatus } from '../services/uiRuntimeAdapter';
import { classifyTrustDecision } from '../services/trustSafetyService';
import { coachRuntime, type CoachScreenContext } from '../services/coachRuntime';
import { ExerciseCategory, Exercise, SelectedExercise, WorkoutEntry } from '../types/workout';
import ScreenContainer from '../ui/components/ScreenContainer';
import Button from '../ui/components/Button';
import ExerciseRow from '../ui/components/ExerciseRow';
import ExerciseTableHeader from '../ui/components/ExerciseTableHeader';
import { colors, spacing, typography } from '../ui/theme/tokens';
import { clearWorkoutEntriesForDay, removeWorkoutEntryFromList } from '../utils/workoutDiaryMutations';
import {
  buildExclusiveWorkoutFlowState,
  getFlowLayerAfterCategoryExercisesLoad,
  getFlowLayerAfterExerciseSelection,
  shouldReturnToCategorySheetAfterCreateExerciseClose,
  shouldReturnToCategorySheetAfterExerciseListClose,
  type CreateExerciseModalMode,
  type CreateExerciseModalCloseReason,
} from '../utils/workoutAddFlowNavigation';
import { resolveDiarySelectedDateFromState } from '../utils/foodDiaryNavigation';
import {
  WORKOUT_BOTTOM_BAR_CLASS,
  WORKOUT_MAIN_CONTAINER_CLASS,
  WORKOUT_SCREEN_BACKGROUND,
} from '../utils/workoutLayout';
import {
  applyDeletedWorkoutEntryNote,
  applySavedWorkoutEntryNote,
  buildWorkoutEntryNotesById,
  cancelWorkoutEntryNoteComposer,
  openWorkoutEntryNoteComposer,
  pruneWorkoutEntryNoteSet,
  toggleWorkoutEntryNoteExpanded,
} from '../utils/workoutEntryNotesUi';
import { submitModalAction } from '../utils/asyncModalSubmit';
import {
  clearWorkoutPendingAction, createWorkoutOperationId, readWorkoutAddDraft, workoutDraftKey, writeWorkoutPendingAction,
  readWorkoutPlanCompletionIntent, workoutPlanCompletionKey, type WorkoutAddDraft, type WorkoutPlanCompletionIntent,
} from '../utils/workoutPendingAction';
import { getLocalWorkoutDate, getPendingWorkoutWriteKind, getWorkoutWriteKind } from '../utils/workoutPlanDate';
import {
  formatWorkoutMetricValue,
  getWorkoutMetricUnit,
  normalizeWorkoutMetricType,
} from '../utils/workoutEntryMetric';
import { getSnapshotWorkoutMuscles } from '../services/workoutProgressService';
import { getExerciseContentForExercise } from '../utils/exerciseContentLookup';
import { resolveWorkoutMuscleKeys } from '../utils/workoutMuscleKeyResolver';
import { normalizeMuscleKeys, type MuscleKey } from '../data/muscles/types';

export function getWorkoutHeaderActionIds(): Array<'history' | 'note' | 'delete'> {
  return ['history', 'note', 'delete'];
}

export function filterWorkoutCatalogCategories(categories: ExerciseCategory[]): ExerciseCategory[] {
  return categories.filter((category) => category.name !== FULL_BODY_CATEGORY_NAME);
}

export function getWorkoutEntryNoteComposerPlacement(): 'overlay' {
  return 'overlay';
}

function getExerciseLinkedMuscleCandidates(exercise: WorkoutEntry['exercise']): string[] {
  return (exercise?.muscles ?? []).flatMap((muscle) => [
    muscle.canonical_muscle_id ?? '',
    muscle.id ?? '',
    muscle.name ?? '',
  ]);
}

export function buildCurrentWorkoutMuscleMapMuscles(
  entries: WorkoutEntry[],
): { primaryMuscles: MuscleKey[]; secondaryMuscles: MuscleKey[] } {
  const primaryCandidates: unknown[] = [];
  const secondaryCandidates: unknown[] = [];

  entries.forEach((entry) => {
    if (entry.deletedAt) {
      return;
    }

    const savedMuscles = getSnapshotWorkoutMuscles(entry);
    if (savedMuscles) {
      primaryCandidates.push(...savedMuscles.primaryMuscles);
      secondaryCandidates.push(...savedMuscles.secondaryMuscles);
      return;
    }

    const content = getExerciseContentForExercise(entry);

    if (content) {
      primaryCandidates.push(...content.primary_muscles);
      secondaryCandidates.push(...content.secondary_muscles);
      return;
    }

    const exercisePrimaryMuscles = entry.exercise?.primary_muscles?.filter((value): value is string => Boolean(value?.trim())) ?? [];
    const exerciseSecondaryMuscles = entry.exercise?.secondary_muscles?.filter((value): value is string => Boolean(value?.trim())) ?? [];
    const linkedMuscles = getExerciseLinkedMuscleCandidates(entry.exercise);

    primaryCandidates.push(...(exercisePrimaryMuscles.length > 0 ? exercisePrimaryMuscles : linkedMuscles));
    secondaryCandidates.push(...exerciseSecondaryMuscles);
  });

  const primaryMuscles = normalizeMuscleKeys(resolveWorkoutMuscleKeys(primaryCandidates)).filter((key) => key !== 'cardio');
  const primarySet = new Set(primaryMuscles);
  const secondaryMuscles = normalizeMuscleKeys(resolveWorkoutMuscleKeys(secondaryCandidates))
    .filter((key) => key !== 'cardio' && !primarySet.has(key));

  return { primaryMuscles, secondaryMuscles };
}

const CUSTOM_EXERCISES_CATEGORY: ExerciseCategory = {
  id: 'custom-exercises',
  name: 'Мои упражнения',
  order: 999,
};

type CustomExerciseView = 'active' | 'archived';

const getTodayDate = getLocalWorkoutDate;

const Workouts = () => {
  const location = useLocation();
  const { user } = useAuth();
  const [selectedDate, setSelectedDate] = useState(() =>
    resolveDiarySelectedDateFromState(location.state, getTodayDate()),
  );
  useEffect(() => {
    setSelectedDate(resolveDiarySelectedDateFromState(location.state, getTodayDate()));
  }, [location.state]);

  return <WorkoutDayScreen key={JSON.stringify([user?.id, selectedDate])}
    selectedDate={selectedDate} setSelectedDate={setSelectedDate} />;
};

const WorkoutDayScreen = ({ selectedDate, setSelectedDate }: {
  selectedDate: string;
  setSelectedDate: (date: string) => void;
}) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const draftKey = user?.id ? workoutDraftKey(user.id, selectedDate) : null;
  const planCompletionKey = user?.id ? workoutPlanCompletionKey(user.id, selectedDate) : null;
  const [pendingCompletion, setPendingCompletion] = useState<WorkoutPlanCompletionIntent | null>(() =>
    planCompletionKey ? readWorkoutPlanCompletionIntent(planCompletionKey) : null);
  const [plannedEntries, setPlannedEntries] = useState<WorkoutEntry[]>([]);
  const [editingPlan, setEditingPlan] = useState<WorkoutEntry | null>(null);
  const [isLoadingPlan, setIsLoadingPlan] = useState(true);
  const [planLoadError, setPlanLoadError] = useState(false);
  const [planActionMessage, setPlanActionMessage] = useState<string | null>(null);
  const [isChangingPlan, setIsChangingPlan] = useState(false);
  const planMutation = useRef(false);
  const planRequest = useRef(0);
  const [todayForPlan, setTodayForPlan] = useState(getTodayDate);
  const isFutureWorkout = selectedDate > todayForPlan;
  useEffect(() => {
    const refresh = () => setTodayForPlan(getTodayDate());
    const interval = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  const [draft, setDraft] = useState<WorkoutAddDraft | null>(() => draftKey ? readWorkoutAddDraft(draftKey) : null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [draftWarning, setDraftWarning] = useState<string | null>(null);
  const addLock = useRef(false);
  const entriesRequest = useRef(0);
  const noteRequest = useRef(0);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      entriesRequest.current++;
      noteRequest.current++;
      planRequest.current++;
    };
  }, []);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [isExerciseCategorySheetOpen, setIsExerciseCategorySheetOpen] = useState(false);
  const [isExerciseListSheetOpen, setIsExerciseListSheetOpen] = useState(false);
  const [isSelectedExercisesEditorOpen, setIsSelectedExercisesEditorOpen] = useState(false);
  const [isCreateExerciseModalOpen, setIsCreateExerciseModalOpen] = useState(false);
  const [editingCustomExercise, setEditingCustomExercise] = useState<Exercise | null>(null);
  const [categories, setCategories] = useState<ExerciseCategory[]>([]);
  const [isLoadingCategories, setIsLoadingCategories] = useState(true);
  const [categoryLoadError, setCategoryLoadError] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<ExerciseCategory | null>(null);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [customExerciseView, setCustomExerciseView] = useState<CustomExerciseView>('active');
  const [selectedExercises, setSelectedExercises] = useState<Exercise[]>([]);
  const [workoutEntries, setWorkoutEntries] = useState<WorkoutEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isUpdatingEntry, setIsUpdatingEntry] = useState(false);
  const [deletingEntryId, setDeletingEntryId] = useState<string | null>(null);
  const [isDeletingWorkout, setIsDeletingWorkout] = useState(false);
  const [editingEntry, setEditingEntry] = useState<WorkoutEntry | null>(null);
  const [openedWorkoutExerciseCardEntry, setOpenedWorkoutExerciseCardEntry] = useState<WorkoutEntry | null>(null);
  const [entryNoteDraft, setEntryNoteDraft] = useState('');
  const [isLoadingEntryNote, setIsLoadingEntryNote] = useState(false);
  const [isSavingEntryNote, setIsSavingEntryNote] = useState(false);
  const [isDeletingEntryNote, setIsDeletingEntryNote] = useState(false);
  const [entryNotesById, setEntryNotesById] = useState<Record<string, string>>({});
  const [expandedEntryNotes, setExpandedEntryNotes] = useState<Set<string>>(new Set());
  const [activeNoteEntryId, setActiveNoteEntryId] = useState<string | null>(null);
  const [entryNoteDeleteConfirmEntryId, setEntryNoteDeleteConfirmEntryId] = useState<string | null>(null);
  const [isWorkoutDayNoteOpen, setIsWorkoutDayNoteOpen] = useState(false);
  const [workoutDayNote, setWorkoutDayNote] = useState<string | null>(null);
  const [workoutDayNoteDayId, setWorkoutDayNoteDayId] = useState<string | null>(null);
  const [isLoadingWorkoutDayNote, setIsLoadingWorkoutDayNote] = useState(false);
  const [workoutDayNoteLoadError, setWorkoutDayNoteLoadError] = useState(false);
  const [isDeletingWorkoutDayNote, setIsDeletingWorkoutDayNote] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus>('loading');
  const [trustMessage, setTrustMessage] = useState<string | null>(null);
  const calendarRef = useRef<HTMLDivElement>(null);
  const entryNoteSaveLock = useRef({ current: false });
  const entryNoteDeleteLock = useRef({ current: false });
  const currentWorkoutMuscles = useMemo(
    () => buildCurrentWorkoutMuscleMapMuscles(workoutEntries),
    [workoutEntries],
  );
  const shouldShowCurrentWorkoutMuscleMap =
    currentWorkoutMuscles.primaryMuscles.length > 0 || currentWorkoutMuscles.secondaryMuscles.length > 0;
  const buildCoachContext = (): CoachScreenContext => ({
    screen: 'Today',
    userMode: 'Manual',
    subscriptionState: user?.hasPremium ? 'Premium' : 'Free',
    trustLevel: undefined,
    safetyFlags: [],
  });
  const prStorageKey = (userId: string) => `workout_pr_${userId}`;
  const readPrMap = (userId: string): Record<string, number> => {
    try {
      const raw = localStorage.getItem(prStorageKey(userId));
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  };
  const writePrMap = (userId: string, map: Record<string, number>) => {
    localStorage.setItem(prStorageKey(userId), JSON.stringify(map));
  };

  // Утилита для добавления дней к дате в формате YYYY-MM-DD
  const addDaysToString = (dateStr: string, days: number): string => {
    const [year, month, day] = dateStr.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    date.setDate(date.getDate() + days);
    const newYear = date.getFullYear();
    const newMonth = String(date.getMonth() + 1).padStart(2, '0');
    const newDay = String(date.getDate()).padStart(2, '0');
    return `${newYear}-${newMonth}-${newDay}`;
  };

  // Утилита для получения дня недели из строки YYYY-MM-DD
  const getWeekdayFromString = (dateStr: string): string => {
    const [year, month, day] = dateStr.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    return ['В', 'П', 'В', 'С', 'Ч', 'П', 'С'][date.getDay()];
  };

  // Быстрый календарь всегда строится от сегодняшней даты (7 дней вперёд)
  const dates = useMemo(() => {
    const datesList = [];
    const today = getTodayDate();
    
    for (let i = 0; i < 7; i++) {
      const dateStr = addDaysToString(today, i);
      const [, , day] = dateStr.split('-').map(Number);
      
      datesList.push({
        date: dateStr,
        day: day,
        weekday: getWeekdayFromString(dateStr),
      });
    }
    return datesList;
  }, []); // Календарь не зависит от selectedDate, всегда показывает текущую неделю

  const activeWorkoutEntryForNote = useMemo(
    () => workoutEntries.find((entry) => entry.id === activeNoteEntryId) ?? null,
    [activeNoteEntryId, workoutEntries],
  );

  // Форматирование выбранной даты для отображения
  const formatSelectedDate = (): string => {
    // Используем selectedDate напрямую (это уже строка YYYY-MM-DD)
    const dateStr = selectedDate;
    
    // Получаем сегодняшнюю дату в локальном времени
    const today = new Date();
    const todayYear = today.getFullYear();
    const todayMonth = String(today.getMonth() + 1).padStart(2, '0');
    const todayDay = String(today.getDate()).padStart(2, '0');
    const todayStr = `${todayYear}-${todayMonth}-${todayDay}`;
    
    // Получаем вчерашнюю дату в локальном времени
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    const yesterdayYear = yesterday.getFullYear();
    const yesterdayMonth = String(yesterday.getMonth() + 1).padStart(2, '0');
    const yesterdayDay = String(yesterday.getDate()).padStart(2, '0');
    const yesterdayStr = `${yesterdayYear}-${yesterdayMonth}-${yesterdayDay}`;
    
    // Получаем завтрашнюю дату в локальном времени
    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);
    const tomorrowYear = tomorrow.getFullYear();
    const tomorrowMonth = String(tomorrow.getMonth() + 1).padStart(2, '0');
    const tomorrowDay = String(tomorrow.getDate()).padStart(2, '0');
    const tomorrowStr = `${tomorrowYear}-${tomorrowMonth}-${tomorrowDay}`;

    // Парсим выбранную дату для форматирования (используем значения напрямую из строки)
    const [year, month, day] = dateStr.split('-').map(Number);
    
    // Используем значения напрямую из строки, чтобы избежать проблем с часовыми поясами
    const months = [
      'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
      'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'
    ];

    const base = `${day} ${months[month - 1]} ${year}`;
    
    // Сравниваем строки дат напрямую
    if (dateStr === todayStr) return `Сегодня, ${base}`;
    if (dateStr === yesterdayStr) return `Вчера, ${base}`;
    if (dateStr === tomorrowStr) return `Завтра, ${base}`;
    
    // Для дат далеко в прошлом или будущем просто показываем дату
    return base;
  };

  // Загружаем категории при монтировании. Категории являются shared read-only catalog:
  // клиент не должен создавать их при пустом ответе или RLS ошибке.
  const loadCategories = useCallback(async () => {
    setIsLoadingCategories(true);
    try {
      const cats = await exerciseService.getCategories();
      if (cats.length === 0) {
        console.warn('[Workouts] Категории упражнений недоступны или пусты');
      }
      setCategories(filterWorkoutCatalogCategories(cats));
    } catch (error) {
      console.error('[Workouts] Ошибка загрузки категорий:', error);
    } finally {
      setIsLoadingCategories(false);
    }
  }, []);
  useEffect(() => { void loadCategories(); }, [loadCategories]);

  const reloadWorkoutEntries = useCallback(async () => {
    if (!user?.id || !mounted.current) return;
    const request = ++entriesRequest.current;
    const isCurrent = () => request === entriesRequest.current;
    setIsLoading(true);
    setRuntimeStatus('loading');
    setErrorMessage(null);
    setTrustMessage(null);
    try {
      const state = await uiRuntimeAdapter.getTrainingDiaryState(user.id, selectedDate);
      if (!isCurrent()) return;
      setRuntimeStatus(state.status);
      setTrustMessage(state.trust?.message ?? null);
      setWorkoutEntries(state.entries ?? []);
      if (state.status === 'error') {
        setErrorMessage(state.message || 'Не удалось загрузить тренировку. Проверьте соединение и попробуйте снова.');
      }
    } catch (error) {
      if (!isCurrent()) return;
      console.error('Ошибка загрузки записей тренировки:', error);
      const decision = classifyTrustDecision(error);
      setRuntimeStatus('error');
      setErrorMessage('Не удалось загрузить тренировку. Проверьте соединение и попробуйте снова.');
      setTrustMessage(decision.message);
      setWorkoutEntries([]);
    } finally {
      if (isCurrent()) setIsLoading(false);
    }
  }, [user?.id, selectedDate]);

  const reloadWorkoutDayNote = useCallback(async () => {
    if (!user?.id || !mounted.current) return;
    const request = ++noteRequest.current;
    const isCurrent = () => request === noteRequest.current;

    setIsLoadingWorkoutDayNote(true);
    setWorkoutDayNoteLoadError(false);
    try {
      const workoutDay = await workoutService.getWorkoutDay(user.id, selectedDate);
      if (!isCurrent()) return;
      if (!workoutDay?.id) {
        setWorkoutDayNoteDayId(null);
        setWorkoutDayNote(null);
        return;
      }

      const note = await workoutDayNotesService.getNoteByWorkoutDayId(user.id, workoutDay.id);
      if (!isCurrent()) return;
      setWorkoutDayNoteDayId(workoutDay.id);
      setWorkoutDayNote(note);
    } catch (error) {
      if (!isCurrent()) return;
      console.error('Ошибка загрузки заметки дня:', error);
      setWorkoutDayNoteLoadError(true);
    } finally {
      if (isCurrent()) setIsLoadingWorkoutDayNote(false);
    }
  }, [user?.id, selectedDate]);

  const reloadWorkoutPlan = useCallback(async () => {
    if (!user?.id || !mounted.current) return;
    const token = ++planRequest.current;
    setIsLoadingPlan(true);
    setPlanLoadError(false);
    try {
      const entries = await workoutService.getWorkoutPlannedEntries(user.id, selectedDate);
      if (token === planRequest.current) setPlannedEntries(entries);
    } catch (error) {
      console.error('Ошибка загрузки плана тренировки:', error);
      if (token === planRequest.current) setPlanLoadError(true);
    } finally {
      if (token === planRequest.current) setIsLoadingPlan(false);
    }
  }, [user?.id, selectedDate]);

  useEffect(() => { void reloadWorkoutPlan(); }, [reloadWorkoutPlan]);

  const handleCompletePlan = async () => {
    if (!user?.id || !planCompletionKey || planMutation.current || selectedDate > getTodayDate()) return;
    if (!pendingCompletion && (!plannedEntries.length || plannedEntries.some((item) => !item.updated_at))) return;
    const intent = pendingCompletion ?? {
      operationId: createWorkoutOperationId(),
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      entries: plannedEntries.map((item) => ({ id: item.id, version: item.updated_at! })),
    };
    if (!writeWorkoutPendingAction(planCompletionKey, intent)) {
      setPlanActionMessage('Не удалось защитить отметку от обрыва связи. Попробуйте открыть дневник в обычной вкладке.');
      return;
    }
    planMutation.current = true;
    setIsChangingPlan(true);
    setPendingCompletion(intent);
    setPlanActionMessage(null);
    try {
      await workoutService.completeWorkoutPlan(user.id, selectedDate, intent.entries, intent.timeZone);
      clearWorkoutPendingAction(planCompletionKey, intent.operationId);
      setPendingCompletion(null);
      setPlanActionMessage('Тренировка отмечена выполненной. Она появится в «Прогрессе».');
      void reloadWorkoutEntries();
      void reloadWorkoutPlan();
    } catch (error) {
      if (error instanceof WorkoutPlanChangedError) {
        clearWorkoutPendingAction(planCompletionKey, intent.operationId);
        setPendingCompletion(null);
        void reloadWorkoutPlan();
        setPlanActionMessage(error.message);
      } else {
        setPlanActionMessage('Отметка не подтверждена. Нажмите «Проверить отметку»: дубликатов не будет.');
      }
    } finally {
      planMutation.current = false;
      setIsChangingPlan(false);
    }
  };

  const handleChangePlanEntry = async (
    entry: WorkoutEntry,
    updates: { sets: number; reps: number; weight: number; metricType: WorkoutEntry['metricType']; metricUnit?: WorkoutEntry['metricUnit'] } | null,
  ) => {
    if (!user?.id || planMutation.current || pendingCompletion) return;
    if (!updates && !window.confirm('Убрать упражнение из плана?')) return;
    planMutation.current = true;
    setIsChangingPlan(true);
    setPlanActionMessage(null);
    try {
      await workoutService.changePlannedWorkoutEntry(user.id, selectedDate, entry, updates);
      setEditingPlan(null);
    } catch (error) {
      if (error instanceof WorkoutPlanChangedError) setEditingPlan(null);
      const message = error instanceof WorkoutPlanChangedError ? error.message :
        'Изменение плана не подтверждено. Проверьте соединение и попробуйте ещё раз.';
      setPlanActionMessage(message);
      if (updates) window.alert(message);
    } finally {
      void reloadWorkoutPlan();
      setIsChangingPlan(false);
      planMutation.current = false;
    }
  };

  // Загружаем упражнения тренировки при изменении даты
  useEffect(() => {
    reloadWorkoutEntries();
  }, [reloadWorkoutEntries]);

  useEffect(() => {
    reloadWorkoutDayNote();
  }, [reloadWorkoutDayNote]);

  useEffect(() => {
    if (!user?.id) {
      setEntryNotesById({});
      setExpandedEntryNotes(new Set());
      setActiveNoteEntryId(null);
      setEntryNoteDeleteConfirmEntryId(null);
      setEntryNoteDraft('');
      return;
    }

    const entryIds = workoutEntries.map((entry) => entry.id);
    if (entryIds.length === 0) {
      setEntryNotesById({});
      setExpandedEntryNotes(new Set());
      setActiveNoteEntryId((current) => (current && entryIds.includes(current) ? current : null));
      setEntryNoteDeleteConfirmEntryId((current) => (current && entryIds.includes(current) ? current : null));
      return;
    }

    let isCancelled = false;
    void (async () => {
      const notesMap = await workoutEntryNotesService.getNotesByEntryIds(user.id, entryIds);
      if (isCancelled) return;

      setEntryNotesById(buildWorkoutEntryNotesById(entryIds, notesMap));
      setExpandedEntryNotes((current) => pruneWorkoutEntryNoteSet(entryIds, current));
      setActiveNoteEntryId((current) => (current && entryIds.includes(current) ? current : null));
      setEntryNoteDeleteConfirmEntryId((current) => (current && entryIds.includes(current) ? current : null));
    })();

    return () => {
      isCancelled = true;
    };
  }, [user?.id, workoutEntries]);

  // Закрытие календаря при клике вне его
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (calendarRef.current && !calendarRef.current.contains(event.target as Node)) {
        setIsCalendarOpen(false);
      }
    };

    if (isCalendarOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => {
        document.removeEventListener('mousedown', handleClickOutside);
      };
    }
  }, [isCalendarOpen]);


  const handleClose = () => {
    navigate('/');
  };

  const applyFlowLayer = (target: 'root' | 'category' | 'list' | 'editor' | 'create') => {
    const next = buildExclusiveWorkoutFlowState(target);
    setIsExerciseCategorySheetOpen(next.isExerciseCategorySheetOpen);
    setIsExerciseListSheetOpen(next.isExerciseListSheetOpen);
    setIsCreateExerciseModalOpen(next.isCreateExerciseModalOpen);
    setIsSelectedExercisesEditorOpen(next.isSelectedExercisesEditorOpen);
  };



  const handleEditEntry = (entryId: string) => {
    if (isUpdatingEntry || deletingEntryId || isDeletingWorkout) return;
    const entry = workoutEntries.find((item) => item.id === entryId);
    if (!entry) {
      setErrorMessage('Не удалось найти запись упражнения для редактирования');
      return;
    }
    setEditingEntry(entry);
  };

  const handleOpenWorkoutExerciseCard = (entryId: string) => {
    if (isUpdatingEntry || deletingEntryId || isDeletingWorkout || isLoadingEntryNote || isSavingEntryNote || isDeletingEntryNote) return;
    const entry = workoutEntries.find((item) => item.id === entryId);
    if (!entry) {
      setErrorMessage('Не удалось найти запись упражнения для карточки тренировки');
      return;
    }
    setOpenedWorkoutExerciseCardEntry(entry);
  };

  const handleSaveEditedEntry = async (updates: { sets: number; reps: number; weight: number; metricType: WorkoutEntry['metricType']; metricUnit?: WorkoutEntry['metricUnit'] }) => {
    if (!editingEntry || !user?.id || isUpdatingEntry) return;

    setIsUpdatingEntry(true);
    setErrorMessage(null);
    try {
      const updatedEntry = await workoutService.updateWorkoutEntry(
        editingEntry.id,
        updates,
        editingEntry.updated_at,
        { userId: user.id, date: selectedDate },
      );
      setWorkoutEntries((current) => current.map((entry) => (entry.id === updatedEntry.id ? updatedEntry : entry)));
      setEditingEntry(null);
      setRuntimeStatus('active');
    } catch (error: any) {
      console.error('Ошибка редактирования упражнения:', error);
      const message = error?.message || 'Ошибка при обновлении упражнения';
      setErrorMessage(message);
      await reloadWorkoutEntries();
      alert(message);
    } finally {
      setIsUpdatingEntry(false);
    }
  };

  const handleDeleteWorkout = async () => {
    if (!user?.id || isDeletingWorkout || isSaving || isLoading || workoutEntries.length === 0) return;
    const confirmed = window.confirm('Удалить все выполненные упражнения за этот день? Заметка дня и план останутся.');
    if (!confirmed) return;

    setIsDeletingWorkout(true);
    setErrorMessage(null);
    try {
      await workoutService.deleteWorkoutDay(user.id, selectedDate);
      // The note belongs to the day, not the list of performed exercises.
      setWorkoutEntries(clearWorkoutEntriesForDay());
      setRuntimeStatus('empty');
    } catch (error: any) {
      console.error('Ошибка удаления тренировки:', error);
      const message = error?.message || 'Ошибка при удалении тренировки';
      setErrorMessage(message);
      await reloadWorkoutEntries();
      alert(message);
    } finally {
      setIsDeletingWorkout(false);
    }
  };

  const handleOpenWorkoutDayNote = async () => {
    if (!user?.id || isLoadingWorkoutDayNote || isSaving || isUpdatingEntry || deletingEntryId || isDeletingWorkout) return;

    setIsLoadingWorkoutDayNote(true);
    setErrorMessage(null);
    try {
      const workoutDay = await workoutService.getWorkoutDay(user.id, selectedDate);
      const note = workoutDay?.id
        ? await workoutDayNotesService.getNoteByWorkoutDayId(user.id, workoutDay.id)
        : null;

      setWorkoutDayNoteDayId(workoutDay?.id ?? null);
      setWorkoutDayNote(note);
      setWorkoutDayNoteLoadError(false);
      setIsWorkoutDayNoteOpen(true);
    } catch (error: any) {
      console.error('Ошибка загрузки заметки дня:', error);
      setWorkoutDayNoteLoadError(true);
    } finally {
      setIsLoadingWorkoutDayNote(false);
    }
  };

  const handleSaveWorkoutDayNote = async (note: string) => {
    if (!user?.id) return;

    let workoutDayId = workoutDayNoteDayId;
    if (!workoutDayId) {
      const workoutDay = await workoutService.getOrCreatePersistedWorkoutDay(user.id, selectedDate);
      workoutDayId = workoutDay.id;
      setWorkoutDayNoteDayId(workoutDayId);
    }

    await workoutDayNotesService.saveNote(user.id, workoutDayId, note);
    setWorkoutDayNote(note);
  };

  const handleDeleteWorkoutDayNote = async () => {
    if (!user?.id || !workoutDayNoteDayId) return;
    await workoutDayNotesService.deleteNote(user.id, workoutDayNoteDayId);
    setWorkoutDayNote(null);
  };

  const handleDeleteWorkoutDayNoteFromBlock = async () => {
    if (!user?.id || !workoutDayNoteDayId || isDeletingWorkoutDayNote) return;
    const confirmed = window.confirm('Удалить только заметку дня? Тренировка и план останутся.');
    if (!confirmed) return;

    setIsDeletingWorkoutDayNote(true);
    setErrorMessage(null);
    try {
      await workoutDayNotesService.deleteNote(user.id, workoutDayNoteDayId);
      setWorkoutDayNote(null);
      setIsWorkoutDayNoteOpen(false);
    } catch (error: any) {
      console.error('Ошибка удаления заметки тренировки:', error);
      const message = error?.message || 'Ошибка при удалении заметки тренировки';
      setErrorMessage(message);
      alert(message);
    } finally {
      setIsDeletingWorkoutDayNote(false);
    }
  };

  const handleOpenEntryNote = async (entryId: string) => {
    if (!user?.id || isLoadingEntryNote || isSavingEntryNote || isDeletingEntryNote || isUpdatingEntry || deletingEntryId || isDeletingWorkout) return;
    const entry = workoutEntries.find((item) => item.id === entryId);
    if (!entry) {
      setErrorMessage('Не удалось найти запись упражнения для заметки');
      return;
    }

    setIsLoadingEntryNote(true);
    setErrorMessage(null);
    setEntryNoteDeleteConfirmEntryId(null);
    const openedState = openWorkoutEntryNoteComposer(entryId, entryNotesById);
    setActiveNoteEntryId(openedState.activeNoteEntryId);
    setEntryNoteDraft(openedState.draft);
    try {
      const note = await workoutEntryNotesService.getNoteByEntryId(user.id, entryId);
      setEntryNoteDraft(note ?? '');
      setEntryNotesById((current) => {
        const next = { ...current };
        if (note && note.trim().length > 0) {
          next[entryId] = note;
        } else {
          delete next[entryId];
        }
        return next;
      });
    } catch (error: any) {
      console.error('Ошибка загрузки заметки:', error);
      const message = error?.message || 'Ошибка при загрузке заметки';
      setErrorMessage(message);
      const cancelledState = cancelWorkoutEntryNoteComposer();
      setActiveNoteEntryId(cancelledState.activeNoteEntryId);
      setEntryNoteDraft(cancelledState.draft);
      alert(message);
    } finally {
      setIsLoadingEntryNote(false);
    }
  };

  const handleCancelEntryNoteComposer = () => {
    if (isLoadingEntryNote || isSavingEntryNote || isDeletingEntryNote) return;
    const cancelledState = cancelWorkoutEntryNoteComposer();
    setActiveNoteEntryId(cancelledState.activeNoteEntryId);
    setEntryNoteDraft(cancelledState.draft);
  };

  const handleSaveEntryNote = async () => {
    if (!user?.id || !activeNoteEntryId) return;

    const trimmedNote = entryNoteDraft.trim();
    if (trimmedNote.length === 0) {
      handleCancelEntryNoteComposer();
      return;
    }

    setIsSavingEntryNote(true);
    try {
      await submitModalAction(
        entryNoteSaveLock.current,
        async () => {
          await workoutEntryNotesService.saveNote(user.id, activeNoteEntryId, trimmedNote);
        },
        () => {
          const nextState = applySavedWorkoutEntryNote(
            activeNoteEntryId,
            trimmedNote,
            entryNotesById,
            expandedEntryNotes,
          );
          setEntryNotesById(nextState.notesById);
          setExpandedEntryNotes(nextState.expandedEntryIds);
          setActiveNoteEntryId(nextState.activeNoteEntryId);
          setEntryNoteDraft(nextState.draft);
        },
      );
    } catch (error: any) {
      console.error('Ошибка сохранения заметки:', error);
      const message = error?.message || 'Не удалось сохранить заметку';
      setErrorMessage(message);
      alert(message);
    } finally {
      setIsSavingEntryNote(false);
    }
  };

  const handleToggleEntryNote = (entryId: string) => {
    setExpandedEntryNotes((current) => toggleWorkoutEntryNoteExpanded(entryId, current));
  };

  const handleRequestDeleteEntryNote = (entryId: string) => {
    if (isDeletingEntryNote) return;
    setEntryNoteDeleteConfirmEntryId(entryId);
  };

  const handleCancelDeleteEntryNote = () => {
    if (isDeletingEntryNote) return;
    setEntryNoteDeleteConfirmEntryId(null);
  };

  const handleDeleteEntryNote = async (entryId: string) => {
    if (!user?.id) return;

    setIsDeletingEntryNote(true);
    try {
      await submitModalAction(
        entryNoteDeleteLock.current,
        async () => {
          await workoutEntryNotesService.deleteNote(user.id, entryId);
        },
        () => {
          const nextState = applyDeletedWorkoutEntryNote(entryId, entryNotesById, expandedEntryNotes);
          setEntryNotesById(nextState.notesById);
          setExpandedEntryNotes(nextState.expandedEntryIds);
          setEntryNoteDeleteConfirmEntryId(null);
          if (activeNoteEntryId === entryId) {
            const cancelledState = cancelWorkoutEntryNoteComposer();
            setActiveNoteEntryId(cancelledState.activeNoteEntryId);
            setEntryNoteDraft(cancelledState.draft);
          }
        },
      );
    } catch (error: any) {
      console.error('Ошибка удаления заметки:', error);
      const message = error?.message || 'Не удалось удалить заметку';
      setErrorMessage(message);
      alert(message);
    } finally {
      setIsDeletingEntryNote(false);
    }
  };

  const handleDeleteEntry = async (entryId: string) => {
    if (!user?.id || deletingEntryId || isDeletingWorkout || isSaving) return;
    const confirmed = window.confirm('Удалить упражнение из тренировки?');
    if (!confirmed) return;

    setDeletingEntryId(entryId);
    setErrorMessage(null);
    try {
      await workoutService.deleteWorkoutEntry(entryId, user.id, selectedDate);
      const nextEntries = removeWorkoutEntryFromList(workoutEntries, entryId);
      setWorkoutEntries(nextEntries);
      setRuntimeStatus(nextEntries.length > 0 ? 'active' : 'empty');
    } catch (error: any) {
      console.error('Ошибка удаления упражнения:', error);
      const message = error?.message || 'Ошибка при удалении упражнения';
      setErrorMessage(message);
      await reloadWorkoutEntries();
      alert(message);
    } finally {
      setDeletingEntryId(null);
    }
  };


  const updateAddDraft = useCallback((exercises: SelectedExercise[]) => {
    if (!draftKey || addLock.current) return;
    const next = { exercises };
    setDraft(next);
    setDraftWarning(writeWorkoutPendingAction(draftKey, next) ? null :
      'Не удалось сохранить черновик в браузере. Не обновляйте страницу.');
  }, [draftKey]);

  const handleAdd = () => {
    if (draft) {
      setSelectedExercises(draft.exercises.map((item) => item.exercise));
      applyFlowLayer('editor');
      return;
    }
    setSelectedCategory(null);
    setExercises([]);
    setCustomExerciseView('active');
    setSelectedExercises([]);
    applyFlowLayer('category');
  };

  const loadCustomExercises = async (view: CustomExerciseView) => {
    if (!user?.id) return [];

    return view === 'archived'
      ? exerciseService.getArchivedCustomExercises(user.id)
      : exerciseService.getCustomExercises(user.id);
  };

  const handleOpenCustomExercises = async () => {
    if (!user?.id) return;

    setSelectedCategory(CUSTOM_EXERCISES_CATEGORY);
    setCustomExerciseView('active');
    setIsLoading(true);
    setErrorMessage(null);

    try {
      const customExercises = await exerciseService.getCustomExercises(user.id);
      setExercises(customExercises);
      applyFlowLayer(getFlowLayerAfterCategoryExercisesLoad(true));
    } catch (error: any) {
      console.error('Ошибка загрузки моих упражнений:', error);
      setErrorMessage(error?.message || 'Не удалось загрузить мои упражнения');
      applyFlowLayer(getFlowLayerAfterCategoryExercisesLoad(false));
    } finally {
      setIsLoading(false);
    }
  };

  const handleCloseExerciseListSheet = () => {
    setExercises([]);
    setSelectedCategory(null);
    setCustomExerciseView('active');
    if (shouldReturnToCategorySheetAfterExerciseListClose()) {
      applyFlowLayer('category');
    }
  };

  const handleCloseCreateExerciseModal = (reason: CreateExerciseModalCloseReason = 'cancel') => {
    const mode: CreateExerciseModalMode = editingCustomExercise ? 'edit' : 'create';
    setEditingCustomExercise(null);

    if (shouldReturnToCategorySheetAfterCreateExerciseClose(reason, mode)) {
      applyFlowLayer('category');
      return;
    }

    if (mode === 'edit') {
      applyFlowLayer('list');
    } else {
      applyFlowLayer('root');
    }
  };

  const handleEditCustomExercise = (exercise: Exercise) => {
    if (!user?.id) return;
    if (!exercise.is_custom || exercise.created_by_user_id !== user.id) {
      setErrorMessage('Можно редактировать только свои пользовательские упражнения');
      return;
    }

    setEditingCustomExercise(exercise);
    applyFlowLayer('create');
  };

  const handleArchiveCustomExercise = async (exercise: Exercise) => {
    if (!user?.id) return;
    if (!exercise.is_custom || exercise.created_by_user_id !== user.id) {
      throw new Error('Можно архивировать только свои пользовательские упражнения');
    }

    await exerciseService.archiveCustomExercise(user.id, exercise.id);
    const customExercises = await loadCustomExercises(customExerciseView);
    setExercises(customExercises);
    setSelectedExercises((current) => current.filter((selectedExercise) => selectedExercise.id !== exercise.id));
  };

  const handleRestoreCustomExercise = async (exercise: Exercise) => {
    if (!user?.id) return;
    if (!exercise.is_custom || exercise.created_by_user_id !== user.id) {
      throw new Error('Можно восстановить только свои пользовательские упражнения');
    }

    await exerciseService.restoreCustomExercise(user.id, exercise.id);
    const customExercises = await loadCustomExercises(customExerciseView);
    setExercises(customExercises);
  };

  const handleCustomExerciseViewChange = async (view: CustomExerciseView) => {
    if (!user?.id) return;

    setCustomExerciseView(view);
    setSelectedExercises([]);
    setIsLoading(true);
    setErrorMessage(null);

    try {
      const customExercises = await loadCustomExercises(view);
      setExercises(customExercises);
    } catch (error: any) {
      console.error('Ошибка загрузки моих упражнений:', error);
      setErrorMessage(error?.message || 'Не удалось загрузить мои упражнения');
    } finally {
      setIsLoading(false);
    }
  };


  const handleCategorySelect = async (category: ExerciseCategory) => {
    setSelectedCategory(category);
    setCustomExerciseView('active');
    setIsLoading(true);
    setCategoryLoadError(null);
    
    try {
      const exs = await exerciseService.getExercisesByCategory(category.id, user?.id);
      setExercises(exs);
      applyFlowLayer(getFlowLayerAfterCategoryExercisesLoad(true));
    } catch (error) {
      console.error('Ошибка загрузки упражнений:', error);
      setCategoryLoadError('Не удалось загрузить каталог упражнений. Проверьте соединение и попробуйте снова.');
      applyFlowLayer(getFlowLayerAfterCategoryExercisesLoad(false));
    } finally {
      setIsLoading(false);
    }
  };

  const handleExercisesSelect = (selected: Exercise[]) => {
    // Всегда добавляем новые упражнения к существующим, если они есть
    setSelectedExercises(prev => {
      if (prev.length === 0) {
        return selected;
      }
      const existingIds = new Set(prev.map(ex => ex.id));
      const newExercises = selected.filter(ex => !existingIds.has(ex.id));
      return [...prev, ...newExercises];
    });
    applyFlowLayer(getFlowLayerAfterExerciseSelection());
  };

  const handleSaveSelectedExercises = async (exercises: SelectedExercise[]) => {
    if (!user?.id || !draftKey || addLock.current) return;
    const pending = draft?.operationId ? draft :
      { exercises, operationId: createWorkoutOperationId(), writeKind: getWorkoutWriteKind(selectedDate) };
    const writeKind = getPendingWorkoutWriteKind(pending.writeKind);
    if (!writeWorkoutPendingAction(draftKey, pending)) {
      setSaveError('Браузер не может защитить запись при обрыве связи. Освободите место или откройте дневник в обычной вкладке.');
      return;
    }
    addLock.current = true;
    setIsSaving(true);
    setSaveError(null);
    setDraft(pending);
    try {
      await workoutService.addExercisesToWorkout(user.id, selectedDate, pending.exercises, {
        operationId: pending.operationId, writeKind,
      });
    } catch (error) {
      console.error('Ошибка сохранения упражнений:', error);
      setSaveError(error instanceof WorkoutArchivedExerciseError ? error.message :
        'Сохранение не подтверждено. Запись сохранена как черновик: нажмите «Повторить сохранение».');
      return;
    } finally {
      addLock.current = false;
      setIsSaving(false);
    }

    clearWorkoutPendingAction(draftKey, pending.operationId);
    if (!mounted.current) return;
    setDraft(null);
    setDraftWarning(null);
    setSelectedExercises([]);
    applyFlowLayer('root');
    if (writeKind === 'plan') {
      void reloadWorkoutPlan();
      return;
    }
    void reloadWorkoutEntries();

    exercises = pending.exercises;
    // Coach side effects must never turn a confirmed diary write into a failed save.
    try {
      const totalSets = exercises.reduce((sum, item) => sum + item.sets, 0);
      const totalVolume = exercises.reduce((sum, item) =>
        sum + (item.metricType === 'time' || item.metricType === 'distance' ? 0 : item.sets * item.reps * item.weight), 0);
      void coachRuntime.handleUserEvent(
        {
          type: 'WorkoutCompleted',
          timestamp: new Date().toISOString(),
          payload: {
            date: selectedDate,
            exercise_count: exercises.length,
            total_sets: totalSets,
            total_volume: totalVolume,
            source: 'ui',
          },
          confidence: 0.6,
          safetyClass: 'normal',
          trustImpact: 1,
        },
        buildCoachContext()
      );

      const prMap = readPrMap(user.id);
      const newPrs = exercises.filter((item) => {
        if (item.metricType === 'time' || item.metricType === 'distance') return false;
        const exerciseId = item.exercise.id;
        const currentMax = prMap[exerciseId] ?? 0;
        if (item.weight > currentMax) {
          prMap[exerciseId] = item.weight;
          return true;
        }
        return false;
      });
      if (newPrs.length > 0) {
        writePrMap(user.id, prMap);
        void coachRuntime.handleUserEvent(
          {
            type: 'StrengthPR',
            timestamp: new Date().toISOString(),
            payload: {
              date: selectedDate,
              exercise_ids: newPrs.map((item) => item.exercise.id),
              exercise_names: newPrs.map((item) => item.exercise.name),
              source: 'ui',
            },
            confidence: 0.55,
            safetyClass: 'normal',
            trustImpact: 1,
          },
          buildCoachContext()
        );
      }
      
    } catch (error) {
      console.error('Не удалось обновить сведения о рекорде:', error);
    }
  };


  const handleHistory = () => {
    navigate('/workouts/history');
  };

  return (
    <ScreenContainer
      backgroundColor={WORKOUT_SCREEN_BACKGROUND}
      contentClassName={WORKOUT_MAIN_CONTAINER_CLASS}
    >
        <header className="flex items-center justify-between" style={{ marginBottom: spacing.lg }}>
          <div style={{ width: 32 }} />
          <h1 style={{ ...typography.title, textTransform: 'uppercase', textAlign: 'center' }}>
            Дневник тренировок
          </h1>
          <Button variant="ghost" size="sm" onClick={handleClose} aria-label="Закрыть">
            <X className="w-5 h-5" style={{ color: colors.text.secondary }} />
          </Button>
        </header>

        <main className="flex-1 overflow-y-auto min-h-0" style={{ paddingBottom: spacing.lg }}>
          {errorMessage && (
            <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">
              <div className="flex flex-col gap-2 min-[376px]:flex-row min-[376px]:items-center min-[376px]:justify-between">
                <span>{errorMessage}</span>
                {trustMessage && <span className="text-xs text-red-700 dark:text-red-200">{trustMessage}</span>}
                <button
                  onClick={() => {
                    uiRuntimeAdapter.recover().finally(reloadWorkoutEntries);
                  }}
                  className="rounded-lg border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100 dark:border-red-700 dark:text-red-200 dark:hover:bg-red-900/50"
                >
                  Повторить
                </button>
              </div>
            </div>
          )}
          {runtimeStatus === 'offline' && (
            <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              Работаем офлайн. Данные могут быть неактуальны.
              <button
                onClick={() => {
                  uiRuntimeAdapter.revalidate().finally(reloadWorkoutEntries);
                }}
                className="ml-3 rounded-lg border border-amber-300 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100"
              >
                Обновить
              </button>
            </div>
          )}
          {runtimeStatus === 'recovery' && (
            <div className="mb-4 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
              Идёт восстановление данных. Продолжаем безопасно.
            </div>
          )}
          {runtimeStatus === 'partial' && (
            <div className="mb-4 rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-700">
              Данные доступны частично. Мы покажем то, что уже есть.
            </div>
          )}
          {/* Calendar Section */}
          <div className="mb-4 min-[376px]:mb-6 w-full max-w-full">
            {/* Month */}
            <div className="flex items-center justify-between mb-4 min-[376px]:mb-6">
              <div className="relative flex flex-col gap-1 w-full z-10">
                <button 
                  onClick={() => setIsCalendarOpen(!isCalendarOpen)}
                  className="flex items-center gap-2 hover:opacity-70 transition-opacity w-fit"
                >
                  <Calendar className="w-4 h-4 text-gray-600 dark:text-gray-400" />
                  <span className="text-sm font-medium text-gray-900 dark:text-white">
                    {formatSelectedDate()}
                  </span>
                </button>
                
                {/* Календарь поверх контента */}
                <div
                  ref={calendarRef}
                  className={`absolute top-full left-0 right-0 mt-2 z-50 transition-all duration-300 ease-in-out ${
                    isCalendarOpen 
                      ? 'opacity-100 translate-y-0 pointer-events-auto' 
                      : 'opacity-0 -translate-y-2 pointer-events-none'
                  }`}
                >
                  {isCalendarOpen && (
                    <InlineCalendar
                      selectedDate={selectedDate}
                      onDateSelect={(date) => {
                        setSelectedDate(date);
                        setIsCalendarOpen(false);
                      }}
                      onClose={() => setIsCalendarOpen(false)}
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Week Calendar */}
            <div className="grid grid-cols-7 gap-1 mb-6 w-full">
              {dates.map((date) => (
                <button
                  key={date.date}
                  onClick={() => setSelectedDate(date.date)}
                  className={`flex flex-col items-center justify-center h-[54px] w-full rounded-full transition-colors ${
                    selectedDate === date.date
                      ? 'bg-green-500 text-white'
                      : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300'
                  }`}
                >
                  <span className="text-[13px] font-semibold leading-tight">{date.day}</span>
                  <span className={`text-[11px] leading-tight ${selectedDate === date.date ? 'text-white' : 'text-gray-500 dark:text-gray-400'}`}>
                    {date.weekday}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {(plannedEntries.length > 0 || pendingCompletion || planLoadError || planActionMessage) && (
            <section aria-label="План тренировки" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 dark:border-emerald-900 dark:bg-emerald-950/25">
              <h2 className="font-semibold text-gray-900 dark:text-gray-100">{plannedEntries.length || isFutureWorkout || planLoadError || pendingCompletion ? 'Запланировано' : 'План тренировки'}</h2>
              {plannedEntries.length > 0 && <p className="mt-1 text-xs text-gray-600 dark:text-gray-300">
                {isFutureWorkout ? 'Отметить выполнение можно в день тренировки или позже.' :
                  'Эти упражнения не учитываются в «Прогрессе» до отметки о выполнении.'}
              </p>}
              {planLoadError ? (
                <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">Не удалось загрузить план.{' '}
                  <button type="button" className="underline" onClick={() => void reloadWorkoutPlan()}>Загрузить план снова</button>
                </p>
              ) : null}
              {plannedEntries.length > 0 && <ul className="mt-2 divide-y divide-emerald-100 dark:divide-emerald-900">
                {plannedEntries.map((entry) => (
                  <li key={entry.id} className="flex items-center justify-between gap-2 py-2">
                    <div className="min-w-0 text-sm">
                      <div className="break-words font-medium">{entry.exercise?.name || 'Упражнение'}</div>
                      <div className="text-xs text-gray-600 dark:text-gray-300">
                        {entry.sets} × {entry.reps} · {formatWorkoutMetricValue(entry.displayAmount ?? entry.weight, entry.metricType ?? 'weight', entry.metricUnit ?? entry.displayUnit)}
                      </div>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <button type="button" disabled={planLoadError || isLoadingPlan || isChangingPlan || Boolean(pendingCompletion)}
                        className="px-1 text-xs underline disabled:opacity-50" onClick={() => setEditingPlan(entry)}>Изменить</button>
                      <button type="button" disabled={planLoadError || isLoadingPlan || isChangingPlan || Boolean(pendingCompletion)}
                        className="px-1 text-xs underline disabled:opacity-50" onClick={() => void handleChangePlanEntry(entry, null)}>Убрать</button>
                    </div>
                  </li>
                ))}
              </ul>}
              {planActionMessage && <p role="status" className="mt-2 text-sm">{planActionMessage}</p>}
              {!isFutureWorkout && ((plannedEntries.length > 0 && !planLoadError) || pendingCompletion) && (
                <Button type="button" size="sm" disabled={isChangingPlan || (isLoadingPlan && !pendingCompletion)}
                  onClick={() => void handleCompletePlan()}>
                  {isChangingPlan ? 'Сохраняем…' : pendingCompletion ? 'Проверить отметку' : 'Отметить выполненной'}
                </Button>
              )}
            </section>
          )}

          {/* Workout Section */}
          <div className="mb-4 min-[376px]:mb-6 w-full max-w-full overflow-x-hidden overflow-y-visible">
            <div className="flex items-center justify-between mb-3 min-[376px]:mb-4 w-full max-w-full">
              <h2 className="text-sm min-[376px]:text-base font-semibold text-gray-900 dark:text-white">
                Моя тренировка
              </h2>
              <div className="flex items-center gap-2 min-[376px]:gap-3">
                <button
                  onClick={() => void handleOpenWorkoutDayNote()}
                  disabled={isLoadingWorkoutDayNote || isDeletingWorkout || isSaving || isLoading}
                  className="p-1.5 min-[376px]:p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  aria-label="Заметка дня"
                >
                  <StickyNote className="w-4 h-4 min-[376px]:w-5 min-[376px]:h-5 text-gray-700 dark:text-gray-300" />
                </button>
                <button
                  onClick={handleDeleteWorkout}
                  disabled={isDeletingWorkout || isSaving || isLoading || workoutEntries.length === 0}
                  className="p-1.5 min-[376px]:p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors"
                  aria-label="Удалить выполненную тренировку"
                >
                  <Trash2 className="w-4 h-4 min-[376px]:w-5 min-[376px]:h-5 text-gray-700 dark:text-gray-300" />
                </button>
              </div>
            </div>

            <div className="relative overflow-visible">
              <ExerciseTableHeader />

              {activeWorkoutEntryForNote ? (
                <WorkoutEntryNoteComposer
                  isOpen={activeWorkoutEntryForNote !== null}
                  value={entryNoteDraft}
                  isSaving={isSavingEntryNote}
                  onChange={setEntryNoteDraft}
                  onCancel={handleCancelEntryNoteComposer}
                  onSave={handleSaveEntryNote}
                />
              ) : null}

              {/* Workout Entries */}
              {isLoading || runtimeStatus === 'loading' ? (
                <div className="flex items-center justify-center py-12 min-[376px]:py-16 w-full max-w-full">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-green-500"></div>
                </div>
              ) : runtimeStatus === 'error' ? null : workoutEntries.length === 0 ? (
                <div className="flex items-center justify-center py-12 min-[376px]:py-16 w-full max-w-full">
                  <p className="text-sm min-[376px]:text-base text-gray-500 dark:text-gray-400 text-center break-words overflow-wrap-anywhere">
                    {isFutureWorkout || plannedEntries.length ? 'Выполненных упражнений пока нет' : 'Здесь будет ваша тренировка....'}
                  </p>
                </div>
              ) : (
                <div>
                  {workoutEntries.map((entry) => {
                    const note = entryNotesById[entry.id];
                    const isExpanded = expandedEntryNotes.has(entry.id);
                    const isDeleteConfirmOpen = entryNoteDeleteConfirmEntryId === entry.id;

                    return (
                      <div key={entry.id}>
                        <ExerciseRow
                          name={entry.exercise?.name || 'Неизвестное упражнение'}
                          sets={entry.sets}
                          reps={entry.reps}
                          weight={entry.displayAmount ?? entry.weight}
                          unit={getWorkoutMetricUnit(normalizeWorkoutMetricType(entry.metricType), entry.metricUnit ?? entry.displayUnit)}
                          valueText={formatWorkoutMetricValue(entry.displayAmount ?? entry.weight, normalizeWorkoutMetricType(entry.metricType), entry.metricUnit ?? entry.displayUnit)}
                          metricType={normalizeWorkoutMetricType(entry.metricType)}
                          onOpen={() => handleOpenWorkoutExerciseCard(entry.id)}
                          onEdit={() => handleEditEntry(entry.id)}
                          onDelete={() => void handleDeleteEntry(entry.id)}
                          onNote={() => void handleOpenEntryNote(entry.id)}
                          onMedia={() => handleOpenWorkoutExerciseCard(entry.id)}
                        />
                        {note ? (
                          <WorkoutEntryInlineNote
                            note={note}
                            isExpanded={isExpanded}
                            isDeleteConfirmOpen={isDeleteConfirmOpen}
                            isDeleting={isDeletingEntryNote}
                            onToggle={() => handleToggleEntryNote(entry.id)}
                            onRequestDelete={() => handleRequestDeleteEntryNote(entry.id)}
                            onConfirmDelete={() => handleDeleteEntryNote(entry.id)}
                            onCancelDelete={handleCancelDeleteEntryNote}
                          />
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {shouldShowCurrentWorkoutMuscleMap ? (
              <div className="mt-4 rounded-xl border border-gray-200 bg-white px-4 py-4 dark:border-gray-800 dark:bg-gray-900">
                <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-gray-500 dark:text-gray-400">
                  Тренируемые мышцы
                </div>
                <div className="mt-3">
                  <MuscleMap
                    primaryMuscles={currentWorkoutMuscles.primaryMuscles}
                    secondaryMuscles={currentWorkoutMuscles.secondaryMuscles}
                    view="auto"
                    size="compact"
                  />
                </div>
              </div>
            ) : null}

            {workoutDayNoteLoadError ? (
              <p role="alert" className="mt-4 text-sm text-red-700 dark:text-red-300">
                Не удалось загрузить заметку дня.{' '}
                <button type="button" className="underline" disabled={isLoadingWorkoutDayNote}
                  onClick={() => void reloadWorkoutDayNote()}>Загрузить заметку снова</button>
              </p>
            ) : null}
            {workoutDayNote?.trim() ? (
              <WorkoutDayNoteBlock
                note={workoutDayNote}
                isDeleting={isDeletingWorkoutDayNote || isLoadingWorkoutDayNote || workoutDayNoteLoadError}
                onEdit={() => setIsWorkoutDayNoteOpen(true)}
                onDelete={() => void handleDeleteWorkoutDayNoteFromBlock()}
              />
            ) : null}
          </div>
        </main>

        {/* Bottom Navigation */}
        <div className={WORKOUT_BOTTOM_BAR_CLASS}>
          <div className="flex w-full items-center justify-between px-4 min-[376px]:px-4 py-3 min-[376px]:py-4">
            <div className="flex flex-1 justify-start">
              <button
                onClick={handleHistory}
                className="flex min-w-[72px] flex-col items-center justify-center gap-1 min-[376px]:gap-1.5 text-green-800 dark:text-green-200 hover:text-green-900 dark:hover:text-green-100 transition-colors"
                aria-label="История тренировок"
              >
                <div className="flex h-10 w-10 min-[376px]:h-11 min-[376px]:w-11 items-center justify-center rounded-full border border-green-200 bg-green-100/45 dark:border-green-900/50 dark:bg-green-900/20">
                  <Clock className="w-4 h-4 min-[376px]:w-5 min-[376px]:h-5" />
                </div>
                <span className="text-[10px] min-[376px]:text-xs font-medium uppercase break-words overflow-wrap-anywhere">
                  ИСТОРИЯ
                </span>
              </button>
            </div>

            <div className="flex flex-1 justify-center">
              <button
                onClick={handleAdd}
                className="flex min-w-[72px] flex-col items-center justify-center gap-1 min-[376px]:gap-1.5 text-green-800 dark:text-green-100 hover:text-green-900 dark:hover:text-white transition-colors"
              >
                <div className="flex h-10 w-10 min-[376px]:h-11 min-[376px]:w-11 items-center justify-center rounded-full border border-green-400/60 bg-green-500 text-white shadow-[0_6px_18px_rgba(34,197,94,0.22)] dark:border-green-400/40 dark:bg-green-500">
                  <Plus className="w-5 h-5 min-[376px]:w-6 min-[376px]:h-6" />
                </div>
                <span className="text-[10px] min-[376px]:text-xs font-medium uppercase break-words overflow-wrap-anywhere">
                  {draft ? 'ПРОДОЛЖИТЬ' : 'ДОБАВИТЬ'}
                </span>
              </button>
            </div>

            <div className="flex flex-1 justify-end">
              <button
                type="button"
                onClick={() => navigate('/progress/workouts', { state: { returnTo: 'workouts' } })}
                className="flex min-w-[72px] flex-col items-center justify-center gap-1 min-[376px]:gap-1.5 text-green-800 dark:text-green-200 hover:text-green-900 dark:hover:text-green-100 transition-colors"
              >
                <div className="flex h-10 w-10 min-[376px]:h-11 min-[376px]:w-11 items-center justify-center rounded-full border border-green-200 bg-green-100/45 dark:border-green-900/50 dark:bg-green-900/20">
                  <TrendingUp className="w-4 h-4 min-[376px]:w-5 min-[376px]:h-5" />
                </div>
                <span className="text-[10px] min-[376px]:text-xs font-medium uppercase break-words overflow-wrap-anywhere">
                  ПРОГРЕСС
                </span>
              </button>
            </div>
          </div>
        </div>
      {/* Exercise Category Sheet */}
      <ExerciseCategorySheet
        isOpen={isExerciseCategorySheetOpen}
        onClose={() => applyFlowLayer('root')}
        categories={categories}
        isLoadingCategories={isLoadingCategories}
        categoryLoadError={categoryLoadError}
        onRetryCategories={() => void loadCategories()}
        onCategorySelect={handleCategorySelect}
        onMyExercisesSelect={handleOpenCustomExercises}
        onCreateExercise={() => {
          setEditingCustomExercise(null);
          applyFlowLayer('create');
        }}
      />

      {/* Create Exercise Modal */}
      {user?.id && (
        <CreateExerciseModal
          isOpen={isCreateExerciseModalOpen}
          onClose={handleCloseCreateExerciseModal}
          onExerciseSaved={async () => {
            const cats = await exerciseService.getCategories();
            setCategories(filterWorkoutCatalogCategories(cats));

            if (editingCustomExercise && selectedCategory?.id === CUSTOM_EXERCISES_CATEGORY.id && user?.id) {
              const customExercises = await exerciseService.getCustomExercises(user.id);
              setExercises(customExercises);
              applyFlowLayer('list');
              return;
            }

            setSelectedCategory(null);
            setExercises([]);
            setSelectedExercises([]);
            applyFlowLayer('category');
          }}
          userId={user.id}
          mode={editingCustomExercise ? 'edit' : 'create'}
          initialExercise={editingCustomExercise}
        />
      )}

      {/* Exercise List Sheet */}
      <ExerciseListSheet
        isOpen={isExerciseListSheetOpen}
        onClose={handleCloseExerciseListSheet}
        category={selectedCategory}
        exercises={exercises}
        illustrationSex={user?.profile.exerciseVisualSex}
        onExercisesSelect={handleExercisesSelect}
        onEditExercise={selectedCategory?.id === CUSTOM_EXERCISES_CATEGORY.id && customExerciseView === 'active' ? handleEditCustomExercise : undefined}
        onArchiveExercise={selectedCategory?.id === CUSTOM_EXERCISES_CATEGORY.id && customExerciseView === 'active' ? handleArchiveCustomExercise : undefined}
        onRestoreExercise={selectedCategory?.id === CUSTOM_EXERCISES_CATEGORY.id && customExerciseView === 'archived' ? handleRestoreCustomExercise : undefined}
        customExerciseView={selectedCategory?.id === CUSTOM_EXERCISES_CATEGORY.id ? customExerciseView : undefined}
        onCustomExerciseViewChange={selectedCategory?.id === CUSTOM_EXERCISES_CATEGORY.id ? handleCustomExerciseViewChange : undefined}
      />

      {/* Selected Exercises Editor */}
      <SelectedExercisesEditor
        isOpen={isSelectedExercisesEditorOpen}
        onClose={() => { if (!addLock.current) applyFlowLayer('root'); }}
        exercises={selectedExercises}
        initialSelectedExercises={draft?.exercises}
        onDraftChange={draft?.operationId ? undefined : updateAddDraft}
        onSave={handleSaveSelectedExercises}
        onAddExercise={draft?.operationId ? undefined : () => applyFlowLayer('category')}
        onDiscard={draft && !draft.operationId ? () => {
          if (!window.confirm('Удалить несохранённый черновик?')) return;
          if (draftKey) clearWorkoutPendingAction(draftKey);
          setDraft(null);
          setSelectedExercises([]);
          setDraftWarning(null);
          applyFlowLayer('root');
        } : undefined}
        isSaving={isSaving}
        isRetrying={Boolean(draft?.operationId)}
        saveMessage={saveError || draftWarning || (draft?.operationId && !isSaving ? 'Сохранение не подтверждено. Повтор не создаст дубль.' : null)}
        title={isFutureWorkout || draft?.writeKind === 'plan' ? 'УПРАЖНЕНИЯ ДЛЯ ПЛАНА' : 'ВЫБРАННЫЕ УПРАЖНЕНИЯ'}
      />

      <EditWorkoutEntryModal
        isOpen={editingPlan !== null}
        entry={editingPlan}
        isSaving={isChangingPlan}
        onClose={() => { if (!planMutation.current) setEditingPlan(null); }}
        onSave={(updates) => editingPlan ? handleChangePlanEntry(editingPlan, updates) : undefined}
      />

      <EditWorkoutEntryModal
        isOpen={editingEntry !== null}
        entry={editingEntry}
        isSaving={isUpdatingEntry}
        onClose={() => {
          if (isUpdatingEntry) return;
          setEditingEntry(null);
        }}
        onSave={handleSaveEditedEntry}
      />

      <MealNoteModal
        isOpen={isWorkoutDayNoteOpen}
        onClose={() => {
          if (isLoadingWorkoutDayNote) return;
          setIsWorkoutDayNoteOpen(false);
        }}
        title="Заметка дня"
        initialNote={workoutDayNote}
        onSave={handleSaveWorkoutDayNote}
        onDelete={workoutDayNoteDayId && workoutDayNote ? handleDeleteWorkoutDayNote : undefined}
        textareaVariant="paleGreen"
      />

      <WorkoutExerciseCardSheet
        isOpen={openedWorkoutExerciseCardEntry !== null}
        entry={openedWorkoutExerciseCardEntry}
        illustrationSex={user?.profile.exerciseVisualSex}
        onClose={() => setOpenedWorkoutExerciseCardEntry(null)}
      />
    </ScreenContainer>
  );
};

export default Workouts;
