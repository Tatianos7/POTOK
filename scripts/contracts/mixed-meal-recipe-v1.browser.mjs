/** Mobile Chromium + disposable database; all requests to Supabase are intercepted. */
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { installGoalWeightFixture } from '../android/goal-weight-fixture.mjs';
import { makeRecipeCaptureFixture, installRecipePilotFixture, owner } from './recipe-analyzer-capture-v1.acceptance.mjs';
import { personalRecipeRpc } from './personal-recipe-integrity-v1.acceptance.mjs';
import { installMixedMealRecipeFixture, mixedMealRecipeRpc, seedMixedMealRecipe } from './mixed-meal-recipe-v1.acceptance.mjs';

const origin=new URL(process.env.POTOK_TEST_ORIGIN ?? 'http://127.0.0.1:4667');
assert.equal(origin.hostname,'127.0.0.1');
const pages=process.env.POTOK_TEST_PAGES==='true';
const base=pages?'/POTOK':'';
const host=pages?'dtsdnhbcwpbfrhcazqkb.supabase.co':'ozidryfvhkcbtpnulakq.supabase.co';
const day=new Date().toISOString().slice(0,10);
const { PGlite } = await import(pathToFileURL(process.env.POTOK_PGLITE_MODULE).href);
const db=await makeRecipeCaptureFixture(PGlite,{hostedRecompute:true});
const runtime=process.env.POTOK_CHROMIUM_MODULE ? (await import(pathToFileURL(process.env.POTOK_CHROMIUM_MODULE).href)).default : null;
const browser=await chromium.launch(runtime
  ? {executablePath:await runtime.executablePath(),args:runtime.args}
  : {executablePath:process.env.CHROMIUM_PATH ?? '/usr/bin/chromium', args:['--no-sandbox','--disable-dev-shm-usage']});
