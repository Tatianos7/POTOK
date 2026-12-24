import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';

import ExerciseDefinitionSheet from '../ExerciseDefinitionSheet';
import type { Exercise } from '../../types/workout';

const exercise: Exercise = {
  id: 'exercise-1',
  name: 'Жим штанги стоя',
  category_id: 'shoulders',
  is_custom: false,
  description: 'Держите корпус ровно.',
  mistakes: 'Не отклоняйтесь назад.',
  primary_muscles: ['Дельты'],
  secondary_muscles: ['Трицепс'],
  muscle_map_image_url: 'https://example.com/muscles.png',
  media: [
    { type: 'image', url: 'https://example.com/image.png', order: 0 },
    { type: 'video', url: 'https://example.com/video.mp4', order: 1 },
  ],
};

test('exercise definition sheet renders read-only card content', () => {
  const html = renderToStaticMarkup(
    <ExerciseDefinitionSheet
      isOpen={true}
      exercise={exercise}
      onClose={() => {}}
      onAddToWorkout={() => {}}
    />,
  );

  assert.match(html, /Карточка упражнения/);
  assert.match(html, />Упражнение<\/div>/);
  assert.doesNotMatch(html, /Exercise Card/);
  assert.match(html, /exercise-card-viewport/);
  assert.match(html, /exercise-card-panel/);
  assert.match(html, /exercise-card-body/);
  assert.match(html, /Жим штанги стоя/);
  assert.match(html, /Добавить в тренировку/);
  assert.match(html, /\/exercises\/shoulders\/standing_barbell_press\.png/);
  assert.doesNotMatch(html, /Видео упражнения Жим штанги стоя/);
  assert.doesNotMatch(html, /https:\/\/example\.com\/video\.mp4/);
  assert.match(html, /Основные мышцы/);
  assert.match(html, /Карта мышц/);
  assert.match(html, /data-muscle-map=/);
});

test('exercise definition sheet keeps add button honest when exercise already selected', () => {
  const html = renderToStaticMarkup(
    <ExerciseDefinitionSheet
      isOpen={true}
      exercise={exercise}
      isSelected={true}
      onClose={() => {}}
      onAddToWorkout={() => {}}
    />,
  );

  assert.match(html, /Уже добавлено/);
  assert.match(html, /disabled=""/);
});

test('custom exercise definition sheet skips empty fallback sections', () => {
  const html = renderToStaticMarkup(
    <ExerciseDefinitionSheet
      isOpen={true}
      exercise={{
        id: 'custom-1',
        name: 'Моё упражнение',
        category_id: 'custom',
        is_custom: true,
        description: '',
        mistakes: '',
        muscles: [{ id: 'm-1', name: 'Средние дельты' }],
      }}
      onClose={() => {}}
      onAddToWorkout={() => {}}
    />,
  );

  assert.match(html, /Основные мышцы/);
  assert.match(html, /Средние дельты/);
  assert.doesNotMatch(html, /Второстепенные мышцы/);
  assert.doesNotMatch(html, /Не указаны/);
  assert.doesNotMatch(html, /Описание техники пока не заполнено/);
  assert.doesNotMatch(html, /Рекомендации пока не заполнены/);
});

test('custom exercise definition sheet labels description without duplicated technique heading', () => {
  const html = renderToStaticMarkup(
    <ExerciseDefinitionSheet
      isOpen={true}
      exercise={{
        id: 'custom-2',
        name: 'Моё упражнение с описанием',
        category_id: 'custom',
        is_custom: true,
        description: 'Держите корпус ровно.',
        mistakes: '',
        muscles: [{ id: 'm-1', name: 'Средние дельты' }],
      }}
      onClose={() => {}}
      onAddToWorkout={() => {}}
    />,
  );

  assert.match(html, /Описание упражнения/);
  assert.equal((html.match(/Техника/g) ?? []).length, 1);
});

test('exercise definition sheet keeps clean empty states for missing local content', () => {
  const html = renderToStaticMarkup(
    <ExerciseDefinitionSheet
      isOpen={true}
      exercise={{
        id: '00000000-0000-4000-8000-000000000001',
        name: 'Unknown movement',
        category_id: 'unknown',
        is_custom: false,
        description: '',
        mistakes: '',
        primary_muscles: ['Unknown muscle'],
        secondary_muscles: [],
        media: [
          { type: 'image', url: 'https://example.com/fallback-image.png', order: 0 },
          { type: 'video', url: 'https://example.com/fallback-video.mp4', order: 1 },
        ],
      }}
      onClose={() => {}}
      onAddToWorkout={() => {}}
    />,
  );

  assert.match(html, /Unknown movement/);
  assert.match(html, /https:\/\/example\.com\/fallback-image\.png/);
  assert.doesNotMatch(html, /fallback-video\.mp4/);
  assert.match(html, /Описание техники пока не заполнено/);
  assert.doesNotMatch(html, /Второстепенные мышцы/);
  assert.doesNotMatch(html, /Карта мышц/);
});

test('definition card selects female variant without replacing technique or muscles', () => {
  const card: Exercise = {...exercise, id:'clamshell', name:'Ракушка лёжа на боку', category_id:'legs', catalog_content_id:'side_lying_clamshell'};
  const render = (illustrationSex: 'female'|'male') => renderToStaticMarkup(
    <ExerciseDefinitionSheet isOpen={true} exercise={card} illustrationSex={illustrationSex} onClose={()=>{}} onAddToWorkout={()=>{}}/>
  );
  const female = render('female'), male = render('male');
  assert.match(female,/side_lying_clamshell-female\.webp/);
  assert.match(male,/\/exercises\/legs\/side_lying_clamshell\.png/);
  assert.match(female,/Основные мышцы/); assert.match(male,/Основные мышцы/);
  assert.match(female,/Ракушка лёжа на боку/); assert.match(male,/Ракушка лёжа на боку/);
});

test('compact definition keeps safety visible, complete collapsed technique and selected illustration', () => {
  const html = renderToStaticMarkup(
    <ExerciseDefinitionSheet isOpen={true}
      exercise={{...exercise, catalog_content_id:'gymnastics_bridge', name:'Гимнастический мостик'}}
      illustrationSex="female" onClose={()=>{}} onAddToWorkout={()=>{}} />,
  );
  assert.match(html, /data-exercise-detail-layout="compact"/);
  assert.match(html, /data-exercise-technique-image="true"/);
  assert.match(html, /data-muscle-map-size="detail"/);
  assert.match(html, /gymnastics_bridge-female\.webp/);
  const safety = html.indexOf('data-exercise-safety');
  const collapsed = html.indexOf('aria-expanded="false"');
  assert.ok(safety >= 0 && collapsed > safety, 'safety text is outside the collapsed technique');
  assert.match(html.slice(safety, collapsed), /Безопасность/);
  assert.match(html, /Исходное положение/);
  assert.match(html, /Выполнение/);
  assert.match(html, /Ошибки/);
});
