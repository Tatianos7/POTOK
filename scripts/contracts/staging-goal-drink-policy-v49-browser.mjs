import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {resolve,extname,sep} from 'node:path';import {createHash} from 'node:crypto';
import {installGoalWeightFixture} from '../android/goal-weight-fixture.mjs';
import {chromium} from 'playwright';
import {allowedDrinkIdsByPolicyV49} from '../../src/services/stagingDrinkPolicyV49.ts';
import {blockedRecipeIdsV12} from '../../src/services/stagingPersonalExclusionsV12.ts';
// Usage: node scripts/contracts/staging-goal-single-editor-v39-browser.mjs <dist> <catalog-json> [chromium-module]
// The catalog fixture is a verified V35 read-only response; all accounts, RPCs and writes below are synthetic and intercepted.
const [distPath,catalogPath,binaryModule]=process.argv.slice(2);if(!distPath||!catalogPath)throw Error('dist and catalog fixture required');
const binary=binaryModule?(await import(binaryModule)).default:null;
const origin='https://potok-v39.test',dist=resolve(distPath),mime={'.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.html':'text/html'};
const catalog=JSON.parse(await readFile(catalogPath)).catalog,owner='0bdf0804-0bdf-4080-a0bf-08040bdf0804';
const snapshot={contract:'potok-staging-personal-goal-target-v5',goalRevision:'a1111111-1111-4111-8111-111111111111',goal:'loss',targetPolicyRevision:'55b89e33-34dc-5ba9-a356-939de8f1b120',calories:'1760',protein:'120',fat:'56',carbs:'194'};
const canonical=x=>typeof x==='object'&&x!==null?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}':JSON.stringify(x);
const target={snapshot,targetDigest:createHash('sha256').update(canonical({domain:snapshot.contract,payload:snapshot})).digest('hex')};
const blocked=blockedRecipeIdsV12(['cabbage'],catalog);
const browser=await chromium.launch({...(binary?{executablePath:await binary.executablePath()}:{}),args:['--no-sandbox','--disable-dev-shm-usage']});
try {
for(const first of [false,true]){
 const page=await browser.newPage({viewport:{width:first?320:390,height:844},serviceWorkers:'block'});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();const file=resolve(dist,route.request().isNavigationRequest()?'index.html':url.pathname.replace(/^\//,''));if(!file.startsWith(dist+sep))return route.abort();try{await route.fulfill({body:await readFile(file),contentType:mime[extname(file)]??'application/octet-stream'});}catch{await route.fulfill({status:404});}});
 const initialPolicy={enabled:!first,noAddedMilk:false,avoidCaffeine:false,lactoseFree:false};const initialIds=allowedDrinkIdsByPolicyV49(catalog,initialPolicy);let preferences={contract:'potok-staging-menu-preferences-v36',revision:0,excludeSoup:false,excludeSmoothie:false,breakfastDrinkId:initialIds[0]??null,breakfastDrinkIds:initialIds,drinkPolicy:initialPolicy},exclusions={revision:0,keys:[],blocked:[]},prefWrites=0,exWrites=0,prefReads=0,calReads=0;
 const row={user_id:owner,goal_type:'Похудение',current_weight:80,target_weight:70,start_date:'2026-01-01',bmr:1550,tdee:2100,calories:1760,protein:120,fat:56,carbs:194,gender:'female',age:35,height:170,lifestyle:'light',training_place:'gym',intensity:'15'};
 const ctx=()=>({contract:'potok-staging-personal-goal-pilot-v5',catalogDigest:catalog.length===206?'3d3862e71a444d7428b7a17f40afc0a98a75b85780df808195cbccfb773bb78e':'63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d',status:first?'NO_GOAL':'CONFIRMED',target:first?null:target,draft:null,history:[],catalog,exclusions,baseVersion:0,previousPlanIncompatible:false,calendar:null});
 await page.exposeFunction('goalFixtureV39',async(name,p)=>{
  if(name==='row')return first?null:row;
  if(name==='staging_premium_goal_scope_v19')return {revision:null,goal:null,trainingKind:first?null:'strength',bodyFat:null};
  if(name==='staging_personal_calendar_read_v17'){calReads++;return ctx();}
  if(name==='staging_personal_periods_v32')return {contract:'potok-staging-periods-v32',periods:[],total:0,offset:0};
  if(name==='staging_menu_preferences_read_v36'){prefReads++;return preferences;}
  if(name==='staging_menu_preferences_set_v49'){assert.equal(p.p_revision,preferences.revision);prefWrites++;const ids=allowedDrinkIdsByPolicyV49(catalog,p.p_drink_policy);preferences={...preferences,revision:preferences.revision+1,excludeSoup:p.p_exclude_soup,excludeSmoothie:p.p_exclude_smoothie,breakfastDrinkId:ids[0]??null,breakfastDrinkIds:ids,drinkPolicy:p.p_drink_policy};return preferences;}
  if(name==='staging_personal_calendar_exclusions_v17'){assert.deepEqual(p.p_keys,['cabbage']);assert.equal(p.p_revision,0);exWrites++;exclusions={revision:1,keys:['cabbage'],blocked};return ctx();}
  throw Error('unexpected '+name);
 });
 await page.addInitScript({content:'('+installGoalWeightFixture.toString()+')("ozidryfvhkcbtpnulakq.supabase.co",'+JSON.stringify(owner)+');const fallback=window.fetch.bind(window);window.fetch=async (input,init)=>{const req=new Request(input,init),url=new URL(req.url);if(url.hostname==="ozidryfvhkcbtpnulakq.supabase.co"){let name=url.pathname.split("/").at(-1);if(url.pathname.endsWith("/user_goals")&&req.method==="GET")name="row";if(name==="row"||/^(staging_premium_goal_scope_v19|staging_personal_calendar_(read|exclusions)_v17|staging_personal_periods_v32|staging_menu_preferences_(read|set)_v36|staging_menu_preferences_set_v49)$/.test(name)){try{let data=await window.goalFixtureV39(name,req.method==="GET"?{}:await req.json());if(name==="row"&&!req.headers.get("accept")?.includes("vnd.pgrst.object"))data=data?[data]:[];return new Response(JSON.stringify(data),{status:200,headers:{"content-type":"application/json"}});}catch(e){return new Response(JSON.stringify({message:String(e)}),{status:400,headers:{"content-type":"application/json"}});}}}return fallback(input,init);};'});
 await page.goto(origin+'/goal');
 const editor=page.locator('#food-preferences'),dialog=page.getByRole('dialog');
 if(!first){const open=page.getByRole('button',{name:'Открыть меню',exact:true});await open.waitFor({timeout:30000});assert(await open.isEnabled());assert.equal(await editor.count(),0);assert.equal(prefReads,0);assert.equal(calReads,0);await page.getByRole('button',{name:'Изменить цель',exact:true}).click();}
 await dialog.waitFor({timeout:30000});await editor.getByRole('checkbox',{name:'Предлагать напитки',exact:true}).waitFor({timeout:30000});assert.equal(await editor.count(),1);assert.equal(await dialog.locator('#food-preferences').count(),1);
 assert.equal(await editor.getByRole('radio').count(),0);
 if(first)await editor.getByText('Предлагать напитки',{exact:true}).click();
 await editor.getByText('Без добавления молока',{exact:true}).click();
 await editor.getByText('Избегать кофеина',{exact:true}).click();
 await editor.getByText('Молочные напитки без лактозы',{exact:true}).click();
 await editor.getByText('Включать супы',{exact:true}).click();
 assert.equal(await dialog.getByRole('button',{name:'РАССЧИТАТЬ',exact:true}).isEnabled(),false);
 await editor.getByRole('button',{name:'Сохранить',exact:true}).click();await editor.getByText('Настройки питания сохранены для следующих недель. Прежнее меню не изменилось.').waitFor();
 assert.deepEqual(preferences.drinkPolicy,{enabled:true,noAddedMilk:true,avoidCaffeine:true,lactoseFree:true});
 assert.deepEqual(preferences.breakfastDrinkIds,['V49_CHAMOMILE','V49_DECAF','V49_KEFIR_LF','V49_RYAZHENKA_LF','V49_YOGURT_LF']);
 assert.equal(preferences.excludeSoup,true);assert.equal(prefWrites,1);
 await editor.getByRole('button',{name:'Не ем продукты'}).click();await editor.getByRole('textbox',{name:'Поиск продуктов'}).fill('капуста');await editor.getByText('Белокочанная капуста',{exact:true}).click();await editor.getByRole('button',{name:'Применить'}).click();await editor.getByRole('button',{name:'Не ем продукты (1)'}).waitFor();assert.equal(exWrites,1);
 await dialog.getByRole('button',{name:'Закрыть'}).click();assert.equal(await editor.count(),0);
 if(!first){
  await page.getByRole('button',{name:'Открыть меню',exact:true}).click();await page.getByRole('heading',{name:'Твой план питания'}).waitFor({timeout:30000});await page.getByRole('button',{name:'Составить меню на неделю'}).waitFor({timeout:30000});assert.equal(await page.getByRole('link',{name:'Настройки питания',exact:true}).count(),0);assert.equal(await page.getByLabel('Начало меню').count(),1);assert.equal(await page.getByRole('button',{name:'Сохранить дату начала'}).count(),0);await page.getByRole('link',{name:'Цель',exact:true}).click();await page.getByRole('button',{name:'Изменить цель',exact:true}).click();
  await dialog.waitFor({timeout:30000});await editor.getByRole('checkbox',{name:'Избегать кофеина',exact:true}).waitFor();assert.equal(await editor.getByRole('checkbox',{name:'Избегать кофеина',exact:true}).isChecked(),true);assert.equal(await editor.getByRole('button',{name:'Не ем продукты (1)'}).count(),1);
  assert.match(page.url(),/\/goals?$/);
  await dialog.getByRole('button',{name:'Закрыть'}).click();await page.waitForURL(/\/goals?$/);assert.equal(await editor.count(),0);assert.equal(await dialog.count(),0);
  const reads=prefReads;await page.goto(origin+'/goal/ready');const ready=page.getByRole('button',{name:'Перейти к меню',exact:true});await ready.waitFor();assert(await ready.isEnabled());assert.equal(await editor.count(),0);assert.equal(prefReads,reads);
  await ready.click();await page.getByRole('heading',{name:'Твой план питания'}).waitFor();assert.equal(await editor.count(),0);
 }
 assert.equal(await page.evaluate(()=>window.__potokAndroidGoalFixture.goalWrites),0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.deepEqual(errors,[]);
 console.log('PASS',first?'new user 320px':'existing user 390px','single editor, preferences persisted, dashboard/ready without duplicate, goal navigation opens form, zero goal writes');await page.close();
}
}finally{await browser.close();}