const session=installGoalWeightFixture.toString().replace('0bdf0804-0bdf-4080-a0bf-08040bdf0804',owner);
try {
  await installMixedMealRecipeFixture(db);
  await seedMixedMealRecipe(db,day);
  if (pages) {
    await db.exec('reset role');
    await installRecipePilotFixture(db);
    await db.exec(`set role authenticated; set potok_test.pilot='${owner}'`);
  }
  const page=await browser.newPage({viewport:{width:360,height:800},timezoneId:'UTC'});
  const attemptIds=[], alerts=[], errors=[];
  page.on('pageerror', e=>errors.push(String(e)));
  page.on('dialog',async d=>{ alerts.push(d.message()); await d.accept(); });
  await page.route('**/*', route => new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort());
  await page.route(/https?:\/\/[^/]+\.supabase\.co\//,async route=>{
    const req=route.request(), url=new URL(req.url()), table=url.pathname.split('/').pop();
    const headers={'access-control-allow-origin':origin.origin,'access-control-allow-headers':'*',
      'access-control-allow-methods':'GET,POST,OPTIONS','access-control-expose-headers':'content-range'};
    if (url.hostname!==host) return route.abort();
    if (req.method()==='OPTIONS') return route.fulfill({status:204,headers});
    if (table==='recipes' && req.method()==='GET') {
      const id=url.searchParams.get('id')?.slice(3);
      const rows=id ? (await db.query('select * from public.recipes where id=$1',[id])).rows : (await db.query('select * from public.recipes')).rows;
      return route.fulfill({headers,json:rows});
    }
    if (table==='recipe_ingredients' && req.method()==='GET') return route.fulfill({headers,json:[]});
    if (table==='food_diary_entries' && req.method()==='GET') {
      const rows=(await db.query('select * from public.food_diary_entries')).rows
        .map(row=>({...row,date:typeof row.date==='string'?row.date:row.date.toISOString().slice(0,10)}));
      return route.fulfill({headers,json:rows});
    }
    const p=req.postDataJSON();
    try {
      if (table==='save_mixed_meal_recipe_v1') {
        const data=await mixedMealRecipeRpc(db,p);
        attemptIds.push(p.p_attempt_id);
        if(attemptIds.length===1)return route.abort();
        return route.fulfill({headers,json:data});
      }
      if (table==='set_personal_recipe_yield_v1') return route.fulfill({headers,json:await personalRecipeRpc(db,table,p)});
      if (table==='read_free_diary_forward_day_v1') return route.fulfill({headers,json:[]});
      if (table==='native_manual_diary_web_pilot_access_v1') return route.fulfill({headers,json:pages});
      if (table==='read_native_manual_food_diary_day_v1') {
        const r=await db.query('select public.read_native_manual_food_diary_day_v1($1) as data',[p.p_day]);
        return route.fulfill({headers,json:r.rows[0].data});
      }
    } catch (issue) { return route.fulfill({headers,status:400,json:{code:issue.code,message:issue.message}}); }
    return route.abort();
  });
  await page.addInitScript({content:`
    const network = window.fetch.bind(window);
    (${session})(${JSON.stringify(host)});
    const regular = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const req=new Request(input,init), u=new URL(req.url);
      if(u.hostname===${JSON.stringify(host)} &&
         /^\\/rest\\/v1\\/(food_diary_entries|recipes|recipe_ingredients|rpc\\/(native_manual_diary_web_pilot_access_v1|read_free_diary_forward_day_v1|save_mixed_meal_recipe_v1|set_personal_recipe_yield_v1|read_native_manual_food_diary_day_v1))$/.test(u.pathname)) return network(input,init);
      return regular(input,init);
    };
  `});
  await page.goto(origin.origin+base+'/nutrition');
  const menu=page.getByRole('button',{name:'Меню приёма пищи: обед',exact:true});
  await menu.click({timeout:15000});
  if (process.env.POTOK_TEST_MIXED_DISABLED==='true') {
    assert.equal(await page.getByRole('button',{name:'Сохранить как рецепт',exact:true}).count(),0);
    assert.equal(attemptIds.length,0);
    console.log('PASS mixed meal action disabled; no RPC while feature is off');
  } else {
    await page.getByRole('button',{name:'Сохранить как рецепт',exact:true}).click();
    await page.getByPlaceholder('Введите название рецепта').fill('Смешанный обед QA');
    const save=page.getByRole('button',{name:'Сохранить',exact:true});
    await save.click();
    await page.getByText(/Сохранение не подтверждено/).waitFor();
    assert.equal(await page.getByPlaceholder('Введите название рецепта').inputValue(),'Смешанный обед QA');
    await save.click();
    await page.getByPlaceholder('Введите название рецепта').waitFor({state:'hidden'});
    assert.equal(attemptIds.length,2);
    assert.equal(attemptIds[0],attemptIds[1]);
    assert.ok(alerts.some(message=>message.includes('сохранён')));
    const rows=(await db.query('select * from public.recipes')).rows;
    assert.equal(rows.length,1);
    await page.goto(origin.origin+base+'/nutrition/recipes');
    await page.getByText('Смешанный обед QA',{exact:true}).click({timeout:15000});
    const check = async () => {
      await page.getByText('Яблоко - 100 г',{exact:true}).waitFor();
      await page.getByText('Тестовый напиток - 200 мл',{exact:true}).waitFor();
      await page.getByText('Тестовый батончик - 0,5 порц.',{exact:true}).waitFor();
      await page.getByText('На весь рецепт: 266,5 ккал · Б 9 · Ж 11 · У 17',{exact:true}).waitFor();
    };
    await check();
    assert.equal(await page.getByText(/^На 100 г:/).count(),0);
    assert.equal(await page.getByRole('button',{name:'СОХРАНИТЬ В МЕНЮ',exact:true}).isEnabled(),false);
    await page.getByLabel('Вес готового блюда, г (необязательно)').fill('250');
    await page.getByRole('button',{name:'СОХРАНИТЬ',exact:true}).click();
    await page.getByText(/^На 100 г: 106,6 ккал/).waitFor();
    await page.reload();
    await check();
    await page.getByText(/^На 100 г: 106,6 ккал/).waitFor();
    assert.deepEqual(errors,[]);
    console.log('PASS mobile mixed meal: menu, retry without duplicate, My Recipes and reload, all units and exact measured yield');
  }
} finally { await browser.close(); await db.close(); }
