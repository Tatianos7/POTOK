import { gramLedgerFixture } from './native-manual-food-diary-v1.fixture.mjs';
/** Read-only Android-mode assets against the exact native write contract on disposable PostgreSQL. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { installGoalWeightFixture } from '../android/goal-weight-fixture.mjs';
import { installNativeDiaryReadFixture } from '../android/native-diary-read-scenario.mjs';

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
const defaultAndroid = process.env.POTOK_TEST_ANDROID_DEFAULT_READER === 'true';
const host = defaultAndroid ? 'dtsdnhbcwpbfrhcazqkb.supabase.co' : 'ozidryfvhkcbtpnulakq.supabase.co';
const owner = '0bdf0804-0bdf-4080-a0bf-08040bdf0804';
const todayParts = Object.fromEntries(new Intl.DateTimeFormat('en-CA',
  {timeZone:'Europe/Moscow',year:'numeric', month:'2-digit', day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));
const day = `${todayParts.year}-${todayParts.month}-${todayParts.day}`;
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
  const writeGram = (row) => db.query(
    'insert into public.food_diary_entries(id,user_id,date,meal_type,canonical_food_id,product_name,weight,calories,protein,fat,carbs,fiber,display_unit,display_amount,base_unit) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)',
    [row.id,row.user_id,row.date,row.meal_type,row.canonical_food_id,row.product_name,row.weight,row.calories,row.protein,row.fat,row.carbs,row.fiber,row.display_unit,row.display_amount,row.base_unit],
  );
  await db.query("insert into public.foods values ($1,$1,'core',null)",[legacy.canonical_food_id]);
  await writeGram(legacy);
  await db.exec(`set role authenticated; set request.jwt.claim.sub = '${owner}'`);
  const label = '{"calories":"75.500","protein":"2","fat":"3","carbs":"4","fiber":null}';
  await db.query("select public.save_native_manual_food_diary_v1($1::uuid,$2::uuid,$3::date,'lunch',$4,'PER_100_ML','ml','200',$5::jsonb)",['00000000-1000-4000-8000-100000000010','00000000-1000-4000-8000-100000000011',day,'QA native drink',label]);
  await db.query("select public.save_native_manual_food_diary_v1($1::uuid,$2::uuid,$3::date,'lunch',$4,'PER_PORTION','portion','0.5',$5::jsonb)",['00000000-1000-4000-8000-100000000020','00000000-1000-4000-8000-100000000021',day,'QA native portion',label]);
  const allNative=(await db.query('select public.read_native_manual_food_diary_day_v1($1::date) as data',[day])).rows[0].data;
  assert.equal(allNative.length,2);
  assert.equal(allNative.reduce((a,x)=>a+Number(x.totals.calories),0),188.75);
  const readerRequests=[];
  const page = await browser.newPage({ viewport: { width: 360, height: 800 }, timezoneId: 'Europe/Moscow' });
  const sql = {
    read_native_manual_diary_progress_v1: ['select public.read_native_manual_diary_progress_v1($1::date,$2::date) as data', p => [p.p_from,p.p_to]],
    read_native_manual_food_diary_day_v1: ['select public.read_native_manual_food_diary_day_v1($1::date) as data', p => [p.p_day]],
  };
  let failRead = false;
  let mutationCalls = 0;
  await page.route(/https?:\/\/[^/]+\.supabase\.co\//, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const key = url.pathname.split('/').pop(); readerRequests.push([request.method(),key]);
    const spec = url.hostname === host && sql[key];
    const gramRead = url.hostname === host && url.pathname === '/rest/v1/food_diary_entries' &&
      (request.method() === 'GET' || request.method() === 'OPTIONS');
    const nativeWrite = url.hostname === host && url.pathname.startsWith('/rest/v1/rpc/') &&
      (key === 'save_native_manual_food_diary_v1' || key === 'mutate_native_manual_food_diary_v1' || key.startsWith('copy_'));
    if (!gramRead && !nativeWrite && (!spec || !url.pathname.startsWith('/rest/v1/rpc/'))) return route.abort();
    const headers = {
      'access-control-allow-origin': origin.origin, 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS',
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    try {
      if (nativeWrite) {
        mutationCalls++;
        return route.fulfill({status:403,headers,json:{message:'No writes in reader mode'}});
      }
      if (failRead && key === 'read_native_manual_food_diary_day_v1') {
        return route.fulfill({status:503,headers,json:{message:'Fixture unavailable'}});
      }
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
      return route.fulfill({ headers, json: result.rows[0].data });
    } catch (issue) {
      return route.fulfill({ headers, status: 400, json: { code: issue.code, message: issue.message } });
    }
  });
  await page.addInitScript({ content: `
    if (${defaultAndroid}) window.androidBridge = {};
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
  if (defaultAndroid) assert.equal(await page.evaluate(() => window.Capacitor.getPlatform()), 'android');

  await go('/nutrition', { selectedDate: day, mealType: 'lunch' });
  await expectText(page.getByLabel('Итого за день'),'289');
  await page.getByText('QA native drink',{exact:true}).waitFor({timeout:15000});
  await page.getByText('QA native portion',{exact:true}).waitFor({timeout:15000});
  await page.getByText('200 мл',{exact:true}).waitFor({timeout:15000});
  await page.getByText('0,5 порц.',{exact:true}).waitFor({timeout:15000});
  assert.equal(await page.getByRole('button',{name:'Изменить: QA native drink'}).count(),0);
  await page.getByRole('button',{name:'Меню приёма пищи: обед',exact:true}).click();
  assert.equal(await page.getByRole('button',{name:'Копировать: обед',exact:true}).count(),0);
  await go('/progress/nutrition', null);
  await page.getByText('289 ккал/день',{exact:true}).first().waitFor({timeout:15000});
  assert.equal(readerRequests.some(([,r])=>r==='read_native_manual_food_diary_day_v1'),true);
  assert.equal(readerRequests.some(([,r])=>r==='read_native_manual_diary_progress_v1'),true);
  await go('/nutrition/create-custom-product',{selectedDate:day,mealType:'lunch'});
  await page.getByPlaceholder('Введите название продукта').waitFor({timeout:15000});
  assert.equal(await page.getByLabel('Основа КБЖУ').count(),0);
  failRead=true;
  await go('/nutrition',{selectedDate:day,mealType:'lunch'});
  await page.getByText('Полные итоги временно недоступны.',{exact:false}).first().waitFor({timeout:15000});
  assert.equal(await page.getByLabel('Итого за день').count(),0);
  assert.equal(mutationCalls,0);
  console.log('PASS: web-contract records in Android-mode Diary and Progress; no edits/writes; incomplete total hidden');
  if (defaultAndroid) {
    // Serve those exact assets to a normal mobile browser with no native
    // bridge; the new default must not turn on the reader there.
    const web = await browser.newPage({ viewport: { width: 360, height: 800 }, timezoneId: 'Europe/Moscow' });
    await web.route(/https?:\/\/[^/]+\.supabase\.co\//, route => route.abort());
    await web.addInitScript({ content: `
      (${installGoalWeightFixture})(${JSON.stringify(host)});
      (${installNativeDiaryReadFixture})(${JSON.stringify(host)});
    ` });
    await web.goto(origin.origin + '/goals');
    await web.getByText('80 кг', { exact: true }).waitFor({ timeout: 15_000 });
    assert.equal(await web.evaluate(() => window.Capacitor.getPlatform()), 'web');
    await web.goto(origin.origin + '/nutrition');
    await expectText(web.getByLabel('Итого за день'), '100');
    assert.equal(await web.getByText('Веб-напиток', { exact: true }).count(),0);
    assert.deepEqual(
      await web.evaluate(() => [window.__potokAndroidNativeDiaryReadFixture.dayReads,
        window.__potokAndroidNativeDiaryReadFixture.progressReads,window.__potokAndroidNativeDiaryReadFixture.mutations]),
      [0,0,0],
    );
    await web.close();
    console.log('PASS: same Android-mode assets in mobile browser without native bridge retain the existing default');
  }
} finally {
  await browser.close(); await db.close();
}
