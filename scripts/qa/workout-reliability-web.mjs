import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installGoalWeightFixture } from '../android/goal-weight-fixture.mjs';

// Build: VITE_SUPABASE_URL=https://potok-workout-fixture.supabase.co VITE_SUPABASE_ANON_KEY=fixture-public-key npm run build
// Serve: npm run preview -- --host 127.0.0.1 --port 4217
// Run with Playwright Chromium installed. All backend requests stay in the fixture.
const app = new URL(process.env.POTOK_QA_URL || 'http://127.0.0.1:4217/POTOK/');
assert.ok(['localhost', '127.0.0.1'].includes(app.hostname));
const host = 'potok-workout-fixture.supabase.co';
const browserArgs = process.env.POTOK_CHROMIUM_MODULE
  ? await import(process.env.POTOK_CHROMIUM_MODULE).then(async ({ default: c }) => ({
      executablePath: await c.executablePath(), args: c.args,
    }))
  : { executablePath: process.env.POTOK_CHROMIUM_PATH || undefined };
const browser = await chromium.launch({ ...browserArgs, headless: true });
const context = await browser.newContext({
  viewport: { width: 360, height: 800 }, isMobile: true, timezoneId: 'UTC', serviceWorkers: 'block',
});
const userId = '0bdf0804-0bdf-4080-a0bf-08040bdf0804';
const today = '2026-12-09';
const tomorrow = '2026-12-10';
const repeatDate = '2026-12-11';
const category = { id: 'f17c7849-d83f-45c4-96fb-a5b69133c608', name: 'Грудь', order: 1 };
const muscle = { id: '0dacc816-d5e8-4547-a6ac-43960051be8e', name: 'Грудные мышцы', slug: 'chest', key: 'chest' };
const exercise = {
  id: 'f4700449-7029-4eba-97d9-33430e0640d6',
  name: 'Жим проверочный', is_custom: false, category_id: category.id, category, exercise_muscles: [{ muscle }],
};
const legs = {id:'f17c7849-d83f-45c4-96fb-a5b69133c609',name:'Ноги',order:2};
const expansionExercises = [
  {id:'f4700449-7029-4eba-97d9-33430e0640d7',name:'Ягодичный мост со штангой на скамье',catalog_content_id:'barbell_hip_thrust',muscleNames:['Большая ягодичная мышца']},
  {id:'f4700449-7029-4eba-97d9-33430e0640d8',name:'Отведение прямой ноги лёжа на боку',catalog_content_id:'side_lying_hip_abduction',muscleNames:['Средняя ягодичная мышца','Малая ягодичная мышца']},
  {id:'f4700449-7029-4eba-97d9-33430e0640da',name:'Приседания с поясом в тренажёре',catalog_content_id:'belt_squat',muscleNames:['Квадрицепс','Большая ягодичная мышца']},
  {id:'f4700449-7029-4eba-97d9-33430e0640db',name:'Ракушка с мини-лентой',catalog_content_id:'mini_band_clamshell',muscleNames:['Средняя ягодичная мышца']},
  {id:'f4700449-7029-4eba-97d9-33430e0640df',name:'Ракушка лёжа на боку',catalog_content_id:'side_lying_clamshell',muscleNames:['Средняя ягодичная мышца']},
].map(x=>({...x,canonical_exercise_id:x.id,is_custom:false,category:legs,category_id:legs.id,
  exercise_muscles:x.muscleNames.map(name=>({muscle:{id:name,name}})),
}));
const cardio = {id:'f17c7849-d83f-45c4-96fb-a5b69133c610',name:'Кардио',order:3};
const cardioExercises = [
  {id:'f4700449-7029-4eba-97d9-33430e0640dc',name:'Езда на велосипеде (на улице)',catalog_content_id:'outdoor_cycling',muscleNames:['Квадрицепс']},
  {id:'f4700449-7029-4eba-97d9-33430e0640dd',name:'Марш на месте',catalog_content_id:'marching_in_place',muscleNames:['Квадрицепс']},
].map(x=>({...x,canonical_exercise_id:x.id,is_custom:false,category:cardio,category_id:cardio.id,
  exercise_muscles:x.muscleNames.map(name=>({muscle:{id:name,name}})),
}));
const back = {id:'f17c7849-d83f-45c4-96fb-a5b69133c611',name:'Спина',order:4};
const bridgeExercise = {id:'f4700449-7029-4eba-97d9-33430e0640de',name:'Гимнастический мостик',
  catalog_content_id:'gymnastics_bridge',canonical_exercise_id:'f4700449-7029-4eba-97d9-33430e0640de',
  is_custom:false,category:back,category_id:back.id,muscleNames:['Разгибатели спины','Большая ягодичная мышца','Трицепс','Квадрицепс'],
  exercise_muscles:['Разгибатели спины','Большая ягодичная мышца','Трицепс','Квадрицепс'].map(name=>({muscle:{id:name,name}})),
};
const rdlExercise = {id:'d7bd1c61-07cb-489f-8eb8-14db6602862b',name:'Румынская становая тяга',
  catalog_content_id:'romanian_deadlift', canonical_exercise_id:'d7bd1c61-07cb-489f-8eb8-14db6602862b',
  is_custom:false,category:back,category_id:back.id,muscleNames:['Поясница','Ягодицы'],
  exercise_muscles:['Поясница','Ягодицы'].map(name=>({muscle:{id:name,name}})),
};
const legacyExercise = { ...exercise, id: '60ad7806-7cc2-4c62-8cb9-14532e46a137',
  canonical_exercise_id: exercise.id };
const separateExercise = { ...exercise, id: '1c406b2c-08df-4e31-befe-4f686c654522',
  canonical_exercise_id: null };
