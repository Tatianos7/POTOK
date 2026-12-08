import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { installGoalWeightFixture } from '../android/goal-weight-fixture.mjs';

const origin = new URL(process.env.POTOK_TEST_ORIGIN ?? 'http://127.0.0.1:4625');
assert.equal(origin.hostname, '127.0.0.1');
const host = 'ozidryfvhkcbtpnulakq.supabase.co';
const owner = '0bdf0804-0bdf-4080-a0bf-08040bdf0804';
const day = new Date().toISOString().slice(0, 10);
const { default: runtime } = await import(pathToFileURL(process.env.POTOK_CHROMIUM_MODULE).href);
const browsers = [];
const fields = {};
let unavailable = false;
try {
  const device = async (seed = null, backupSeed = null) => {
    // Separate processes because the CI shell runs with --single-process.
    const browser = await chromium.launch({ executablePath: await runtime.executablePath(), args: runtime.args });
    browsers.push(browser);
    const page = await browser.newPage({ viewport: { width: 360, height: 800 }, timezoneId: 'UTC' });
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin.origin) return route.abort();
      if (url.pathname !== '/__metadata_test') return route.continue();
      const p = route.request().postDataJSON();
      const respond = (json, status = 200) => route.fulfill({ json, status });
      assert.equal(p.p_owner, owner);
      assert.equal(p.p_day, day);
      if (unavailable) return respond({ code: 'XX000', message: 'Fixture unavailable' }, 503);
      if (!p.p_field) return respond(fields);
      if ((fields[p.p_field]?.revision ?? 0) !== p.p_expected_revision) {
        return respond({code:'40001', message:'Revision conflict'}, 409);
      }
      fields[p.p_field] = { revision: p.p_expected_revision + 1, value: p.p_value.value };
      return respond(fields[p.p_field]);
    });
    await page.addInitScript({ content: `
      (${installGoalWeightFixture.toString()})(${JSON.stringify(host)});
      const key = 'potok_daily_meals_' + ${JSON.stringify(owner)};
      const legacy = ${JSON.stringify(seed)};
      if (legacy && !localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(legacy));
      const backupKey = 'potok_legacy_day_metadata_' + ${JSON.stringify(owner)} + '_' + ${JSON.stringify(day)};
      const backupSeed = ${JSON.stringify(backupSeed)};
      if (backupSeed && !localStorage.getItem(backupKey)) localStorage.setItem(backupKey, JSON.stringify(backupSeed));
      const regular = window.fetch.bind(window);
      window.fetch = async (input, init) => {
        const req = new Request(input, init), url = new URL(req.url);
        if (url.hostname !== ${JSON.stringify(host)}) return regular(input, init);
        if (url.pathname.includes('/rpc/potok_diary_metadata_')) {
          return regular('/__metadata_test', { method:'POST', body:await req.text() });
        }
        if (/read_(native_manual_food_diary|free_diary_forward)_day_v1$/.test(url.pathname)) {
          return new Response('[]', {headers:{'content-type':'application/json'}});
        }
        if (url.pathname.endsWith('/food_diary_entries')) {
          return new Response(JSON.stringify([{id:'b4ef3017-ef14-49b0-8ca6-19cbbe106520',user_id:${JSON.stringify(owner)},date:${JSON.stringify(day)},meal_type:'lunch',canonical_food_id:null,product_name:'Яблоко QA',weight:100,calories:75,protein:2,fat:3,carbs:4,created_at:'2026-01-01T00:00:00Z'}]), {headers:{'content-type':'application/json'}});
        }
        return regular(input, init);
      };
    ` });
    await page.goto(origin.origin + '/nutrition');
    try { await page.getByLabel('Итого за день').getByText('75', {exact:true}).waitFor({timeout:8000}); }
    catch (error) { console.error(page.url(), (await page.locator('body').innerText()).slice(0,2000)); throw error; }
    return page;
  };
  const old = {[day]: {date:day,breakfast:[],lunch:[],dinner:[],snack:[],water:3,notes:{lunch:'Заметка со старого устройства QA'}}};
  const first = await device(old);
  const note = 'Заметка со старого устройства QA';
  await first.getByText(note, {exact:true}).waitFor();
  assert.equal(fields.water?.value, 3);
  assert.equal(fields.lunch?.value, note);
  const second = await device(null, {lunch:note, dinner:"Резерв ужина QA"});
  await second.getByText('3 ст. · 0.9 л', {exact:true}).waitFor();
  await second.getByText(note, {exact:true}).click();
  await second.getByRole('button', {name:'Удалить',exact:true}).click();
  await second.getByText(note,{exact:true}).waitFor({state:'hidden'});
  const backupKey = `potok_legacy_day_metadata_${owner}_${day}`;
  assert.deepEqual(await second.evaluate(key => JSON.parse(localStorage.getItem(key)), backupKey), {dinner:"Резерв ужина QA"});
  await second.getByRole('button',{name:'Сбросить воду до нуля',exact:true}).click();
  await second.getByText('0 ст. · 0.0 л',{exact:true}).waitFor();
  assert.equal(fields.water?.value, 0);
  assert.equal(fields.lunch?.value, null);
  await first.reload();
  await first.getByText('0 ст. · 0.0 л',{exact:true}).waitFor();
  assert.equal(await first.getByText(note,{exact:true}).count(), 0);
  // A different old device may still hold nonzero/undeleted values. Its
  // unrelated cache must neither resurrect deletions nor be discarded.
  const stale = await device(old);
  await stale.getByText('0 ст. · 0.0 л',{exact:true}).waitFor();
  assert.equal(await stale.getByText(note,{exact:true}).count(), 0);
  const backup = await stale.evaluate(key => JSON.parse(localStorage.getItem(key)), `potok_legacy_day_metadata_${owner}_${day}`);
  assert.deepEqual(backup, {water:3});
  const preExisting = await device(old, {water:3,lunch:note,dinner:"Другая заметка QA"});
  assert.deepEqual(await preExisting.evaluate(key => JSON.parse(localStorage.getItem(key)), backupKey),
    {water:3,dinner:"Другая заметка QA"});
  for (const page of [second, first, stale, preExisting]) {
    const containsDeletedText = await page.evaluate(text => Object.values(localStorage).some(value => value.includes(text)), note);
    assert.equal(containsDeletedText, false);
  }
  unavailable = true;
  await first.reload();
  await first.getByText(/Не удалось синхронизировать воду и заметки/).waitFor();
  await first.getByLabel('Итого за день').getByText('75',{exact:true}).waitFor();
  assert.equal(fields.water?.value, 0);
  assert.equal(fields.lunch?.value, null);
  console.log('PASS mobile diary: legacy import, second device, reset/delete, partial outage without loss of totals');
} finally { await Promise.all(browsers.map(browser => browser.close())); }
