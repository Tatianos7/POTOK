/** Run against a localhost mobile-mode build with the Staging-only flag enabled. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { installGoalWeightFixture } from '../android/goal-weight-fixture.mjs';

const origin = new URL(process.env.POTOK_TEST_ORIGIN ?? 'http://127.0.0.1:4625');
if (origin.hostname !== '127.0.0.1') throw Error('This fixture must use localhost');
const moduleAt = (name) => {
  if (!process.env[name]) throw Error('Missing local module: ' + name);
  return pathToFileURL(process.env[name]).href;
};
const { PGlite } = await import(moduleAt('POTOK_PGLITE_MODULE'));
const { default: runtime } = await import(moduleAt('POTOK_CHROMIUM_MODULE'));
const db = await PGlite.create();
const browser = await chromium.launch({ executablePath: await runtime.executablePath(), args: runtime.args });
const host = 'ozidryfvhkcbtpnulakq.supabase.co';
const owner = '0bdf0804-0bdf-4080-a0bf-08040bdf0804';
const day = '2025-01-15';
const legacy = {
  user_id: owner, date: day, id: '00000000-1000-4000-8000-100000000001', meal_type: 'breakfast',
  canonical_food_id: '00000000-1000-4000-8000-100000000002', product_name: 'Старая запись',
  weight: 150, calories: 100, protein: 4, fat: 4, carbs: 10, fiber: null, display_unit: 'г', display_amount: 150, base_unit: 'г',
};
try {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable
    as $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
    insert into auth.users values ('${owner}');`);
  await db.exec(await readFile(new URL('../../supabase/migration_drafts/20261203_native_manual_food_diary_v1.sql', import.meta.url), 'utf8'));
  await db.exec(`set role authenticated; set request.jwt.claim.sub = '${owner}'`);
  const page = await browser.newPage({ viewport: { width: 360, height: 800 }, timezoneId: 'Europe/Moscow' });
  const sql = {
    save_native_manual_food_diary_v1: ['select public.save_native_manual_food_diary_v1($1::uuid, $2::uuid,$3::date,$4::text,$5::text,$6::text,$7::text,$8::text,$9::jsonb,$10::text,$11::text) as data',
      p => [p.p_food_id,p.p_entry_id,p.p_day,p.p_meal_type,p.p_name,p.p_basis,p.p_unit,p.p_amount,JSON.stringify(p.p_per_basis),p.p_brand,p.p_time_zone]],
    read_native_manual_food_diary_day_v1: ['select public.read_native_manual_food_diary_day_v1($1::date) as data', p => [p.p_day]],
    mutate_native_manual_food_diary_v1: ['select public.mutate_native_manual_food_diary_v1($1::date,$2::uuid,$3::text,$4::text) as data',
      p => [p.p_day,p.p_entry_id,p.p_expected_amount,p.p_amount]],
  };
  let loseSaveResponse = true;
  await page.route(/https?:\/\/[^/]+\.supabase\.co\//, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const key = url.pathname.split('/').pop();
    const spec = url.hostname === host && sql[key];
    if (!spec || !url.pathname.startsWith('/rest/v1/rpc/')) return route.abort();
    const headers = {
      'access-control-allow-origin': origin.origin, 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS',
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    try {
      const result = await db.query(spec[0], spec[1](request.postDataJSON()));
      if (key === 'save_native_manual_food_diary_v1' && loseSaveResponse) {
        loseSaveResponse = false;
        return route.abort(); // Write committed; browser may safely try the exact same request.
      }
      return route.fulfill({ headers, json: result.rows[0].data });
    } catch (issue) {
      return route.fulfill({ headers, status: 400, json: { code: issue.code, message: issue.message } });
    }
  });
  await page.addInitScript({ content: `
    const network = window.fetch.bind(window);
    (${installGoalWeightFixture})(${JSON.stringify(host)});
    const regular = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      if (url.hostname === ${JSON.stringify(host)} && url.pathname.startsWith('/rest/v1/rpc/') &&
          /_native_manual_food_diary/.test(url.pathname)) return network(input, init);
      if (url.hostname === ${JSON.stringify(host)} && url.pathname === '/rest/v1/food_diary_entries' && request.method === 'GET') {
        return Promise.resolve(new Response(JSON.stringify(
          url.searchParams.get('date') === 'eq.' + ${JSON.stringify(day)} ? [${JSON.stringify(legacy)}] : []),
          { headers: { 'content-type': 'application/json' } }));
      }
      return regular(input, init);
    };
  ` });
  const go = (path, usr) => page.evaluate(({path,usr}) => {
    const state = {...history.state, usr, key: Math.random().toString(36), idx: (history.state?.idx??0)+1};
    history.pushState(state,'',path);
    dispatchEvent(new PopStateEvent('popstate',{state}));
  }, {path,usr});
  const expectText = (locator, string) => locator.filter({ hasText: string }).waitFor({ state: 'visible', timeout: 15_000 });
  await page.goto(origin.origin + '/goals');
  await page.getByText('80 кг', { exact: true }).waitFor({ timeout: 15_000 });
  const submit = () => page.getByRole('button', { name: /^сохранить$/i }).click();
  const fill = async ({ name, basis, amount, kcal }) => {
    await go('/nutrition/create-custom-product', { selectedDate: day, mealType: 'lunch' });
    await page.getByLabel('Основа КБЖУ').selectOption(basis);
    await page.getByPlaceholder('Введите название продукта').fill(name);
    await page.getByLabel('калории', { exact: true }).fill(kcal);
    await page.getByLabel('белки', { exact: true }).fill('2');
    await page.getByLabel('жиры', { exact: true }).fill('3');
    await page.getByLabel('углеводы', { exact: true }).fill('4');
    await page.getByLabel(basis === 'PER_100_ML' ? 'Объём для дневника (мл)' : 'Количество порций для дневника').fill(amount);
    await submit();
  };
  await fill({ name: 'Пробный напиток', basis: 'PER_100_ML', amount: '200', kcal: '75,5' });
  await expectText(page.getByRole('alert'), 'повторить без дубля');
  await submit();
  await expectText(page.getByRole('button',{name:'Изменить: Пробный напиток'}),'200 мл');
  await fill({ name: 'Пробная порция', basis: 'PER_PORTION', amount: '0,5', kcal: '80' });
  await expectText(page.getByRole('button',{name:'Изменить: Пробная порция'}),'0,5 порц.');
  await expectText(page.getByLabel('Итого за день'),'291');
  await page.reload();
  await go('/nutrition', { selectedDate: day, mealType: 'lunch' });
  await expectText(page.getByRole('button',{name:'Изменить: Пробный напиток'}),'151 ккал');
  await page.getByRole('button',{name:'Изменить: Пробный напиток'}).click();
  await page.getByLabel('Новое количество').fill('150');
  await expectText(page.getByLabel('КБЖУ записи'), '113,25 ккал');
  await page.getByRole('dialog').getByRole('button',{name:'Сохранить', exact:true}).click();
  await expectText(page.getByRole('button',{name:'Изменить: Пробный напиток'}),'150 мл');
  await expectText(page.getByLabel('Итого за день'),'253');
  await page.getByRole('button',{name:'Изменить: Пробная порция'}).click();
  await page.getByRole('button',{name:'Удалить запись'}).click();
  await page.getByRole('button',{name:'Подтвердить удаление'}).click();
  await expectText(page.getByLabel('Итого за день'),'213');
  await page.getByRole('button',{name:'Изменить: Пробная порция'}).waitFor({ state:'detached' });
  const rr = await db.query('select public.read_native_manual_food_diary_day_v1($1::date) as data', [day]);
  assert.equal(rr.rows[0].data.length, 1);
  assert.equal(rr.rows[0].data[0].amount, '150.000');
  assert.equal(rr.rows[0].data[0].normalized_grams, null);
  console.log('PASS: mobile UI → disposable database → retry, reload, edit, delete, and mixed day totals');
} finally { await browser.close(); await db.close(); }
