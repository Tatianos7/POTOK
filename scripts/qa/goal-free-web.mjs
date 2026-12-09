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
  await visible('БЖУ дают 1856 ккал вместо 1670');
  assert.equal(await button('СОХРАНИТЬ').count(), 0);
  assert.equal(await button('Пересчитать с 15%').count(), 0);
  assert.equal(state.writes.length, 0);
  await button('Изменить параметры').click();
  assert.equal(await page.locator('input[type="range"]').inputValue(), '100');
  await page.getByRole('button', { name: /РАСЧ(ИТАТЬ|СЧИТАТЬ)/ }).click();
  await button('Пересчитать с 10%').click();
  await button('СОХРАНИТЬ').click();
  await button('НАСТРОИТЬ КБЖУ').waitFor();
  assert.equal(state.goal.calories, 1879);
  console.log('PASS invalid calculation blocked, form restored, compatible option explicitly saved');

  state.goal = { user_id: owner, goal_type: 'Похудение', current_weight: 70, target_weight: 65,
    start_date: '2020-01-01', bmr: 1600, tdee: 2300, gender: 'female', age: 32, height: 174, lifestyle: 'moderate',
    calories: 2000, protein: 130, fat: 60, carbs: 235, training_place: 'gym' };
  state.fail = 'weight';
  await page.reload();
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
} catch (error) {
  console.error((await page.locator('body').innerText()).slice(0, 3000));
  throw error;
} finally {
  await browser.close();
}