const pageReads = [];
const uploadedMedia = new Set();
const photoBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aTJkAAAAASUVORK5CYII=', 'base64');
const days = new Map(), entries = [], planned = [], dayNotes = [], writes = [], media = [];
let next = 500, mode = '', slowDayStarted, slowDayFinished;
let profileSex = null;
const uuid = () => `d3a40000-35ae-4aeb-a821-${String(++next).padStart(12, '0')}`;
const createDay = (date) => {
  if (!days.has(date)) days.set(date, { id: uuid(), date, user_id: userId });
  return days.get(date);
};
const addRow = (date, weight, exerciseId = exercise.id) => entries.push({
  id: uuid(), workout_day_id: createDay(date).id, exercise_id: exerciseId,
  metric_type: 'weight', sets: 3, reps: 12, weight, display_amount: weight, display_unit: 'кг',
  updated_at: `${today}T12:00:00Z`,
});
const getRows = (date) => entries.filter((row) => row.workout_day_id === days.get(date)?.id);
const hydrate = (row) => ({
  ...row, workout_day: [...days.values()].find((day) => day.id === row.workout_day_id),
  exercise: [exercise, legacyExercise, separateExercise,...expansionExercises,...cardioExercises,bridgeExercise,rdlExercise].find((item) => item.id === row.exercise_id),
  // PostgREST embeds the inner join on the actual source for history aggregation.
  workout_days: [...days.values()].find((day) => day.id === row.workout_day_id),
});
const fail = () => ({ status: 503, body: { message: 'Test network failure' } });
await context.route('**/*', (route) => {
  const url = new URL(route.request().url());
  if (url.origin === app.origin) return route.continue();
  if (url.hostname === host && url.pathname === '/storage/v1/object/sign/qa-image' &&
      url.searchParams.get('token') === 'fixture-only') {
    return route.fulfill({ contentType: 'image/png',
      body: photoBytes });
  }
  return route.abort();
});
await context.exposeFunction('__workoutBackend', async ({ url, method, data, single, prefer }) => {
  const { pathname, searchParams } = new URL(url);
  const table = pathname.split('/').at(-1);
  const match = (row, key) => searchParams.getAll(key).every((filter) => {
    if (filter.startsWith('gt.')) return row[key] > filter.slice(3);
    if (filter.startsWith('gte.')) return row[key] >= filter.slice(4);
    if (filter.startsWith('lte.')) return row[key] <= filter.slice(4);
    if (filter.startsWith('eq.')) return row[key] === filter.slice(3);
    if (filter.startsWith('in.')) return filter.slice(4, -1).split(',').includes(row[key]);
    if (filter === 'is.null') return row[key] == null;
    return true;
  });
  let rows = [];
  if (method !== 'GET') writes.push({ table, method, data, query: String(searchParams), prefer });
  if (table === 'user_profiles' && method === 'GET' && profileSex) rows = [{id_user:userId,user_id:userId,first_name:'QA',age:30,exercise_visual_sex:profileSex,profile_intro_status:'completed',created_at:'2020-01-01T00:00:00Z',updated_at:today+'T12:00:00Z'}];
  if (table === 'exercise_categories') rows = [category,legs,cardio,back].filter(row=>match(row,'id'));
  if (table === 'muscles') rows = [muscle];
  if (table === 'exercises_full_view' && mode === 'catalog-error') return fail();
  if (table === 'exercises_full_view') rows = [{
    id: exercise.id, exercise_id: exercise.id, exercise_name: exercise.name, category: category.name,
    muscle_name: muscle.name, muscles: [muscle],
  },...[...expansionExercises,...cardioExercises,bridgeExercise,rdlExercise].map(e=>({id:e.id, exercise_name:e.name,category:e.category.name,
    muscles:e.muscleNames,canonical_exercise_id:e.id,catalog_content_id:e.catalog_content_id}))].filter(row=>match(row,'category'));
  if (table === 'exercise_definition_cards') rows = [];
  if (table === 'exercises') rows = searchParams.has('id')
    ? [exercise, legacyExercise, separateExercise,...expansionExercises,...cardioExercises,bridgeExercise,rdlExercise].filter((row) => match(row, 'id')) : [];
  if (table === 'user_exercise_media') {
    if (method === 'POST') {
      rows = data.filter((item) => !media.some((existing) => existing.id === item.id))
        .map((item) => ({...item, created_at: today + 'T12:00:00Z' }));
      media.push(...rows);
      if (mode === 'media-commit-lost-reply') return fail();
    } else rows = media.filter((row) => match(row, 'user_id') && match(row, 'workout_entry_id'));
  }
  if (pathname.startsWith('/storage/v1/object/sign/')) return pathname.endsWith('/missing.png')
    ? { status: 404, body: { message: 'Test fixture missing object' } }
    : { status: 200, body: { signedURL: '/object/sign/qa-image?token=fixture-only' } };
  if (pathname.startsWith('/storage/v1/object/user-exercise-media/') && method === 'POST') {
    uploadedMedia.add(pathname);
    return { status: 200, body: { Key: pathname } };
  }
  if (table === 'workout_days') {
    if (mode === 'read-fail' && method === 'GET') return fail();
    if (mode === 'day-write-fail' && method === 'POST') return fail();
    rows = method === 'POST' ? [createDay(data.date)] : [...days.values()].filter((row) => match(row, 'date') && match(row, 'id'));
  }
  if (table === 'workout_day_notes') {
    if (mode === 'note-read-fail' && method === 'GET') return fail();
    if (method === 'POST') {
      const row = dayNotes.find((note) => note.workout_day_id === data.workout_day_id);
      if (row) Object.assign(row, data);
      else dayNotes.push({ ...data });
    } else {
      rows = dayNotes.filter((note) => match(note, 'workout_day_id') && match(note, 'user_id'));
      if (method === 'DELETE') {
        rows.forEach((note) => dayNotes.splice(dayNotes.indexOf(note), 1));
      }
    }
  }
  if (table === 'complete_workout_plan_v1') {
    const source = planned.filter((row) => row.workout_day_id === days.get(data.p_date)?.id &&
      data.p_entries.some((expected) => expected.id === row.id));
    if (source.length !== data.p_entries.length) return { status: 409, body: { code: '40001' } };
    for (const row of source) {
      if (row.completed_at) continue;
      const { completed_at, ...fact } = row;
      entries.push({ ...fact, id: uuid() });
      row.completed_at = `${repeatDate}T12:00:00Z`;
    }
    if (mode === 'complete-lost-reply') return fail();
    return { status: 200, body: source.length };
  }
  if (table === 'workout_entries' || table === 'workout_planned_entries') {
    const target = table === 'workout_entries' ? entries : planned;
    if (method === 'POST') {
      rows = data.flatMap((candidate) => {
        const existing = target.find((entry) => entry.workout_day_id === candidate.workout_day_id &&
          entry.idempotency_key === candidate.idempotency_key && searchParams.has('on_conflict'));
        if (existing && prefer.includes('ignore-duplicates')) return [];
        if (existing) { Object.assign(existing, candidate); return [hydrate(existing)]; }
        const row = { ...candidate, id: uuid(), updated_at: `${today}T12:00:00Z` };
        target.push(row);
        return [hydrate(row)];
      });
      if (mode === 'lost-reply') return fail();
    } else {
      rows = target.filter((row) => ['workout_day_id', 'id', 'idempotency_key', 'deleted_at', 'updated_at', 'completed_at']
        .every((key) => match(row, key)));
      if (method === 'PATCH') {
        rows.forEach((row) => Object.assign(row, data, { updated_at: `${today}T12:00:02Z` }));
      }
      rows = rows.map(hydrate);
      if (table === 'workout_entries' && mode === 'date-race' && method === 'GET' &&
          searchParams.get('workout_day_id') === `eq.${days.get(today).id}`) {
        slowDayStarted();
        await new Promise((release) => { slowDayFinished = release; });
      }
    }
  }
  if (method === 'GET' && ['workout_days', 'workout_entries'].includes(table)) {
    if (searchParams.get('order') === 'id.asc') rows.sort((a, b) => a.id.localeCompare(b.id));
    if (table === 'workout_entries' && searchParams.has('limit')) pageReads.push(String(searchParams));
    rows = rows.slice(0, Math.min(1000, Number(searchParams.get('limit') ?? 1000)));
  }
  return { status: 200, body: single ? rows[0] ?? null : rows };
});

