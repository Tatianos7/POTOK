import assert from 'node:assert/strict';

export async function verifyDiaryCopy({ evaluate, waitFor, go }) {
  const state = 'window.__potokAndroidCopyFixture';
  const text = (value) => evaluate('document.body?.innerText.includes(' + JSON.stringify(value) + ')');
  const click = (selector, label = '') => evaluate(`(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((item) =>
      !item.disabled && (!${JSON.stringify(label)} || item.textContent.trim() === ${JSON.stringify(label)}));
    if (!el) return false;
    el.click();
    return true;
  })()`);
  const yesterday = await evaluate(`${state}.sourceDate`);
  await evaluate(`${state}.seed()`);
  await go('/goals');
  await go('/nutrition', { selectedDate: yesterday, mealType: 'breakfast' });
  assert.equal(await waitFor('meal menu visible on yesterday’s breakfast', () =>
    click('button[aria-label="Меню приёма пищи: завтрак"]')), true);
  assert.equal(await waitFor('copy action visible in the meal menu', () =>
    click('button[aria-label="Копировать: завтрак"]')), true);
  await waitFor('copy dialog is open', () => text('Копировать весь приём пищи'));
  const all = 'input[type="checkbox"][aria-label="Копировать весь приём пищи"]';
  const third = 'input[type="checkbox"][aria-label="Не выбранный продукт"]';
  assert.equal(await click(all), true);
  assert.equal(await click(third), true);
  await waitFor('only two products selected', () => text('Выбрано: 2 из 3'));

  const error = 'Не удалось подтвердить копирование';
  const submit = () => click('[role="dialog"] button', 'Копировать');
  assert.equal(await submit(), true);
  await waitFor('rejection keeps dialog and selection', () => text(error));
  assert.deepEqual(await evaluate(`${state}.writes`), [2]);
  assert.equal(await evaluate(`${state}.read().length`), 4);
  assert.equal(await text('Выбрано: 2 из 3'), true);
  await evaluate(`${state}.mode = 'lose-response'`);
  assert.equal(await submit(), true);
  await waitFor('unknown response keeps selection available for retry', () => text(error));
  assert.deepEqual(await evaluate(`${state}.writes`), [2, 2]);
  assert.equal(await evaluate(`${state}.read().length`), 6);

  await evaluate(`${state}.failReadback = false`);
  assert.equal(await submit(), true);
  await waitFor('destination opened with both entries and confirmation', async () =>
    await text('Приём пищи скопирован') &&
    await text('Яблоко на завтрак') && await text('Овсянка на завтрак') &&
    !(await text('Не выбранный продукт')) && await text('Моя заметка о завтраке') && await text('Уже записанный обед'));
  assert.deepEqual(await evaluate(`${state}.writes`), [2, 2]);
  const finalRows = await evaluate(`${state}.read()`);
  const original = await evaluate(`${state}.sources`);
  assert.deepEqual(finalRows.slice(0, original.length), original, 'Source entries must be untouched');
  const signature = (row) => [row.weight, row.display_amount, row.display_unit, row.calories, row.protein, row.fat, row.carbs, row.fiber];
  assert.deepEqual(finalRows.slice(4).map(signature), original.slice(0, 2).map(signature), 'Copy must retain saved snapshots and original units');
  assert.equal(finalRows[3].product_name, 'Уже записанный обед');
  assert.equal(await evaluate(`${state}.noteWrites`), 1);
  assert.deepEqual(await evaluate(`${state}.notes().map(row => row.text)`), ['Моя заметка о завтраке', 'Моя заметка о завтраке']);
  console.log('PASS: Visible meal copy copies two selected portions and original macros, retries without duplicates, preserves source and copies note');
}
