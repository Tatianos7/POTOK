import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';

import WorkoutDayNoteBlock from '../WorkoutDayNoteBlock';

test('existing day note is rendered on workout screen block', () => {
  const html = renderToStaticMarkup(
    <WorkoutDayNoteBlock
      note="Тренировка прошла тяжело, снизить объём в пятницу"
      onEdit={() => {}}
      onDelete={() => {}}
    />,
  );

  assert.match(html, /Заметка дня/);
  assert.match(html, /Тренировка прошла тяжело/);
  assert.match(html, /workout-day-note-scroll-region/);
  assert.match(html, /max-h-32/);
  assert.match(html, /overflow-y-scroll/);
  assert.match(html, /scrollbar-gutter:stable/);
  assert.match(html, /justify-between/);
  assert.match(html, /Свернуть заметку дня/);
  assert.match(html, /Редактировать заметку дня/);
  assert.match(html, /Удалить заметку дня/);
  assert.match(html, /Скопировать заметку дня/);
});

test('workout day note block supports collapsed and expanded states', () => {
  const expandedHtml = renderToStaticMarkup(
    <WorkoutDayNoteBlock
      note="Длинная заметка для проверки"
      onEdit={() => {}}
      onDelete={() => {}}
      defaultExpanded
    />,
  );
  const collapsedHtml = renderToStaticMarkup(
    <WorkoutDayNoteBlock
      note="Длинная заметка для проверки"
      onEdit={() => {}}
      onDelete={() => {}}
      defaultExpanded={false}
    />,
  );

  assert.match(expandedHtml, /workout-day-note-scroll-region/);
  assert.match(expandedHtml, /Свернуть заметку дня/);
  assert.match(expandedHtml, /aria-expanded="true"/);
  assert.match(collapsedHtml, /Развернуть заметку дня/);
  assert.match(collapsedHtml, /aria-expanded="false"/);
  assert.doesNotMatch(collapsedHtml, /workout-day-note-scroll-region/);
  assert.match(collapsedHtml, /Скопировать заметку дня/);
  assert.match(collapsedHtml, /Редактировать заметку дня/);
  assert.match(collapsedHtml, /Удалить заметку дня/);
});

test('no-note state remains clean for workout day note block', () => {
  const html = renderToStaticMarkup(
    <WorkoutDayNoteBlock
      note="   "
      onEdit={() => {}}
      onDelete={() => {}}
    />,
  );

  assert.equal(html, '');
});
