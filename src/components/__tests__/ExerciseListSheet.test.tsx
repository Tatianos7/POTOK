import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';

import ExerciseListSheet, {
  addExerciseSelectionFromCard,
  buildClearedExerciseListFilterState,
  dedupeExercisesForList,
  getExerciseMusclesForList,
  getCompactExerciseMuscleSummary,
  getExerciseListThumbnailUrl,
  getReviewedExerciseThumbnailCrop,
  getExerciseThumbnailCropGeometry,
  isSecondaryExerciseListMatch,
  removeExerciseSelection,
  toggleExerciseSelection,
} from '../ExerciseListSheet';
import type { Exercise, ExerciseCategory } from '../../types/workout';
import { exerciseIllustrationVariants, exerciseIllustrationRowVariants } from '../../data/exerciseIllustrationVariants';
import exerciseThumbnailCrops from '../../data/exerciseThumbnailCrops.json';
import { existsSync } from 'node:fs';
import { getExerciseThumbnailEdgeColors, getExerciseThumbnailFill } from '../../utils/exerciseThumbnailBackground';

const category: ExerciseCategory = {
  id: 'custom-exercises',
  name: 'Мои упражнения',
  order: 999,
};

const customExercise: Exercise = {
  id: 'custom-1',
  name: 'Мой жим',
  category_id: 'cat-1',
  is_custom: true,
  created_by_user_id: 'user-1',
  muscles: [{ id: 'm-1', name: 'Средний пучок' }],
};

const archivedCustomExercise: Exercise = {
  ...customExercise,
  id: 'custom-archived-1',
  name: 'Архивный жим',
  archived_at: '2026-07-27T10:00:00Z',
};

const systemExercise: Exercise = {
  id: 'system-1',
  name: 'Жим лёжа',
  category_id: 'cat-2',
  is_custom: false,
  muscles: [{ id: 'm-2', name: 'Средний пучок' }],
};

test('custom exercise list no longer renders nested button structure', () => {
  const html = renderToStaticMarkup(
    <ExerciseListSheet
      isOpen={true}
      onClose={() => {}}
      category={category}
      exercises={[customExercise]}
      onExercisesSelect={() => {}}
      onEditExercise={() => {}}
    />,
  );

  assert.match(html, /Открыть карточку упражнения Мой жим/);
  assert.match(html, /Выбрать Мой жим/);
  assert.match(html, /Редактировать Мой жим/);
  assert.doesNotMatch(html, /<button[^>]*>\s*<button/i);
});

test('edit entry point remains renderable for custom exercise', () => {
  const html = renderToStaticMarkup(
    <ExerciseListSheet
      isOpen={true}
      onClose={() => {}}
      category={category}
      exercises={[customExercise]}
      onExercisesSelect={() => {}}
      onEditExercise={() => {}}
    />,
  );

  assert.match(html, /title="Редактировать упражнение"/);
  assert.match(html, /aria-label="Редактировать Мой жим"/);
});

test('archive entry point remains renderable for custom exercise', () => {
  const html = renderToStaticMarkup(
    <ExerciseListSheet
      isOpen={true}
      onClose={() => {}}
      category={category}
      exercises={[customExercise]}
      onExercisesSelect={() => {}}
      onEditExercise={() => {}}
      onArchiveExercise={() => {}}
    />,
  );

  assert.match(html, /title="Архивировать упражнение"/);
  assert.match(html, /aria-label="Архивировать Мой жим"/);
});

test('custom exercise tabs render active and archived views', () => {
  const html = renderToStaticMarkup(
    <ExerciseListSheet
      isOpen={true}
      onClose={() => {}}
      category={category}
      exercises={[customExercise]}
      onExercisesSelect={() => {}}
      customExerciseView="active"
      onCustomExerciseViewChange={() => {}}
    />,
  );

  assert.match(html, /Активные/);
  assert.match(html, /Архивные/);
});

test('archived custom exercise view renders restore action without add selection footer', () => {
  const html = renderToStaticMarkup(
    <ExerciseListSheet
      isOpen={true}
      onClose={() => {}}
      category={category}
      exercises={[archivedCustomExercise]}
      onExercisesSelect={() => {}}
      onRestoreExercise={() => {}}
      customExerciseView="archived"
      onCustomExerciseViewChange={() => {}}
    />,
  );

  assert.match(html, /Архивный жим/);
  assert.match(html, /title="Восстановить упражнение"/);
  assert.match(html, /aria-label="Восстановить Архивный жим"/);
  assert.doesNotMatch(html, /Выбрать Архивный жим/);
  assert.doesNotMatch(html, />Далее</);
});

