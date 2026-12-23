/** Browser + disposable PostgreSQL recipe capture. Never sends requests to hosted databases. */
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { installPersonalRecipeFixture, personalRecipeRpc } from './personal-recipe-integrity-v1.acceptance.mjs';
import { installGoalWeightFixture } from '../android/goal-weight-fixture.mjs';
import { makeRecipeCaptureFixture, runRecipeCapture, prepareRecipeCaptureOwner, installRecipePilotFixture, owner, day as targetDay, firstIngredient } from './recipe-analyzer-capture-v1.acceptance.mjs';

const origin=new URL(process.env.POTOK_TEST_ORIGIN ?? 'http://127.0.0.1:4659');
assert.equal(origin.hostname,'127.0.0.1');
const pages=process.env.POTOK_TEST_PAGES==='true';
const android=process.env.POTOK_TEST_ANDROID_PARITY==='true';
if (pages && android) throw Error('Android capture test requires a mobile-mode staging build');
const base=pages?'/POTOK':'';
const host=pages?'dtsdnhbcwpbfrhcazqkb.supabase.co':'ozidryfvhkcbtpnulakq.supabase.co';
const expectedTotal=pages?'113':'264';
const day=new Date().toISOString().slice(0,10);
const { PGlite } = await import(pathToFileURL(process.env.POTOK_PGLITE_MODULE).href);
const { default: runtime } = await import(pathToFileURL(process.env.POTOK_CHROMIUM_MODULE).href);
const db=await makeRecipeCaptureFixture(PGlite,{hostedRecompute:true});
const browser=await chromium.launch({executablePath:await runtime.executablePath(),args:runtime.args});
const qaFoods = [
        {id:firstIngredient.canonical_food_id,name:'Яблоко',calories:75.5,protein:2,fat:3,carbs:4,fiber:0.5},
        {id:'00000000-9000-4000-8000-100000000031',name:'Говядина',calories:0,protein:0,fat:0,carbs:0},
        {id:'00000000-9000-4000-8000-100000000032',name:'Говядина постная',calories:158,protein:22.2,fat:7.1,carbs:0},
        {id:'00000000-9000-4000-8000-100000000033',name:'Яйцо куриное',calories:143,protein:12.5,fat:9.5,carbs:0.7},
        {id:'00000000-9000-4000-8000-100000000034',name:'Морковь',calories:35,protein:1.3,fat:0.1,carbs:6.9},
        {id:'00000000-9000-4000-8000-100000000035',name:'Масло подсолнечное',calories:900,protein:0,fat:99.9,carbs:0},
        {id:'00000000-9000-4000-8000-100000000036',name:'Майонез Лёгкий',calories:299,protein:0.3,fat:30,carbs:5.2},
        {id:'00000000-9000-4000-8000-100000000037',name:'Майонез Домашний (готовый)',calories:568,protein:5.3,fat:58.7,carbs:4.5},
        {id:'00000000-9000-4000-8000-100000000038',name:'Говядина средней жирности',calories:275,protein:25,fat:20,carbs:0},
        {id:'00000000-9000-4000-8000-100000000039',name:'Масло растительное рафинированное',calories:899,protein:0,fat:99.9,carbs:0},
        {id:'00000000-9000-4000-8000-100000000040',name:'Фасоль белая консервированная',calories:91,protein:6.7,fat:0,carbs:16},
        {id:'00000000-9000-4000-8000-100000000041',name:'Лук репчатый',calories:41,protein:1.4,fat:0.2,carbs:8.2},
        {id:'00000000-9000-4000-8000-100000000042',name:'Масло оливковое',calories:898,protein:0,fat:99.8,carbs:0},
        {id:'00000000-9000-4000-8000-100000000043',name:'Мука пшеничная',calories:342,protein:9.2,fat:1.2,carbs:74.9},
        {id:'00000000-9000-4000-8000-100000000044',name:'Мёд цветочный',calories:322,protein:0.3,fat:0,carbs:79},
        {id:'00000000-9000-4000-8000-100000000045',name:'Соус соевый',calories:53,protein:7,fat:0,carbs:8},
        {id:'00000000-9000-4000-8000-100000000046',name:'Базилик свежий',calories:27,protein:2.5,fat:0.6,carbs:4.3},
        {id:'00000000-9000-4000-8000-100000000047',name:'Молоко',calories:64,protein:3.2,fat:3.6,carbs:4.8},
      ].map(f=>({...f,canonical_food_id:f.id,source:'core',normalized_name:f.name.toLowerCase().replace(/[^a-z0-9а-яё]+/giu,' ').trim(),is_searchable:true,needs_review:false}));
