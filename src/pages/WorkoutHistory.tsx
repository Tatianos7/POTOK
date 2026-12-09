import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import ScreenContainer from '../ui/components/ScreenContainer';
import Button from '../ui/components/Button';
import { Calendar, ChevronUp, ChevronDown, X } from 'lucide-react';
import InlineCalendar from '../components/InlineCalendar';
import RepeatWorkoutModal from '../components/RepeatWorkoutModal';
import { WorkoutArchivedExerciseError, workoutService } from '../services/workoutService';
import type { WorkoutEntry } from '../types/workout';
import WorkoutHistoryDayDetails from '../components/WorkoutHistoryDayDetails';
import { getDefaultWorkoutHistoryRange } from '../utils/workoutHistoryRange';
import {
  applyWorkoutHistoryDateSelection,
  shouldShowWorkoutHistoryRepeatButton,
  toggleWorkoutHistoryCalendar,
} from '../utils/workoutHistoryUi';
import { runRepeatWorkoutCopy } from '../utils/repeatWorkoutFlow';
import {
  clearWorkoutPendingAction, createWorkoutOperationId, readWorkoutRepeatIntent, workoutRepeatKey, writeWorkoutPendingAction,
  type WorkoutRepeatIntent,
} from '../utils/workoutPendingAction';
import { getPendingWorkoutWriteKind, getWorkoutWriteKind } from '../utils/workoutPlanDate';
import { spacing, typography, colors } from '../ui/theme/tokens';
import { WORKOUT_SCREEN_BACKGROUND } from '../utils/workoutLayout';

export function createWorkoutHistoryRepeatSnapshot(selectedDate: string, entries: WorkoutEntry[]) {
  return {
    sourceDate: selectedDate,
    entries: [...entries],
  };
}

const WorkoutHistory = () => {
  const { user } = useAuth();
  return <WorkoutHistoryScreen key={user?.id ?? 'anonymous'} />;
};