await context.addInitScript((date) => {
  const fixed = new Date(sessionStorage.getItem('qa-clock') ?? date).getTime();
  Date = new Proxy(Date, {
    construct(target, args) { return Reflect.construct(target, args.length ? args : [fixed]); },
    apply(target) { return new target(fixed).toString(); },
    get(target, property) { return property === 'now' ? () => fixed : target[property]; },
  });
}, `${today}T12:00:00Z`);
await context.addInitScript(`(${installGoalWeightFixture.toString()})(${JSON.stringify(host)},${JSON.stringify(userId)});
(${((host) => {
  const boundFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.host !== host || !/\/(rest\/v1|storage\/v1)\//.test(url.pathname)) return boundFetch(input, init);
    const raw = ['GET', 'DELETE', 'HEAD'].includes(request.method) || request.headers.get('content-type')?.includes('multipart/form-data') ? null : await request.text();
    const result = await window.__workoutBackend({
      url: request.url, method: request.method, data: raw ? JSON.parse(raw) : null,
      single: request.headers.get('accept')?.includes('vnd.pgrst.object') ?? false,
      prefer: request.headers.get('prefer') ?? '',
    });
    return new Response(JSON.stringify(result.body), { status: result.status, headers: { 'content-type': 'application/json' } });
  };
}).toString()})(${JSON.stringify(host)});`);
const page = await context.newPage();
page.setDefaultTimeout(10_000);
const dialogs = [];
let declineNextConfirm = false;
page.on('dialog', (dialog) => {
  dialogs.push(dialog.message());
  if (dialog.type() === 'confirm' && declineNextConfirm) {
    declineNextConfirm = false;
    void dialog.dismiss();
  } else void dialog.accept();
});
const go = (route) => page.goto(new URL(route, app).href);
const text = (value) => page.getByText(value, { exact: false }).first();
const visible = (value) => text(value).waitFor({ state: 'visible' });
const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' });
const weight = () => page.locator('input[inputmode=decimal]:visible').first();
const sets = () => page.locator('input[inputmode=numeric]:visible').first();
// Exercise-card regressions use the actual app entry points and actions. The
// visualViewport override represents browser chrome consuming part of an
// otherwise unchanged layout viewport; no production backend is contacted.
async function setCardViewport(width, height, enlarged = false) {
  await page.setViewportSize({ width, height });
  await page.evaluate(({ enlarged }) => {
    document.documentElement.style.fontSize = enlarged ? '22px' : '';
    const viewport = window.visualViewport;
    if (!viewport) throw new Error('Chromium visualViewport unavailable');
    for (const prop of ['height', 'offsetTop']) delete viewport[prop];
    if (enlarged) {
      const actualHeight = viewport.height;
      Object.defineProperty(viewport, 'height', { configurable: true, value: actualHeight - 108 });
      Object.defineProperty(viewport, 'offsetTop', { configurable: true, value: 48 });
    }
    viewport.dispatchEvent(new Event('resize'));
    viewport.dispatchEvent(new Event('scroll'));
  }, { enlarged });
}

async function assertCardReachable(dialogName, actionName) {
  const panel = page.getByRole('dialog', { name: dialogName });
  await panel.waitFor();
  const close = panel.getByRole('button', { name: 'Закрыть ' + dialogName.toLowerCase().replace('карточка', 'карточку') });
  const action = panel.getByRole('button', { name: actionName, exact: true });
  await close.waitFor();
  await action.waitFor();
  const checkRects = async () => {
    await page.waitForFunction(({ dialogName, actionName }) => {
      const panel = [...document.querySelectorAll('.exercise-card-panel')].find((item) => item.getAttribute('aria-label') === dialogName);
      if (!panel || Number(getComputedStyle(panel).opacity) !== 1) return false;
      const close = panel.querySelector('button[aria-label^="Закрыть карточку"]');
      const action = [...panel.querySelectorAll('button')].find((item) => item.textContent.trim() === actionName);
      const viewport = window.visualViewport;
      const left = viewport.offsetLeft, top = viewport.offsetTop;
      const right = left + viewport.width, bottom = top + viewport.height;
      return [panel, panel.querySelector('h2'), close, action].every((item) => {
        if (!item) return false;
        const rect = item.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && rect.left >= left - 0.5 &&
          rect.top >= top - 0.5 && rect.right <= right + 0.5 && rect.bottom <= bottom + 0.5;
      });
    }, { dialogName, actionName });
  };
  await checkRects();
  const body = panel.locator('.exercise-card-body');
  assert.ok(await body.evaluate((item) => item.scrollHeight > item.clientHeight), 'card content scrolls');
  await body.evaluate((item) => { item.scrollTop = item.scrollHeight; });
  assert.ok(await body.evaluate((item) => item.scrollTop > 0), 'card scroll reaches its end');
  await checkRects(); // Header and footer remain within the visible viewport.
  await body.evaluate((item) => { item.scrollTop = 0; });
  assert.doesNotMatch(await panel.innerText(), /Exercise Card|Workout Fact/);
}

