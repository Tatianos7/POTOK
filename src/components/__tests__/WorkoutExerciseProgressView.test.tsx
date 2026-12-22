import test from 'node:test';
import assert from 'node:assert/strict';
import { createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import WorkoutExerciseProgressView from '../WorkoutExerciseProgressView';

const baseProps = {
  exerciseName: 'Жим лежа',
  periodLabel: 'апрель 2026',
  selectedMonthDate: '2026-04-01',
  minDate: '2026-01-01',
  maxDate: '2026-12-31',
  isCalendarOpen: false,
  historyStatus: 'ready' as const,
  albumStatus: 'ready' as const,
  onRetryHistory: () => {},
  onRetryAlbum: () => {},
  metricRows: [
    {
      date: '2026-04-12',
      entryId: 'entry-1',
      exerciseName: 'Жим лежа',
      sets: 4,
      reps: 8,
      metricValueLabel: '85 кг',
    },
    {
      date: '2026-04-05',
      entryId: 'entry-2',
      exerciseName: 'Жим лежа',
      sets: 3,
      reps: 10,
      metricValueLabel: '80 кг',
    },
  ],
  mediaGroups: [
    {
      date: '2026-04-12',
      items: [
        {
          id: 'media-1',
          user_id: 'user-1',
          exercise_id: 'exercise-1',
          workout_entry_id: 'entry-1',
          workout_date: '2026-04-12',
          file_path: 'user-1/exercise-1/file-1.jpg',
          file_type: 'image' as const,
          created_at: '2026-04-12T10:00:00.000Z',
          kind: 'image' as const,
          previewUrl: 'https://signed.example/file-1.jpg',
        },
      ],
    },
  ],
  viewerItem: null,
  onClose: () => {},
  onToggleCalendar: () => {},
  onMonthSelect: () => {},
  pickerRef: createRef<HTMLDivElement>(),
  onOpenMedia: () => {},
  onCloseViewer: () => {},
};

test('progress exercise screen renders metrics rows and separate media block', () => {
  const html = renderToStaticMarkup(<WorkoutExerciseProgressView {...baseProps} />);

  assert.match(html, /Прогресс упражнения/);
  assert.match(html, /Жим лежа/);
  assert.match(html, /85 кг/);
  assert.match(html, /Фото\/видео/);
  assert.match(html, /data-testid="progress-exercise-media-group-2026-04-12"/);
});

test('dates without media are omitted from media block while metrics stay visible', () => {
  const html = renderToStaticMarkup(<WorkoutExerciseProgressView {...baseProps} />);

  assert.match(html, /12\.04\.2026/);
  assert.match(html, /05\.04\.2026/);
  assert.equal((html.match(/data-testid=\"progress-exercise-media-group-/g) || []).length, 1);
});

test('tapping media can open viewer and closing returns to progress exercise screen contract', () => {
  const html = renderToStaticMarkup(
    <WorkoutExerciseProgressView
      {...baseProps}
      viewerItem={{ id: 'media-1', kind: 'image', previewUrl: 'https://signed.example/file-1.jpg' }}
    />,
  );

  assert.match(html, /aria-label="Открыть фото прогресса упражнения"/);
  assert.match(html, /aria-label="Закрыть просмотр медиа"/);
  assert.match(html, /Полноэкранный просмотр медиа упражнения/);
});

test('history read error offers retry and never states there are no records or photos', () => {
  const html = renderToStaticMarkup(
    <WorkoutExerciseProgressView {...baseProps} historyStatus="error" albumStatus="waiting" metricRows={[]} mediaGroups={[]} />,
  );
  assert.match(html, /Не удалось загрузить прогресс упражнения/);
  assert.match(html, /Повторить загрузку прогресса/);
  assert.doesNotMatch(html, /нет данных|нет фото или видео|85 кг/);
});

test('partial album preserves the available photos and metrics and offers its own retry', () => {
  const html = renderToStaticMarkup(<WorkoutExerciseProgressView {...baseProps} albumStatus="partial" />);
  assert.match(html, /Показаны не все фото и видео/);
  assert.match(html, /Повторить загрузку фото и видео/);
  assert.match(html, /progress-exercise-media-group/);
  assert.match(html, /85 кг/);
  assert.doesNotMatch(html, /нет фото или видео|Повторить загрузку прогресса/);
});

test('album read error does not masquerade as an empty result or hide the metrics', () => {
  const html = renderToStaticMarkup(
    <WorkoutExerciseProgressView {...baseProps} albumStatus="error" mediaGroups={[]} />,
  );
  assert.match(html, /Не удалось загрузить фото и видео/);
  assert.match(html, /Повторить загрузку фото и видео/);
  assert.match(html, /85 кг/);
  assert.doesNotMatch(html, /нет фото или видео/);
});

test('pending album and confirmed empty album have distinct messages', () => {
  const loading = renderToStaticMarkup(
    <WorkoutExerciseProgressView {...baseProps} albumStatus="loading" mediaGroups={[]} />,
  );
  assert.match(loading, /Загружаем фото и видео/);
  assert.doesNotMatch(loading, /нет фото или видео/);
  const empty = renderToStaticMarkup(
    <WorkoutExerciseProgressView {...baseProps} metricRows={[]} mediaGroups={[]} />,
  );
  assert.match(empty, /нет данных/);
  assert.match(empty, /нет фото или видео/);
  assert.doesNotMatch(empty, /Повторить/);
});

test('protected media album renders safe selection placeholder and loading viewer without embedded file URL',()=>{
 const item={...baseProps.mediaGroups[0].items[0],previewUrl:'https://must-not-render.example/old',privateMediaSelection:{owner:'owner',mediaId:'media-1'}};
 const html=renderToStaticMarkup(<WorkoutExerciseProgressView {...baseProps} mediaGroups={[{date:'2026-04-12',items:[item]}]} viewerItem={item}/>);
 assert.match(html,/Открыть фото/);assert.match(html,/Загружаем файл/);
 assert.doesNotMatch(html,/must-not-render|src=""/);
});