const WorkoutHistoryScreen = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const range = useMemo(() => getDefaultWorkoutHistoryRange(), []);
  const [selectedDate, setSelectedDate] = useState<string>(range.to);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [isRepeatModalOpen, setIsRepeatModalOpen] = useState(false);
  const [isRepeating, setIsRepeating] = useState(false);
  const repeatKey = user?.id ? workoutRepeatKey(user.id) : null;
  const [pendingRepeat, setPendingRepeat] = useState<WorkoutRepeatIntent | null>(() =>
    repeatKey ? readWorkoutRepeatIntent(repeatKey) : null);
  const [dayResult, setDayResult] = useState<{ date: string; entries: WorkoutEntry[] } | null>(null);
  const entries = dayResult?.date === selectedDate ? dayResult.entries : [];
  const [dayRetry, setDayRetry] = useState(0);
  const [repeatSourceDate, setRepeatSourceDate] = useState<string | null>(null);
  const [repeatSourceEntries, setRepeatSourceEntries] = useState<WorkoutEntry[]>([]);
  const [isLoadingDay, setIsLoadingDay] = useState(false);
  const [dayError, setDayError] = useState<{ date: string; message: string } | null>(null);

  const formatSelectedDate = (date: string) => {
    const [year, month, day] = date.split('-').map(Number);
    const months = [
      'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
      'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
    ];
    return `${day} ${months[month - 1]} ${year}`;
  };

  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    setIsLoadingDay(true);
    setDayError(null);

    workoutService
      .getWorkoutEntriesPersisted(user.id, selectedDate)
      .then((nextEntries) => {
        if (active) setDayResult({ date: selectedDate, entries: nextEntries });
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.error('Ошибка загрузки деталей тренировки:', error);
        setDayResult(null);
        setDayError({ date: selectedDate, message: 'Не удалось загрузить тренировку за выбранный день.' });
      })
      .finally(() => { if (active) setIsLoadingDay(false); });

    return () => { active = false; };
  }, [user?.id, selectedDate, dayRetry]);

  const closeRepeatModal = () => {
    if (isRepeating) return;
    setIsRepeatModalOpen(false);
    setRepeatSourceDate(null);
    setRepeatSourceEntries([]);
  };

  return (
    <ScreenContainer backgroundColor={WORKOUT_SCREEN_BACKGROUND}>
      <header className="flex items-center justify-between" style={{ marginBottom: spacing.lg }}>
        <div style={{ width: 32 }} />
        <h1 style={{ ...typography.title, textTransform: 'uppercase', textAlign: 'center' }}>
          История тренировок
        </h1>
        <Button variant="ghost" size="sm" onClick={() => navigate('/workouts')} aria-label="Закрыть">
          <X className="w-5 h-5" style={{ color: colors.text.secondary }} />
        </Button>
      </header>

      <main className="flex-1 overflow-y-auto min-h-0 space-y-4" style={{ paddingBottom: spacing.lg }}>
        <div className="relative rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900">
          <button
            type="button"
            onClick={() => setIsCalendarOpen((current) => toggleWorkoutHistoryCalendar(current))}
            className="flex w-full items-center justify-between gap-3 text-left"
            aria-expanded={isCalendarOpen}
            aria-label="Выбрать дату истории тренировок"
          >
            <div className="flex items-center gap-3">
              <Calendar className="h-5 w-5 text-gray-500 dark:text-gray-400" />
              <div>
                <div className="text-sm font-medium text-gray-900 dark:text-white">
                  Выбрать дату
                </div>
                <div className="text-xs text-gray-500 dark:text-gray-400">
                  {formatSelectedDate(selectedDate)}
                </div>
              </div>
            </div>
            {isCalendarOpen ? (
              <ChevronUp className="h-4 w-4 text-gray-500 dark:text-gray-400" />
            ) : (
              <ChevronDown className="h-4 w-4 text-gray-500 dark:text-gray-400" />
            )}
          </button>

          {isCalendarOpen ? (
            <div className="mt-4">
              <InlineCalendar
                selectedDate={selectedDate}
                onDateSelect={(date) => {
                  const next = applyWorkoutHistoryDateSelection(date);
                  setSelectedDate(next.selectedDate);
                  setIsCalendarOpen(next.isCalendarOpen);
                }}
                onClose={() => setIsCalendarOpen(false)}
                minDate={range.from}
                maxDate={range.to}
              />
            </div>
          ) : null}
        </div>

        {dayError?.date === selectedDate && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">
            {dayError.message}
            <button type="button" className="ml-2 underline" onClick={() => setDayRetry((count) => count + 1)}>
              Загрузить снова
            </button>
          </div>
        )}

        <div className="text-sm text-gray-900 dark:text-white">{formatSelectedDate(selectedDate)}</div>

        {dayError?.date !== selectedDate && <WorkoutHistoryDayDetails
          date={selectedDate}
          entries={entries}
          isLoading={isLoadingDay || dayResult?.date !== selectedDate}
        />}
        {pendingRepeat ? (
          <button type="button" className="text-sm font-semibold text-green-700 dark:text-green-400"
            onClick={() => setIsRepeatModalOpen(true)}>
            Подтвердить повтор на {formatSelectedDate(pendingRepeat.targetDate)}
          </button>
        ) : shouldShowWorkoutHistoryRepeatButton(entries.length, isLoadingDay) ? (
          <div className="flex justify-end">
            <button
              type="button"
              className="text-base font-semibold uppercase text-green-600 transition-colors hover:text-green-700 dark:text-green-400 dark:hover:text-green-300"
              aria-label="Повторить тренировку"
              onClick={() => {
                const snapshot = createWorkoutHistoryRepeatSnapshot(selectedDate, entries);
                setRepeatSourceDate(snapshot.sourceDate);
                setRepeatSourceEntries(snapshot.entries);
                setIsRepeatModalOpen(true);
              }}
            >
              Повторить
            </button>
          </div>
        ) : null}
      </main>

      <RepeatWorkoutModal
        isOpen={isRepeatModalOpen}
        sourceDate={pendingRepeat?.sourceDate ?? repeatSourceDate ?? selectedDate}
        entries={pendingRepeat?.sourceEntries ?? repeatSourceEntries}
        pendingTarget={pendingRepeat}
        isSubmitting={isRepeating}
        onClose={closeRepeatModal}
        onConfirm={async (targetDate, exerciseIds) => {
          if (!user?.id || !repeatKey) throw new Error('Войдите в аккаунт и попробуйте снова.');
          if (!repeatSourceDate && !pendingRepeat) throw new Error('Не удалось определить исходную дату.');

          const intent = pendingRepeat ?? {
            operationId: createWorkoutOperationId(),
            sourceDate: repeatSourceDate!,
            sourceEntries: repeatSourceEntries.filter((entry) => exerciseIds.includes(entry.exercise_id)),
            targetDate,
            exerciseIds,
            writeKind: getWorkoutWriteKind(targetDate),
          };
          if (!writeWorkoutPendingAction(repeatKey, intent)) {
            throw new Error('Браузер не может защитить повтор от дублей. Освободите место или откройте дневник в обычной вкладке.');
          }
          setPendingRepeat(intent);
          setIsRepeating(true);
          try {
            const result = await runRepeatWorkoutCopy({
              copyWorkoutEntriesToDate: (owner, source, target, ids) =>
                workoutService.copyWorkoutEntriesToDate(owner, source, target, ids, {
                  ...intent, writeKind: getPendingWorkoutWriteKind(intent.writeKind),
                }),
              userId: user.id,
              sourceDate: intent.sourceDate,
              targetDate: intent.targetDate,
              exerciseIds: intent.exerciseIds,
            });
            clearWorkoutPendingAction(repeatKey, intent.operationId);
            setPendingRepeat(null);
            alert(intent.writeKind === 'plan' ? 'Тренировка добавлена в план. В «Прогрессе» её пока нет.' : result.successMessage);
            navigate('/workouts', { state: { selectedDate: result.selectedDate } });
          } catch (error) {
            console.error('Ошибка повторения тренировки:', error);
            if (error instanceof WorkoutArchivedExerciseError) throw error;
            throw new Error('Повтор не подтверждён. Нажмите «Проверить и повторить». Дубля не будет.');
          } finally {
            setIsRepeating(false);
          }
        }}
      />
    </ScreenContainer>
  );
};

export default WorkoutHistory;