async function openEditor() {
  await button('ДОБАВИТЬ').click();
  await button('ГРУДЬ').click();
  await button('Выбрать Жим проверочный').click();
  await button(/далее/i).click();
}
try {
  await go('workouts');
  await button('ДОБАВИТЬ').click();
  await button('НОГИ').click();
  const scopeCheckbox = page.getByRole('checkbox', {name:'Учитывать вспомогательные мышцы'});
  assert.equal(await scopeCheckbox.getAttribute('aria-checked'),'false');
  await button('Фильтр по мышцам и инвентарю').click();
  await button('Ягодичные мышцы').click();
  await button('ОК').click();
  await button('Выбрать Румынская становая тяга').waitFor();
  assert.equal(await button('Выбрать Румынская становая тяга').count(),1);
  assert.equal(await button('Выбрать Езда на велосипеде (на улице)').count(),0);
  await button('Открыть карточку упражнения Румынская становая тяга').click();
  const rdlCard = page.getByRole('dialog',{name:'Карточка упражнения'});
  await rdlCard.waitFor();
  await rdlCard.getByText('Задняя поверхность бедра',{exact:false}).first().waitFor();
  assert.equal(await rdlCard.locator('[id="glutes"]').getAttribute('stroke'),'#D23E4F');
  assert.equal(await rdlCard.locator('[id="erectors"]').getAttribute('stroke'),'#E795A2');
  // Compact detail card: assert geometry and actual access to safety and full technique.
  for (const [width,height] of [[320,568],[360,800],[390,844],[430,932]]) {
    await setCardViewport(width,height);
    await rdlCard.locator('[data-exercise-detail-layout="compact"]').waitFor();
    assert.equal(await rdlCard.getByRole('button',{name:'Техника',exact:true}).getAttribute('aria-expanded'),'false');
    await rdlCard.locator('[data-exercise-safety]').scrollIntoViewIfNeeded();
    assert.ok(await rdlCard.locator('[data-exercise-safety]').isVisible());
    await rdlCard.getByRole('button',{name:'Техника',exact:true}).click();
    await rdlCard.getByText('Выполнение',{exact:true}).scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    const geometry=await rdlCard.evaluate(node=>{
      const body=node.querySelector('.exercise-card-body'), image=node.querySelector('[data-exercise-technique-image]'), map=node.querySelector('[data-muscle-map]');
      return {panelScroll:node.scrollWidth,panelClient:node.clientWidth,bodyScroll:body.scrollWidth,bodyClient:body.clientWidth,imageHeight:image.getBoundingClientRect().height, mapWidth:map.getBoundingClientRect().width, viewport:window.visualViewport.width};
    });
    assert.ok(geometry.panelScroll<=geometry.panelClient+1 && geometry.bodyScroll<=geometry.bodyClient+1, 'no horizontal overflow '+JSON.stringify(geometry));
    assert.ok(geometry.imageHeight>0 && geometry.imageHeight<=240.5 && geometry.mapWidth<=geometry.bodyClient);
    await assertCardReachable('Карточка упражнения','Добавить в тренировку');
    if(width===390 && process.env.POTOK_COMPACT_SCREENSHOTS) {
      await page.screenshot({path:process.env.POTOK_COMPACT_SCREENSHOTS+'/potok-compact-card-390.png'});
      await rdlCard.getByText('Карта мышц',{exact:true}).scrollIntoViewIfNeeded();
      await page.screenshot({path:process.env.POTOK_COMPACT_SCREENSHOTS+'/potok-compact-card-anatomy-390.png'});
    }
    await rdlCard.getByRole('button',{name:'Техника',exact:true}).click();
  }
  await setCardViewport(360,800);
  console.log('PASS compact RDL detail card safety, expansion, image/map size, no horizontal overflow at 320/360/390/430');
  await button('Закрыть карточку упражнения').click();
  await rdlCard.waitFor({state:'hidden'});
  await page.reload();
  await button('ДОБАВИТЬ').click();
  await button('СПИНА').click();
  await scopeCheckbox.waitFor();
  assert.equal(await button('Выбрать Румынская становая тяга').count(),0);
  await scopeCheckbox.click();
  await button('Выбрать Румынская становая тяга').waitFor();
  assert.equal(await button('Выбрать Румынская становая тяга').count(),1);
  await button('Фильтр по мышцам и инвентарю').click();
  await button('Разгибатели спины').click();
  await button('ОК').click();
  await button('Выбрать Румынская становая тяга').waitFor();
  await scopeCheckbox.click();
  assert.equal(await button('Выбрать Румынская становая тяга').count(),0);
  await scopeCheckbox.click();
  await button('Выбрать Румынская становая тяга').click();
  await button(/далее/i).click();
  await sets().fill('2');
  await weight().fill('10');
  await button('СОХРАНИТЬ').click();
  await page.getByText('ВЫБРАННЫЕ УПРАЖНЕНИЯ',{exact:true}).waitFor({state:'hidden'});
  assert.equal(getRows(today)[0].exercise_id,rdlExercise.id);
  console.log('PASS cross-category RDL: primary Legs, optional secondary Back, no duplicate, same canonical write ID and correct map tones');
  // Old per-section data must not masquerade as a verified multi-section read.
  await page.evaluate((id) => localStorage.removeItem('exercises_browse_v2_' + id),legs.id);
  mode='catalog-error';
  await page.reload();
  await button('ДОБАВИТЬ').click();
  await button('НОГИ').click();
  await page.getByRole('alert').filter({hasText:'Не удалось загрузить каталог упражнений.'}).waitFor();
  mode='';
  await button('НОГИ').click();
  await button('Выбрать Румынская становая тяга').waitFor();
  console.log('PASS failed complete catalog read is explained, retry restores cross-category result');

  entries.length=0; days.clear();
  await go('workouts');
  await button('ДОБАВИТЬ').click();
  await button('НОГИ').click();
  await button('Фильтр по мышцам и инвентарю').click();
  await button('Малая ягодичная мышца').click();
  await button('ОК').click();
  await button('Выбрать Отведение прямой ноги лёжа на боку').waitFor();
  assert.equal(await button('Выбрать Ягодичный мост со штангой на скамье').count(),0);
  await page.getByPlaceholder('Поиск упражнений...').fill('подъём ноги лёжа на боку');
  await button('Открыть карточку упражнения Отведение прямой ноги лёжа на боку').click();
  await page.locator('[data-deep-muscles]').waitFor();
  await page.waitForFunction(()=>[...document.images].some(img=>img.src.includes('side_lying_hip_abduction.png') && img.naturalWidth>0));
  await visible('Без оборудования');
  await setCardViewport(320, 568);
  await assertCardReachable('Карточка упражнения', 'Добавить в тренировку');
  await button('Закрыть карточку упражнения').click();
  await page.getByRole('dialog', { name: 'Карточка упражнения' }).waitFor({ state: 'hidden' });
  await button('Открыть карточку упражнения Отведение прямой ноги лёжа на боку').click();
  await setCardViewport(360, 640, true);
  await assertCardReachable('Карточка упражнения', 'Добавить в тренировку');
  await button('Добавить в тренировку').click();
  await page.getByRole('dialog', { name: 'Карточка упражнения' }).waitFor({ state: 'hidden' });
  await setCardViewport(360, 800);
  console.log('PASS exercise definition close and add, scrollable content at 320×568 and 360×640 with larger font and reduced visible viewport');
  await button(/далее/i).click();
  await button('СОХРАНИТЬ').click();
  await page.getByText('ВЫБРАННЫЕ УПРАЖНЕНИЯ',{exact:true}).waitFor({state:'hidden'});
  await visible('Отведение прямой ноги лёжа на боку');
  assert.equal(getRows(today).length,1);
  assert.equal(getRows(today)[0].exercise_id,expansionExercises[1].id);
  assert.equal(getRows(today)[0].metric_type,'bodyweight');
  await page.reload();
  await visible('Отведение прямой ноги лёжа на боку');
  await button('История тренировок').click();
  await visible('Отведение прямой ноги лёжа на боку');
  await button('Закрыть').click();
  console.log('PASS new exercise: specific muscle filter, alias search, actual image/card/deep muscle, bodyweight save, reload and history');
  entries.length=0; days.clear();
  await go('workouts');
  await button('ДОБАВИТЬ').click();
  await button('НОГИ').click();
  await page.getByPlaceholder('Поиск упражнений...').fill('Belt squat');
  await button('Открыть карточку упражнения Приседания с поясом в тренажёре').click();
  await page.waitForFunction(()=>[...document.images].some(img=>img.src.includes('belt_squat.png') && img.naturalWidth>0));
  await visible('Тренажёр');
  await button('Добавить в тренировку').click();
  await button(/далее/i).click();
  await weight().fill('12.5');
  await button('СОХРАНИТЬ').click();
  await page.getByText('ВЫБРАННЫЕ УПРАЖНЕНИЯ',{exact:true}).waitFor({state:'hidden'});
  await visible('Приседания с поясом в тренажёре');
  assert.equal(getRows(today).length,1);
  assert.equal(getRows(today)[0].exercise_id,expansionExercises[2].id);
  assert.equal(getRows(today)[0].metric_type,'weight');
  assert.equal(getRows(today)[0].weight,12.5);
  await page.reload();
  await visible('Приседания с поясом в тренажёре');
  await button('История тренировок').click();
  await visible('Приседания с поясом в тренажёре');
  await button('Закрыть').click();
  console.log('PASS v2 gym card: English alias, verified illustration, weight save, reload and history');
  entries.length=0; days.clear();
  await go('workouts');
  await button('ДОБАВИТЬ').click();
  await button('НОГИ').click();
  await button('Фильтр по мышцам и инвентарю').click();
  await button('Мышцы').click();
  await button('Средняя ягодичная мышца').click();
  await button('Инвентарь').click();
  await setCardViewport(320, 568, true);
  await page.waitForFunction(() => {
    const panel = document.querySelector('#exercise-list-filters');
    if (!panel) return false;
    const viewport = window.visualViewport;
    const bounds = [viewport.offsetLeft,viewport.offsetTop,viewport.offsetLeft+viewport.width,viewport.offsetTop+viewport.height];
    const visible = [panel.querySelector('h3'),panel.querySelector('[aria-label="Закрыть фильтры"]'),[...panel.querySelectorAll('button')].find(x=>x.textContent.trim()==='ОК')];
    return visible.every(x=>{if(!x)return false;const r=x.getBoundingClientRect();return r.width>0&&r.height>0&&r.left>=bounds[0]-1&&r.top>=bounds[1]-1&&r.right<=bounds[2]+1&&r.bottom<=bounds[3]+1});
  });
  await button('Резинка (короткая петля)').click();
  await button('ОК').click();
  await button('Выбрать Ракушка с мини-лентой').waitFor();
  assert.equal(await button('Выбрать Отведение прямой ноги лёжа на боку').count(),0);
  assert.equal(await button('Выбрать Ягодичный мост со штангой на скамье').count(),0);
  await page.getByPlaceholder('Поиск упражнений...').fill('несуществующее упражнение');
  assert.equal(await button('Выбрать Ракушка с мини-лентой').count(),0);
  await page.getByPlaceholder('Поиск упражнений...').fill('');
  await button('Выбрать Ракушка с мини-лентой').waitFor();
  await setCardViewport(360, 800);
  await button('Фильтр по мышцам и инвентарю').click();
  await button('Инвентарь').click();
  await button('Резинка (короткая петля)').click(); // edit the draft only
  await button('Отмена').click();
  await button('Выбрать Ракушка с мини-лентой').waitFor();
  assert.equal(await button('Выбрать Отведение прямой ноги лёжа на боку').count(),0);
  await button('Фильтр по мышцам и инвентарю').click();
  await button('Сбросить фильтры').click();
  await button('ОК').click();
  await button('Выбрать Отведение прямой ноги лёжа на боку').waitFor();
  await button('Выбрать Ягодичный мост со штангой на скамье').waitFor();
  console.log('PASS combined muscle/inventory filters, search, cancellation and reset on a small viewport');
  await page.getByPlaceholder('Поиск упражнений...').fill('ракушка с резинкой');
  await button('Открыть карточку упражнения Ракушка с мини-лентой').click();
  await page.waitForFunction(()=>[...document.images].some(img=>img.src.includes('mini_band_clamshell.png') && img.naturalWidth>0));
  await visible('Мини-резинка (короткая петля)');
  await button('Добавить в тренировку').click();
  await button(/далее/i).click();
  await button('СОХРАНИТЬ').click();
  await page.getByText('ВЫБРАННЫЕ УПРАЖНЕНИЯ',{exact:true}).waitFor({state:'hidden'});
  await visible('Ракушка с мини-лентой');
  assert.equal(getRows(today).length,1);
  assert.equal(getRows(today)[0].exercise_id,expansionExercises[3].id);
  assert.equal(getRows(today)[0].metric_type,'bodyweight');
  await page.reload();
  await visible('Ракушка с мини-лентой');
  await button('История тренировок').click();
  await visible('Ракушка с мини-лентой');
  await button('Закрыть').click();
  console.log('PASS v3 band card: alias, correct mini-loop label and illustration, save and retained history');
  entries.length=0; days.clear();
  await go('workouts');
  await button('ДОБАВИТЬ').click();
  await button('КАРДИО').click();
  await page.getByPlaceholder('Поиск упражнений...').fill('Езда на велосипеде');
  await button('Открыть карточку упражнения Езда на велосипеде (на улице)').click();
  await page.waitForFunction(()=>[...document.images].some(img=>img.src.includes('outdoor_cycling.png') && img.naturalWidth>0));
  await button('Добавить в тренировку').click();
  await button(/далее/i).click();
  await button('км').waitFor();
  await weight().fill('4.2');
  await button('СОХРАНИТЬ').click();
  await page.getByText('ВЫБРАННЫЕ УПРАЖНЕНИЯ',{exact:true}).waitFor({state:'hidden'});
  await visible('Езда на велосипеде (на улице)');
  assert.equal(getRows(today)[0].exercise_id,cardioExercises[0].id);
  assert.equal(getRows(today)[0].metric_type,'distance');
  assert.equal(getRows(today)[0].display_unit,'км');
  assert.equal(getRows(today)[0].display_amount,4.2);
  await page.reload();
  await visible('4.2 км');
  await button('ДОБАВИТЬ').click();
  await button('КАРДИО').click();
  await button('Выбрать Марш на месте').click();
  await button(/далее/i).click();
  await button('мин').waitFor();
  await weight().fill('12');
  await button('СОХРАНИТЬ').click();
  await page.getByText('ВЫБРАННЫЕ УПРАЖНЕНИЯ',{exact:true}).waitFor({state:'hidden'});
  await visible('Марш на месте');
  const march=getRows(today).find(x=>x.exercise_id===cardioExercises[1].id);
  assert.equal(march.metric_type,'time');
  assert.equal(march.display_unit,'мин');
  assert.equal(march.display_amount,12);
  await page.reload();
  await visible('12 мин');
  await button('История тренировок').click();
  await visible('Марш на месте');
  await visible('Езда на велосипеде (на улице)');
  await button('Закрыть').click();
  console.log('PASS v4 cardio: explicit illustration, distance and time units, save, reload and history');
  entries.length=0; days.clear();
  await go('workouts');
  await button('ДОБАВИТЬ').click();
  await button('СПИНА').click();
  await button('Фильтр по мышцам и инвентарю').click();
  await button('Разгибатели спины').click();
  await button('Инвентарь').click();
  await button('Свой вес (без инвентаря)').click();
  await button('ОК').click();
  await page.getByPlaceholder('Поиск упражнений...').fill('Гимнастический мостик');
  await button('Открыть карточку упражнения Гимнастический мостик').click();
  await page.waitForFunction(()=>[...document.images].some(img=>img.src.includes('gymnastics_bridge.png') && img.naturalWidth>0));
  await visible('Продвинутый гимнастический элемент');
  await button('Добавить в тренировку').click();
  await button(/далее/i).click();
  await button('сек').waitFor();
  await weight().fill('5');
  await button('СОХРАНИТЬ').click();
  await page.getByText('ВЫБРАННЫЕ УПРАЖНЕНИЯ',{exact:true}).waitFor({state:'hidden'});
  await visible('Гимнастический мостик');
  assert.equal(getRows(today)[0].exercise_id,bridgeExercise.id);
  assert.equal(getRows(today)[0].metric_type,'time');
  assert.equal(getRows(today)[0].display_unit,'сек');
  assert.equal(getRows(today)[0].display_amount,5);
  await page.reload();
  await visible('5 сек');
  await button('История тренировок').click();
  await visible('Гимнастический мостик');
  await button('Закрыть').click();
  console.log('PASS gymnastics bridge is distinct, filtered by main muscle and bodyweight, illustrated and logged as time');


  entries.length=0; days.clear();
  await go('workouts');
  await openEditor();
  assert.equal(getRows(today).length, 0);
  await sets().fill('3');
  await weight().fill('41');
  await button('СОХРАНИТЬ').click();
  await visible('41 кг');
  await visible('Тренируемые мышцы');
  assert.equal(getRows(today).length, 1);
  await page.reload();
  await visible('41 кг');
  await button('История тренировок').click();
  await page.getByRole('heading', { name: 'История тренировок' }).waitFor();
  await visible('41 кг');
  await button('Закрыть').click();
  await button('ПРОГРЕСС').click();
  await button(/Прогресс по упражнениям/).click();
  await button(/Жим проверочный/).click();
  await visible('41 кг');
  console.log('PASS empty Free workout journal -> first save -> muscle map, reload, history and progress detail');

  // Navigate without reloading: Progress must not retain its previous mount's data.
  await page.goBack();
  await page.goBack();
  await visible('41 кг');
  await button('⋮').last().click();
  await button('РЕДАКТИРОВАТЬ').click();
  await page.waitForFunction(() => document.querySelector('input[inputmode=decimal]')?.value === '41');
  await weight().fill('55');
  assert.equal(await weight().inputValue(), '55');
  await button('Сохранить').click();
  await visible('55 кг');
  await button('ПРОГРЕСС').click();
  await button(/Прогресс по упражнениям/).click();
  await visible('55 кг');
  assert.equal(await text('41 кг').count(), 0);
  console.log('PASS same-tab rehearsal: Progress list reloads the edited 55 kg without refreshing the site');

  entries.length = 0;
  days.clear();
  pageReads.length = 0;
  separateExercise.name = 'Контрольное упражнение после лимита';
  const baseDay = new Date('2026-01-02T12:00:00Z').getTime();
  for (let week=0; week<42; week++) for (const weekday of [0,2,4]) {
    const next = new Date(baseDay + (week*7+weekday)*86400000).toISOString().slice(0,10);
    for(let i=0;i<9;i++) addRow(next,25);
  }
  addRow(today,43,separateExercise.id);
  await go('progress/workouts');
  await button('Год').click();
  await button(/Прогресс по упражнениям/).click();
  await button(/Контрольное упражнение после лимита/).waitFor();
  assert.ok(pageReads.some((query) => query.includes('id=gt.')));
  console.log('PASS year includes an exercise beyond the 1000-row API cap via bounded batches and cursor pages');
  separateExercise.name = exercise.name;


  entries.length = 0;
  days.clear();
  addRow('2026-11-09', 38, legacyExercise.id);
  addRow(today, 42);
  addRow(today, 99, separateExercise.id);
  for (const row of entries) media.push({
    id: uuid(), user_id: userId, workout_entry_id: row.id, exercise_id: row.exercise_id,
    workout_date: [...days.values()].find((day) => day.id === row.workout_day_id).date,
    file_type: 'image', file_path: userId + '/exercise/' + row.id + '.png', created_at: row.updated_at,
  });
  await go('progress/workouts/' + legacyExercise.id);
  await visible('42 кг');
  await button('Открыть фото прогресса упражнения').waitFor();
  await page.waitForFunction(() => document.querySelector('img[alt="Медиа прогресса упражнения"]')?.naturalWidth > 0);
  assert.equal(await button('Открыть фото прогресса упражнения').count(), 1);
  assert.equal(await text('99 кг').count(), 0);
  await button('Выбрать период прогресса упражнения').click();
  await button('Выбрать Ноя').click();
  await visible('38 кг');
  await button('Открыть фото прогресса упражнения').waitFor();
  assert.equal(await button('Открыть фото прогресса упражнения').count(), 1);
  await button('Выбрать период прогресса упражнения').click();
  await button('Выбрать Дек').click();
  await visible('42 кг');
  await go('progress/workouts/' + exercise.id);
  await visible('42 кг');
  await button('Открыть фото прогресса упражнения').waitFor();
  console.log('PASS direct old/canonical links, month changes, media associations and same-name isolation');

  // A metadata write can commit even though the client receives an error.
  const mediaEntry = getRows(today).find((row) => row.exercise_id === exercise.id);
  media.push({
    id: uuid(), user_id: userId, workout_entry_id: mediaEntry.id, exercise_id: exercise.id,
    workout_date: today, file_type: 'image', file_path: userId + '/exercise/missing.png',
    created_at: today + 'T12:00:00Z',
  });
  const healthyTiles = () => page.getByTestId('workout-exercise-card-persisted-grid')
    .getByRole('button', { name: 'Открыть фото упражнения' });
  const openPhotoCard = () => button('Открыть карточку тренировки для Жим проверочный').first().click();
  const selectTestPhoto = () => page.locator('input[type=file]').setInputFiles({
    name: 'recovery.png', mimeType: 'image/png', buffer: photoBytes,
  });
  await go('workouts');
  await visible('42 кг');
  await openPhotoCard();
  await healthyTiles().first().waitFor();
  assert.equal(await healthyTiles().count(), 1);
  await setCardViewport(320, 568);
  await assertCardReachable('Карточка тренировки', 'Сохранить');
  assert.equal(await button('Сохранить').isDisabled(), true);
  await button('Закрыть карточку тренировки').click();
  await page.getByRole('dialog', { name: 'Карточка тренировки' }).waitFor({ state: 'hidden' });
  await openPhotoCard();
  await healthyTiles().first().waitFor();
  await setCardViewport(360, 640, true);
  await assertCardReachable('Карточка тренировки', 'Сохранить');
  mode = 'media-commit-lost-reply';
  await selectTestPhoto();
  assert.equal(await button('Сохранить').isEnabled(), true);
  await button('Сохранить').click();
  await healthyTiles().nth(1).waitFor();
  await setCardViewport(360, 800);
  console.log('PASS workout card close and save, scrollable content at 320×568 and 360×640 with larger font and reduced visible viewport');
  assert.equal(await healthyTiles().count(), 2);
  assert.equal(media.filter((row) => row.workout_entry_id === mediaEntry.id).length, 3);
  assert.equal(uploadedMedia.size, 1);
  await page.reload();
  await visible('42 кг');
  await openPhotoCard();
  await healthyTiles().nth(1).waitFor();
  mode = '';
  await selectTestPhoto();
  await button('Сохранить').click();
  await page.getByText('Сохранено', { exact: true }).last().waitFor();
  await page.getByTestId('workout-exercise-card-draft-grid').waitFor({ state: 'hidden' });
  assert.equal(await healthyTiles().count(), 2);
  assert.equal(media.filter((row) => row.workout_entry_id === mediaEntry.id).length, 3);
  assert.equal(uploadedMedia.size, 1);
  console.log('PASS lost reply and reselect after reload keep a single new photo and show healthy files despite missing media');


  entries.length = 0;
  days.clear();
  media.length = 0;
  writes.length = 0;
  addRow(today, 20);
  addRow(tomorrow, 91);
  mode = 'date-race';
  const slowRequest = new Promise((resolve) => { slowDayStarted = resolve; });
  await go('workouts');
  await Promise.race([slowRequest, new Promise((_, reject) => {
    const timer = setTimeout(() => reject(new Error('Day request did not start')), 10_000);
    timer.unref();
  })]);
  await button(/^10 /).click();
  await visible('91 кг');
  slowDayFinished();
  await page.waitForLoadState('networkidle');
  assert.match(await page.locator('main').innerText(), /10 декабря[\s\S]*91 кг/);
  assert.equal(await text('20 кг').count(), 0);
  mode = '';
  console.log('PASS slow previous date cannot replace the active day');

  await go('workouts');
  await openEditor();
  await sets().fill('7');
  await weight().fill('53,5');
  await page.reload();
  await button(/^10 /).click();
  await visible('91 кг');
  assert.equal(await button('ПРОДОЛЖИТЬ').count(), 0);
  await button(/^9 /).click();
  await button('ПРОДОЛЖИТЬ').click();
  await weight().waitFor();
  assert.equal(await sets().inputValue(), '7');
  assert.match(await weight().inputValue(), /^53[,.]5$/);
  console.log('PASS unsubmitted sets and decimal weight survive reload');

  mode = 'day-write-fail';
  await button('СОХРАНИТЬ').click();
  await visible('Сохранение не подтверждено');
  assert.equal(getRows(today).length, 1);
  await page.reload();
  await button('ПРОДОЛЖИТЬ').click();
  assert.match(await weight().inputValue(), /^53[,.]5$/);
  mode = 'lost-reply';
  await button('ПОВТОРИТЬ СОХРАНЕНИЕ').click();
  await visible('Сохранение не подтверждено');
  assert.equal(getRows(today).length, 2);
  const confirmed = getRows(today).find((row) => row.weight === 53.5);
  assert.equal(confirmed.sets, 7);
  // A replay must not overwrite edits made after the write was accepted.
  confirmed.weight = confirmed.display_amount = 57.5;
  mode = '';
  await page.reload();
  await button('ПРОДОЛЖИТЬ').click();
  await button('ПОВТОРИТЬ СОХРАНЕНИЕ').click();
  await visible('57.5 кг');
  assert.equal(getRows(today).length, 2);
  await button('ПРОДОЛЖИТЬ').waitFor({ state: 'hidden' });
  console.log('PASS failed write and lost reply keep the draft; safe replay does not duplicate or overwrite');

  await button('История тренировок').click();
  await visible('57.5');
  await button('Повторить тренировку').click();
  await page.locator('input[type=date]').fill(repeatDate);
  mode = 'lost-reply';
  await button('Повторить').last().click();
  await visible('Повтор не подтверждён');
  assert.equal(getRows(repeatDate).length, 0);
  assert.equal(planned.length, 2);
  // A retry keeps the original selection and the original plan destination.
  addRow(today, 88);
  await page.reload();
  await button(/подтвердить повтор/i).click();
  assert.equal(await page.locator('input[type=date]').inputValue(), repeatDate);
  mode = '';
  await button('Проверить и повторить').click();
  await page.waitForURL(/workouts(?!\/history)/);
  await visible('57.5 кг');
  await visible('Отметить выполнение можно в день тренировки или позже');
  assert.equal(await button('Отметить выполненной').count(), 0);
  assert.equal(getRows(repeatDate).length, 0);
  assert.deepEqual(planned.map((row) => row.weight), [20, 57.5]);
  console.log('PASS repeat to the future, including retry, stores a plan without changing facts');

  await openEditor();
  await visible('УПРАЖНЕНИЯ ДЛЯ ПЛАНА');
  await button('Вес').click();
  await button('Дист').click();
  await button('ОК').click();
  await button('км').click();
  await button('м').click();
  await button('ОК').click();
  await weight().fill('600');
  await button('СОХРАНИТЬ').click();
  await visible('600 м');
  assert.equal(planned.length, 3);
  assert.equal(getRows(repeatDate).length, 0);
  assert.equal(planned.at(-1).display_amount, 600);
  assert.equal(planned.at(-1).display_unit, 'м');
  await page.getByRole('region', {name:'План тренировки'}).getByRole('button', {name:'Изменить'}).last().click();
  await page.waitForFunction(() => document.querySelector('input[inputmode=decimal]')?.value === '600');
  await button('м ▼').click();
  await button('км').click();
  await button('ОК').click();
  await weight().fill('0.6');
  await button('Сохранить').click();
  await visible('0.6 км');
  assert.equal(planned.at(-1).display_unit, 'км');
  assert.equal(planned.at(-1).display_amount, 0.6);
  console.log('PASS a future manual plan accepts 600 m and its equivalent 0.6 km on edit');

  await button(/^9 /).click();
  await visible('88 кг');
  await button('⋮').last().click();
  await button('РЕДАКТИРОВАТЬ').click();
  await page.waitForFunction(() => document.querySelector('input[inputmode=decimal]')?.value === '88');
  await weight().fill('67.5');
  assert.equal(await weight().inputValue(), '67.5');
  const current = getRows(today).at(-1);
  current.updated_at = `${today}T12:00:01Z`;
  const conflicted = page.waitForEvent('dialog');
  await button('Сохранить').click();
  assert.match((await conflicted).message(), /Запись уже изменена или удалена/);
  const patch = writes.findLast((write) => write.table === 'workout_entries' && write.method === 'PATCH');
  assert.match(patch.query, /updated_at=eq/);
  assert.equal(current.weight, 88);
  console.log('PASS an edit cannot overwrite a newer server version');

  mode = 'read-fail';
  await go('workouts/history');
  await visible('Не удалось загрузить тренировку за выбранный день');
  assert.equal(await text('Для этого дня тренировка не найдена').count(), 0);
  mode = '';
  await button('Загрузить снова').click();
  await visible('57.5');
  mode = 'read-fail';
  await go('progress/workouts');
  await visible('Не удалось загрузить тренировки за выбранный период');
  assert.equal(await text('За выбранный период пока нет данных').count(), 0);
  await button(/прогресс по упражнениям/i).click();
  await visible('Не удалось загрузить прогресс упражнений');
  console.log('PASS failed reads are explained instead of showing an empty history or progress');

  mode = '';
  await page.evaluate((date) => sessionStorage.setItem('qa-clock', date + 'T12:00:00Z'), repeatDate);
  await go('progress/workouts');
  await button('День').click();
  await visible('За выбранный период пока нет тренировок');
  await go('workouts');
  await visible('0.6 км');
  await visible('Эти упражнения не учитываются');
  await button('Отметить выполненной').waitFor();
  assert.equal(getRows(repeatDate).length, 0, 'time passing is not confirmation');

  mode = 'complete-lost-reply';
  await button('Отметить выполненной').click();
  await visible('Отметка не подтверждена');
  assert.equal(getRows(repeatDate).length, 3);
  await page.reload();
  await button('Проверить отметку').waitFor();
  mode = '';
  await button('Проверить отметку').click();
  await visible('Тренировка отмечена выполненной');
  assert.equal(getRows(repeatDate).length, 3);
  assert.equal(await text('Эти упражнения не учитываются').count(), 0);
  await go('progress/workouts');
  await button('День').click();
  await button(/прогресс по упражнениям/i).click();
  await visible('Жим проверочный');
  console.log('PASS reaching the date does not count the plan; explicit confirmation updates progress exactly once after a lost reply');

  await go('workouts');
  await visible('57.5 кг');
  await button('Заметка дня').click();
  await page.getByPlaceholder('Заметка...').fill('Контрольная заметка дня');
  await button('ОК').click();
  await page.getByTestId('workout-day-note-scroll-region').getByText('Контрольная заметка дня', { exact: true }).waitFor();
  assert.equal(dayNotes.length, 1);
  // A separate uncompleted plan may share the same day and must also remain.
  planned.push({
    ...planned.at(-1), id: uuid(), idempotency_key: 'another-plan',
    completed_at: null, display_amount: 0.75, weight: 0.75,
  });
  await page.reload();
  await visible('0.75 км');
  await visible('Контрольная заметка дня');

  declineNextConfirm = true;
  await button('Удалить выполненную тренировку').click();
  await visible('57.5 кг');
  assert.match(dialogs.at(-1), /Заметка дня и план останутся/);
  assert.equal(getRows(repeatDate).filter((row) => !row.deleted_at).length, 3);

  await page.evaluate(() => {
    window.__noteDisappeared = false;
    const obs = new MutationObserver(() => {
      if (!document.querySelector('[data-testid="workout-day-note-scroll-region"]')?.textContent?.includes('Контрольная заметка дня')) {
        window.__noteDisappeared = true;
      }
    });
    obs.observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  await button('Удалить выполненную тренировку').click();
  await visible('Выполненных упражнений пока нет');
  await visible('Контрольная заметка дня');
  await visible('0.75 км');
  assert.equal(await page.evaluate(() => window.__noteDisappeared), false);
  assert.equal(getRows(repeatDate).filter((row) => !row.deleted_at).length, 0);
  assert.equal(writes.filter((call) => call.table === 'workout_day_notes').length, 1);

  await page.reload();
  await visible('Контрольная заметка дня');
  await visible('0.75 км');
  await visible('Выполненных упражнений пока нет');
  console.log('PASS workout deletion preserves the note without flicker, the plan, and the same result after reload');

  mode = 'note-read-fail';
  await page.reload();
  await visible('Не удалось загрузить заметку дня');
  mode = '';
  await button('Загрузить заметку снова').click();
  await visible('Контрольная заметка дня');
  await button('Удалить заметку дня').click();
  assert.match(dialogs.at(-1), /Удалить только заметку дня/);
  await text('Контрольная заметка дня').waitFor({ state: 'hidden' });
  assert.equal(dayNotes.length, 0);
  await page.reload();
  await visible('0.75 км');
  await visible('Выполненных упражнений пока нет');
  assert.equal(await text('Контрольная заметка дня').count(), 0);
  await button('История тренировок').click();
  await visible('Для этого дня тренировка не найдена');
  await go('progress/workouts');
  await button('День').click();
  await visible('За выбранный период пока нет тренировок');
  console.log('PASS note read error is retryable; note deletion is separate and deleted workouts stay out of history and progress');
  // The actual profile resolver chooses the illustration in both catalog and saved workout.
  entries.length=0; days.clear();
  profileSex='female';
  await page.evaluate(()=>sessionStorage.removeItem('qa-clock'));
  await go('workouts');
  await button('ДОБАВИТЬ').click(); await button('НОГИ').click();
  await button('Открыть карточку упражнения Ракушка лёжа на боку').click();
  await page.waitForFunction(()=>[...document.images].some(img=>img.src.includes('side_lying_clamshell-female.webp') && img.naturalWidth>0));
  await button('Добавить в тренировку').click(); await button(/далее/i).click(); await button('СОХРАНИТЬ').click();
  await page.getByText('ВЫБРАННЫЕ УПРАЖНЕНИЯ',{exact:true}).waitFor({state:'hidden'});
  await visible('Ракушка лёжа на боку');
  const saved = getRows(today).find(x=>x.exercise_id===expansionExercises[4].id);
  assert.ok(saved);
  await button('Открыть карточку тренировки для Ракушка лёжа на боку').click();
  await page.waitForFunction(()=>[...document.images].some(img=>img.src.includes('side_lying_clamshell-female.webp') && img.naturalWidth>0));
  profileSex='male';
  await page.reload();
  await visible('Ракушка лёжа на боку');
  await button('Открыть карточку тренировки для Ракушка лёжа на боку').click();
  await page.waitForFunction(()=>[...document.images].some(img=>img.src.includes('side_lying_clamshell.png') && img.naturalWidth>0));
  const historyCard=page.getByRole('dialog',{name:'Карточка тренировки'});
  for(const [width,height] of [[320,568],[390,844],[430,932]]) {
    await setCardViewport(width,height);
    await historyCard.getByRole('button',{name:'Техника',exact:true}).click();
    await historyCard.getByText('Выполнение',{exact:true}).scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    const geometry=await historyCard.evaluate(node=>{
      const body=node.querySelector('.exercise-card-body'),image=node.querySelector('[data-exercise-technique-image]');return {panel:node.scrollWidth<=node.clientWidth+1,body:body.scrollWidth<=body.clientWidth+1,image:image.getBoundingClientRect().height<=240.5};
    });
    assert.ok(geometry.panel&&geometry.body&&geometry.image,JSON.stringify(geometry));
    await assertCardReachable('Карточка тренировки','Сохранить');
    if(width===390 && process.env.POTOK_COMPACT_SCREENSHOTS) await page.screenshot({path:process.env.POTOK_COMPACT_SCREENSHOTS+'/potok-compact-history-card-390.png'});
    await historyCard.getByRole('button',{name:'Техника',exact:true}).click();
  }
  console.log('PASS compact history card complete technique and no horizontal overflow at 320/390/430');
  assert.equal(getRows(today).find(x=>x.exercise_id===expansionExercises[4].id).id,saved.id);
  console.log('PASS confirmed profile switches female/male illustration in catalog and saved workout, retaining the exact entry');

} catch (error) {
  console.error((await page.locator('body').innerText()).slice(-4000));
  throw error;
} finally {
  await browser.close();
}