const session=installGoalWeightFixture.toString().replace('0bdf0804-0bdf-4080-a0bf-08040bdf0804',owner);
try {
  await installPersonalRecipeFixture(db);
  if(pages) await installRecipePilotFixture(db);
  for (const f of qaFoods.slice(1)) await db.query(
    'insert into public.foods (id,canonical_food_id,source,name,calories,protein,fat,carbs,fiber) values ($1,$1,$2,$3,$4,$5,$6,$7,$8)',
    [f.id,f.source,f.name,f.calories,f.protein,f.fat,f.carbs,f.fiber??null]);
  await prepareRecipeCaptureOwner(db);
  if(!pages) await db.query("select public.save_native_manual_food_diary_v1($1,$2,$3,'lunch','Тестовый лимонад','PER_100_ML','ml','200',$4::jsonb)",
    ['00000000-9000-4000-8000-100000000021','00000000-9000-4000-8000-100000000022',day,JSON.stringify({calories:'75.5',protein:'2',fat:'3',carbs:'4',fiber:null})]);
  const page=await browser.newPage({viewport:{width:360,height:800},timezoneId:'UTC'});
  const attemptIds=[], portionAttempts=[], alerts=[], errors=[];
  let stallNextForwardRead = false;
  let releaseForwardRead;
  page.on('pageerror', issue=>errors.push(String(issue)));
  page.on('dialog',async d=>{ alerts.push(d.message()); await d.accept(); });
  await page.route('**/*', route => new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort());
  await page.route(/https?:\/\/[^/]+\.supabase\.co\//,async route=>{
    const req=route.request(), url=new URL(req.url()), table=url.pathname.split('/').pop();
    const headers={'access-control-allow-origin':origin.origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-expose-headers':'content-range'};
    if (url.hostname!==host) return route.abort();
    if (req.method()==='OPTIONS') return route.fulfill({status:204,headers});
    if (table==='foods' && req.method()==='GET') {
      const exact = url.searchParams.get('normalized_name');
      const data = exact?.startsWith('eq.') ? qaFoods.filter(f=>f.normalized_name===exact.slice(3)) : qaFoods;
      return route.fulfill({headers:{...headers,'content-range':data.length ? `0-${data.length-1}/${data.length}` : '*/0'},json:data});
    }
    if (table==='food_aliases' && req.method()==='GET') return route.fulfill({headers:{...headers,'content-range':'*/0'},json:[]});
    if (table==='recipes' && req.method()==='GET') {
      const id=url.searchParams.get('id')?.slice(3);
      return route.fulfill({headers,json:(await db.query('select * from public.recipes where id=$1',[id])).rows});
    }
    if (table==='recipe_ingredients' && req.method()==='GET') {
      const id=url.searchParams.get('recipe_id')?.slice(4,-1);
      const data=(await db.query('select i.recipe_id,i.food_id,i.amount_g, to_jsonb(f) as food from public.recipe_ingredients i join public.foods f on f.id=i.food_id where i.recipe_id=$1',[id])).rows;
      return route.fulfill({headers,json:data});
    }
    if (table==='food_diary_entries' && req.method()==='GET') {
      const filters=url.searchParams.getAll('date');
      const rows=(await db.query('select * from public.food_diary_entries')).rows
        .map(row=>({...row,date:typeof row.date==='string'?row.date:row.date.toISOString().slice(0,10)}))
        .filter(row=>filters.includes('eq.'+row.date) || filters.some(x=>x.startsWith('gte.')&&row.date>=x.slice(4))&&filters.some(x=>x.startsWith('lte.')&&row.date<=x.slice(4)));
      return route.fulfill({headers,json:rows});
    }
    const p=req.postDataJSON();
    try {
      if (table==='set_personal_recipe_yield_v1') {
        return route.fulfill({headers,json:await personalRecipeRpc(db,table,p)});
      }
      if (table==='add_saved_recipe_portion_v1') {
        const data=await personalRecipeRpc(db,table,p);
        portionAttempts.push(p.p_attempt_id);
        if(portionAttempts.length===1)return route.abort();
        return route.fulfill({headers,json:data});
      }
      if (table==='native_manual_diary_web_pilot_access_v1') return route.fulfill({headers,json:false});
      if (table==='read_free_diary_forward_day_v1') {
        if (stallNextForwardRead) {
          stallNextForwardRead = false;
          await new Promise(resolve => { releaseForwardRead = resolve; });
        }
        return route.fulfill({headers,json:[]});
      }
      if (table==='save_recipe_analyzer_capture_v1') {
        attemptIds.push(p.p_attempt_id);
        const data=await runRecipeCapture(db,p);
        if(attemptIds.length===1)return route.abort();
        return route.fulfill({headers,json:data});
      }
      if (table==='read_native_manual_food_diary_day_v1') {
        const r=await db.query('select public.read_native_manual_food_diary_day_v1($1) as data',[p.p_day]);
        return route.fulfill({headers,json:r.rows[0].data});
      }
      if (table==='read_native_manual_diary_progress_v1') {
        const r=await db.query('select public.read_native_manual_diary_progress_v1($1,$2) as data',[p.p_from,p.p_to]);
        return route.fulfill({headers,json:r.rows[0].data});
      }
      if (table==='copy_mixed_food_diary_v1') {
        const r=await db.query('select public.copy_mixed_food_diary_v1($1,$2,$3,$4,$5::uuid[],$6::text[],$7::uuid[],$8::text[],$9) as data',
          [p.p_source_day,p.p_source_meal_type,p.p_target_day,p.p_target_meal_type,p.p_gram_source_ids,p.p_gram_expected_amounts,p.p_native_source_ids,p.p_native_expected_amounts,p.p_time_zone]);
        return route.fulfill({headers,json:r.rows[0].data});
      }
    } catch (issue) { return route.fulfill({headers,status:400,json:{code:issue.code,message:issue.message}}); }
    return route.abort();
  });
  await page.addInitScript({content:`
    if (${android}) window.androidBridge = {};
    const network = window.fetch.bind(window);
    (${session})(${JSON.stringify(host)});
    const regular = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const req=new Request(input,init), u=new URL(req.url);
      if(u.hostname===${JSON.stringify(host)} &&
         /^\\/rest\\/v1\\/(foods|food_aliases|food_diary_entries|recipes|recipe_ingredients|rpc\\/(native_manual_diary_web_pilot_access_v1|read_free_diary_forward_day_v1|save_recipe_analyzer_capture_v1|set_personal_recipe_yield_v1|add_saved_recipe_portion_v1|read_native_manual_food_diary_day_v1|read_native_manual_diary_progress_v1|copy_mixed_food_diary_v1))$/.test(u.pathname)) return network(input,init);
      return regular(input,init);
    };
  `});
  const go=(path,usr)=>page.evaluate(({path,usr})=>{
    const state={...history.state,usr,key:Math.random().toString(36),idx:(history.state?.idx??0)+1};
    history.pushState(state,'',path);dispatchEvent(new PopStateEvent('popstate',{state}));
  },{path:base+path,usr});
  await page.goto(origin.origin+base+'/goals');
  await page.getByText('80 кг',{exact:true}).waitFor({timeout:15000});
  if (android) assert.equal(await page.evaluate(()=>window.Capacitor.getPlatform()),'android');
  await go('/nutrition/recipe-analyzer',{selectedDate:day,mealType:'lunch'});
  await page.getByPlaceholder('Введите название рецепта').fill('Новый рецепт QA');
  await page.locator('textarea').fill('Черновик QA: 100 г яблока');
  await page.reload();
  await page.getByPlaceholder('Введите название рецепта').waitFor();
  assert.equal(await page.getByPlaceholder('Введите название рецепта').inputValue(),'Новый рецепт QA');
  assert.equal(await page.locator('textarea').inputValue(),'Черновик QA: 100 г яблока');
  const analyze = async (ingredients) => {
    await page.locator('textarea').fill(ingredients);
    await page.getByRole('button',{name:'Анализировать',exact:true}).click();
  };
  await analyze('1 ст. л. оливкового масла');
  await page.getByLabel('Итог рецепта').getByText('121,23 ккал',{exact:true}).waitFor();
  const spoon=page.getByTestId('recipe-ingredient-quantity-0');
  assert.match(await spoon.innerText(),/13,5 г/);
  assert.match(await spoon.innerText(),/ст\. л\./);
  assert.equal(await page.getByRole('button',{name:'СОХРАНИТЬ В ДНЕВНИК',exact:true}).isEnabled(),true);
  await analyze('1 ст. л. оливкового масла (15 г)');
  await page.getByLabel('Итог рецепта').getByText('134,7 ккал',{exact:true}).waitFor();
  assert.match(await spoon.innerText(),/15 г/);
  console.log('PASS olive oil tablespoon estimate and explicit weight precedence in mobile browser');
  await analyze('20 мл оливкового масла (25 мл)');
  await page.getByText('Указаны разные объёмы. Оставьте одно значение.',{exact:false}).first().waitFor();
  assert.equal(await page.getByRole('button',{name:'СОХРАНИТЬ В ДНЕВНИК',exact:true}).isEnabled(),false);
  assert.equal(await page.getByLabel('Итог рецепта').count(),0);
  await analyze('20 мл оливкового масла');
  await page.getByLabel('Итог рецепта').getByText('161,64 ккал',{exact:true}).waitFor();
  await analyze('полтора литра молока; два яйца');
  await page.getByLabel('Итог рецепта').getByText(/^1\s146,1 ккал$/u).waitFor();
  assert.match(await page.getByTestId('recipe-ingredient-quantity-0').innerText(),/полтора л/);
  assert.equal(await page.getByRole('button',{name:'СОХРАНИТЬ В ДНЕВНИК',exact:true}).isEnabled(),true);
  console.log('PASS contradictory volumes block save; written Russian measures reach catalog totals');

  await analyze('1 ст. л. с горкой пшеничной муки; соль по вкусу');
  await page.getByText('Расчёт неполный.',{exact:false}).waitFor();
  assert.equal(await page.getByRole('button',{name:'СОХРАНИТЬ В ДНЕВНИК',exact:true}).isEnabled(),false);
  await analyze('20 мл оливкового масла; полстакана пшеничной муки; 1 ст. л. цветочного мёда; 2 средних моркови; 2 ст. л. соевого соуса; 5–7 листьев базилика');
  await page.getByLabel('Итог рецепта').getByText(/503,22 ккал/u).waitFor();
  for (const [i,re] of [/20 мл/,/62,5 г/,/21 г/,/122 г/,/31,5 г/,/5–7 листьев/].entries())
    assert.match(await page.getByTestId('recipe-ingredient-quantity-'+i).innerText(),re);
  assert.equal(await page.getByRole('button',{name:'СОХРАНИТЬ В ДНЕВНИК',exact:true}).isEnabled(),true);
  console.log('PASS natural Russian cookbook wording and unresolved estimates/measure warnings in mobile browser');
  const screenshot='250 г. Говядины, 1 ложка майонеза, 2 шт куриных яйца, 1 морковь. 15 мл масла растительного';
  await analyze(screenshot);
  await page.getByLabel('Итог рецепта').getByText(/1\s?066,69 ккал/u).waitFor();
  assert.equal(await page.locator('[data-testid^="recipe-ingredient-quantity-"]').count(),5);
  assert.match(await page.getByTestId('recipe-ingredient-quantity-1').innerText(),/ложка без горки/);
  assert.match(await page.getByTestId('recipe-ingredient-quantity-4').innerText(),/15 мл/);
  assert.equal(await page.getByRole('button',{name:'СОХРАНИТЬ В ДНЕВНИК',exact:true}).isEnabled(),true);
  await page.getByText('Для расчёта: Говядина средней жирности',{exact:true}).waitFor();
  await analyze('1 мерная ложка майонеза');
  await page.getByText('Расчёт неполный.',{exact:false}).waitFor();
  assert.equal(await page.getByRole('button',{name:'СОХРАНИТЬ В ДНЕВНИК',exact:true}).isEnabled(),false);
  await analyze('250 г говядина постная; 15 г майонез лёгкий; 2 шт куриных яйца; 1 морковь; 15 мл масла подсолнечного');
  await page.getByLabel('Итог рецепта').getByText('739,65 ккал',{exact:true}).waitFor();
  assert.match(await page.getByTestId('recipe-ingredient-quantity-4').innerText(),/15 мл/);
  assert.match(await page.getByTestId('recipe-ingredient-quantity-4').innerText(),/г для расчёта/);
  assert.equal(await page.getByRole('button',{name:'СОХРАНИТЬ В ДНЕВНИК',exact:true}).isEnabled(),true);
  await page.locator('textarea').fill('200 г морковь');
  assert.equal(await page.getByRole('button',{name:'СОХРАНИТЬ В ДНЕВНИК',exact:true}).isEnabled(),false);

  await page.locator('textarea').fill('100 г яблоко');
  await page.getByRole('button',{name:'Анализировать',exact:true}).click();
  await page.getByText('яблоко',{exact:true}).first().waitFor({timeout:15000});
  await page.getByRole('button',{name:'СОХРАНИТЬ В МОИ РЕЦЕПТЫ И В ДНЕВНИК',exact:true}).click();
  await page.getByRole('button',{name:'СОХРАНИТЬ',exact:true}).click();
  await page.locator('input[type=number]').fill('150');
  await page.getByText('113,25',{exact:true}).waitFor({timeout:15000});
  const save=()=>page.getByRole('button',{name:'СОХРАНИТЬ',exact:true}).click();
  await save();
  await page.waitForFunction(()=>document.querySelector('input[type=number]') && Array.from(document.querySelectorAll('button')).some(x=>x.textContent.trim()==='СОХРАНИТЬ'&&!x.disabled),{},{timeout:15000});
  assert.equal(alerts.some(x=>x.includes('дублей не будет')),true);
  await save();
  await page.getByLabel('Итого за день').filter({hasText:expectedTotal}).waitFor({timeout:15000});
  assert.equal(attemptIds.length,2);
  assert.equal(attemptIds[0],attemptIds[1]);
  assert.equal((await db.query('select count(*)::int as n from public.recipes')).rows[0].n,1);
  assert.equal((await db.query("select calories from public.food_diary_entries where product_name='Новый рецепт QA'")).rows[0].calories,'113.25');
  await go('/progress/nutrition',null);
  await page.getByText(expectedTotal+' ккал/день',{exact:true}).first().waitFor({timeout:15000});
  await go('/nutrition',{selectedDate:day,mealType:'lunch'});
  await page.getByRole('button',{name:'Меню приёма пищи: обед',exact:true}).click();
  await page.getByRole('button',{name:'Копировать: обед',exact:true}).click();
  const dialog=page.getByRole('dialog');
  if(pages){
    await dialog.locator('input[type=date]').fill(day);
    await dialog.getByRole('radio',{name:'Ужин',exact:true}).check();
  } else {
    await dialog.locator('input[type=date]').fill(targetDay);
  }
  await dialog.getByRole('button',{name:'Копировать',exact:true}).click();
  await dialog.waitFor({state:'hidden',timeout:15000});
  await page.getByLabel('Итого за день').filter({hasText:pages?'227':expectedTotal}).waitFor({timeout:15000});
  const copied=(await db.query("select weight,calories from public.food_diary_entries where date=$1 and meal_type=$2",
    [pages?day:targetDay,pages?'dinner':'lunch'])).rows;
  assert.deepEqual(copied,[{weight:'150.00',calories:'113.25'}]);
  const nativeCopy=(await db.query('select public.read_native_manual_food_diary_day_v1($1) as data',[targetDay])).rows[0].data;
  assert.equal(nativeCopy.length,pages?0:1);
  if(!pages) assert.equal(nativeCopy[0].amount,'200.000');
  await go('/nutrition/recipe-analyzer',{selectedDate:day,mealType:'lunch'});
  await page.getByPlaceholder('Введите название рецепта').fill('Кулинарные меры QA');
  await analyze(screenshot);
  await page.getByLabel('Итог рецепта').getByText(/1\s?066,69 ккал/u).waitFor();
  await page.getByRole('button',{name:'СОХРАНИТЬ В МОИ РЕЦЕПТЫ И В ДНЕВНИК',exact:true}).click();
  await page.getByRole('button',{name:'СОХРАНИТЬ',exact:true}).click();
  await page.locator('input[type=number]').fill('447.5');
  await page.getByRole('button',{name:'СОХРАНИТЬ',exact:true}).click();
  await page.getByLabel('Итого за день').waitFor();
  const savedScreenshot=(await db.query("select ingredients from public.recipes where name='Кулинарные меры QA'")).rows[0];
  assert.equal(savedScreenshot.ingredients.length,5);
  assert.deepEqual(savedScreenshot.ingredients.map(i=>[i.grams,i.display_unit]),[[250,'г'],[14,'ложка'],[110,'шт'],[60,'шт'],[13.5,'мл']]);
  assert.match(savedScreenshot.ingredients[0].name,/средней жирности/);
  const savedScreenshotDiary=(await db.query("select calories,fiber from public.food_diary_entries where product_name='Кулинарные меры QA'")).rows[0];
  assert.deepEqual(savedScreenshotDiary,{calories:'1066.69',fiber:null});
  await go('/nutrition/recipe-analyzer',{selectedDate:day,mealType:'lunch'});
  await page.getByPlaceholder('Введите название рецепта').fill('Фасоль и лук QA');
  await analyze('1 банка белой фасоли без жидкости, 1 головка репчатого лука');
  await page.getByLabel('Итог рецепта').getByText(/^263,5(?:0)? ккал$/u).waitFor();
  assert.match(await page.getByTestId('recipe-ingredient-quantity-0').innerText(),/без заливки/);
  assert.match(await page.getByTestId('recipe-ingredient-quantity-1').innerText(),/головка/);
  await page.getByRole('button',{name:'СОХРАНИТЬ В МОИ РЕЦЕПТЫ И В ДНЕВНИК',exact:true}).click();
  await page.getByRole('button',{name:'СОХРАНИТЬ',exact:true}).click();
  await page.locator('input[type=number]').fill('350');
  await page.getByRole('button',{name:'СОХРАНИТЬ',exact:true}).click();
  await page.getByLabel('Итого за день').waitFor();
  const savedPack=(await db.query("select ingredients from public.recipes where name='Фасоль и лук QA'")).rows[0];
  assert.deepEqual(savedPack.ingredients.map(i=>[i.grams,i.display_unit]),[[240,'банка'],[110,'головка']]);
  assert.match(savedPack.ingredients[0].name,/консервированная/);
  const savedPackDiary=(await db.query("select calories from public.food_diary_entries where product_name='Фасоль и лук QA'")).rows[0];
  assert.equal(savedPackDiary.calories,'263.50');
  const firstRecipe=(await db.query("select id from public.recipes where name='Новый рецепт QA'")).rows[0];
  const recipeRoute='/nutrition/recipes/'+firstRecipe.id;
  await go(recipeRoute,{selectedDate:day});
  const cooked=page.getByLabel('Вес готового блюда, г (необязательно)');
  await cooked.waitFor();
  const portion=page.getByLabel('Вес порции, г');
  await portion.fill('150');
  await page.getByText('113.25',{exact:true}).waitFor();
  await cooked.fill('75');
  await page.getByText('151',{exact:true}).waitFor();
  const add=page.getByRole('button',{name:'СОХРАНИТЬ В МЕНЮ',exact:true});
  assert.equal(await add.isDisabled(),true);
  await page.getByRole('button',{name:'СОХРАНИТЬ',exact:true}).click();
  await add.waitFor();
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('button')).some(x=>x.textContent.trim()==='СОХРАНИТЬ В МЕНЮ'&&!x.disabled));
  await page.reload();
  await cooked.waitFor();
  assert.equal(await cooked.inputValue(),'75');
  await portion.fill('150');
  await add.click();
  const confirm=page.getByRole('button',{name:'ДОБАВИТЬ В МЕНЮ',exact:true});
  await confirm.click();
  await confirm.waitFor();
  assert.match(alerts.at(-1),/Сохранение не подтверждено/);
  await confirm.click();
  await page.getByLabel('Итого за день').waitFor();
  assert.equal(portionAttempts.length,2);
  assert.equal(portionAttempts[0],portionAttempts[1]);
  assert.deepEqual((await db.query("select calories from public.food_diary_entries where meal_type='breakfast' and product_name='Новый рецепт QA'")).rows,[{calories:'151.00'}]);
  assert.equal((await db.query("select calories from public.food_diary_entries where date=$1 and meal_type='lunch' and product_name='Новый рецепт QA'",[day])).rows[0].calories,'113.25');
  await go('/nutrition/recipe-analyzer',{selectedDate:day,mealType:'lunch'});
  await page.getByPlaceholder('Введите название рецепта').waitFor();
  assert.equal(await page.locator('textarea').inputValue(),'');
  if (pages) {
    stallNextForwardRead = true;
    await go('/nutrition',{selectedDate:day,mealType:'lunch'});
    const unavailable = page.getByRole('status').filter({ hasText: 'Полные итоги временно недоступны.' });
    await unavailable.waitFor({ timeout: 20_000 });
    assert.equal(typeof releaseForwardRead, 'function');
    assert.equal(await page.getByLabel('Итого за день').count(),0);
    assert.equal(await page.getByText('День пока пустой.',{exact:false}).count(),0);
    await unavailable.getByRole('button',{name:'Повторить',exact:true}).click();
    await page.getByLabel('Итого за день').waitFor({ timeout: 15_000 });
    releaseForwardRead();
    await unavailable.waitFor({state:'hidden',timeout:15_000});
  }
  assert.deepEqual(errors,[]);
  console.log('PASS mobile Chromium: combined save, lost reply replay, exact diary and progress, '+(pages?'standard Pages account recipe copy':'mixed copy'));
} finally { await browser.close(); await db.close(); }