test('archived custom exercise empty state is explicit', () => {
  const html = renderToStaticMarkup(
    <ExerciseListSheet
      isOpen={true}
      onClose={() => {}}
      category={category}
      exercises={[]}
      onExercisesSelect={() => {}}
      customExerciseView="archived"
      onCustomExerciseViewChange={() => {}}
    />,
  );

  assert.match(html, /Архивных упражнений пока нет/);
});

test('custom exercise archive action is hidden until archive handler is provided', () => {
  const html = renderToStaticMarkup(
    <ExerciseListSheet
      isOpen={true}
      onClose={() => {}}
      category={category}
      exercises={[customExercise]}
      onExercisesSelect={() => {}}
      onEditExercise={() => {}}
    />,
  );

  assert.doesNotMatch(html, /Архивировать Мой жим/);
});

test('system exercise list behavior does not expose custom edit or archive entry points', () => {
  const html = renderToStaticMarkup(
    <ExerciseListSheet
      isOpen={true}
      onClose={() => {}}
      category={category}
      exercises={[systemExercise]}
      onExercisesSelect={() => {}}
      onArchiveExercise={() => {}}
    />,
  );

  assert.doesNotMatch(html, /Редактировать Жим лёжа/);
  assert.doesNotMatch(html, /Архивировать Жим лёжа/);
});

test('checkbox selection contract does not auto-open exercise card', () => {
  const next = toggleExerciseSelection(new Set<string>(), customExercise.id);
  assert.equal(next.has(customExercise.id), true);
  assert.equal(next.size, 1);
});

test('add to workout from exercise card keeps multi-select contract', () => {
  const initial = new Set<string>(['system-1']);
  const next = addExerciseSelectionFromCard(initial, customExercise.id);
  assert.deepEqual(Array.from(next).sort(), ['custom-1', 'system-1']);
});

test('add to workout from exercise card does not duplicate existing selection', () => {
  const initial = new Set<string>([customExercise.id]);
  const next = addExerciseSelectionFromCard(initial, customExercise.id);
  assert.deepEqual(Array.from(next), [customExercise.id]);
});

test('deleted exercise is removed from current selection state', () => {
  const initial = new Set<string>([customExercise.id, systemExercise.id]);
  const next = removeExerciseSelection(initial, customExercise.id);

  assert.deepEqual(Array.from(next), [systemExercise.id]);
});

test('dedupeExercisesForList keeps one canonical chest exercise when duplicates share canonical key', () => {
  const canonicalExercise: Exercise = {
    id: 'uuid-1',
    name: 'Бабочка (машина для сведения рук — Pec Deck)',
    category_id: 'chest',
    is_custom: false,
    canonical_exercise_id: 'pec_deck_fly',
    muscles: [{ id: 'm-1', name: 'Средний пучок' }],
  };

  const duplicateExercise: Exercise = {
    id: 'uuid-2',
    name: 'Бабочка (Pec Deck)',
    category_id: 'chest',
    is_custom: false,
    canonical_exercise_id: 'pec_deck_fly',
    muscles: [{ id: 'm-1', name: 'Средний пучок' }],
  };

  const result = dedupeExercisesForList([canonicalExercise, duplicateExercise]);

  assert.equal(result.length, 1);
  assert.equal(result[0].canonical_exercise_id, 'pec_deck_fly');
});

test('dedupeExercisesForList falls back to normalized name when stable ids are absent', () => {
  const first: Exercise = {
    id: 'custom-2',
    name: 'Жим в тренажёре лёжа',
    category_id: 'chest',
    is_custom: false,
    muscles: [{ id: 'm-1', name: 'Средний пучок' }],
  };

  const second: Exercise = {
    id: 'custom-3',
    name: 'Жим в тренажёре лёжа!!!',
    category_id: 'chest',
    is_custom: false,
    muscles: [{ id: 'm-1', name: 'Средний пучок' }],
  };

  const result = dedupeExercisesForList([first, second]);

  assert.equal(result.length, 1);
  assert.equal(result[0].name, 'Жим в тренажёре лёжа');
});

test('back exercise list resolves primary muscles from exercise content lookup when runtime muscles are absent', () => {
  const exercise: Exercise = {
    id: 'uuid-back-1',
    name: 'Тяга в тренажёре Горка / Inverted Row Machine',
    category_id: 'back',
    is_custom: false,
    canonical_exercise_id: 'inverted_row_machine',
    muscles: [],
  };

  assert.equal(getExerciseMusclesForList(exercise), 'Широчайшие мышцы спины, Ромбовидные мышцы, Средняя часть трапеций');
});

