import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';

import MuscleMap from '../muscle-map/MuscleMap';

test('MuscleMap renders front-only view for abs with front obliques', () => {
  const html = renderToStaticMarkup(
    <MuscleMap
      primaryMuscles={['abs']}
      secondaryMuscles={['obliques']}
      size="compact"
    />,
  );

  assert.match(html, /data-muscle-map-view="front"/);
  assert.doesNotMatch(html, /Вид сзади/);
});

test('MuscleMap renders front-only view for core with obliques', () => {
  const html = renderToStaticMarkup(
    <MuscleMap
      primaryMuscles={['core']}
      secondaryMuscles={['obliques']}
      size="compact"
    />,
  );

  assert.match(html, /data-muscle-map-view="front"/);
  assert.doesNotMatch(html, /Вид сзади/);
});

test('MuscleMap renders back view for back-only muscles', () => {
  const html = renderToStaticMarkup(
    <MuscleMap
      primaryMuscles={['lats']}
      size="compact"
    />,
  );

  assert.match(html, /data-muscle-map-view="back"/);
  assert.match(html, /Вид сзади/);
  assert.doesNotMatch(html, /Вид спереди/);
});

test('MuscleMap renders split view when front and back muscles coexist', () => {
  const html = renderToStaticMarkup(
    <MuscleMap
      primaryMuscles={['quads']}
      secondaryMuscles={['glutes']}
      size="compact"
    />,
  );

  assert.match(html, /data-muscle-map-view="split"/);
  assert.match(html, /Вид спереди/);
  assert.match(html, /Вид сзади/);
});

test('detailed glute surface regions distinguish the max and visible part of medius', () => {
  const html = renderToStaticMarkup(
    <MuscleMap primaryMuscles={['gluteus_maximus']} secondaryMuscles={['gluteus_medius', 'gluteus_minimus']} />,
  );
  assert.match(html, /data-muscle-map-view="back"/);
  assert.match(html, /id="glutes"[^>]*fill="#E34A5A"/);
  assert.match(html, /id="abductors"[^>]*fill="#F5A3B0"/);
  assert.match(html, /выделена только видимая часть/);
  assert.match(html, /Вспомогательные: Малая ягодичная мышца/);
  assert.doesNotMatch(html, /id="gluteus_minimus"/);
});

test('deep-only muscles are listed but not drawn over unrelated surface muscles', () => {
  const html = renderToStaticMarkup(
    <MuscleMap primaryMuscles={['soleus', 'brachialis', 'transversus_abdominis']} secondaryMuscles={['rotator_cuff', 'soleus']} />,
  );
  assert.match(html, /data-deep-muscles/);
  assert.match(html, /Основные: Камбаловидная мышца, Плечевая мышца \(брахиалис\), Поперечная мышца живота/);
  assert.match(html, /Вспомогательные: Вращательная манжета плеча/);
  assert.doesNotMatch(html, /<svg/);
});

test('detailed calf key highlights the calf surface without painting the deep soleus', () => {
  const html = renderToStaticMarkup(
    <MuscleMap primaryMuscles={['gastrocnemius']} secondaryMuscles={['soleus']} />,
  );
  assert.match(html, /data-muscle-map-view="back"/);
  assert.match(html, /id="calves"[^>]*fill="#E34A5A"/);
  assert.match(html, /Вспомогательные: Камбаловидная мышца/);
});

test('surface role precedence also protects broad and detailed muscle aliases sharing a polygon', () => {
  const html = renderToStaticMarkup(
    <MuscleMap primaryMuscles={['glutes']} secondaryMuscles={['gluteus_maximus', 'gluteus_medius']} />,
  );
  assert.match(html, /id="glutes"[^>]*fill="#E34A5A"/);
  assert.match(html, /id="abductors"[^>]*fill="#F5A3B0"/);
});

test('detail map retains split and deep muscle presentation without changing compact map mode', () => {
  const props = {primaryMuscles:['quads','gluteus_maximus'], secondaryMuscles:['gluteus_minimus']};
  const detail = renderToStaticMarkup(<MuscleMap {...props} size="detail" />);
  const compact = renderToStaticMarkup(<MuscleMap {...props} size="compact" />);
  assert.match(detail, /data-muscle-map-size="detail"/);
  assert.match(detail, /data-muscle-map-view="split"/);
  assert.match(detail, /data-deep-muscles/);
  assert.match(detail, /Вспомогательные: Малая ягодичная мышца/);
  assert.doesNotMatch(detail, /min-h-\[252px\]/);
  assert.match(compact, /min-h-\[252px\]/);
  for (const html of [detail, compact]) {
    assert.match(html, /id="glutes"[^>]*fill="#E34A5A"/);
    assert.doesNotMatch(html, /id="gluteus_minimus"/);
  }
});
