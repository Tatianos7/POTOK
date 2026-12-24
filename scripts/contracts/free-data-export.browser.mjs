import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { installGoalWeightFixture } from '../android/goal-weight-fixture.mjs';

const origin = 'https://potok-profile-extra.test';
const native = process.env.POTOK_TEST_ANDROID_PARITY === 'true';
const dir = resolve(process.env.POTOK_TEST_DIST ?? 'dist');
const mime = { '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.html': 'text/html' };
const runtime = process.env.POTOK_CHROMIUM_MODULE
  ? (await import(pathToFileURL(process.env.POTOK_CHROMIUM_MODULE).href)).default
  : null;
const browser = await chromium.launch({
  executablePath: runtime ? await runtime.executablePath() : process.env.POTOK_CHROMIUM || undefined,
  args: runtime?.args ?? ['--no-sandbox', '--disable-dev-shm-usage'],
});
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 650 }, timezoneId: 'America/Los_Angeles', serviceWorkers: 'block' });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const relative = url.pathname.replace(/^\/(?:POTOK\/)?/, '');
    const file = resolve(dir, route.request().isNavigationRequest() ? 'index.html' : relative);
    if (!file.startsWith(dir + sep)) return route.abort();
    try { await route.fulfill({ body: await readFile(file), contentType: mime[extname(file)] ?? 'application/octet-stream' }); }
    catch { await route.fulfill({ status: 404 }); }
  });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const host = 'ozidryfvhkcbtpnulakq.supabase.co';
  const owner = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
  const keys = [
  'profile', 'goals', 'food_diary', 'native_food_diary', 'native_personal_labels',
  'future_diary', 'day_water_and_notes', 'food_entry_notes', 'personal_foods',
  'favorite_products', 'favorite_recipes', 'recipes', 'recipe_ingredients', 'recipe_notes',
  'workout_days', 'workout_entries', 'planned_workouts', 'workout_day_notes', 'workout_entry_notes',
  'personal_exercises', 'measurements', 'measurement_history', 'progress_photo_metadata',
  'exercise_media_metadata', 'habits', 'habit_history', 'support_cases', 'support_messages',
];
  await page.addInitScript({ content: `
    const host = ${JSON.stringify(host)}, owner = ${JSON.stringify(owner)}, keys = ${JSON.stringify(keys)};
    (${installGoalWeightFixture.toString()})(host, owner);
    const fallback = window.fetch.bind(window);
    window.testExport = { mode: 'ready', calls: [], nativeCalls: [], document: null };
    if (${native}) {
      window.CapacitorCustomPlatform={name:'android'};
      window.Capacitor={PluginHeaders:[{name:'FreeDataDocument',methods:['choose','write','discard'].map(name=>({name,rtype:'promise'}))}],
        nativePromise:async (plugin,method,options)=>{
          if(plugin!=='FreeDataDocument') throw new Error('Unexpected plugin');
          const state=window.testExport;
          state.nativeCalls.push(method);
          if(method==='choose') {
            if(state.calls.length===0) throw new Error('Picker before data');
            if(state.mode==='cancel') return {status:'cancelled'};
            return {status:'chosen',token:'f0000000-0000-4000-8000-000000000001'};
          }
          if(method==='write') {
            state.document=JSON.parse(options.text);
            return {status:'saved',bytes:new TextEncoder().encode(options.text).length};
          }
        }};
    }
    const respond = (body,status=200) => new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
    window.fetch = async (input,init) => {
      const req = new Request(input,init), url = new URL(req.url);
      if (url.hostname !== host) return fallback(input,init);
      if (url.pathname === '/rest/v1/user_profiles') return respond({user_id:owner,first_name:'Анна',last_name:'Тест',birth_date:'1997-02-10'});
      if (url.pathname !== '/rest/v1/rpc/export_own_free_data_v1') return fallback(input,init);
      const state=window.testExport;
      state.calls.push(await req.json());
      if (state.mode === 'error') return respond({message:'Unavailable'},503);
      const sections = Object.fromEntries(keys.map(key => [key,{status:'ready',rows:[]}]));
      sections.profile.rows=[{first_name:'Анна'}];
      if(state.mode==='partial') sections.food_entry_notes={status:'unavailable',rows:[]};
      return respond({version:1,ownerId:owner,generatedAt:'2026-12-21T11:00:00Z',status:state.mode==='cancel'?'ready':state.mode,sections});
    };
  `});
  await page.goto(origin+'/profile');
  const button = page.getByRole('button',{name:'Экспорт данных Free (JSON)'});
  await button.waitFor();
  assert.ok(await button.isEnabled());
  for (const mode of ['ready','partial']) {
    await page.evaluate(mode=>window.testExport.mode=mode,mode);
    let blob;
    if (native) {
      await button.click();
      await page.getByText(mode==='ready'?'Файл сохранён в выбранном месте.':'Файл сформирован частично:',{exact:false}).first().waitFor();
      blob=await page.evaluate(()=>window.testExport.document);
    } else {
      const [download] = await Promise.all([page.waitForEvent('download'),button.click()]);
      assert.equal(download.suggestedFilename(), 'POTOK-Free-'+(mode==='partial'?'partial-':'')+'2026-12-21.json');
      blob=JSON.parse(await readFile(await download.path(),'utf8'));
    }
    assert.equal(blob.status,mode);
    assert.deepEqual(blob.sections.profile.rows,[{first_name:'Анна'}]);
    assert.ok(!JSON.stringify(blob).includes(owner));
    assert.equal(blob.scope,'supported_free_server_records');
    await page.getByText(mode==='ready'?(native?'Файл сохранён в выбранном месте.':'Файл сформирован.'):'Файл сформирован частично:',{exact:false}).first().waitFor();
  }
  await page.evaluate(()=>window.testExport.mode='error');
  await button.click();
  await page.getByText('Не удалось подготовить выгрузку.',{exact:false}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.testExport.calls),[{},{},{}]);
  if(native) {
    assert.deepEqual(await page.evaluate(()=>window.testExport.nativeCalls),['choose','write','discard','choose','write','discard']);
    await page.evaluate(()=>window.testExport.mode='cancel');await button.click();
    await page.getByText('Сохранение отменено. Данные не выгружены.').waitFor();
    assert.deepEqual(await page.evaluate(()=>window.testExport.nativeCalls),['choose','write','discard','choose','write','discard','choose']);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS '+(native?'simulated native bridge':'mobile browser')+' profile owner export download, partial, recovery error, no RPC scope parameter');
} finally { await browser.close(); }
