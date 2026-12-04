import { gramLedgerFixture } from './native-manual-food-diary-v1.fixture.mjs';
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
const todayParts = Object.fromEntries(new Intl.DateTimeFormat('en-CA',
  {timeZone:'Europe/Moscow',year:'numeric', month:'2-digit', day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));
const day = `${todayParts.year}-${todayParts.month}-${todayParts.day}`;
const targetDay = new Date(Date.parse(day + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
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
  await db.exec(gramLedgerFixture);
  await db.exec(await readFile(new URL('../../supabase/migration_drafts/20261203_native_manual_food_diary_v1.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../../supabase/migration_drafts/20261204_native_manual_diary_progress_v1.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../../supabase/migration_drafts/20261204_native_manual_food_diary_copy_v1.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../../supabase/migration_drafts/20261204_mixed_food_diary_copy_v1.sql', import.meta.url), 'utf8'));
  const writeGram = (row) => db.query(
    'insert into public.food_diary_entries(id,user_id,date,meal_type,canonical_food_id,product_name,weight,calories,protein,fat,carbs,fiber,display_unit,display_amount,base_unit) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)',
    [row.id,row.user_id,row.date,row.meal_type,row.canonical_food_id,row.product_name,row.weight,row.calories,row.protein,row.fat,row.carbs,row.fiber,row.display_unit,row.display_amount,row.base_unit],
  );
  await db.query("insert into public.foods values ($1,$1,'core',null)",[legacy.canonical_food_id]);
  await writeGram(legacy);
  await db.exec(`set role authenticated; set request.jwt.claim.sub = '${owner}'`);
  const page = await browser.newPage({ viewport: { width: 360, height: 800 }, timezoneId: 'Europe/Moscow' });
  const sql = {
    copy_mixed_food_diary_v1: ['select public.copy_mixed_food_diary_v1($1::date,$2::text,$3::date,$4::text,$5::uuid[],$6::text[],$7::uuid[],$8::text[],$9::text) as data',
      p => [p.p_source_day,p.p_source_meal_type,p.p_target_day,p.p_target_meal_type,p.p_gram_source_ids,p.p_gram_expected_amounts,p.p_native_source_ids,p.p_native_expected_amounts,p.p_time_zone]],
    copy_native_manual_food_diary_v1: ['select public.copy_native_manual_food_diary_v1($1::date,$2::text,$3::date,$4::text,$5::uuid[],$6::text[],$7::text) as data',
      p => [p.p_source_day,p.p_source_meal_type,p.p_target_day,p.p_target_meal_type,p.p_source_ids,p.p_expected_amounts,p.p_time_zone]],
    read_native_manual_diary_progress_v1: ['select public.read_native_manual_diary_progress_v1($1::date,$2::date) as data', p => [p.p_from,p.p_to]],
    save_native_manual_food_diary_v1: ['select public.save_native_manual_food_diary_v1($1::uuid, $2::uuid,$3::date,$4::text,$5::text,$6::text,$7::text,$8::text,$9::jsonb,$10::text,$11::text) as data',
      p => [p.p_food_id,p.p_entry_id,p.p_day,p.p_meal_type,p.p_name,p.p_basis,p.p_unit,p.p_amount,JSON.stringify(p.p_per_basis),p.p_brand,p.p_time_zone]],
    read_native_manual_food_diary_day_v1: ['select public.read_native_manual_food_diary_day_v1($1::date) as data', p => [p.p_day]],
    mutate_native_manual_food_diary_v1: ['select public.mutate_native_manual_food_diary_v1($1::date,$2::uuid,$3::text,$4::text) as data',
      p => [p.p_day,p.p_entry_id,p.p_expected_amount,p.p_amount]],
  };
  let loseSaveResponse = true;
  let loseMixedResponse = true;
  await page.route(/https?:\/\/[^/]+\.supabase\.co\//, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const key = url.pathname.split('/').pop();
    const spec = url.hostname === host && sql[key];
    const gramRead = url.hostname === host && url.pathname === '/rest/v1/food_diary_entries' &&
      (request.method() === 'GET' || request.method() === 'OPTIONS');
    if (!gramRead && (!spec || !url.pathname.startsWith('/rest/v1/rpc/'))) return route.abort();
    const headers = {
      'access-control-allow-origin': origin.origin, 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS',
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    try {
      if (gramRead) {
        const filters = url.searchParams.getAll('date');
        const wanted = d => filters.includes('eq.' + d) ||
          filters.some(x=>x.startsWith('gte.') && d >= x.slice(4)) && filters.some(x=>x.startsWith('lte.') && d <= x.slice(4));
        const grams=(await db.query('select * from public.food_diary_entries')).rows
          .map(row=>({...row, date:typeof row.date==='string'?row.date:row.date.toISOString().slice(0,10)}))
          .filter(row=>wanted(row.date));
        return route.fulfill({headers,json:grams});
      }
      const result = await db.query(spec[0], spec[1](request.postDataJSON()));
      if (key === 'save_native_manual_food_diary_v1' && loseSaveResponse) {
        loseSaveResponse = false;
        return route.abort(); // Write committed; browser may safely try the exact same request.
      }
      if (key === 'copy_mixed_food_diary_v1' && loseMixedResponse) {
        loseMixedResponse = false;
        return route.abort();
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
      if (url.hostname === ${JSON.stringify(host)} &&
          ((url.pathname.startsWith('/rest/v1/rpc/') && /_native_manual_(food_diary|diary_progress)|copy_mixed_food_diary/.test(url.pathname)) ||
           (url.pathname === '/rest/v1/food_diary_entries' && request.method === 'GET'))) return network(input, init);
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
  const copyToPreviousDay = async () => {
    await page.getByRole('button',{name:'Копировать: обед',exact:true}).click();
    const modal = page.getByRole('dialog');
    await modal.locator('input[type=date]').fill(targetDay);
    await modal.getByRole('button',{name:'Копировать',exact:true}).click();
    await expectText(page.getByRole('button',{name:'Изменить: Пробный напиток'}),'200 мл');
    await expectText(page.getByRole('button',{name:'Изменить: Пробная порция'}),'0,5 порц.');
    await expectText(page.getByLabel('Итого за день'),'191');
  };
  await copyToPreviousDay();
  await go('/nutrition', { selectedDate: day, mealType: 'lunch' });
  await expectText(page.getByLabel('Итого за день'),'291');
  await copyToPreviousDay();
  const copied = (await db.query('select public.read_native_manual_food_diary_day_v1($1::date) as data',[targetDay])).rows[0].data;
  assert.equal(copied.length,2);
  assert.deepEqual(copied.map(row=>[row.amount,row.totals.calories]).sort(),[['0.500','40.000'],['200.000','151.000']]);
  await go('/nutrition', { selectedDate: day, mealType: 'lunch' });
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
  await go('/progress/nutrition', null);
  await page.getByText('253 ккал/день',{exact:true}).first().waitFor({timeout:15000});
  await go('/nutrition', { selectedDate: day, mealType: 'lunch' });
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
  // A stale gram cache could still show a native-only meal. The server sees
  // the actual gram row and must reject whole-meal copy before writing.
  await db.exec('reset role');
  await writeGram({...legacy,id:'00000000-1000-4000-8000-100000000009',
    meal_type:'lunch',product_name:'Граммовая запись для копии'});
  await db.exec('set role authenticated');
  await page.getByRole('button',{name:'Копировать: обед',exact:true}).click();
  const mixed = page.getByRole('dialog');
  await mixed.locator('input[value=snack]').check();
  await mixed.getByRole('button',{name:'Копировать',exact:true}).click();
  await expectText(mixed.getByRole('alert'),'грамм');
  const current=(await db.query('select public.read_native_manual_food_diary_day_v1($1::date) as data',[day])).rows[0].data;
  assert.equal(current.length,1);
  await mixed.getByRole('button',{name:'Закрыть',exact:true}).click();
  await page.evaluate(() => {
    Object.keys(localStorage).filter(k=>k.startsWith('potok_daily_meals_')).forEach(k=>localStorage.removeItem(k));
  });
  await page.reload();
  await go('/nutrition', { selectedDate: day, mealType: 'lunch' });
  await fill({ name: 'Пробная порция', basis: 'PER_PORTION', amount: '0,5', kcal: '80' });
  await expectText(page.getByLabel('Итого за день'),'353');
  await page.getByRole('button',{name:'Копировать: обед',exact:true}).click();
  const combo=page.getByRole('dialog');
  await expectText(combo,'Граммовая запись для копии');
  await expectText(combo,'150 мл');
  await expectText(combo,'0,5 порц.');
  await combo.locator('input[value=snack]').check();
  await combo.getByRole('button',{name:'Копировать',exact:true}).click();
  await combo.getByRole('alert').waitFor();
  await combo.getByRole('button',{name:'Копировать',exact:true}).click();
  await expectText(page.getByLabel('Итого за день'),'607');
  const snapshot=(await db.query('select public.read_native_manual_food_diary_day_v1($1::date) as data',[day])).rows[0].data;
  assert.deepEqual(snapshot.filter(r=>r.meal_type==='snack').map(r=>[r.amount,r.totals.calories]).sort(),
    [['0.500','40.000'],['150.000','113.250']]);
  const gramCopy=(await db.query("select weight::text,calories::text from public.food_diary_entries where meal_type='snack'")).rows;
  assert.deepEqual(gramCopy,[{weight:'150.00',calories:'100.00'}]);
  console.log('PASS: mobile UI → disposable database → retry, reload, edit, delete, and atomic copy and replay, mixed day totals and Progress');
} finally { await browser.close(); await db.close(); }
