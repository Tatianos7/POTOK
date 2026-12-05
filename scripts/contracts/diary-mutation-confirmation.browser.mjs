/** Real mobile diary UI with in-memory PostgREST replies and a simulated camera decoder. */
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { installGoalWeightFixture } from '../android/goal-weight-fixture.mjs';

const host = 'diary-confirmation-fixture.supabase.co';
const barcode = '9900000000001';
const owner = '0bdf0804-0bdf-4080-a0bf-08040bdf0804';
const day = new Date().toISOString().slice(0, 10);
const id = n => `50000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const food = { id: id(1), canonical_food_id: id(1), source: 'core', barcode, name: 'Яблоко QA',
  calories: 75.5, protein: 2, fat: 3, carbs: 4, fiber: null };
const seed = (n, name, meal_type = 'lunch', date = day, user_id = owner) => ({
  id: id(n), canonical_food_id: food.id, date, user_id, meal_type, product_name: name,
  calories: 75.5, protein: 2, fat: 3, carbs: 4, weight: 100, base_unit: 'г', display_unit: 'г',
  display_amount: 100, idempotency_key: `test:${n}`,
});
process.env.VITE_SUPABASE_URL = 'https://' + host;
process.env.VITE_SUPABASE_ANON_KEY = 'test-fixture-only';
const server = await createServer({
  server: { host: '127.0.0.1', port: 0 },
  plugins: [{
    name: 'fixture-camera-decoder',
    enforce: 'pre',
    transform(_code, file) {
      if (!file.endsWith('/CameraBarcodeScanner.tsx')) return;
      return `export default function CameraFixture({ onScan }) {
        return <button onClick={()=>onScan('${barcode}')}>Кадр со штрих-кодом QA</button>;
      }`;
    },
  }],
});
let browser;
try {
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  const { default: runtime } = await import(pathToFileURL(process.env.POTOK_CHROMIUM_MODULE).href);
  browser = await chromium.launch({ executablePath: await runtime.executablePath(), args: runtime.args });
  const page = await browser.newPage({ viewport: { width: 360, height: 800 }, timezoneId: 'UTC' });
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const alerts = [];
  const pageErrors = [];
  page.on('dialog', async dialog => { alerts.push(dialog.message()); await dialog.accept(); });
  page.on('pageerror', error => pageErrors.push(String(error)));

  await page.addInitScript({ content: `
    (${installGoalWeightFixture.toString()})(${JSON.stringify(host)});
    const regular = window.fetch.bind(window);
    const food = ${JSON.stringify(food)};
    localStorage.setItem('potok_products_version', 'cache-1.0');
    localStorage.setItem('potok_products_russia_v1', JSON.stringify([food]));
    const test = window.diaryFixture = {
      rows: ${JSON.stringify([seed(2, 'Груша QA'), seed(3, 'Морковь QA'), seed(4, 'Другой приём QA', 'dinner'),
        seed(5, 'Другой день QA', 'lunch', '2020-06-01'), seed(6, 'Другой владелец QA', 'lunch', id(7))])},
      deletes: [], inserts: [], deleteMode: 'reject', insertMode: 'lost', pending: null,
    };
    const body = (data,status=200) => new Response(JSON.stringify(data), {status,headers:{'content-type':'application/json'}});
    const wait = () => new Promise(resolve => { test.pending = resolve; });
    window.fetch = async (input, init) => {
      const req = new Request(input, init), url = new URL(req.url);
      if (url.hostname !== ${JSON.stringify(host)}) return regular(input, init);
      if (url.pathname === '/rest/v1/foods') return body([food]);
      if (url.pathname !== '/rest/v1/food_diary_entries') return regular(input, init);
      const eq = key => url.searchParams.get(key)?.replace(/^eq\\./, '');
      const ids = url.searchParams.get('id')?.match(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/g);
      const match = row => (!ids || ids.includes(row.id))
        && ['user_id','date','meal_type','idempotency_key'].every(k => !eq(k) || eq(k) === row[k]);
      if (req.method === 'GET') return body(test.rows.filter(match));
      if (req.method === 'DELETE') {
        test.deletes.push({ ids, owner: eq('user_id'), day: eq('date'), meal: eq('meal_type') });
        if (test.deleteMode === 'reject') { await wait(); return body({ message:'Denied in fixture' },403); }
        if (test.deleteMode === 'filtered') return body([]);
        const removed = test.rows.filter(match);
        test.rows = test.rows.filter(row => !match(row));
        if (test.deleteMode === 'lost') throw new TypeError('Fixture lost the reply');
        return body(removed.map(row => ({ id: row.id })));
      }
      if (req.method === 'POST') {
        const payload = await req.json();
        test.inserts.push(payload);
        const row = { ...payload, id: ${JSON.stringify(id(10))} };
        test.rows.push(row);
        if (test.insertMode === 'lost') { await wait(); throw new TypeError('Fixture lost the reply'); }
        return body(row,201);
      }
      throw new Error('Unexpected fixture write');
    };
  `});
  await page.goto(origin + '/nutrition');
  const menu = page.getByRole('button', { name: 'Меню приёма пищи: обед', exact: true });
  const openClear = async () => {
    await menu.click();
    await page.getByRole('button', { name: 'Удалить', exact: true }).click();
    await page.getByText('Удалить приём пищи?', { exact: true }).waitFor();
  };
  const button = name => page.getByRole('button', { name, exact: true });
  await page.getByRole('button', { name: 'Развернуть', exact: true }).first().click();
  const pear = page.getByText('Груша QA', { exact: true }).first();
  const carrot = page.getByText('Морковь QA', { exact: true });
  await pear.click();
  await button('УДАЛИТЬ').click();
  await page.waitForFunction(() => !!window.diaryFixture.pending);
  assert.equal(await pear.isVisible(), true);
  await page.evaluate(() => { window.diaryFixture.pending(); window.diaryFixture.pending = null; });
  await button('УДАЛИТЬ').waitFor();
  assert.equal(await pear.isVisible(), true);
  assert.match(alerts.at(-1), /Не удалось удалить продукт/);
  await page.evaluate(() => { window.diaryFixture.deleteMode = 'filtered'; });
  await button('УДАЛИТЬ').click();
  await page.waitForFunction(() => window.diaryFixture.deletes.length === 2);
  await button('УДАЛИТЬ').waitFor();
  assert.equal(await pear.isVisible(), true);
  assert.equal(alerts.length, 2);
  await page.evaluate(() => { window.diaryFixture.deleteMode = 'ok'; });
  await button('УДАЛИТЬ').click();
  await pear.waitFor({ state: 'hidden' });
  assert.equal(await carrot.isVisible(), true);

  await openClear();
  await page.evaluate((late) => {
    window.diaryFixture.rows.push(late);
    window.diaryFixture.deleteMode = 'lost';
  }, seed(8, 'Добавлено в другом окне QA'));
  await button('Удалить').click();
  await page.getByRole('alert').filter({ hasText: 'Не удалось подтвердить удаление' }).waitFor();
  assert.equal(await carrot.isVisible(), true);
  await page.evaluate(() => { window.diaryFixture.deleteMode = 'ok'; });
  await button('Удалить').click();
  await carrot.waitFor({ state: 'hidden' });
  const cleared = await page.evaluate(() => ({ rows: window.diaryFixture.rows, deletes: window.diaryFixture.deletes }));
  assert.deepEqual(cleared.rows.map(row => row.id), [4,5,6,8].map(id));
  assert.deepEqual(cleared.deletes.slice(-2), Array(2).fill({ ids: [id(3)], owner, day, meal: 'lunch' }));

  await button('Сканировать штрих-код').click();
  await button('Сканировать через камеру').click();
  await button('Кадр со штрих-кодом QA').click();
  await page.getByText('Продукт найден', { exact: true }).waitFor();
  await button('Завтрак').click();
  await page.locator('input[type=number]').last().fill('150');
  await button('Подтвердить').click();
  await page.waitForFunction(() => !!window.diaryFixture.pending);
  assert.equal(await button('Сохраняем…').isDisabled(), true);
  assert.equal(await page.getByText('Добавлено в дневник', { exact: true }).isVisible(), false);
  await page.evaluate(() => { window.diaryFixture.pending(); window.diaryFixture.pending = null; });
  await page.getByRole('alert').filter({ hasText: 'Не удалось подтвердить сохранение' }).waitFor();
  assert.equal(await page.locator('input[type=number]').last().inputValue(), '150');
  await button('Подтвердить').click();
  await page.getByText('Добавлено в дневник', { exact: true }).waitFor();
  assert.equal(await page.getByText('Продукт найден', { exact: true }).isVisible(), false);
  const added = await page.evaluate(() => ({ rows: window.diaryFixture.rows, inserts: window.diaryFixture.inserts }));
  assert.equal(added.inserts.length, 1);
  assert.equal(added.rows.filter(row => row.id === id(10)).length, 1);
  assert.equal(added.inserts[0].calories, 113.25);
  const authCheck = await page.evaluate(async ({ otherOwner, day, target }) => {
    const { mealService } = await import('/src/services/mealService.ts');
    try {
      await mealService.removeMealEntry(otherOwner, day, 'dinner', target);
      return 'unexpected success';
    } catch (issue) {
      return issue.message;
    }
  }, { otherOwner: id(7), day, target: id(4) });
  assert.equal(authCheck, 'auth_mismatch');
  assert.equal(await page.evaluate(() => window.diaryFixture.deletes.length), cleared.deletes.length);
  assert.deepEqual(pageErrors, []);
  console.log('Mobile diary: denied single delete stays visible, lost clear reply retries safely, scan retry saves one correct portion.');
} finally {
  await browser?.close();
  await server.close();
}