test('exercise list renders muscle labels from content data for back exercises', () => {
  const backExercise: Exercise = {
    id: 'uuid-back-2',
    name: 'Тяга в тренажёре Горка / Inverted Row Machine',
    category_id: 'back',
    is_custom: false,
    canonical_exercise_id: 'inverted_row_machine',
    muscles: [],
  };

  const html = renderToStaticMarkup(
    <ExerciseListSheet
      isOpen={true}
      onClose={() => {}}
      category={{ id: 'back', name: 'Спина', order: 1 }}
      exercises={[backExercise]}
      onExercisesSelect={() => {}}
    />,
  );

  assert.match(html, /Широчайшие/);
});

test('clear filter state resets search muscle filters and closes filter popup', () => {
  const state = buildClearedExerciseListFilterState();

  assert.equal(state.localSearchTerm, '');
  assert.equal(state.selectedMuscles.size, 0);
  assert.equal(state.tempSelectedMuscles.size, 0);
  assert.equal(state.isFilterOpen, false);
});

test('equipment filters use the same accessible trigger, clearing both draft and applied choices', () => {
  const html=renderToStaticMarkup(
    <ExerciseListSheet isOpen={true} category={category} exercises={[customExercise]} onClose={()=>{}} onExercisesSelect={()=>{}} />,
  );
  assert.match(html,/aria-label="Фильтр по мышцам и инвентарю"/);
  assert.match(html,/aria-expanded="false"/);
  const state=buildClearedExerciseListFilterState();
  assert.equal(state.selectedEquipment.size,0);
  assert.equal(state.tempSelectedEquipment.size,0);
});

const backCategory = {id:'back',name:'Спина',order:4};
const legsCategory = {id:'legs',name:'Ноги',order:5};
const romanianDeadlift: Exercise = {id:'d7bd1c61-07cb-489f-8eb8-14db6602862b',name:'Румынская становая тяга',is_custom:false,
  category_id:backCategory.id,category:backCategory,catalog_content_id:'romanian_deadlift',muscles:[]};

test('compact primary summary shortens a long list but keeps full card information intact', () => {
  const row: Exercise = {...romanianDeadlift,id:'row',name:'Тяга штанги в наклоне',catalog_content_id:'barbell_row'};
  assert.equal(getCompactExerciseMuscleSummary(row),'Широчайшие · Ромбовидные +1');
  assert.equal(getExerciseMusclesForList(row),'Широчайшие мышцы спины, Ромбовидные мышцы, Средняя часть трапеций');
  assert.equal(getCompactExerciseMuscleSummary(romanianDeadlift),'Задняя часть бедра · Большая ягодичная');
  assert.equal(getCompactExerciseMuscleSummary({...customExercise,muscles:[]}),'Мышцы не указаны');
});

test('reviewed thumbnails use the existing sex-specific asset and never personal media or unreviewed URLs', () => {
  const female = getExerciseListThumbnailUrl(romanianDeadlift,'female');
  const male = getExerciseListThumbnailUrl(romanianDeadlift,'male');
  assert.match(female,/^\/exercises-variants\/romanian_deadlift-female\.webp$/);
  assert.match(male,/^\/exercises\/back\/romanian_deadlift\.png$/);
  assert.notEqual(female,male);
  assert.ok(getReviewedExerciseThumbnailCrop(female));
  assert.ok(getReviewedExerciseThumbnailCrop(male));
  assert.equal(getReviewedExerciseThumbnailCrop('https://private.example/protected?token=x'),null);
  assert.equal(getReviewedExerciseThumbnailCrop('/exercises/unreviewed.png'),null);
  assert.equal(getReviewedExerciseThumbnailCrop(''),null);

  const customWithMedia = {...customExercise,catalog_content_id:'romanian_deadlift',media:[{type:'image' as const,url:'https://private.example/photo?secret=token',order:1}]};
  assert.equal(getExerciseListThumbnailUrl(customWithMedia,'female'),'');
  assert.equal(getExerciseListThumbnailUrl({...romanianDeadlift,catalog_content_id:null},'female'),'');
  const html = renderToStaticMarkup(<ExerciseListSheet isOpen category={category} exercises={[customWithMedia]} onClose={()=>{}} onExercisesSelect={()=>{}} />);
  assert.doesNotMatch(html,/private\.example|secret=token|<img/);
  assert.match(html,/data-exercise-list-thumbnail/);
});

