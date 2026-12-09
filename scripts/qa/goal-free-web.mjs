// Run against a local production build with VITE_SUPABASE_URL=https://potok-goals-fixture.supabase.co
// and any dummy VITE_SUPABASE_ANON_KEY. All browser requests are intercepted.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { chromium } from 'playwright';
import { installGoalWeightFixture } from '../android/goal-weight-fixture.mjs';

const origin = 'https://potok-goals-ui.invalid';
const host = 'potok-goals-fixture.supabase.co';
const owner = '0bdf0804-0bdf-4080-a0bf-08040bdf0804';
const mime = { '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };
const dist = resolve('dist');
const launch = process.env.POTOK_CHROMIUM_MODULE
  ? await import(process.env.POTOK_CHROMIUM_MODULE).then(async ({ default: m }) => ({
      executablePath: await m.executablePath(), args: m.args,
    }))
  : {};
const browser = await chromium.launch({ ...launch, headless: true });
const context = await browser.newContext({ viewport: { width: 360, height: 800 }, isMobile: true, serviceWorkers: 'block' });
const state = { goal: null, history: [], fail: '', writes: [] };
await context.route('**/*', async (route) => {
  const request = route.request();
  const url = new URL(request.url());
  if (url.origin !== origin || !url.pathname.startsWith('/POTOK/')) return route.abort();
  const candidate = request.isNavigationRequest() ? join(dist, 'index.html') : resolve(dist, url.pathname.slice(7));
  if (!candidate.startsWith(dist + sep)) return route.abort();
  try {
    await route.fulfill({ contentType: mime[extname(candidate)] ?? (request.isNavigationRequest() ? 'text/html' : 'application/octet-stream'), body: await readFile(candidate) });
  } catch { await route.abort(); }
});
await context.exposeFunction('__goalApi', (table, method, body, filter) => {
  if (table === 'user_goals') {
    if (method === 'GET') return { status: state.fail === 'read' ? 503 : 200, rows: state.goal ? [state.goal] : [] };
    state.writes.push({ method, body, filter });
    if (state.fail === 'write') return { status: 503, rows: [] };
    if (state.fail === 'unconfirmed') return { status: 200, rows: [] };
    if (method === 'PATCH' && (!state.goal || filter !== `eq.${owner}`)) return { status: 200, rows: [] };
    state.goal = { ...state.goal, ...body, user_id: owner };
    return { status: 200, rows: [{ user_id: owner }] };
  }
  if (table === 'measurement_history') return { status: state.fail === 'weight' ? 503 : 200, rows: state.history };
  return { status: 200, rows: [] };
});
const intercept = ({ host }) => {
  const orig = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const table = url.pathname.split('/').at(-1);
    if (url.hostname !== host || !['user_goals', 'measurement_history'].includes(table)) return orig(input, init);
    const body = req.method === 'GET' ? null : await req.json();
    const { status, rows } = await window.__goalApi(table, req.method, body, url.searchParams.get('user_id'));
    const payload = status !== 200 ? { message: 'Simulated network failure' }
      : req.headers.get('accept')?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows;
    return new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } });
  };
};
await context.addInitScript(`(${installGoalWeightFixture.toString()})(${JSON.stringify(host)}, ${JSON.stringify(owner)});(${intercept.toString()})(${JSON.stringify({ host })});`);
const page = await context.newPage();
const path = (which) => origin + '/POTOK/' + which;
const button = (name) => page.getByRole('button', { name, exact: true });
const visible = (phrase) => page.getByText(phrase, { exact: false }).first().waitFor({ state: 'visible', timeout: 12_000 });
try {
  await page.goto(path('goal'));
  await button('ЗАДАТЬ ЦЕЛЬ').waitFor();
  assert.equal(await page.getByText('Цель активна', { exact: true }).count(), 0);
  assert.equal(await button('НАСТРОИТЬ КБЖУ').count(), 0);
  console.log('PASS empty account');

  await button('ЗАДАТЬ ЦЕЛЬ').click();
  const fields = page.getByPlaceholder('0', { exact: true });
  for (const [i, v] of ['58', '115', '155'].entries()) await fields.nth(i).fill(v);
  for (const [name, value] of [['lifestyle', 'sedentary'], ['goal', 'weight-loss'], ['intensity', '20']]) {
    await page.locator(`input[name="${name}"][value="${value}"]`).evaluate(el => el.click());
  }
  await page.locator('input[type="range"]').fill('100');
  await page.getByRole('button', { name: /РАСЧ(ИТАТЬ|СЧИТАТЬ)/ }).click();
  await visible('Соотношение БЖУ скорректировано');
  assert.equal(state.writes.length, 0);
  await button('СОХРАНИТЬ').click();
  await button('НАСТРОИТЬ КБЖУ').waitFor();
  assert.equal(state.goal.calories, 1670);
  assert.equal(state.goal.intensity, '20');
  assert.equal(state.goal.protein * 4 + state.goal.fat * 9 + state.goal.carbs * 4, 1670);
  await page.goto(path('nutrition'));
  await visible('1670');
  console.log('PASS audit mismatch now fits the same 1670 kcal and reaches the diary');

  state.goal = { user_id: owner, goal_type: 'Похудение', current_weight: 70, target_weight: 65,
    start_date: '2020-01-01', bmr: 1600, tdee: 2300, gender: 'female', age: 32, height: 174, lifestyle: 'moderate',
    calories: 2000, protein: 130, fat: 60, carbs: 235, training_place: 'gym' };
  state.fail = 'weight';
  await page.goto(path('goal'));
  await visible('Не удалось обновить вес из замеров');
  await visible('Стартовый вес:');
  assert.equal(await page.getByText('Текущий вес:', { exact: true }).count(), 0);
  await visible('Нет прогноза');
  state.fail = '';
  state.history = [{ id: owner, date: '2025-11-20', measurements: [{ id: 'weight', value: '67' }] }];
  await button('Повторить загрузку замеров').click();
  await visible('Текущий вес:');
  await visible('67 кг');
  await button('Почему так?').click();
  await visible('Ваш базовый обмен');
  assert.equal(state.goal.calories, 2000);
  console.log('PASS unavailable measurement labeled; retry retrieves actual weight without changing macros');

  state.fail = 'write';
  await button('НАСТРОИТЬ КБЖУ').click();
  await fields.nth(0).fill('1920');
  await fields.nth(0).press('Tab');
  await button('СОХРАНИТЬ').click();
  await visible('Черновик остался на этом устройстве');
  assert.equal(state.goal.calories, 2000);
  await page.reload();
  await button('Открыть черновик').click();
  assert.equal(await fields.nth(0).inputValue(), '1920');
  await button('Закрыть').last().click();
  await page.goto(path('nutrition'));
  await visible('2000');
  assert.equal(await page.getByText('1920', { exact: true }).count(), 0);
  state.fail = '';
  await page.goto(path('goal'));
  await button('Открыть черновик').click();
  await button('СОХРАНИТЬ').click();
  await visible('Цель сохранена.');
  assert.equal(state.goal.calories, 1920);
  assert.equal(state.goal.current_weight, 70);
  assert.equal(state.goal.training_place, 'gym');
  assert.deepEqual(Object.keys(state.writes.at(-1).body).sort(), ['calories', 'carbs', 'fat', 'protein', 'updated_at']);
  await page.goto(path('nutrition'));
  await visible('1920');
  await page.goto(path('goal'));
  await button('НАСТРОИТЬ КБЖУ').waitFor();
  assert.equal(await button('Открыть черновик').count(), 0);
  console.log('PASS failed write survives reload, diary keeps confirmed target, retry updates diary and clears draft');

  state.fail = 'unconfirmed';
  await button('НАСТРОИТЬ КБЖУ').click();
  await fields.nth(0).fill('1840');
  await fields.nth(0).press('Tab');
  await button('СОХРАНИТЬ').click();
  await visible('Сохранение не подтверждено');
  await button('Закрыть').last().click();
  await button('Удалить черновик').click();
  await page.reload();
  await button('НАСТРОИТЬ КБЖУ').waitFor();
  assert.equal(await button('Открыть черновик').count(), 0);
  assert.equal(state.goal.calories, 1920);
  state.fail = 'read';
  await page.reload();
  await visible('Не удалось загрузить цель');
  assert.equal(await page.getByText('Цель ещё не задана', { exact: false }).count(), 0);
  assert.equal(await button('ЗАДАТЬ ЦЕЛЬ').count(), 0);
  console.log('PASS HTTP success without matching row stays unconfirmed, discarded draft stays gone, load error is not an empty goal');

  const chooseLoss = async ({ age, weight, height, lifestyle, intensity, target }) => {
    state.fail = '';
    await page.goto(path('goal'));
    await button('ИЗМЕНИТЬ ЦЕЛЬ').click();
    for (const [k,v] of [age, weight, height].entries()) await fields.nth(k).fill(String(v));
    const set = (name, value) => page.locator(`input[name="${name}"][value="${value}"]`).evaluate(el => el.click());
    await set('lifestyle', lifestyle);
    await set('goal', 'weight-loss');
    await set('intensity', intensity);
    await page.locator('input[type="range"]').fill(String(target));
    await page.getByRole('button', { name: /РАСЧ(ИТАТЬ|СЧИТАТЬ)/ }).click();
    await visible('ВАШИ РЕЗУЛЬТАТЫ');
  };
  state.history = [];
  const count = state.writes.length;
  await chooseLoss({ age: 75, weight: 48, height: 145, lifestyle: 'sedentary', intensity: '20', target: 45 });
  await visible('Расчёт ниже 1000 ккал');
  assert.equal(await page.getByText('975', { exact: true }).count(), 0);
  assert.equal(await button('СОХРАНИТЬ').count(), 0);
  assert.equal(state.writes.length, count);
  await button('Пересчитать с 15%').click();
  await button('СОХРАНИТЬ').click();
  await button('ИЗМЕНИТЬ ЦЕЛЬ').waitFor();
  assert.ok(state.goal.calories >= 1000);
  const presetCalories = state.goal.calories;
  await page.goto(path('nutrition'));
  await visible(String(presetCalories));
  console.log('PASS subminimum plan is not offered or written; explicit compatible preset reaches diary');

  await chooseLoss({ age: 58, weight: 140, height: 155, lifestyle: 'sedentary', intensity: '10', target: 120 });
  await visible('Соотношение БЖУ скорректировано');
  assert.equal(state.goal.calories, presetCalories);
  await button('СОХРАНИТЬ').click();
  await button('ИЗМЕНИТЬ ЦЕЛЬ').waitFor();
  assert.equal(state.goal.calories, 2129);
  assert.equal(state.goal.intensity, '10');
  assert.equal(state.goal.protein * 4 + state.goal.fat * 9 + state.goal.carbs * 4, 2129);
  console.log('PASS previously unavailable 2129 kcal plan saves at exactly the selected intensity');

  state.goal.target_weight = 45; // Existing target predates guard; should not be changed by opening the form.
  await page.reload();
  await button('ИЗМЕНИТЬ ЦЕЛЬ').click();
  for (const [k,v] of [32, 75, 175].entries()) await fields.nth(k).fill(String(v));
  for (const [name, value] of [['lifestyle', 'sedentary'], ['goal', 'weight-loss']]) {
    await page.locator(`input[name="${name}"][value="${value}"]`).evaluate(el => el.click());
  }
  const target = page.getByRole('slider', { name: 'Похудеть до, кг' });
  assert.equal(await target.getAttribute('min'), '56.7');
  assert.equal(await target.getAttribute('max'), '74.9');
  await visible('Минимум в калькуляторе для вашего роста: 56,7 кг');
  await target.press('Home');
  assert.equal(await target.inputValue(), '56.7');
  assert.equal(state.goal.target_weight, 45);
  await page.getByRole('button', { name: /РАСЧ(ИТАТЬ|СЧИТАТЬ)/ }).click();
  await visible('56.7 кг');

  // Resume a stale result created before the guard, without changing fixture data.
  const writesBeforeStaleResult = state.writes.length;
  await page.evaluate(() => {
    const saved = history.state;
    history.replaceState({ ...saved, usr: { ...saved.usr, formData: { ...saved.usr.formData, targetWeight: '45' } } }, '');
  });
  await page.reload();
  await visible('минимальный целевой вес в калькуляторе: 56,7 кг');
  assert.equal(await button('СОХРАНИТЬ').count(), 0);
  assert.equal(state.writes.length, writesBeforeStaleResult);
  assert.equal(state.goal.target_weight, 45);
  await button('Вернуться к цели').click();
  await button('ИЗМЕНИТЬ ЦЕЛЬ').click();
  await fields.nth(1).fill('55');
  await fields.nth(2).fill('175');
  assert.equal(await page.locator('input[name="goal"][value="weight-loss"]').isDisabled(), true);
  assert.equal(await target.count(), 0);
  await visible('Похудение недоступно.');
  assert.equal(state.goal.target_weight, 45);
  console.log('PASS height-specific weight floor in slider and result; underweight loss unavailable and legacy saved goal preserved');

  await chooseLoss({ age: 32, weight: 70, height: 174, lifestyle: 'moderate', intensity: '20', target: 69 });
  await visible('17 дней');
  await visible('если текущий темп сохранится');
  await button('СОХРАНИТЬ').click();
  await visible('около 17 дней');
  const duration = (Date.parse(state.goal.end_date) - Date.parse(state.goal.start_date)) / 86400000;
  assert.equal(duration, 17);
  await button('Почему так?').click();
  await visible('Примерный срок: 17 дней');
  console.log('PASS preview, saved initial date and explanation agree on 17 days');

  const warning = page.getByText('Дневная цель ниже 1000 ккал.', { exact: true });
  await page.goto(path('nutrition'));
  await visible('1854'); // A day with no logged calories must not show a warning.
  assert.equal(await warning.count(), 0);

  await page.goto(path('goal'));
  await button('НАСТРОИТЬ КБЖУ').click();
  for (const [k,v] of [[1,'100'],[2,'40'],[3,'50']]) await fields.nth(k).fill(v);
  await warning.waitFor();
  assert.equal(await fields.nth(0).inputValue(), '960');
  assert.equal(await warning.locator('..').getByRole('button').count(), 0);
  await button('СОХРАНИТЬ').click();
  await visible('Цель сохранена.');
  await warning.waitFor();
  assert.equal(state.goal.calories, 960);
  await page.reload();
  await warning.waitFor();
  await page.goto(path('nutrition'));
  await visible('960');
  await warning.waitFor();

  await page.goto(path('goal'));
  await button('НАСТРОИТЬ КБЖУ').click();
  await fields.nth(3).fill('60');
  assert.equal(await fields.nth(0).inputValue(), '1000');
  assert.equal(await page.locator('#manual-low-goal-calories').count(), 0);
  await button('СОХРАНИТЬ').click();
  await visible('Цель сохранена.');
  assert.equal(state.goal.calories, 1000);
  assert.equal(await warning.count(), 0);
  await page.goto(path('nutrition'));
  await visible('1000');
  assert.equal(await warning.count(), 0);
  console.log('PASS low manual target warns before save, after save, after reload and in diary; exact 1000 clears it');
} catch (error) {
  console.error((await page.locator('body').innerText()).slice(0, 3000));
  throw error;
} finally {
  await browser.close();
}
