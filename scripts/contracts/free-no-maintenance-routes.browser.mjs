import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { installGoalWeightFixture } from '../android/goal-weight-fixture.mjs';

// Test a shipped bundle, not a local dev server. Every request is either served by
// our temporary fixture or blocked; no real user, server, or catalog is touched.
const dir = resolve(process.env.POTOK_TEST_DIST ?? 'dist');
const index = await readFile(resolve(dir, 'index.html'), 'utf8');
const base = index.includes('src="/POTOK/assets/') ? '/POTOK/' : '/';
const host = process.env.POTOK_MAINTENANCE_FIXTURE_HOST ??
  (base === '/POTOK/' ? 'dtsdnhbcwpbfrhcazqkb.supabase.co' : 'ozidryfvhkcbtpnulakq.supabase.co');
const origin = 'https://potok-maintenance.test';
const forbidden = [
  '/import-exercises', '/dev/muscle-map', 'MuscleMap Demo', 'Импортировать упражнения',
  'Начинаю импорт упражнений', 'Импорт упражнений завершен успешно',
  'seedExercises', 'checkExercisesData',
];
for (const name of await readdir(resolve(dir, 'assets'), { recursive: true })) {
  if (!name.endsWith('.js')) continue;
  const js = await readFile(resolve(dir, 'assets', name), 'utf8');
  for (const marker of forbidden) assert.ok(!js.includes(marker), `${name} contains maintenance marker ${marker}`);
}
const runtime = process.env.POTOK_CHROMIUM_MODULE ?
  (await import(pathToFileURL(process.env.POTOK_CHROMIUM_MODULE).href)).default : null;
const mime = { '.js':'application/javascript','.css':'text/css','.wasm':'application/wasm','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp' };
const browser = await chromium.launch({
  executablePath: runtime ? await runtime.executablePath() : process.env.POTOK_CHROMIUM || undefined,
  args: runtime?.args ?? ['--no-sandbox','--disable-dev-shm-usage'],
});
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 }, serviceWorkers:'block' });
  const unexpectedNetwork = [];
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) { unexpectedNetwork.push(url.hostname); return route.abort(); }
    let relative = url.pathname.slice(base.length);
    if (route.request().isNavigationRequest()) {
      // Exercise the real GitHub Pages fallback for nested direct links.
      relative = base === '/POTOK/' && relative ? '404.html' : 'index.html';
    }
    const file = resolve(dir, relative);
    if (!file.startsWith(dir + sep)) return route.abort();
    try { return await route.fulfill({ body: await readFile(file), contentType: mime[extname(file)] ?? 'application/octet-stream' }); }
    catch { return route.fulfill({ status:404 }); }
  });
  await page.addInitScript({ content:`
    const host = ${JSON.stringify(host)};
    (${installGoalWeightFixture.toString()})(host);
    const fallback = window.fetch.bind(window);
    const json = (body,status=200) => new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
    const category={id:'11111111-1111-4111-8111-111111111111',name:'Ноги',order:1};
    const exercise={id:'22222222-2222-4222-8222-222222222222',category:'Ноги',exercise_name:'Тестовый присед',muscles:['Квадрицепсы']};
    const state = window.maintenanceFixture = { categoryReads:0, available:false, writes:[], exerciseReads:0 };
    const catalogTables=['exercise_categories','exercises','muscles','exercise_muscles','exercises_full_view','exercise_definition_cards'];
    window.fetch=async (input,init)=>{
      const req=new Request(input,init), url=new URL(req.url);
      if(url.hostname===host) {
        const table=url.pathname.replace('/rest/v1/','');
        if(catalogTables.includes(table) && req.method!=='GET') {
          state.writes.push({method:req.method,table});
          return json({message:'No catalog writes permitted'},403);
        }
        if(url.pathname==='/rest/v1/rpc/get_entitlements') return json({tier:'free',flags:{}});
        if(table==='user_profiles'&&req.method==='GET') {
          const userId=JSON.parse(localStorage.getItem('sb-'+host.split('.')[0]+'-auth-token')).user.id;
          const profile={id_user:userId,user_id:userId,first_name:'Тест',is_admin:false};
          return json(req.headers.get('accept')?.includes('vnd.pgrst.object')?profile:[profile]);
        }
        if(table==='exercise_categories') {
          state.categoryReads++;
          const rows=state.available?[category]:[];
          return json(req.headers.get('accept')?.includes('vnd.pgrst.object')?rows[0]??null:rows);
        }
        if(table==='exercises_full_view') { state.exerciseReads++; return json([exercise]); }
      }
      return fallback(input,init);
    };
  `});

  for (const oldPath of ['import-exercises', 'dev/muscle-map']) {
    await page.goto(origin+base+oldPath);
    await page.waitForURL(u => u.pathname === base, {timeout:20000});
    await page.locator('#root').getByText(/ДНЕВНИК|Дневник|Трениров/).first().waitFor({timeout:20000});
    assert.equal(await page.evaluate(()=>typeof window.seedExercises), 'undefined');
    assert.equal(await page.evaluate(()=>typeof window.checkExercisesData), 'undefined');
    assert.equal(await page.getByText('MuscleMap Demo',{exact:true}).count(),0);
    assert.equal(await page.getByText('Импорт упражнений',{exact:true}).count(),0);
    assert.deepEqual(await page.evaluate(()=>window.maintenanceFixture.writes),[]);
  }
  await page.goto(origin+base+'workouts');
  await page.getByRole('heading',{name:'Дневник тренировок',exact:true}).waitFor();
  await page.getByRole('button',{name:'ДОБАВИТЬ',exact:true}).click();
  await page.getByText('Категории упражнений пока недоступны.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'МОИ УПРАЖНЕНИЯ',exact:true}).isVisible(),true);
  assert.equal(await page.getByRole('button',{name:'СОЗДАТЬ УПРАЖНЕНИЕ',exact:true}).isVisible(),true);
  assert.equal(await page.locator('a[href*="import-exercises"]').count(),0);
  await page.evaluate(()=>{window.maintenanceFixture.available=true;});
  await page.getByRole('button',{name:'Повторить загрузку',exact:true}).click();
  await page.getByRole('button',{name:'НОГИ',exact:true}).click();
  await page.getByText('Тестовый присед',{exact:true}).waitFor();
  const state=await page.evaluate(()=>window.maintenanceFixture);
  assert.ok(state.categoryReads>=3,state.categoryReads);
  assert.ok(state.exerciseReads>0,state.exerciseReads);
  assert.deepEqual(state.writes,[]);
  assert.deepEqual(unexpectedNetwork,[]);
  assert.deepEqual(errors,[]);
  console.log(`PASS ${base}: retired maintenance URLs, no catalog browser globals or mutation, read-only empty retry and standard workout exercise selection`);
} finally { await browser.close(); }