test('reviewed crop preserves original image geometry and supports a single full-pose source', () => {
  assert.deepEqual(getExerciseThumbnailCropGeometry([1000,500,500,0,1000,500]),{
    aspectRatio:1,imageWidth:'200%',imageHeight:'100%',imageLeft:'-100%',imageTop:'0%',
  });
  assert.deepEqual(getExerciseThumbnailCropGeometry([800,600,0,0,800,600]),{
    aspectRatio:4/3,imageWidth:'100%',imageHeight:'100%',imageLeft:'0%',imageTop:'0%',
  });
  assert.deepEqual(getExerciseThumbnailCropGeometry([1200,900,120,90,600,690]),{
    aspectRatio:.8,imageWidth:'250%',imageHeight:'150%',imageLeft:'-25%',imageTop:'-15%',
  });
});

test('every reviewed illustration has exactly one valid thumbnail crop and original file', () => {
  const paths = new Set([...Object.values(exerciseIllustrationVariants), ...Object.values(exerciseIllustrationRowVariants)].flatMap(pair => Object.values(pair)));
  assert.equal(Object.keys(exerciseThumbnailCrops).length, paths.size);
  for (const path of paths) {
    const crop = getReviewedExerciseThumbnailCrop(path);
    assert.ok(crop, path);
    assert.ok(existsSync('public' + path), path);
    const [w,h,l,t,r,b] = crop;
    assert.ok(w > 0 && h > 0 && r > l && b > t && l >= 0 && t >= 0 && r <= w && b <= h, path);
  }
});

test('secondary match badge reflects actual scope of category, muscle and search, not every accessory muscle', () => {
  assert.equal(isSecondaryExerciseListMatch(romanianDeadlift,backCategory,new Set(),'all'),true);
  assert.equal(isSecondaryExerciseListMatch(romanianDeadlift,backCategory,new Set(['Разгибатели спины']),'all'),true);
  assert.equal(isSecondaryExerciseListMatch(romanianDeadlift,legsCategory,new Set(),'all'),false);
  assert.equal(isSecondaryExerciseListMatch(romanianDeadlift,backCategory,new Set(),'primary'),false);
  assert.equal(isSecondaryExerciseListMatch(romanianDeadlift,legsCategory,new Set(),'all','Разгибатели спины'),true);
  assert.equal(isSecondaryExerciseListMatch(customExercise,backCategory,new Set(),'all'),false);
});

test('compact row renders a decorative lazy thumbnail, full accessible name, short summary and separate selection hit target', () => {
  const html=renderToStaticMarkup(<ExerciseListSheet isOpen category={legsCategory} exercises={[romanianDeadlift]} illustrationSex="female" onClose={()=>{}} onExercisesSelect={()=>{}} />);
  assert.match(html,/data-exercise-list-row/);
  assert.match(html,/data-exercise-thumbnail-crop/);
  assert.match(html,/position|absolute block max-w-none/);
  assert.match(html,/romanian_deadlift-female\.webp/);
  assert.match(html,/loading="lazy"/);
  assert.match(html,/decoding="async"/);
  assert.match(html,/alt=""/);
  assert.match(html,/aria-label="Открыть карточку упражнения Румынская становая тяга"/);
  assert.match(html,/aria-label="Выбрать Румынская становая тяга"/);
  assert.match(html,/aria-describedby="exercise-list-summary-0"/);
  assert.match(html,/Задняя часть бедра · Большая ягодичная/);
  assert.match(html,/Задняя поверхность бедра, Большая ягодичная мышца/);
  assert.doesNotMatch(html,/Вспомогательные мышцы:<\/span>|Вспомогательные: /);
});


test('single-pose backgrounds fill portrait and landscape gaps without stretching the image', () => {
  const size=16;
  const pixels=new Uint8ClampedArray(size*size*4);
  for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
    const i=(y*size+x)*4;
    // Same backdrop in most pixels; dark equipment touches four edge pixels.
    pixels.set((x===0 && y<4) ? [15,15,15,255] : [196,188,190,255], i);
  }
  const colors=getExerciseThumbnailEdgeColors(pixels,size);
  assert.ok(colors);
  assert.deepEqual(colors,{left:'rgb(196, 188, 190)',right:'rgb(196, 188, 190)',top:'rgb(196, 188, 190)',bottom:'rgb(196, 188, 190)'});
  assert.match(getExerciseThumbnailFill(colors,.75).compact,/linear-gradient\(to right, rgb\(196, 188, 190\)/);
  assert.match(getExerciseThumbnailFill(colors,2).large,/linear-gradient\(to bottom, rgb\(196, 188, 190\)/);
  assert.match(getExerciseThumbnailFill(colors,1.26).compact,/to bottom/);
  assert.match(getExerciseThumbnailFill(colors,1.26).large,/to right/);
  assert.equal(getExerciseThumbnailEdgeColors(new Uint8ClampedArray(0),16),null);
});
