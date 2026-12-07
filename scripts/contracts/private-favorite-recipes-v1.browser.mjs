/** Mobile Chromium plus disposable PostgreSQL. All non-local traffic is blocked or intercepted. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { installGoalWeightFixture } from '../android/goal-weight-fixture.mjs';
import { makeRecipeCaptureFixture, owner, prepareRecipeCaptureOwner } from './recipe-analyzer-capture-v1.acceptance.mjs';
import { installMixedMealRecipeFixture, mixedMealRecipeRpc, seedMixedMealRecipe, fixtureId } from './mixed-meal-recipe-v1.acceptance.mjs';

const origin=new URL(process.env.POTOK_TEST_ORIGIN ?? 'http://127.0.0.1:4667');
assert.equal(origin.hostname,'127.0.0.1');
const pages=process.env.POTOK_TEST_PAGES==='true';
const base=pages?'/POTOK':'';
const host=pages?'dtsdnhbcwpbfrhcazqkb.supabase.co':'ozidryfvhkcbtpnulakq.supabase.co';
const day=new Date().toISOString().slice(0,10);
const { PGlite } = await import(pathToFileURL(process.env.POTOK_PGLITE_MODULE).href);
const runtime=(await import(pathToFileURL(process.env.POTOK_CHROMIUM_MODULE).href)).default;
const db=await makeRecipeCaptureFixture(PGlite,{hostedRecompute:true});
const browser=await chromium.launch({executablePath:await runtime.executablePath(),args:runtime.args});
const session=installGoalWeightFixture.toString().replace('0bdf0804-0bdf-4080-a0bf-08040bdf0804',owner);
const migration=await readFile(new URL('../../supabase/migration_drafts/20261207_private_favorite_recipes_v1.sql',import.meta.url),'utf8');

try {
  await installMixedMealRecipeFixture(db);
  await seedMixedMealRecipe(db,day);
  const recipe=await mixedMealRecipeRpc(db,{p_attempt_id:fixtureId(611),p_name:'Смешанный обед QA',p_day:day,p_meal_type:'lunch',
    p_gram_ids:[fixtureId(601)],p_gram_amounts:[100],
    p_native_ids:[fixtureId(602),fixtureId(604)],p_native_amounts:['200','0.5']});
  await db.exec('reset role');
  await db.exec(migration);
  await db.exec(migration);
  await db.exec('set role anon');
  await assert.rejects(db.exec('select * from public.favorite_recipes'),{code:'42501'});
  await db.exec('reset role');
  const other=fixtureId(100000000002);
  await prepareRecipeCaptureOwner(db,other);
  const add= (id) => db.query('insert into public.favorite_recipes(user_id,recipe_id) values(auth.uid(),$1) on conflict(user_id,recipe_id) do nothing',[id]);
  const count=async()=> (await db.query('select count(*)::int as n from public.favorite_recipes')).rows[0].n;
  await assert.rejects(add(recipe.id),{code:'42501'});
  await prepareRecipeCaptureOwner(db,owner);

  const page=await browser.newPage({viewport:{width:360,height:800},timezoneId:'UTC'});
  const errors=[];
  let failAddAfterCommit=true, failRemove=true, missing=false;
  page.on('pageerror', e=>errors.push(String(e)));
  await page.route('**/*', route => new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort());
  await page.route(/https?:\/\/[^/]+\.supabase\.co\//,async route=>{
    const req=route.request(), url=new URL(req.url()), table=url.pathname.split('/').pop();
    const headers={'access-control-allow-origin':origin.origin,'access-control-allow-headers':'*',
      'access-control-allow-methods':'GET,POST,DELETE,OPTIONS','access-control-expose-headers':'content-range'};
    if (url.hostname!==host) return route.abort();
    if (req.method()==='OPTIONS') return route.fulfill({status:204,headers});
    if (table==='favorite_recipes') {
      if (missing) return route.fulfill({headers,status:404,json:{code:'PGRST205',message:'Missing favorite_recipes'}});
      const filter=url.searchParams.get('recipe_id')?.slice(3);
      if (req.method()==='GET') {
        const {rows}=filter
          ? await db.query('select recipe_id from public.favorite_recipes where recipe_id=$1',[filter])
          : await db.query('select recipe_id from public.favorite_recipes');
        return route.fulfill({headers,json:rows});
      }
      if (req.method()==='POST') {
        assert.match(req.headers().prefer,/resolution=ignore-duplicates/);
        const row=req.postDataJSON();
        assert.equal(row.user_id,owner);
        await add(row.recipe_id);
        if (failAddAfterCommit) { failAddAfterCommit=false; return route.abort(); }
        return route.fulfill({headers,status:201,json:[]});
      }
      if (req.method()==='DELETE') {
        assert.equal(url.searchParams.get('user_id'),'eq.'+owner);
        if(failRemove) { failRemove=false; return route.fulfill({headers,status:400,json:{code:'fixture_reject',message:'fixture'}}); }
        await db.query('delete from public.favorite_recipes where recipe_id=$1',[filter]);
        return route.fulfill({headers,status:200,json:[]});
      }
    }
    if (table==='recipes' && req.method()==='GET') {
      const id=url.searchParams.get('id');
      const ids=id?.match(/^in\.\((.*)\)$/)?.[1]?.split(',');
      const rows=ids ? (await db.query('select * from public.recipes where id=any($1::uuid[])',[ids])).rows
        : id ? (await db.query('select * from public.recipes where id=$1',[id.slice(3)])).rows
          : (await db.query('select * from public.recipes')).rows;
      return route.fulfill({headers,json:rows});
    }
    if (table==='recipe_ingredients' && req.method()==='GET') return route.fulfill({headers,json:[]});
    return route.abort();
  });
  await page.addInitScript({content:`
    const network = window.fetch.bind(window);
    (${session})(${JSON.stringify(host)});
    const regular = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const req=new Request(input,init), u=new URL(req.url);
      if(u.hostname===${JSON.stringify(host)} &&
         /^\\/rest\\/v1\\/(recipes|recipe_ingredients|favorite_recipes)$/.test(u.pathname)) return network(input,init);
      return regular(input,init);
    };
  `});
  const listUrl=origin.origin+base+'/nutrition/recipes';
  const fave=page.getByRole('button',{name:'ИЗБРАННЫЕ',exact:true});
  const card=page.getByText('Смешанный обед QA',{exact:true});
  const addButton=page.getByRole('button',{name:'Добавить рецепт в избранные',exact:true});
  const removeButton=page.getByRole('button',{name:'Убрать рецепт из избранных',exact:true});
  const writeError=page.getByText(/Не удалось подтвердить отметку/);
  const empty=page.getByText(/Пока нет избранных рецептов/);
  await page.goto(listUrl);
  await fave.click();
  await empty.waitFor();
  await page.getByRole('button',{name:'МОИ РЕЦЕПТЫ',exact:true}).click();
  await card.click({timeout:15000});
  await addButton.click();
  await writeError.waitFor();
  assert.equal(await addButton.getAttribute('aria-pressed'),'false');
  assert.equal(await count(),1);
  await addButton.click();
  await removeButton.waitFor();
  assert.equal(await removeButton.getAttribute('aria-pressed'),'true');
  assert.equal(await count(),1);
  await page.goto(listUrl+'?tab=favorites');
  await card.waitFor();
  await page.reload();
  await card.click({timeout:15000});
  await page.getByText('Тестовый напиток - 200 мл',{exact:true}).waitFor();
  await page.getByText('На весь рецепт: 266,5 ккал · Б 9 · Ж 11 · У 17',{exact:true}).waitFor();
  await removeButton.click();
  await writeError.waitFor();
  assert.equal(await removeButton.getAttribute('aria-pressed'),'true');
  assert.equal(await count(),1);
  await removeButton.click();
  await addButton.waitFor();
  assert.equal(await count(),0);
  await page.getByRole('button',{name:'Закрыть',exact:true}).click();
  await empty.waitFor();
  assert.match(page.url(),/tab=favorites/);
  await page.getByRole('button',{name:'МОИ РЕЦЕПТЫ',exact:true}).click();
  await card.waitFor();
  missing=true;
  await fave.click();
  await page.getByText('Не удалось загрузить избранные рецепты.',{exact:true}).waitFor();
  assert.equal(await empty.count(),0);
  missing=false;
  await page.getByRole('button',{name:'Повторить',exact:true}).click();
  await empty.waitFor();
  await add(recipe.id);
  await prepareRecipeCaptureOwner(db,other);
  assert.equal(await count(),0);
  assert.equal((await db.query('delete from public.favorite_recipes where recipe_id=$1 returning id',[recipe.id])).rows.length,0);
  await prepareRecipeCaptureOwner(db,owner);
  assert.equal(await count(),1);
  assert.deepEqual(errors,[]);
  console.log('PASS favorite recipes: add, lost reply and no duplicate, reopen after refresh, remove/no recipe deletion, unavailable != empty and private by owner');
} finally { await browser.close(); await db.close(); }
