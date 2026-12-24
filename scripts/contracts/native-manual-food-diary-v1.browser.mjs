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
const browser = await chromium.launch({ executablePath: await runtime.executablePath(), args: runtime.args.filter(arg => arg !== '--single-process') });
const pilot = process.env.POTOK_TEST_WEB_PILOT === 'true';
const forward = process.env.POTOK_TEST_FORWARD_COPY === 'true';
const editPlan = process.env.POTOK_TEST_FORWARD_QUANTITY === 'true';
if (editPlan && !forward) throw Error('Plan quantity requires forward copy');
const rollout = process.env.POTOK_TEST_FREE_ROLLOUT === 'true';
const reuseLabels = process.env.POTOK_TEST_LABEL_REUSE === 'true';
const androidAssets = process.env.POTOK_TEST_ANDROID_ASSETS === 'true';
const nativeBarcode = process.env.POTOK_TEST_NATIVE_BARCODE_V2 === 'true';
if (nativeBarcode && (!androidAssets || !rollout || !reuseLabels)) throw Error('Native barcode needs Android Free rollout and label reuse');
if (rollout && !pilot) throw Error('Free rollout requires the production contract');
const base = process.env.POTOK_TEST_PAGES === 'true' ? '/POTOK' : '';
const peerOrigin = process.env.POTOK_TEST_PEER_ORIGIN ? new URL(process.env.POTOK_TEST_PEER_ORIGIN) : null;
if (peerOrigin && (peerOrigin.hostname !== '127.0.0.1' || peerOrigin.origin === origin.origin || !rollout)) throw Error('Peer must be a separate localhost Free-rollout build');
const peerBase = process.env.POTOK_TEST_PEER_PAGES === 'true' ? '/POTOK' : '';
const peerAndroid = process.env.POTOK_TEST_PEER_ANDROID === 'true';
const pageBases = new WeakMap();
const later=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const host = pilot ? 'dtsdnhbcwpbfrhcazqkb.supabase.co' : 'ozidryfvhkcbtpnulakq.supabase.co';
const owner = '0bdf0804-0bdf-4080-a0bf-08040bdf0804';
const other = '0bdf0804-0bdf-4080-a0bf-08040bdf0805';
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
    insert into auth.users values ('${owner}'), ('${other}');`);
  await db.exec(gramLedgerFixture);
  if (pilot) {
    for (const migration of ['20261204_native_diary_reader_only_v1.sql','20261204_native_diary_web_pilot_v1.sql']) {
      await db.exec(await readFile(new URL('../../supabase/migration_drafts/' + migration, import.meta.url), 'utf8'));
    }
    await db.exec(`insert into potok_native_manual_v1.web_pilot(user_id) values ('${owner}');`);
    await assert.rejects(db.exec(`insert into potok_native_manual_v1.web_pilot(user_id) values ('${other}');`), {code:'23505'});
    if (rollout) {
      await db.exec(await readFile(new URL('../../supabase/migration_drafts/20261206_native_diary_free_rollout_v1.sql', import.meta.url), 'utf8'));
      await db.exec(`set role authenticated; set request.jwt.claim.sub = '${other}';`);
      assert.equal((await db.query('select public.native_manual_diary_web_pilot_access_v1() as a')).rows[0].a,false);
      await assert.rejects(db.exec('update potok_native_manual_v1.free_rollout set enabled=true'),{code:'42501'});
      await db.exec(`set request.jwt.claim.sub = '${owner}';`);
      assert.equal((await db.query('select public.native_manual_diary_web_pilot_access_v1() as a')).rows[0].a,true);
      // Exercise the non-enrolled account through the real mobile UI.
      await db.exec('reset role; delete from potok_native_manual_v1.web_pilot; update potok_native_manual_v1.free_rollout set enabled=true;');
    }
  } else {
    await db.exec(await readFile(new URL('../../supabase/migration_drafts/20261203_native_manual_food_diary_v1.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../../supabase/migration_drafts/20261204_native_manual_diary_progress_v1.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../../supabase/migration_drafts/20261204_native_manual_food_diary_copy_v1.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../../supabase/migration_drafts/20261204_mixed_food_diary_copy_v1.sql', import.meta.url), 'utf8'));
  }
  if (reuseLabels) await db.exec(await readFile(new URL('../../supabase/migration_drafts/20261207_native_manual_food_label_reuse_v1.sql', import.meta.url), 'utf8'));
  if (forward) await db.exec(await readFile(new URL('../../supabase/migration_drafts/20261204_free_diary_forward_copy_v1.sql', import.meta.url), 'utf8'));
  if (editPlan) {
    for (const migration of ['20261207_free_diary_forward_quantity_v1.sql','20261207_free_diary_forward_quantity_v1.acceptance.sql']) {
      await db.exec(await readFile(new URL('../../supabase/migration_drafts/' + migration, import.meta.url), 'utf8'));
    }
    console.log('PASS: isolated SQL revision, access, precision and plan invariants');
  }
  const writeGram = (row) => db.query(
    'insert into public.food_diary_entries(id,user_id,date,meal_type,canonical_food_id,product_name,weight,calories,protein,fat,carbs,fiber,display_unit,display_amount,base_unit) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)',
    [row.id,row.user_id,row.date,row.meal_type,row.canonical_food_id,row.product_name,row.weight,row.calories,row.protein,row.fat,row.carbs,row.fiber,row.display_unit,row.display_amount,row.base_unit],
  );
  await db.query("insert into public.foods values ($1,$1,'core',null)",[legacy.canonical_food_id]);
  await writeGram(legacy);
  if (nativeBarcode) {
    await db.exec(`alter table public.foods add column barcode text;
      create table auth.sessions(id uuid primary key,user_id uuid not null references auth.users(id));
      insert into auth.sessions values ('a1000000-0000-4000-8000-000000000001','${owner}'),('b1000000-0000-4000-8000-000000000002','${other}');
      create function auth.jwt() returns jsonb language sql stable as $$
        select jsonb_build_object('sub',auth.uid(),'role','authenticated','session_id',
          case when auth.uid()='${owner}' then 'a1000000-0000-4000-8000-000000000001' else 'b1000000-0000-4000-8000-000000000002' end)
      $$;`);
    await db.exec(await readFile(new URL('../../supabase/migration_drafts/20261224_native_label_barcode_v2.sql',import.meta.url),'utf8'));
    await db.exec(await readFile(new URL('../../supabase/migration_drafts/20261224_native_label_save_only_v2.sql',import.meta.url),'utf8'));
  }
  await db.exec(`set role authenticated; set request.jwt.claim.sub = '${owner}'`);
  let page;
  const sql = {
    save_native_manual_food_label_only_v2: ['select public.save_native_manual_food_label_only_v2($1::uuid,$2::text,$3::text,$4::text,$5::jsonb,$6::text) as data',
      p=>[p.p_food_id,p.p_name,p.p_brand,p.p_basis,JSON.stringify(p.p_per_basis),p.p_barcode]],
    lookup_native_manual_food_barcode_v2: ['select public.lookup_native_manual_food_barcode_v2($1::text) as data', p=>[p.p_barcode]],
    save_native_manual_food_diary_barcode_v2: ['select public.save_native_manual_food_diary_barcode_v2($1::uuid,$2::uuid,$3::date,$4::text,$5::text,$6::text,$7::text,$8::text,$9::jsonb,$10::text,$11::text,$12::text) as data',
      p=>[p.p_food_id,p.p_entry_id,p.p_day,p.p_meal_type,p.p_name,p.p_basis,p.p_unit,p.p_amount,JSON.stringify(p.p_per_basis),p.p_brand,p.p_time_zone,p.p_barcode]],
    list_native_manual_food_labels_v1: ['select public.list_native_manual_food_labels_v1($1::uuid,$2::integer) as data',
      p=>[p.p_after_id,p.p_limit]],
    reuse_native_manual_food_label_v1: ['select public.reuse_native_manual_food_label_v1($1::uuid,$2::uuid,$3::date,$4::text,$5::text,$6::text) as data',
      p=>[p.p_food_id,p.p_entry_id,p.p_day,p.p_meal_type,p.p_amount,p.p_time_zone]],

    read_free_diary_forward_day_v1: ['select public.read_free_diary_forward_day_v1($1::date) as data',p=>[p.p_day]],
    copy_free_diary_forward_meal_v1: ['select public.copy_free_diary_forward_meal_v1($1::date,$2::text,$3::date[],$4::text,$5::text[],$6::text) as data',
      p=>[p.p_day,p.p_meal,p.p_days,p.p_target,p.p_keys,p.p_zone]],
    edit_free_diary_forward_quantity_v1: ['select public.edit_free_diary_forward_quantity_v1($1::uuid,$2::date,$3::text,$4::integer,$5::text,$6::uuid) as data',
      p=>[p.p_id,p.p_day,p.p_meal,p.p_expected_revision,p.p_amount,p.p_operation_id]],
    remove_free_diary_forward_entry_v1: ['select public.remove_free_diary_forward_entry_v1($1::uuid) as data',p=>[p.p_id]],
    native_manual_diary_web_pilot_access_v1: ['select public.native_manual_diary_web_pilot_access_v1() as data', () => []],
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
  let failGateOnForm = rollout;
  const gateResponses = [];
  const reuseAttempts = [];
  let loseReuseResponse = true;
  let loseSaveResponse = true;
  const saveAttempts = [];
  let loseForwardResponse = true;
  let losePlanEditResponse = true;
  const planEdits = [];
  let unavailableForwardDay;
  let loseMixedResponse = true;
  const preparePage = async (account, pageOrigin=origin, pageBase=base, isAndroid=androidAssets) => {
    const testPage = await browser.newPage({ viewport: { width: 360, height: 800 }, timezoneId: 'Europe/Moscow' });
    pageBases.set(testPage,pageBase);
    await testPage.route(/https?:\/\/[^/]+\.supabase\.co\//, async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const key = url.pathname.split('/').pop();
      const spec = url.hostname === host && sql[key];
      const gramRead = url.hostname === host && url.pathname === '/rest/v1/food_diary_entries' &&
        (request.method() === 'GET' || request.method() === 'OPTIONS');
      if (!gramRead && (!spec || !url.pathname.startsWith('/rest/v1/rpc/'))) return route.abort();
      const headers = {
        'access-control-allow-origin': pageOrigin.origin, 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS',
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
        if (key === 'native_manual_diary_web_pilot_access_v1' && failGateOnForm && testPage.url().includes('/create-custom-product')) {
          failGateOnForm = false;
          return route.fulfill({ headers, status: 503, json: { message: 'Fixture: access check unavailable' } });
        }
        const payload = request.postDataJSON();
        if (key === 'read_free_diary_forward_day_v1' && payload?.p_day === unavailableForwardDay) {
          return route.fulfill({ headers, status: 503, json: { message: 'Fixture: plan unavailable' } });
        }
        if (key === 'save_native_manual_food_diary_v1') saveAttempts.push([payload.p_food_id, payload.p_entry_id]);
        const result = await db.query(spec[0], spec[1](payload));
        if (key === 'native_manual_diary_web_pilot_access_v1') gateResponses.push({account,value:result.rows[0].data,path:testPage.url()});
        if (key === 'edit_free_diary_forward_quantity_v1') {
          planEdits.push(payload);
          if (losePlanEditResponse) {
            losePlanEditResponse = false;
            return route.abort();
          }
        }
        if (key === 'copy_free_diary_forward_meal_v1' && loseForwardResponse) {
          loseForwardResponse = false;
          return route.abort();
        }
        if (key === 'reuse_native_manual_food_label_v1') {
          reuseAttempts.push(payload);
          if (loseReuseResponse) { loseReuseResponse = false; return route.abort(); }
        }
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
    await testPage.addInitScript({ content: `
    if (${isAndroid}) window.androidBridge = {};
    const network = window.fetch.bind(window);
    (${installGoalWeightFixture})(${JSON.stringify(host)}, ${JSON.stringify(account)});
    const regular = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      if (url.hostname === ${JSON.stringify(host)} &&
          ((url.pathname.startsWith('/rest/v1/rpc/') && /_native_manual_(food_diary|food_label|food_barcode|diary_progress)|copy_mixed_food_diary|native_manual_diary_web_pilot_access|free_diary_forward/.test(url.pathname)) ||
           (url.pathname === '/rest/v1/food_diary_entries' && request.method === 'GET'))) return network(input, init);
      return regular(input, init);
    };
  ` });
    return testPage;
  };
  page = await preparePage(owner);
  const go = (path, usr) => page.evaluate(({path,usr}) => {
    const state = {...history.state, usr, key: Math.random().toString(36), idx: (history.state?.idx??0)+1};
    history.pushState(state,'',path);
    dispatchEvent(new PopStateEvent('popstate',{state}));
  }, {path: pageBases.get(page) + path,usr});
  const expectText = (locator, string) => locator.filter({ hasText: string }).waitFor({ state: 'visible', timeout: 15_000 });
  await page.goto(origin.origin + base + '/goals');
  await page.getByText('80 кг', { exact: true }).waitFor({ timeout: 15_000 });
  if (androidAssets) assert.equal(await page.evaluate(() => window.Capacitor.getPlatform()), 'android');
  const submit = () => page.getByRole('button', { name: /^сохранить$/i }).click();
  let assertGateRetry = rollout;
  const fill = async ({ name, basis, amount, kcal }) => {
    await go('/nutrition', { selectedDate: day, mealType: 'lunch' });
    await page.getByRole('button', { name: 'ДОБАВИТЬ ПРОДУКТ', exact: true }).click();
    await page.getByRole('button', { name: 'Ввод продукта', exact: true }).click();
    if (assertGateRetry) {
      assertGateRetry = false;
      await page.getByRole('button', { name: 'Повторить проверку' }).click();
    }
    await page.getByText(basis === 'PER_100_ML' ? 'На 100 мл' : 'На 1 порцию', { exact: true }).click();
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
  await page.reload();
  await expectText(page.getByRole('alert'), 'закончить без дубля');
  assert.equal(await page.getByLabel('Объём для дневника (мл)').inputValue(),'200');
  await submit();
  await expectText(page.getByRole('button',{name:'Изменить: Пробный напиток'}),'200 мл');
  assert.deepEqual(saveAttempts,[saveAttempts[0],saveAttempts[0]]);
  assert.equal(await page.getByRole('button',{name:'Изменить: Пробный напиток'}).count(),1);
  assert.equal(await page.evaluate(() => Object.keys(sessionStorage).filter(k => k.startsWith('potok:manual-food:pending:v1:')).length),0);
  await fill({ name: 'Пробная порция', basis: 'PER_PORTION', amount: '0,5', kcal: '80' });
  await expectText(page.getByRole('button',{name:'Изменить: Пробная порция'}),'0,5 порц.');
  await expectText(page.getByLabel('Итого за день'),'291');
  if (forward) {
    unavailableForwardDay = day;
    await page.reload();
    await go('/nutrition',{selectedDate:day,mealType:'lunch'});
    const warning = page.getByRole('status').filter({ hasText:'Полные итоги временно недоступны.' });
    await warning.getByRole('button',{name:'Повторить',exact:true}).waitFor();
    await page.getByText('Старая запись',{exact:true}).waitFor({state:'visible'});
    await page.getByText('Пробный напиток',{exact:true}).waitFor({state:'visible'});
    assert.equal(await page.getByLabel('Итого за день').count(),0);
    assert.equal(await page.getByText('День пока пустой.',{exact:false}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Меню приёма пищи: обед',exact:true}).isDisabled(),true);
    assert.equal(await page.getByRole('button',{name:'Изменить: Пробный напиток',exact:true}).count(),0);
    await go('/nutrition',{selectedDate:later(day,4),mealType:'lunch'});
    await expectText(page.getByLabel('Итого по плану'),'0');
    assert.equal(await page.getByText('Старая запись',{exact:true}).count(),0);
    assert.equal(await page.getByText('Пробный напиток',{exact:true}).count(),0);
    await go('/nutrition',{selectedDate:day,mealType:'lunch'});
    await warning.waitFor();
    await page.getByText('Пробный напиток',{exact:true}).waitFor({state:'visible'});
    unavailableForwardDay = undefined;
    await warning.getByRole('button',{name:'Повторить',exact:true}).click();
    await expectText(page.getByLabel('Итого за день'),'291');
    await warning.waitFor({state:'hidden'});
    assert.equal(await page.getByRole('button',{name:'Меню приёма пищи: обед',exact:true}).isEnabled(),true);
    assert.equal(await page.getByRole('button',{name:'Изменить: Пробный напиток',exact:true}).count(),1);
    console.log('PASS: confirmed rows survive unavailable plan reads; totals and mutations wait; selected-date isolation and retry');
  }
  const openCopyMenu = async () => {
    const trigger = page.getByRole('button',{name:'Меню приёма пищи: обед',exact:true});
    const action = page.getByRole('button',{name:'Копировать: обед',exact:true});
    assert.equal(await action.count(),0);
    await trigger.click();
    assert.equal(await trigger.getAttribute('aria-expanded'),'true');
    await action.click();
    assert.equal(await trigger.getAttribute('aria-expanded'),'false');
  };
  const copyToPreviousDay = async () => {
    await openCopyMenu();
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
  await openCopyMenu();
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
  await openCopyMenu();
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
  if (forward) {
    await go('/nutrition',{selectedDate:day,mealType:'lunch'});
    await expectText(page.getByLabel('Итого за день'),'607');
    await openCopyMenu();
    const modal=page.getByRole('dialog');
    assert.equal(await modal.getByRole('checkbox',{name:'На будущие даты',exact:true}).count(),0);
    const date1=later(day,1), date2=later(day,45), dateSingle=later(day,5);
    const calendar=modal.getByLabel('Выберите дату',{exact:true});
    assert.equal(await modal.locator('input[type=date]').count(),1);
    assert.equal(await calendar.getAttribute('max'),'9999-12-31');
    await calendar.fill(dateSingle);
    const submit=()=>modal.getByRole('button',{name:'Копировать',exact:true}).click();
    // A single future date needs neither a checkbox nor the add-date button.
    await submit(); await modal.getByRole('alert').waitFor(); await submit();
    await expectText(page.getByLabel('Итого по плану'),'253');
    const one=(await db.query('select public.read_free_diary_forward_day_v1($1::date) as data',[dateSingle])).rows[0].data;
    assert.equal(one.length,3);
    await go('/nutrition',{selectedDate:day,mealType:'lunch'});
    await expectText(page.getByLabel('Итого за день'),'607');
    await openCopyMenu();
    await calendar.fill(date1);
    await modal.getByRole('button',{name:'Добавить ещё дату',exact:true}).click();
    await calendar.fill(date2);
    await expectText(modal.getByText('Дат для копирования:',{exact:false}),'2');
    await submit();
    await expectText(page.getByLabel('Итого по плану'),'253');
    for (const label of ['150 мл · 113,25 ккал','0,5 порц. · 40 ккал','150 г · 100 ккал']) {
      await page.getByText(label,{exact:true}).waitFor();
    }
    assert.equal(await page.getByText('Съела',{exact:true}).count(),0);
    const readDay=async d=>(await db.query('select public.read_free_diary_forward_day_v1($1::date) as data',[d])).rows[0].data;
    const first=await readDay(date1), second=await readDay(date2);
    const sig=rows=>rows.map(r=>[r.amount,r.unit,r.calories]).sort();
    assert.deepEqual(sig(first),[[0.5,'порц.',40],[150,'г',100],[150,'мл',113.25]]);
    assert.deepEqual(sig(first),sig(second));
    assert.equal(await page.getByLabel('Итого за день').count(),0);
    if (editPlan) {
      const edit = page.getByRole('button',{name:'Изменить в плане: Пробный напиток',exact:true});
      await edit.click();
      const planDialog = page.getByRole('dialog',{name:'Пробный напиток · План'});
      const quantity = planDialog.getByLabel('Количество в плане',{exact:true});
      assert.equal(await quantity.inputValue(),'150');
      await quantity.fill('200,5');
      await planDialog.getByRole('button',{name:'Сохранить',exact:true}).click();
      await expectText(planDialog.getByRole('alert'),'Повторите');
      assert.equal(await quantity.isDisabled(),true);
      assert.equal((await readDay(date1)).find(r=>r.unit==='мл').amount,200.5);
      await planDialog.getByRole('button',{name:'Повторить сохранение',exact:true}).click();
      await planDialog.waitFor({state:'detached'});
      assert.deepEqual(planEdits,[planEdits[0],planEdits[0]]);
      await expectText(page.getByLabel('Итого по плану'),'291');
      await page.reload();
      await go('/nutrition',{selectedDate:date1,mealType:'lunch'});
      await page.getByText('200,5 мл · 151,378 ккал',{exact:true}).waitFor();
      const revised=(await readDay(date1)).find(r=>r.unit==='мл');
      assert.deepEqual([revised.amount,revised.calories,revised.revision],[200.5,151.3775,1]);
      assert.deepEqual(sig(await readDay(date2)),sig(second));
      await go('/nutrition',{selectedDate:day,mealType:'lunch'});
      await expectText(page.getByLabel('Итого за день'),'607');
      assert.equal(await page.getByLabel('Итого по плану').count(),0);
      assert.deepEqual((await db.query('select public.read_native_manual_food_diary_day_v1($1::date) as data',[day])).rows[0].data,snapshot);
      console.log('PASS: edit a copied amount, retry same operation, reload, unchanged source and unrelated dates');
    } else {
      assert.equal(await page.getByRole('button',{name:'Изменить в плане: Пробный напиток',exact:true}).count(),0);
    }

    assert.equal((await db.query('select count(*)::int as n from public.food_diary_entries where date in ($1,$2)',[date1,date2])).rows[0].n,0);
    assert.deepEqual((await db.query('select public.read_native_manual_diary_progress_v1($1::date,$2::date) as data',[date1,date2])).rows[0].data,[]);
    await db.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '${other}';`);
    assert.deepEqual(await readDay(date1),[]);
    assert.equal((await db.query('select public.remove_free_diary_forward_entry_v1($1) as removed',[first[0].id])).rows[0].removed,false);
    await assert.rejects(db.query(sql.copy_free_diary_forward_meal_v1[0],[day,'lunch',[date1],'lunch',['g:00000000-1000-4000-8000-100000000009'],'Europe/Moscow']),{code:'P0002'});
    await db.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '${owner}';`);
    await go('/nutrition',{selectedDate:date2,mealType:'lunch'});
    await expectText(page.getByLabel('Итого по плану'),'253');
    page.once('dialog',d=>d.accept());
    await page.getByRole('button',{name:'Удалить: Пробный напиток',exact:true}).click();
    await expectText(page.getByLabel('Итого по плану'),'140');
    assert.equal((await readDay(date2)).length,2);
    assert.equal((await readDay(date1)).length,3);
    assert.deepEqual((await db.query('select public.read_native_manual_food_diary_day_v1($1::date) as data',[day])).rows[0].data,snapshot);
    if (editPlan) {
      // Simulate a plan created yesterday: after midnight it is shown beside today's facts.
      await db.exec('reset role');
      await db.query(`insert into potok_free_diary_v1.forward_entries(owner_id,source_key,day,meal,snapshot)
        values($1,'g:00000000-1000-4000-8000-100000000091',$2,'lunch',$3::jsonb)`,
        [owner,day,JSON.stringify({name:'Запланированный перекус QA',unit:'г',amount:150,calories:100,protein:4,fat:4,carbs:10})]);
      await db.exec('set role authenticated');
      await go('/nutrition',{selectedDate:day,mealType:'lunch'});
      await expectText(page.getByLabel('Итого за день'),'607');
      await expectText(page.getByLabel('Итого по плану'),'100');
      await openCopyMenu();
      await calendar.fill(targetDay);
      await expectText(modal,'Граммовая запись для копии');
      assert.equal(await modal.getByText('Запланированный перекус QA',{exact:true}).count(),0);
      await modal.getByRole('button',{name:'Закрыть',exact:true}).click();
      await db.exec('reset role');
      await db.query('delete from potok_free_diary_v1.forward_entries where owner_id=$1 and day=$2 and source_key=$3',
        [owner,day,'g:00000000-1000-4000-8000-100000000091']);
      await db.exec('set role authenticated');
      console.log('PASS: plan and fact stay separate in a mixed day and do not block factual copy');
    }
    const date3=later(day,2);
    await assert.rejects(db.query(sql.copy_free_diary_forward_meal_v1[0],[day,'lunch',[date3,date2],'lunch',
      [`n:${snapshot.find(row=>row.meal_type==='lunch'&&row.unit==='ml').id}`],'Europe/Moscow']),{code:'23505'});
    assert.deepEqual(await readDay(date3),[]);
    console.log('PASS: tomorrow and +45 days, atomic retry, unchanged grams/ml/portion/macros, access isolation and removal');
  }
  if (pilot) {
    await db.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '${other}';`);
    if (rollout) {
      assert.equal((await db.query('select public.native_manual_diary_web_pilot_access_v1() as a')).rows[0].a,true);
      assert.deepEqual((await db.query('select public.read_native_manual_food_diary_day_v1($1::date) as data',[day])).rows[0].data,[]);
      await db.exec('reset role; update potok_native_manual_v1.free_rollout set enabled=false; set role authenticated;');
    }
    assert.equal((await db.query('select public.native_manual_diary_web_pilot_access_v1() as a')).rows[0].a,false);
    assert.deepEqual((await db.query('select public.read_native_manual_food_diary_day_v1($1::date) as data',[day])).rows[0].data,[]);
    const actions = [
      ['save_native_manual_food_diary_v1', "'00000000-1000-4000-8000-100000000088','00000000-1000-4000-8000-100000000089',current_date,'lunch','Not allowed','PER_100_ML','ml','1','{}',null,'UTC'"],
      ['mutate_native_manual_food_diary_v1', "current_date,'00000000-1000-4000-8000-100000000089','1','2'"],
      ['copy_native_manual_food_diary_v1', "current_date,'lunch',current_date,'dinner',array[]::uuid[],array[]::text[],'UTC'"],
      ['copy_mixed_food_diary_v1', "current_date,'lunch',current_date,'dinner',array[]::uuid[],array[]::text[],array[]::uuid[],array[]::text[],'UTC'"],
    ];
    for (const [fn,args] of actions) {
      await assert.rejects(db.query(`select public.${fn}(${args})`), {code:'42501',message:'native_diary_pilot_unavailable'});
    }
    if (reuseLabels) {
      await assert.rejects(db.query('select public.list_native_manual_food_labels_v1()'),{code:'42501'});
      await assert.rejects(db.query('select public.reuse_native_manual_food_label_v1(null,null,null,null,null,null)'),{code:'42501'});
    }
    await db.exec('reset role; set role anon;');
    await assert.rejects(db.query('select public.native_manual_diary_web_pilot_access_v1()'),{code:'42501'});
    await db.exec(`reset role; delete from potok_native_manual_v1.web_pilot; set role authenticated; set request.jwt.claim.sub = '${owner}';`);
    assert.equal((await db.query('select public.native_manual_diary_web_pilot_access_v1() as a')).rows[0].a,false);
    await assert.rejects(db.query(`select public.${actions[0][0]}(${actions[0][1]})`), {code:'42501'});
    assert.deepEqual((await db.query('select public.read_native_manual_food_diary_day_v1($1::date) as data',[day])).rows[0].data,snapshot);
    const baselineGateResponses = gateResponses.length;
    await page.reload();
    await go('/nutrition/create-custom-product', { selectedDate: day, mealType: 'lunch' });
    await page.getByPlaceholder('Введите название продукта').waitFor();
    for (let attempt=0;attempt<50 && !gateResponses.slice(baselineGateResponses).some(r=>r.account===owner && r.value===false);attempt++) await new Promise(resolve=>setTimeout(resolve,100));
    assert.ok(gateResponses.slice(baselineGateResponses).some(r=>r.account===owner && r.value===false),'Paused gate returned false to the account UI');
    assert.equal(await page.getByRole('radio', { name: 'На 100 мл', exact: true }).count(),0);
    console.log('PASS: release gate, separate accounts, denied writes after pause, retained totals and no new controls after pause');
  }
  if (rollout) {
    await page.close();
    await db.exec(`reset role; update potok_native_manual_v1.free_rollout set enabled=true;
      set role authenticated; set request.jwt.claim.sub = '${other}';`);
    page = await preparePage(other);
    await page.goto(origin.origin + base + '/goals');
    await page.getByText('80 кг', { exact: true }).waitFor({ timeout: 15_000 });
    await fill({ name: 'Напиток второго аккаунта', basis: 'PER_100_ML', amount: '200', kcal: '75,5' });
    await expectText(page.getByRole('button', { name: 'Изменить: Напиток второго аккаунта' }), '151 ккал');
    await fill({ name: 'Порция второго аккаунта', basis: 'PER_PORTION', amount: '0,5', kcal: '80' });
    await expectText(page.getByRole('button', { name: 'Изменить: Порция второго аккаунта' }), '40 ккал');
    await page.getByRole('button',{name:'Изменить: Напиток второго аккаунта'}).click();
    await page.getByLabel('Новое количество').fill('150');
    await expectText(page.getByLabel('КБЖУ записи'), '113,25 ккал');
    await page.getByRole('dialog').getByRole('button',{name:'Сохранить',exact:true}).click();
    await expectText(page.getByLabel('Итого за день'),'153');
    await page.getByRole('button',{name:'Изменить: Порция второго аккаунта'}).click();
    await page.getByLabel('Новое количество').fill('0,75');
    await expectText(page.getByLabel('КБЖУ записи'), '60 ккал');
    await page.getByRole('dialog').getByRole('button',{name:'Сохранить',exact:true}).click();
    await expectText(page.getByLabel('Итого за день'),'173');
    assert.equal(await page.getByText('Пробный напиток',{exact:true}).count(),0);
    await go('/progress/nutrition', null);
    await page.getByText('173 ккал/день',{exact:true}).first().waitFor({timeout:15000});
    console.log('PASS: a second non-pilot account can save and edit both units, sees its own totals only');
    if (androidAssets && process.env.POTOK_TEST_ANDROID_PARITY === 'true') {
      await go('/nutrition/create-custom-product',{selectedDate:day,mealType:'lunch'});
      const section=page.getByRole('region',{name:'КБЖУ с этикетки'});
      await section.getByRole('button',{name:'Сфотографировать этикетку'}).waitFor();
      await section.getByRole('button',{name:'Выбрать из галереи'}).waitFor();
      const png=await page.evaluate(()=>{
        const canvas=document.createElement('canvas');canvas.width=1600;canvas.height=600;
        const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.fillStyle='black';ctx.font='52px Arial, sans-serif';
        ['Пищевая ценность на 100 г','Белки 10 г','Жиры 5 г','Углеводы 20 г','Энергетическая ценность 165 ккал'].forEach((line,i)=>ctx.fillText(line,40,75+i*105));
        return canvas.toDataURL('image/png').split(',')[1];
      });
      const outside=[];
      const observe=request=>{const url=new URL(request.url()); if (url.protocol.startsWith('http') && url.origin!==origin.origin && url.hostname!==host) outside.push(url.hostname);};
      page.on('request',observe);
      try {
        await section.locator('input[type="file"]:not([capture])').setInputFiles({name:'synthetic-nutrition-label.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
        await section.getByText('Черновик с фото: на 100 г',{exact:true}).waitFor({timeout:45000});
        await section.getByRole('button',{name:'Подставить в форму'}).click();
        for (const [field,value] of [['калории','165'],['белки','10'],['жиры','5'],['углеводы','20']]) assert.equal(await page.getByLabel(field,{exact:true}).inputValue(),value);
        assert.deepEqual(outside,[]);
      } finally { page.off('request',observe); }
      await go('/nutrition',{selectedDate:day,mealType:'lunch'});
      await expectText(page.getByLabel('Итого за день'),'173');
      console.log('PASS: Android-mode actual local OCR reads all four numbers from a synthetic Russian label, no external image processing, no implicit save');
    }
    // A genuinely fresh browser context with the same ordinary account must
    // receive the same persisted rows, and its update must reach the first
    // client on reload. Both contexts use the disposable Postgres backend.
    const firstDevice = page;
    await go('/nutrition',{selectedDate:day,mealType:'lunch'});
    await expectText(page.getByLabel('Итого за день'),'173');
    const beforeSync = (await db.query('select public.read_native_manual_food_diary_day_v1($1::date) as data',[day])).rows[0].data;
    page = peerOrigin ? await preparePage(other,peerOrigin,peerBase,peerAndroid) : await preparePage(other);
    await page.goto((peerOrigin?.origin ?? origin.origin) + (peerOrigin ? peerBase : base) + '/goals');
    await page.getByText('80 кг', { exact: true }).waitFor({ timeout: 15_000 });
    assert.equal(await page.evaluate(() => window.Capacitor.getPlatform()), (peerOrigin ? peerAndroid : androidAssets) ? 'android' : 'web');
    await go('/nutrition',{selectedDate:day,mealType:'lunch'});
    await expectText(page.getByRole('button',{name:'Изменить: Напиток второго аккаунта'}),'150 мл');
    await expectText(page.getByRole('button',{name:'Изменить: Порция второго аккаунта'}),'0,75 порц');
    await expectText(page.getByLabel('Итого за день'),'173');
    assert.equal(await page.getByText('Пробный напиток',{exact:true}).count(),0);
    assert.deepEqual((await db.query('select public.read_native_manual_food_diary_day_v1($1::date) as data',[day])).rows[0].data,beforeSync);
    await page.getByRole('button',{name:'Изменить: Напиток второго аккаунта'}).click();
    await page.getByLabel('Новое количество').fill('200');
    await page.getByRole('dialog').getByRole('button',{name:'Сохранить',exact:true}).click();
    await expectText(page.getByLabel('Итого за день'),'211');
    const freshDevice = page;
    page = firstDevice;
    await page.reload();
    await go('/nutrition',{selectedDate:day,mealType:'lunch'});
    await expectText(page.getByRole('button',{name:'Изменить: Напиток второго аккаунта'}),'200 мл');
    await expectText(page.getByLabel('Итого за день'),'211');
    await page.getByRole('button',{name:'Изменить: Напиток второго аккаунта'}).click();
    await page.getByLabel('Новое количество').fill('150');
    await page.getByRole('dialog').getByRole('button',{name:'Сохранить',exact:true}).click();
    await expectText(page.getByLabel('Итого за день'),'173');
    await freshDevice.reload();
    page = freshDevice;
    await go('/nutrition',{selectedDate:day,mealType:'lunch'});
    await expectText(page.getByRole('button',{name:'Изменить: Напиток второго аккаунта'}),'150 мл');
    await expectText(page.getByLabel('Итого за день'),'173');
    await firstDevice.close();
    console.log('PASS: ordinary account, two independent devices, stable rows/units and two-way synchronization after refresh' + (peerOrigin ? ' (Android and Pages assets)' : ''));
  }
  if (reuseLabels) {
    const currentLabel = rollout ? 'Напиток второго аккаунта' : 'Пробный напиток';
    const currentServing = rollout ? 'Порция второго аккаунта' : 'Пробная порция';
    const openMyProducts = async () => {
      await page.getByRole('button',{name:'ДОБАВИТЬ ПРОДУКТ',exact:true}).click();
      await page.getByRole('button',{name:'Мои продукты',exact:true}).click();
      return page.getByRole('region',{name:'Свои продукты в мл и порциях'});
    };
    await go('/nutrition',{selectedDate:day,mealType:'lunch'});
    let products = await openMyProducts();
    if (rollout) assert.equal(await products.getByText('Пробный напиток',{exact:true}).count(),0);
    await page.getByRole('group',{name:'Выберите приём пищи'}).getByRole('button',{name:'Обед',exact:true}).click();
    await products.getByRole('button',{name:new RegExp(currentLabel)}).click();
    const form = page.getByRole('region',{name:'Добавить сохранённый продукт'});
    await form.getByLabel('Количество сохранённого продукта').fill('200');
    await expectText(form.getByLabel('КБЖУ сохранённого продукта'),'151 ккал');
    await form.getByRole('button',{name:'Добавить в дневник',exact:true}).click();
    await expectText(form.getByRole('alert'),'дубля не будет');
    await page.reload();
    await go('/nutrition',{selectedDate:day,mealType:'lunch'});
    await openMyProducts();
    await expectText(form,'Незавершённое добавление');
    await form.getByRole('button',{name:'Повторить сохранение',exact:true}).click();
    await form.waitFor({state:'detached'});
    assert.deepEqual(reuseAttempts,[reuseAttempts[0],reuseAttempts[0]]);
    await page.getByRole('button',{name:'Изменить: '+currentLabel,exact:true}).filter({hasText:'200 мл'}).waitFor();
    products = await openMyProducts();
    await page.getByRole('group',{name:'Выберите приём пищи'}).getByRole('button',{name:'Обед',exact:true}).click();
    await products.getByRole('button',{name:new RegExp(currentServing)}).click();
    await form.getByLabel('Количество сохранённого продукта').fill('0,5');
    await expectText(form.getByLabel('КБЖУ сохранённого продукта'),'40 ккал');
    await form.getByRole('button',{name:'Добавить в дневник',exact:true}).click();
    await form.waitFor({state:'detached'});
    assert.notEqual(reuseAttempts[0].p_entry_id,reuseAttempts[2].p_entry_id);
    const fresh = (await db.query('select public.read_native_manual_food_diary_day_v1($1::date) as data',[day])).rows[0].data;
    assert.deepEqual([reuseAttempts[0],reuseAttempts[2]].map(a=>fresh.filter(row=>row.id===a.p_entry_id).map(row=>[row.amount,row.totals.calories,row.normalized_grams])),
      [[['200.000','151.000',null]],[['0.500','40.000',null]]]);
    console.log('PASS: My products reuse ml and portions, refresh and retry with no duplicate');
  }
  if (nativeBarcode) {
    // The two-device scenario above may finish on the separate Pages peer.
    // The v2 flag is intentionally off there, so exercise the Android build.
    await page.close();
    page = await preparePage(other,origin,base,true);
    await page.goto(origin.origin + base + '/goals');
    await page.getByText('80 кг',{exact:true}).waitFor({timeout:15000});
    assert.equal(await page.evaluate(()=>window.Capacitor.getPlatform()),'android');
    await go('/nutrition',{selectedDate:day,mealType:'lunch'});
    const openCode = async (code, directAdd = false) => {
      await page.getByRole('button',{name:'Сканировать штрих-код',exact:true}).click();
      const addButton=page.getByRole('button',{name:'Добавить свой продукт',exact:true});
      await addButton.waitFor();
      await page.getByRole('textbox',{name:'Штрих-код'}).fill('');
      assert.equal(await addButton.isDisabled(),true);
      await page.getByRole('textbox',{name:'Штрих-код'}).fill(code);
      await page.getByRole('button',{name:directAdd?'Добавить свой продукт':'Найти',exact:true}).click();
    };
    for (const [code,name,basis,amount,reuseAmount] of [
      ['0123456789012','Напиток штрихкод QA','PER_100_ML','150','200'],
      ['4601234567893','Порция штрихкод QA','PER_PORTION','0,5','0,75'],
    ]) {
      await openCode(code,true);
      await page.getByText(code,{exact:true}).waitFor();
      await page.getByText(basis==='PER_100_ML'?'На 100 мл':'На 1 порцию',{exact:true}).click();
      await page.getByPlaceholder('Введите название продукта').fill(name);
      for(const [field,value] of Object.entries({калории:'80',белки:'2',жиры:'3',углеводы:'5'})) await page.getByLabel(field,{exact:true}).fill(value);
      await page.getByLabel(basis==='PER_100_ML'?'Объём для дневника (мл)':'Количество порций для дневника').fill(amount);
      await submit();
      const savedDialog=page.getByRole('button',{name:'Потом',exact:true});
      await Promise.race([savedDialog.waitFor({timeout:15000}).catch(()=>{}), page.getByRole('button',{name:'Сканировать штрих-код',exact:true}).waitFor({timeout:15000})]);
      if(await savedDialog.isVisible()) await savedDialog.click();
      await page.getByRole('button',{name:'Сканировать штрих-код',exact:true}).waitFor();
      await openCode(code,true);
      // The direct add action must resolve the existing card instead of making a duplicate.
      await page.getByRole('button',{name:'Указать количество',exact:true}).click();
      assert.equal(await page.getByRole('button',{name:'Добавить свой продукт',exact:true}).count(),0);
      const form=page.getByRole('region',{name:'Добавить сохранённый продукт'});
      await form.getByLabel('Количество сохранённого продукта').fill(reuseAmount);
      await form.getByRole('button',{name:'Добавить в дневник',exact:true}).click();
      await form.waitFor({state:'detached'});
      const label=(await db.query('select public.lookup_native_manual_food_barcode_v2($1::text) as data',[code])).rows[0].data;
      assert.equal(label.status,'native');
      assert.equal(label.label.name,name);
      assert.equal(label.label.barcode,code);
      assert.equal(label.label.basis,basis);
      const rows=(await db.query('select public.read_native_manual_food_diary_day_v1($1::date) as data',[day])).rows[0].data.filter(r=>r.food_id===label.label.id||r.name===name);
      assert.equal(rows.length,2);
      assert.ok(rows.every(r=>r.normalized_grams===null));
    }
    console.log('PASS: Android mobile UI retains exact barcode and original ml/portion unit, repeated lookup and save without gram conversion');
    const onlyCode='4006381333931', onlyName='Личный напиток только QA '+ 'ДлинноеНазвание'.repeat(7), onlyBrand='Марка QA '+ 'ДлиннаяМарка'.repeat(7);
    const assertNativeCard = async (needsBarcode) => {
      const item=page.locator('[data-product-identity]').filter({hasText:onlyName}).last();
      for(const width of [320,390]){
        await page.setViewportSize({width,height:844});
        await item.waitFor();
        assert.equal(await item.locator('[data-product-name]').innerText(),onlyName);
        assert.equal(await item.locator('[data-product-brand]').innerText(),'Марка: '+onlyBrand);
        if(needsBarcode)assert.equal(await item.locator('[data-product-barcode]').innerText(),'Штрихкод: '+onlyCode);
        else assert.equal(await item.locator('[data-product-barcode]').count(),0);
        const overflow=await item.evaluate(el=>[...el.querySelectorAll('[data-product-name],[data-product-brand],[data-product-barcode]')].some(node=>
          node.scrollWidth>node.clientWidth+1||node.scrollHeight>node.clientHeight+1||getComputedStyle(node).webkitLineClamp!=='none'));
        assert.equal(overflow,false);
        const nutrition=item.locator('..').locator('[data-product-nutrition]');
        assert.ok(await nutrition.getByText('КБЖУ на 100 мл',{exact:true}).isVisible());
        assert.ok(await nutrition.getByText('80 ккал',{exact:true}).isVisible());
      }
    };
    await openCode(onlyCode,true);
    await page.getByText(onlyCode,{exact:true}).waitFor();
    await page.getByText('На 100 мл',{exact:true}).click();
    await page.getByPlaceholder('Введите название продукта').fill(onlyName);
    await page.locator('#manual-brand').fill(onlyBrand);
    for(const [field,value] of Object.entries({калории:'80',белки:'2',жиры:'3',углеводы:'5'}))
      await page.getByLabel(field,{exact:true}).fill(value);
    await page.getByText('Сохранить в мои продукты',{exact:true}).click();
    assert.equal(await page.locator('#manual-portion').count(),0);
    const before=(await db.query('select public.read_native_manual_food_diary_day_v1($1::date) as data',[day])).rows[0].data;
    await submit();
    const later=page.getByRole('button',{name:'Потом',exact:true});
    await Promise.race([later.waitFor({timeout:15000}).catch(()=>{}),page.getByRole('button',{name:'Сканировать штрих-код',exact:true}).waitFor({timeout:15000})]);
    if(await later.isVisible())await later.click();
    await page.getByText('Продукт сохранён в «Мои продукты», в дневник не добавлен.',{exact:true}).waitFor();
    const onlyLabel=(await db.query('select public.lookup_native_manual_food_barcode_v2($1::text) as data',[onlyCode])).rows[0].data;
    assert.equal(onlyLabel.status,'native');assert.equal(onlyLabel.label.name,onlyName);assert.equal(onlyLabel.label.brand,onlyBrand);assert.equal(onlyLabel.label.unit,'ml');
    assert.deepEqual((await db.query('select public.read_native_manual_food_diary_day_v1($1::date) as data',[day])).rows[0].data,before);
    await page.getByRole('button',{name:'ДОБАВИТЬ ПРОДУКТ',exact:true}).click();
    await page.getByRole('button',{name:'Мои продукты',exact:true}).click();
    await page.getByRole('button',{name:'Обед',exact:true}).click();
    await assertNativeCard(false);
    await page.getByRole('button',{name:new RegExp(onlyName)}).click();
    const onlyForm=page.getByRole('region',{name:'Добавить сохранённый продукт'});
    await assertNativeCard(false);
    await onlyForm.getByLabel('Количество сохранённого продукта').fill('125');
    await onlyForm.getByRole('button',{name:'Добавить в дневник',exact:true}).click();
    await onlyForm.waitFor({state:'detached'});
    const after=(await db.query('select public.read_native_manual_food_diary_day_v1($1::date) as data',[day])).rows[0].data;
    assert.equal(after.length,before.length+1);
    assert.equal(after.find(x=>x.food_id===onlyLabel.label.id).totals.calories,'100.000');
    await openCode(onlyCode,true);
    await page.getByRole('button',{name:'Указать количество',exact:true}).waitFor();
    await assertNativeCard(true);
    await page.getByRole('button',{name:'Указать количество',exact:true}).click();
    await assertNativeCard(true);
    assert.equal(await page.getByRole('button',{name:'Добавить свой продукт',exact:true}).count(),0);
    assert.deepEqual((await db.query('select public.read_native_manual_food_diary_day_v1($1::date) as data',[day])).rows[0].data,after);
    console.log('PASS: native private product saved without diary, reused by name and barcode, recorded only on explicit later addition');
  }
  console.log('PASS: mobile UI → disposable database → retry, reload, edit, delete, and atomic copy and replay, mixed day totals and Progress');
} finally { await browser.close(); await db.close(); }
