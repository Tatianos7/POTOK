import assert from 'node:assert/strict';

export function installManualFoodFixture(stagingHost) {
  const request = window.fetch.bind(window);
  const scope = 'potok-android-ci-manual-food-';
  const user = '0bdf0804-0bdf-4080-a0bf-08040bdf0804';
  const now = new Date();
  const day = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
  const read = (key) => JSON.parse(sessionStorage.getItem(scope + key) ?? '[]');
  const write = (key, value) => sessionStorage.setItem(scope + key, JSON.stringify(value));
  const fixture = {
    day, foods: () => read('foods'), diary: () => read('rows'),
    get foodPosts() { return read('foodPosts'); },
    get diaryPosts() { return read('diaryPosts')[0] ?? 0; },
    diaryEdits: 0,
    start: () => {
      Object.keys(localStorage).filter((key) => key.startsWith('potok_daily_meals_')).forEach((key) => localStorage.removeItem(key));
      sessionStorage.setItem(scope + 'active', '1');
      write('foods', []); write('rows', []); write('foodPosts', []); write('diaryPosts', []);
    },
  };
  window.__potokAndroidManualFoodFixture = fixture;
  const json = (body, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  window.fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const table = url.pathname;
    if (!sessionStorage.getItem(scope + 'active') || url.hostname !== stagingHost ||
      !['/rest/v1/foods', '/rest/v1/food_diary_entries'].includes(table)) return request(input, init);
    const eq = (key) => url.searchParams.get(key)?.replace(/^eq\./, '');
    const reply = (rows) => json(req.headers.get('accept')?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows);
    if (table.endsWith('/foods')) {
      const foods = fixture.foods();
      if (req.method === 'POST') {
        const row = await req.json();
        write('foodPosts', [...fixture.foodPosts, row.id]);
        if (!row.id || row.canonical_food_id !== row.id || row.source !== 'user' || row.created_by_user_id !== user || row.unit !== 'g') {
          return json({ message: 'Unexpected custom food payload' }, 422);
        }
        if (foods.some((food) => food.id === row.id)) return json({ code: '23505', message: 'Retry of the same product' }, 409);
        const saved = { ...row, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
        write('foods', [...foods, saved]);
        throw new TypeError('Simulated network loss after product creation');
      }
      if (req.method === 'GET') return reply(foods.filter((row) =>
        (!eq('id') || row.id === eq('id')) && (!eq('created_by_user_id') || row.created_by_user_id === eq('created_by_user_id'))));
      return json({ message: 'The product should not need a second write' }, 403);
    }
    const rows = fixture.diary();
    if (req.method === 'GET') {
      if (eq('user_id') !== user) return json({ message: 'Unexpected diary owner' }, 403);
      return reply(rows.filter((row) => (!eq('date') || row.date === eq('date'))
        && (!eq('idempotency_key') || row.idempotency_key === eq('idempotency_key'))));
    }
    if (req.method === 'POST') {
      write('diaryPosts', [fixture.diaryPosts + 1]);
      const row = await req.json();
      if (row.user_id !== user || row.meal_type !== 'snack' || row.date !== day || row.canonical_food_id !== fixture.foods()[0]?.id) {
        return json({ message: 'Wrong diary destination or product ID' }, 422);
      }
      if (fixture.diaryPosts === 1) return json({ message: 'Simulated diary rejection' }, 503);
      const inserted = { ...row, id: '61000000-6100-4000-8000-610000000001', created_at: new Date().toISOString() };
      write('rows', [inserted]);
      return reply([inserted]);
    }
    if (req.method === 'PATCH') {
      const row = await req.json();
      const saved = rows.find((item) => item.id === eq('id') && item.user_id === eq('user_id') && item.meal_type === eq('meal_type') && item.date === eq('date'));
      if (!saved || row.canonical_food_id !== saved.canonical_food_id || row.user_id !== user) return json({ message: 'Wrong diary edit scope' }, 422);
      fixture.diaryEdits++;
      const amended = { ...saved, ...row };
      write('rows', [amended]);
      return reply([amended]);
    }
    return json({ message: 'No network writes in Android CI' }, 403);
  };
}

export async function verifyManualFood({ evaluate, waitFor, go, reload, clickRecentProduct }) {
  const state = 'window.__potokAndroidManualFoodFixture';
  const text = (value) => evaluate('document.body?.innerText.includes(' + JSON.stringify(value) + ')');
  const click = (selector, label = '') => evaluate(`(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((item) =>
      !item.disabled && (!${JSON.stringify(label)} || item.textContent.trim() === ${JSON.stringify(label)}));
    if (!el) return false;
    el.click();
    return true;
  })()`);
  const input = (selector, value) => evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el || el.matches(':disabled')) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await evaluate(`${state}.start()`);
  const readRecents = () => evaluate(`JSON.parse(localStorage.getItem('recent_food_searches_0bdf0804-0bdf-4080-a0bf-08040bdf0804') ?? '[]').map(row => [row.foodId,row.weight])`);
  const previousRecents = await readRecents();
  await go('/nutrition/create-custom-product', { mealType: 'snack', selectedDate: await evaluate(`${state}.day`) });
  await waitFor('manual editor uses per 100 g', async () => await text('КБЖУ на 100 г') ||
    await evaluate(`Boolean(document.querySelector('input[name="manual-food-basis"][value="grams"]:checked'))`));
  assert.equal(await evaluate('document.querySelectorAll(\'input[name="nutritionUnit"]\').length'), 0);
  for (const [selector, value] of [
    ['input[placeholder="Введите название продукта"]', 'Тестовый батончик'],
    ['#manual-calories','400'], ['#manual-protein','10'], ['#manual-fat','16'], ['#manual-carbs','26'],
    ['input[aria-label="Порция для дневника (г)"]', '0'],
  ]) assert.equal(await input(selector, value), true);
  await waitFor('initial save action', () => click('button', 'СОХРАНИТЬ'));
  await waitFor('zero grams rejected without write', () => text('Введите вес порции в граммах'));
  assert.deepEqual(await evaluate(`${state}.foodPosts`), []);
  assert.equal(await input('input[aria-label="Порция для дневника (г)"]', '12,5'), true);
  await waitFor('submit measured portion', () => click('button', 'СОХРАНИТЬ'));
  await waitFor('diary rejection keeps editor open for retry', () => text('Не удалось подтвердить сохранение'));
  assert.equal(await evaluate(`${state}.foods().length`), 1);
  assert.equal(await evaluate(`${state}.diary().length`), 0);
  await reload();
  await waitFor('pending form and portion are restored after reload', async () =>
    await evaluate(`document.querySelector('input[aria-label="Порция для дневника (г)"]')?.value === "12.5"`) &&
    await text('Сохранение не было подтверждено'));
  await waitFor('retry same product and portion', () => click('button', 'СОХРАНИТЬ'));
  await waitFor('product saved to diary and snack opened', async () =>
    await evaluate("location.pathname === '/nutrition'") && await text('Тестовый батончик') && await text('12.5 г'));
  assert.deepEqual(await evaluate(`${state}.foodPosts.map((id) => id === ${state}.foods()[0].id)`), [true, true]);
  assert.deepEqual(await evaluate(`${state}.diary().map(r => [r.meal_type,r.weight,r.display_unit,r.calories,r.protein,r.fat,r.carbs,r.fiber])`),
    [['snack',12.5,'г',50,1.25,2,3.25,null]]);
  const newFoodId = await evaluate(`${state}.foods()[0].id`);
  assert.deepEqual(await readRecents(), [[newFoodId,12.5], ...previousRecents.filter(([id]) => id !== newFoodId)]);
  assert.equal(await evaluate('Object.keys(sessionStorage).filter(k => k.startsWith("potok:manual-food:pending:v1:")).length'),0);
  assert.equal(await click('span', 'Тестовый батончик'), true);
  await waitFor('editor restores saved amount', () => evaluate('document.querySelector(\'input[aria-label="Количество порции"]\')?.value === "12.5"'));
  assert.equal(await input('input[aria-label="Количество порции"]', '42,24'), true);
  assert.equal(await click('button', 'СОХРАНИТЬ'), true);
  await waitFor('edit reaches the database', () => evaluate(`${state}.diaryEdits === 1`));
  assert.deepEqual(await evaluate(`${state}.diary().map(r => [r.weight,r.display_amount,r.display_unit,r.calories,r.protein,r.fat,r.carbs])`),
    [[42.24,42.24,'г',168.96,4.22,6.76,10.98]]);
  await evaluate('Object.keys(localStorage).filter(k => k.startsWith("potok_daily_meals_")).forEach(k => localStorage.removeItem(k))');
  await reload();
  await waitFor('reopen diary reads the exact saved decimal portion', async () => await text('42.24 г') && await text('169'));
  await go('/nutrition/search', { mealType: 'dinner', selectedDate: await evaluate(`${state}.day`) });
  if (clickRecentProduct) {
    await clickRecentProduct('Тестовый батончик');
  } else {
    await waitFor('saved product is available through recent history without the favorites checkbox',
      () => click('span', 'Тестовый батончик'));
  }
  await waitFor('reuse form preselects the fractional recent portion', () =>
    evaluate(`document.querySelector('input[aria-label="Количество для добавления"]')?.value === "12.5"`));
  console.log('PASS: Manual food uses per-100-g data, retries one private product, and persists the edited decimal portion and macros');
}
