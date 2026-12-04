import assert from 'node:assert/strict';

// Shared by the Android WebView smoke and standalone Chromium validation.
export async function verifyDiaryBasket({ evaluate, waitFor, go, reload }) {
  const state = 'window.__potokAndroidBasketFixture';
  const text = (value) => evaluate('document.body?.innerText.includes(' + JSON.stringify(value) + ')');
  const input = (selector, value) => evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el || el.disabled) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  const click = (selector, label) => evaluate(`(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((item) =>
      !item.disabled && (!${JSON.stringify(label)} || item.textContent.trim().startsWith(${JSON.stringify(label)})));
    if (!el) return false;
    el.click();
    return true;
  })()`);

  await waitFor('authenticated food search', async () => {
    if (await evaluate("Boolean(document.querySelector('input[placeholder=\"Поиск еды\"]'))")) return true;
    if (await evaluate("location.pathname !== '/nutrition/search'")) await go('/nutrition/search');
    return false;
  });
  for (const [name, count] of [['Тестовое яблоко', 1], ['Тестовая овсянка', 2]]) {
    assert.equal(await input('input[placeholder="Поиск еды"]', name), true);
    await waitFor('search result ' + name, () => text(name));
    await waitFor('add product to basket', () => click('[data-search-results-variant="overlay"] button[aria-label="Добавить продукт"]'));
    await waitFor('basket count ' + count, () => text('Выбрано ' + count));
  }
  assert.equal(await click('button', 'Выбрано 2'), true);
  await waitFor('two product amounts', () => evaluate('document.querySelectorAll(\'input[aria-label^="Граммы для"]\').length === 2'));
  assert.equal(await input('input[aria-label="Граммы для Тестовая овсянка"]', '50'), true);
  const error = 'Не удалось подтвердить сохранение корзины';
  await waitFor('first basket save enabled', () => click('button', 'Сохранить'));
  await waitFor('basket rejection visible', () => text(error));
  assert.deepEqual(await evaluate(`${state}.writes`), [2]);
  assert.equal(await evaluate(`${state}.read().length`), 0);
  assert.equal(await evaluate('document.querySelector(\'input[aria-label="Граммы для Тестовая овсянка"]\').value'), '50');

  await evaluate(`${state}.mode = 'lose-response'`);
  await waitFor('retry enabled', () => click('button', 'Сохранить'));
  await waitFor('unknown commit status keeps basket open', () => text(error));
  assert.deepEqual(await evaluate(`${state}.writes`), [2, 2]);
  assert.equal(await evaluate(`${state}.read().length`), 2);

  await evaluate(`${state}.failReadback = false`);
  await waitFor('retry after connection recovery', () => click('button', 'Сохранить'));
  await waitFor('diary shows both saved products', async () =>
    await evaluate("location.pathname === '/nutrition'") && await text('Тестовое яблоко') && await text('Тестовая овсянка'));
  assert.deepEqual(await evaluate(`${state}.writes`), [2, 2], 'Confirmed replay must not write new rows');
  await waitFor('saved apple is mounted and clickable', () => click('span', 'Тестовое яблоко'));
  await waitFor('open portion editor', () => evaluate('Boolean(document.querySelector(\'input[placeholder="150"]\'))'));
  assert.equal(await input('input[placeholder="150"]', '125'), true);
  assert.equal(await click('button', 'СОХРАНИТЬ'), true);
  await waitFor('portion edit persisted', () => evaluate(`${state}.edits === 1`));
  assert.deepEqual(await evaluate(`${state}.read().map((r) =>
    [r.weight, r.calories, r.protein, r.fat, r.carbs, r.fiber])`), [
    [125, 75, 1.25, 2.5, 12.5, null], [50, 180, 6, 4, 30, 2.5],
  ]);
  // Reset the app's cache; only the backend fixture retains the data between page loads.
  await evaluate('Object.keys(localStorage).filter((k) => k.startsWith("potok_daily_meals_")).forEach((k) => localStorage.removeItem(k))');
  await reload();
  await waitFor('diary reads edited portions and all totals from backend', async () =>
    await text('125 г') && await text('50 г') && await evaluate(`(() => {
      const header = [...document.querySelectorAll('h3')].find((item) => item.textContent.trim() === 'ЗАВТРАК');
      const [calories, protein, fat, carbs] = [...(header?.parentElement?.parentElement?.querySelectorAll('span') ?? [])]
        .map((item) => item.textContent.trim());
      return calories === '255' && protein === '7,25' && fat === '6,50' && carbs === '43';
    })()`));
  assert.equal(await evaluate(`${state}.read().length`), 2);
  console.log('PASS: Diary basket rejects whole batch, recovers lost commit without duplicates, and reloads edited portion and macros');
}
