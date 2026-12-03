import assert from 'node:assert/strict';

export function installDiaryFavoritesFixture(stagingHost) {
  const request = window.fetch.bind(window);
  const owner = '0bdf0804-0bdf-4080-a0bf-08040bdf0804';
  const id = (n) => '10000000-1000-4000-8000-10000000000' + n;
  const recentKey = 'recent_food_searches_' + owner;
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const date = [yesterday.getFullYear(), String(yesterday.getMonth() + 1).padStart(2, '0'), String(yesterday.getDate()).padStart(2, '0')].join('-');
  const state = {
    date, active: false, writes: [], rows: [], favoritesReads: 0,
    seed: () => {
      Object.keys(localStorage).filter((key) => key.startsWith('potok_daily_meals_')).forEach((key) => localStorage.removeItem(key));
      localStorage.setItem(recentKey, JSON.stringify([
        { foodId: id(1), foodName: 'Тестовое яблоко', weight: 125.5, lastUsedAt: yesterday.toISOString() },
        { foodId: id(3), foodName: 'Только история', weight: 200, lastUsedAt: yesterday.toISOString() },
      ]));
      state.active = true;
    },
  };
  window.__potokAndroidFavoritesFixture = state;
  const json = (body, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  window.fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const table = url.pathname;
    if (!state.active || url.hostname !== stagingHost ||
      !['/rest/v1/favorite_products', '/rest/v1/food_diary_entries'].includes(table)) return request(input, init);
    if (table.endsWith('/favorite_products')) {
      if (req.method !== 'GET' || url.searchParams.get('user_id') !== 'eq.' + owner) return json({ message: 'Unexpected favorites scope' }, 403);
      state.favoritesReads++;
      return json(['Тестовое яблоко', 'Тестовая овсянка'].map((product_name, index) => ({
        id: 'favorite-' + index, user_id: owner, product_name, canonical_food_id: id(index + 1), created_at: yesterday.toISOString(),
      })));
    }
    if (req.method === 'GET') {
      if (url.searchParams.get('user_id') !== 'eq.' + owner) return json({ message: 'Unexpected diary owner' }, 403);
      return json(state.rows.filter((row) =>
        (!url.searchParams.has('date') || url.searchParams.get('date') === 'eq.' + row.date)
        && (!url.searchParams.has('idempotency_key') || url.searchParams.get('idempotency_key').includes(row.idempotency_key))));
    }
    if (req.method === 'POST') {
      const body = await req.json();
      state.writes.push(body);
      if (!Array.isArray(body) || body.length !== 2 || body.some((row) =>
        row.user_id !== owner || row.meal_type !== 'lunch' || row.date !== date)) {
        return json({ message: 'Expected one two-row write for yesterday’s lunch' }, 422);
      }
      state.rows = body.map((row, i) => ({ ...row, id: '50000000-5000-4000-8000-50000000000' + (i + 1), created_at: yesterday.toISOString() }));
      return json(state.rows);
    }
    return json({ message: 'No network writes in Android CI' }, 403);
  };
}

export async function verifyDiaryFavorites({ evaluate, waitFor, go }) {
  const state = 'window.__potokAndroidFavoritesFixture';
  const text = (value) => evaluate('document.body?.innerText.includes(' + JSON.stringify(value) + ')');
  const click = (selector, label = '') => evaluate(`(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((item) =>
      !item.disabled && (!${JSON.stringify(label)} || item.textContent.trim().startsWith(${JSON.stringify(label)})));
    if (!el) return false;
    el.click();
    return true;
  })()`);
  const date = await evaluate(`${state}.date`);
  await evaluate(`${state}.seed()`);
  await go('/goals');
  await go('/nutrition/search', { mealType: 'lunch', selectedDate: date });
  await waitFor('favorites tab on food search', () => click('button', 'Избранное'));
  await waitFor('both real favorites, including the cold-cache favorite', async () =>
    await text('Тестовое яблоко') && await text('Тестовая овсянка'));
  assert.equal(await text('Только история'), false);
  assert.equal(await evaluate(`${state}.favoritesReads >= 1`), true);

  const search = 'input[placeholder="Поиск избранного"]';
  assert.equal(await evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(search)});
    if (!el) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 'Тест');
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`), true);
  assert.equal(await click('button[aria-label="В корзину: Тестовое яблоко"]'), true);
  await waitFor('saved favorite added immediately and marked in the same list', () =>
    evaluate('document.querySelector(\'button[aria-label="В корзине: Тестовое яблоко"]\')?.disabled'));
  assert.equal(await evaluate(`document.querySelector(${JSON.stringify(search)})?.value`), 'Тест');
  assert.equal(await click('button[aria-label="В корзину: Тестовая овсянка"]'), true);
  await waitFor('one common basket with two favorites', () => click('button', 'Выбрано 2'));
  assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('input[aria-label^="Граммы для"]'), (el) => el.value)`), ['125.5', '100']);
  assert.equal(await click('button', 'Сохранить'), true);
  await waitFor('both products in selected lunch', () => evaluate(`(() => {
    const heading = [...document.querySelectorAll('h3')].find((el) => el.textContent.trim() === 'ОБЕД');
    const meal = heading?.parentElement?.parentElement?.parentElement?.parentElement?.innerText ?? '';
    return location.pathname === '/nutrition' && meal.includes('Тестовое яблоко') && meal.includes('Тестовая овсянка');
  })()`));
  assert.deepEqual(await evaluate(`${state}.writes.map(batch => batch.map(row => [row.date, row.meal_type, row.weight, row.calories]))`),
    [[[date, 'lunch', 125.5, 75.3], [date, 'lunch', 100, 360]]]);
  console.log('PASS: Favorites use the saved list, keep search and portions, and write both selected foods to the intended meal once');
}
