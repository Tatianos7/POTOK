import { useEffect, useMemo, useRef, useState, type FC } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import WorkoutExerciseProgressView from '../components/WorkoutExerciseProgressView';
import type { ExerciseMediaViewerItem } from '../components/ExerciseMediaViewerOverlay';
import { userExerciseMediaService, type PersistedWorkoutExerciseMediaItem } from '../services/userExerciseMediaService';
import type { WorkoutEntry } from '../types/workout';
import { workoutService } from '../services/workoutService';
import {
  applyWorkoutProgressMonthSelection,
  formatWorkoutProgressMonthLabel,
  getWorkoutProgressMonthPeriod,
} from '../utils/workoutProgressPeriod';
import { getLocalDayKey } from '../utils/dayKey';
import { getDefaultWorkoutHistoryRange } from '../utils/workoutHistoryRange';
import {
  buildWorkoutExerciseProgressMetricRows,
  getWorkoutExerciseProgressGroupKey,
  resolveWorkoutExerciseProgressGroupKey,
  groupWorkoutExerciseProgressMediaByDate,
  type WorkoutExerciseProgressMediaGroup,
  type WorkoutExerciseProgressMetricRow,
} from '../utils/workoutExerciseProgress';

interface ProgressWorkoutExerciseLocationState {
  exerciseName?: string;
  selectedMonthDate?: string;
}

type HistoryResult =
  | { key: string; status: 'error' }
  | { key: string; status: 'ready'; entries: WorkoutEntry[]; rows: WorkoutExerciseProgressMetricRow[] };

type AlbumResult = {
  source: HistoryResult;
  attempt: number;
  status: 'ready' | 'partial' | 'error';
  groups: WorkoutExerciseProgressMediaGroup[];
};

const ProgressWorkoutExercise: FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { exerciseGroupKey } = useParams<{ exerciseGroupKey: string }>();
  const { user } = useAuth();
  const defaultDate = getLocalDayKey();
  const locationState = (location.state ?? {}) as ProgressWorkoutExerciseLocationState;
  const range = useMemo(() => getDefaultWorkoutHistoryRange(), []);
  const pickerRef = useRef<HTMLDivElement>(null);
  const [selectedMonthDate, setSelectedMonthDate] = useState(locationState.selectedMonthDate ?? defaultDate);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [historyAttempt, setHistoryAttempt] = useState(0);
  const [albumAttempt, setAlbumAttempt] = useState(0);
  const [historyResult, setHistoryResult] = useState<HistoryResult | null>(null);
  const [albumResult, setAlbumResult] = useState<AlbumResult | null>(null);
  const [viewer, setViewer] = useState<{ album: AlbumResult | null; item: ExerciseMediaViewerItem } | null>(null);

  const period = useMemo(() => getWorkoutProgressMonthPeriod(selectedMonthDate), [selectedMonthDate]);
  const periodLabel = useMemo(() => formatWorkoutProgressMonthLabel(selectedMonthDate), [selectedMonthDate]);
  const userId = user?.id;
  // Do not display another month, exercise or owner's data while a request is pending.
  const historyKey = JSON.stringify([userId, exerciseGroupKey, period.from, period.to, historyAttempt]);
  const history = historyResult?.key === historyKey ? historyResult : null;
  const album = albumResult?.source === history && albumResult.attempt === albumAttempt ? albumResult : null;

  useEffect(() => {
    if (!isCalendarOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(event.target as Node)) {
        setIsCalendarOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [isCalendarOpen]);

  useEffect(() => {
    if (!exerciseGroupKey) {
      navigate('/progress/workouts', { replace: true });
    }
  }, [exerciseGroupKey, navigate]);

  useEffect(() => {
    if (!userId || !exerciseGroupKey) return;

    let cancelled = false;
    void workoutService
      .getWorkoutProgressEntryDetails(userId, period.from, period.to)
      .then(async (entries) => {
        if (cancelled) return;
        const resolvedGroupKey = await resolveWorkoutExerciseProgressGroupKey(
          exerciseGroupKey, entries, (id) => workoutService.getStandardWorkoutProgressGroupId(id),
        );
        if (cancelled) return;
        const matching = entries.filter((entry) => getWorkoutExerciseProgressGroupKey(entry) === resolvedGroupKey);
        setHistoryResult({
          key: historyKey,
          status: 'ready',
          entries: matching,
          rows: buildWorkoutExerciseProgressMetricRows(matching, resolvedGroupKey),
        });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error('[ProgressWorkoutExercise] load failed', error);
        setHistoryResult({ key: historyKey, status: 'error' });
      });

    return () => { cancelled = true; };
  }, [exerciseGroupKey, historyKey, period.from, period.to, userId]);

  useEffect(() => {
    if (!history || history.status !== 'ready' || history.entries.length === 0) return;

    let cancelled = false;
    const dates = new Map(
      history.entries.flatMap((entry) => entry.workout_day?.date ? [[entry.id, entry.workout_day.date] as const] : []),
    );

    void userExerciseMediaService.listWorkoutExerciseMediaForEntries(history.entries.map((entry) => entry.id))
      .then((result) => {
        if (cancelled) return;
        setAlbumResult({
          source: history,
          attempt: albumAttempt,
          status: result.status === 'partial' ? 'partial' : 'ready',
          groups: groupWorkoutExerciseProgressMediaByDate(result.items, dates),
        });
      })
      .catch(() => {
        if (cancelled) return;
        setAlbumResult({ source: history, attempt: albumAttempt, status: 'error', groups: [] });
      });

    return () => { cancelled = true; };
  }, [history, albumAttempt]);

  const metricRows = history?.status === 'ready' ? history.rows : [];
  const albumStatus = history?.status !== 'ready' ? 'waiting'
    : history.entries.length === 0 ? 'ready'
    : album?.status ?? 'loading';

  return (
    <WorkoutExerciseProgressView
      exerciseName={metricRows[0]?.exerciseName ?? locationState.exerciseName ?? 'Упражнение'}
      periodLabel={periodLabel}
      selectedMonthDate={selectedMonthDate}
      minDate={range.from}
      maxDate={range.to}
      isCalendarOpen={isCalendarOpen}
      historyStatus={history?.status ?? 'loading'}
      albumStatus={albumStatus}
      onRetryHistory={() => setHistoryAttempt((attempt) => attempt + 1)}
      onRetryAlbum={() => setAlbumAttempt((attempt) => attempt + 1)}
      metricRows={metricRows}
      mediaGroups={album?.groups ?? []}
      viewerItem={viewer?.album === album ? viewer.item : null}
      onClose={() => navigate('/progress/workouts', { state: { selectedMonthDate } })}
      onToggleCalendar={() => setIsCalendarOpen((current) => !current)}
      onMonthSelect={(date) => {
        const next = applyWorkoutProgressMonthSelection(date);
        setSelectedMonthDate(next.selectedMonthDate);
        setIsCalendarOpen(next.isCalendarOpen);
      }}
      pickerRef={pickerRef}
      onOpenMedia={(item: PersistedWorkoutExerciseMediaItem) => setViewer({ album, item })}
      onCloseViewer={() => setViewer(null)}
    />
  );
};

export default ProgressWorkoutExercise;
