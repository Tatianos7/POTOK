import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {installGoalWeightFixture} from '../android/goal-weight-fixture.mjs';
import {decodePersonalCatalogV28,personalCatalogDigestV35,personalCatalogDigestV44,personalCatalogDigestV45,personalCatalogDigestV46,personalCatalogDigestV49,personalCatalogDigestV51} from '../../src/services/stagingMultiGoalPilotV4';
import {decodePersonalGoalTargetV5,personalGoalContractV5,personalGoalPolicyRevisionV5} from '../../src/services/stagingPersonalGoalTargetV5';
import {canonicalJsonV1} from '../../src/utils/adaptiveNutritionWireV1';
import {generateVariedPersonalReferenceWeekV31,swapPersonalReferenceSideV5,verifyPersonalReferenceWeekV5,mealReplacementsV41,mealReplacementChoicesV44,type WeekV4} from '../../src/services/stagingMultiGoalVarietyV4';
import {derivePersonalShoppingV6,type ShoppingFactV6,type ShoppingPeriodV6} from '../../src/services/stagingPersonalShoppingV6';
import {localCalendarTodayV17,rollingCalendarDatesV17} from '../../src/services/stagingPersonalCalendarV17';
import {decodePersonalDraftV5,eligiblePersonalSwapsV5} from '../../src/services/stagingPersonalGoalPilotV5';
import {blockedRecipeIdsV12} from '../../src/services/stagingPersonalExclusionsV12';
import {deriveMealPrepV53} from '../../src/services/stagingMealPrepV53';
import {allowedDrinkIdsByPolicyV49} from '../../src/services/stagingDrinkPolicyV49';
// Actual mobile route against an intercepted, disposable synthetic account. No network writes.
// Usage: node --import tsx scripts/contracts/staging-shopping-refresh-v40-browser.mts <dist> <catalog.json> [chromium executable]
const [distPath,catalogPath,executablePath]=process.argv.slice(2);if(!distPath||!catalogPath)throw Error('dist and catalog required');
const rawCatalog=JSON.parse(await readFile(catalogPath,'utf8')).catalog,catalogDigest=rawCatalog.length===206?personalCatalogDigestV51:rawCatalog.length===205?personalCatalogDigestV49:rawCatalog.length===192?personalCatalogDigestV46:rawCatalog.length===188?personalCatalogDigestV45:rawCatalog.length===182?personalCatalogDigestV44:personalCatalogDigestV35;const catalog=await decodePersonalCatalogV28(rawCatalog,catalogDigest);
const v50Fixture=process.env.POTOK_V50_FIXTURE;
const v51Fixture=process.env.POTOK_V51_FIXTURE;
const tight=process.env.POTOK_V47_TIGHT==='1'||!!v50Fixture||!!v51Fixture;
const snapshot={contract:personalGoalContractV5,goalRevision:'a1111111-1111-4111-8111-111111111111',goal:'loss',targetPolicyRevision:personalGoalPolicyRevisionV5,calories:tight&&!v51Fixture?'1698':'1712',protein:tight&&!v51Fixture?'111':'112',fat:tight&&!v51Fixture?'54':'60',carbs:tight&&!v51Fixture?'192':'181'};
const targetWire={snapshot,targetDigest:createHash('sha256').update(canonicalJsonV1({domain:personalGoalContractV5,payload:snapshot})).digest('hex')};const target=await decodePersonalGoalTargetV5(targetWire);
const owner='0bdf0804-0bdf-4080-a0bf-08040bdf0804',zone='Europe/Moscow',today=localCalendarTodayV17(zone),dates=rollingCalendarDatesV17(today),by=new Map(catalog.map(x=>[x.id,x])),axes=['calories','protein','fat','carbs','fiber'] as const,slots=['breakfast','lunch','dinner','snack'] as const;
const gen=generateVariedPersonalReferenceWeekV31(catalog,target,{startDate:today,baseVersion:0,includeSoup:false,includeSmoothies:false});assert.equal(gen.status,'WITNESS');if(gen.status!=='WITNESS')throw Error('fixture week');
const keys=tight?['avocado','banana','cabbage','eggplant','mushrooms']:[];const blocked=blockedRecipeIdsV12(keys,catalog);const policy={enabled:tight,noAddedMilk:!!v50Fixture||!!v51Fixture,avoidCaffeine:false,lactoseFree:false};const isV49=[personalCatalogDigestV49,personalCatalogDigestV51].includes(catalogDigest);const selectedIds=isV49?allowedDrinkIdsByPolicyV49(catalog,policy):tight?['V35_BD01','V35_BD02','V35_BD04','V35_BD05']:[];const prefs={excludeSoup:!tight,excludeSmoothie:!tight,breakfastDrinkId:selectedIds[0]??null,breakfastDrinkIds:selectedIds,...(isV49?{drinkPolicy:policy}:{})};
let week:WeekV4=(v50Fixture||v51Fixture)?JSON.parse(await readFile((v50Fixture||v51Fixture)!,'utf8')).week:tight?JSON.parse(await readFile(new URL('./staging-menu-v47-tight-fixture.json',import.meta.url),'utf8')):gen.week,version=1,startDate=today,nextWeekCalls=0,shoppingCalls:{version:number;period:ShoppingPeriodV6}[]=[],swapCalls=0,fullSwapCalls=0,recordCalls=0,undoCalls=0,recorded:{date:string;mealType:typeof slots[number];eventId:string;sameGoal:boolean}[]=[];
const nutrition=(plate:WeekV4[number][number])=>Object.fromEntries(axes.map(k=>[k,plate.reduce((s,p)=>s+Math.round(Number(by.get(p.id)!.nutrition[k])*1000)*p.twelfths,0)/12000]));
const makeDraft=(w:WeekV4,v:number)=>({contract:'potok-staging-personal-goal-draft-v5',catalogDigest:catalogDigest,target:targetWire,goal:'loss',status:'REFERENCE_ONLY',mayActivate:false,createsDiaryFact:false,createsCookEvent:false,claimsPreparedBatch:false,version:v,createdAt:'2026-12-29T00:00:00Z',days:w.map((d,i)=>({day:i+1,totals:verifyPersonalReferenceWeekV5(catalog,target,w).totals[i],meals:d.map((m,j)=>({mealType:slots[j],portions:m,nutrition:nutrition(m)}))}))});
let draft=makeDraft(week,version);const calendar=()=>({contract:'potok-staging-calendar-v17',goalRevision:snapshot.goalRevision,version,revision:1,startDate,timeZone:zone,dates:rollingCalendarDatesV17(startDate),today,mayActivate:false,createsDiaryFact:false});
 let archived:{draft:typeof draft;calendar:ReturnType<typeof calendar>}|null=null;
 const shown=(v:number)=>v===version?{draft,calendar:calendar()}:archived&&archived.draft.version===v?archived:null;
const context=()=>({contract:'potok-staging-personal-goal-pilot-v5',catalogDigest:catalogDigest,status:'CONFIRMED',target:targetWire,draft,history:[],catalog,exclusions:{revision:tight?3:0,keys,blocked},baseVersion:version,previousPlanIncompatible:false,calendar:calendar()});
// The recipe quantities are the real catalog; identities are synthetic for this local UI test.
const names=new Map<string,string>();let idx=40000;
const facts=catalog.map(r=>({id:r.id,ingredients:r.ingredients.map(i=>{const key=[i.name,i.state,i.unit].join('|');if(!names.has(key))names.set(key,`reference:${++idx}`);return {identity:names.get(key)!,name:i.name,state:i.state,unit:i.unit,milli:Math.round(Number(i.amount)*1000),kind:'food'};})})) as ShoppingFactV6[];
const round=(p:Record<string,number>)=>Object.fromEntries(axes.map(k=>[k,Math.round(p[k]*100)/100]));
const preview=(dft=draft)=>dft.days.map(d=>{const meals=d.meals.map(m=>{const parts=m.portions.map(p=>({...p,nutrition:round(nutrition([p]))}));return {mealType:m.mealType,parts,nutrition:Object.fromEntries(axes.map(k=>[k,parts.reduce((s,p)=>s+p.nutrition[k],0)]))};});return {day:d.day,meals,totals:Object.fromEntries(axes.map(k=>[k,meals.reduce((s,m)=>s+m.nutrition[k],0)]))};});
const initial=await decodePersonalDraftV5(draft,catalog,target);
const flex=[personalCatalogDigestV46,personalCatalogDigestV49,personalCatalogDigestV51].includes(catalogDigest);
let swap:{day:number;slot:number;id:string;name:string;component?:string}|undefined;
for(const day of [0,1])for(const slot of [1,2]){
 if(flex){const options=mealReplacementChoicesV44(catalog,target,week,day,blocked,prefs)[slot];const part=options.components.find(c=>by.get(c.componentId)?.role==='CARB_SIDE'&&c.options.length>0);if(!swap&&part)swap={day,slot,id:part.options[0].id,name:part.options[0].name,component:part.componentId};}
 else {const opt=eligiblePersonalSwapsV5(catalog,initial,day,slot)[0];if(!swap&&opt)swap={day,slot,id:opt.id,name:opt.name};}
}
assert.ok(swap,'fixture needs one compatible side swap');
const origin='https://potok-shopping-v40.test',dist=resolve(distPath),mime:Record<string,string>={'.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.html':'text/html'};
const browser=await chromium.launch({...(executablePath?{executablePath}:{}),args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const page=await browser.newPage({viewport:{width:390,height:844},timezoneId:zone,serviceWorkers:'block'});const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();const file=resolve(dist,route.request().isNavigationRequest()?'index.html':url.pathname.replace(/^\//,''));if(!file.startsWith(dist+sep))return route.abort();try{await route.fulfill({body:await readFile(file),contentType:mime[extname(file)]??'application/octet-stream'});}catch{await route.fulfill({status:404});}});
 await page.exposeFunction('rpcV40',async(name:string,p:any)=>{
  if(name==='staging_personal_calendar_read_v17')return context();
  if(name==='staging_personal_periods_v32')return {contract:'potok-staging-periods-v32',periods:[{goalRevision:snapshot.goalRevision,version,firstVersion:archived?version:1,target:targetWire,createdAt:draft.createdAt,calendar:calendar()},...(archived?[{goalRevision:snapshot.goalRevision,version:archived.draft.version,firstVersion:1,target:targetWire,createdAt:archived.draft.createdAt,calendar:archived.calendar}]:[])],total:archived?2:1,offset:0};
  if(name==='staging_menu_preferences_read_v36')return {contract:'potok-staging-menu-preferences-v36',revision:1,...prefs};
  if(name==='staging_personal_fact_status_v25'){const show=shown(p.p_version);assert.ok(show);return {contract:'potok-staging-fact-status-v25',goalRevision:snapshot.goalRevision,version:p.p_version,calendarRevision:1,sourceReady:true,today,dateLocked:recorded.length>0,preview:preview(show.draft),recorded};}
  if(name==='staging_personal_fact_record_v25'){assert.equal(p.p_version,version);assert.equal(p.p_day,1);assert.equal(p.p_slot,1);assert.equal(recorded.length,0);recordCalls++;const eventId=randomUUID();recorded=[{date:today,mealType:'breakfast',eventId,sameGoal:true}];return {contract:'potok-staging-fact-receipt-v25',status:'RECORDED',date:today,mealType:'breakfast',eventId,entryIds:week[0][0].map(()=>randomUUID()),nutrition:preview()[0].meals[0].nutrition};}
  if(name==='staging_personal_fact_undo_v25'){assert.equal(recorded[0].eventId,p.p_event);undoCalls++;recorded=[];return {contract:'potok-staging-fact-receipt-v25',status:'RETRACTED',date:today,mealType:'breakfast',eventId:p.p_event};}
  if(name==='staging_personal_exclusion_shopping_v12'){const show=shown(p.p_version);assert.ok(show);const period={fromDay:p.p_from_day,dayCount:p.p_day_count} as ShoppingPeriodV6;shoppingCalls.push({version:p.p_version,period});if(p.p_version>1)await new Promise(r=>setTimeout(r,500));return {contract:'potok-staging-personal-shopping-v6',catalogDigest:catalogDigest,goalRevision:snapshot.goalRevision,version:p.p_version,targetDigest:target.targetDigest,facts,...derivePersonalShoppingV6(await decodePersonalDraftV5(show.draft,catalog,target),catalog,facts,period)};}
  if(name==='staging_personal_calendar_swap_v17'){assert.equal(p.p_version,version);assert.equal(p.p_day,swap.day+1);assert.equal(p.p_slot,swap.slot+1);assert.equal(p.p_new_side,swap.id);swapCalls++;week=swapPersonalReferenceSideV5(catalog,target,week,swap.day,swap.slot,swap.id).week;version++;draft=makeDraft(week,version);return {draft,calendar:calendar()};}
  if(name==='staging_menu_replace_v41'||name==='staging_menu_replace_v44'||name==='staging_menu_replace_v45'||name==='staging_menu_replace_v46'||name==='staging_menu_replace_v49'||name==='staging_menu_replace_v51'){assert.equal(p.p_version,version);assert.equal(p.p_calendar_revision,1);assert.equal(p.p_preference_revision,1);const dia=p.p_day-1,slot=p.p_slot-1;assert.ok(slot>=0&&slot<4);const choices=mealReplacementChoicesV44(catalog,target,week,dia,blocked,prefs)[slot];assert.ok([...choices.whole,...choices.components.flatMap(c=>c.options)].some(x=>JSON.stringify(x.plate)===JSON.stringify(p.p_plate)));const old=structuredClone(week);week=structuredClone(week);week[dia][slot]=p.p_plate;verifyPersonalReferenceWeekV5(catalog,target,week);for(let d=0;d<7;d++)for(let s=0;s<4;s++)if(d!==dia||s!==slot)assert.deepEqual(week[d][s],old[d][s]);fullSwapCalls++;version++;draft=makeDraft(week,version);return {draft,calendar:calendar()};}
  if(name==='staging_menu_next_week_v36'){assert.equal(p.p_base_version,version);assert.equal(p.p_calendar_revision,1);assert.equal(p.p_preference_revision,1);assert.equal(p.p_start_date,rollingCalendarDatesV17(dates[6])[1]);assert.equal(p.p_time_zone,zone);assert.notDeepEqual(p.p_week,week);verifyPersonalReferenceWeekV5(catalog,target,p.p_week);archived=structuredClone({draft,calendar:calendar()});nextWeekCalls++;week=p.p_week;version++;startDate=p.p_start_date;draft=makeDraft(week,version);return {draft,calendar:calendar()};}
  if(name==='staging_personal_period_history_v32'){assert.equal(p.p_goal_revision,snapshot.goalRevision);assert.ok(archived&&archived.draft.version===p.p_version);return archived;}
  throw Error('unexpected RPC '+name);
 });
 await page.addInitScript({content:'('+installGoalWeightFixture.toString()+')("ozidryfvhkcbtpnulakq.supabase.co",'+JSON.stringify(owner)+');const fallback=window.fetch.bind(window);window.fetch=async (input,init)=>{const req=new Request(input,init),url=new URL(req.url);if(url.hostname==="ozidryfvhkcbtpnulakq.supabase.co"){let name=url.pathname.split("/").at(-1);if(/^staging_(personal|menu)_/.test(name)){try{return new Response(JSON.stringify(await window.rpcV40(name,await req.json())),{status:200,headers:{"content-type":"application/json"}});}catch(e){return new Response(JSON.stringify({message:String(e)}),{status:400,headers:{"content-type":"application/json"}});}}}return fallback(input,init)};'});
 await page.goto(origin+'/staging-nutrition-personal-goal');
 const shop=page.getByRole('region',{name:'Покупки'}),openButton=page.getByRole('button',{name:'Список покупок',exact:true}),backButton=page.getByRole('button',{name:'Вернуться к меню',exact:true});
 const menuPath=origin+'/staging-nutrition-personal-goal',shoppingPath=menuPath+'/shopping';
 const openShopping=async()=>{await openButton.click();await page.waitForURL(shoppingPath);await shop.waitFor();assert.equal(await page.getByRole('heading',{name:'Твой план питания'}).isVisible(),false);};
 const backToMenu=async()=>{await backButton.click();await page.waitForURL(menuPath);await openButton.waitFor();assert.equal(await shop.isVisible(),false);};
 const calc=shop.getByRole('button',{name:'Рассчитать продукты',exact:true});const purchaseList=shop.getByRole('list',{name:'Список покупок',exact:true});
 await openButton.waitFor({timeout:30000});
 if(process.env.POTOK_V53_PREP==='1'){
  assert.equal(catalogDigest,personalCatalogDigestV51);
  const prepPath=menuPath+'/prep',prepButton=page.getByRole('button',{name:'Заготовки и хранение',exact:true});
  const prep=page.getByRole('region',{name:'Заготовки из меню'});
  await page.setViewportSize({width:320,height:680});
  await openShopping();await shop.getByRole('button',{name:'2 дня'}).click();await calc.click();await shop.getByText('Проверено: 8 приёмов пищи.',{exact:true}).waitFor();await backToMenu();
  await page.getByRole('group',{name:'Дни меню'}).getByRole('button').nth(1).click();
  const openPrep=async()=>{await prepButton.click();await page.waitForURL(prepPath);await prep.waitFor();await prep.getByRole('heading',{name:'План заготовок на неделю',exact:true}).waitFor();assert.equal(await page.getByRole('heading',{name:'Твой план питания'}).isVisible(),false);assert.equal(await shop.isVisible(),false);assert.equal(await page.getByRole('heading',{name:'Заготовки и хранение',exact:true}).evaluate(el=>document.activeElement===el),true);};
  const assertGroups=async()=>{
   const decoded=await decodePersonalDraftV5(draft,catalog,target);
   const fact={goalRevision:snapshot.goalRevision,version,calendarRevision:1,today,recorded:[]} as any;
   const expected=deriveMealPrepV53(decoded,catalog,calendar(),today,blocked,fact)!;
   assert(expected.groups.length>0);
   const expectedNames=expected.groups.map(g=>g.recipe.name).sort();
   await page.waitForFunction(names=>JSON.stringify([...document.querySelectorAll('section[aria-label="Заготовки из меню"] h4')].map(e=>e.textContent).sort())===JSON.stringify(names)&&!document.querySelector('section[aria-label="Заготовки из меню"]')?.textContent?.includes('Сегодняшние приёмы не включены'),expectedNames,{timeout:30000});
   assert.deepEqual((await prep.getByRole('heading',{level:4}).allTextContents()).sort(),expectedNames);
   for(const name of ['Завтраки','Обеды','Ужины','Перекусы'])assert.equal(await prep.getByRole('heading',{name,exact:true}).isVisible(),true);
   assert.equal(await prep.getByRole('button').count(),0);
  };
  const original=JSON.stringify(week);await openPrep();await assertGroups();
  assert.equal(await page.getByText('Безопасное хранение',{exact:true}).isVisible(),true);
  assert.equal(await page.getByText('Идеи из практики',{exact:true}).count(),0);
  assert.equal(await prep.getByText('Приготовь мясо или рыбу заранее и раздели на порции.',{exact:true}).count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  if(process.env.POTOK_UI_SCREENSHOTS)await page.screenshot({path:process.env.POTOK_UI_SCREENSHOTS+'/prep-page.png'});
  if(await prep.locator('summary').count()){await prep.locator('summary').first().click();assert.equal(await prep.locator('details[open]').count(),1);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
  await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));const header=await backButton.boundingBox();assert.ok(header&&header.y>=0&&header.y+header.height<100);
  await page.goBack();await page.waitForURL(menuPath);await prepButton.waitFor();assert.equal(await prep.isVisible(),false);assert.equal(await page.getByRole('group',{name:'Дни меню'}).getByRole('button').nth(1).getAttribute('aria-pressed'),'true');
  await page.goForward();await page.waitForURL(prepPath);await prep.waitFor();await backToMenu();
  assert.equal(await prepButton.evaluate(el=>document.activeElement===el),true);
  assert.equal(JSON.stringify(week),original);assert.equal(recordCalls,0);assert.equal(undoCalls,0);assert.equal(fullSwapCalls,0);assert.equal(shoppingCalls.length,1);
  await openShopping();await shop.getByText('Проверено: 8 приёмов пищи.',{exact:true}).waitFor();assert.equal(shoppingCalls.length,1);await backToMenu();
  await page.getByRole('group',{name:'Дни меню'}).getByRole('button').nth(swap.day).click();
  await page.locator('article').nth(swap.slot).getByRole('button',{name:/Заменить/}).click();const dialog=page.getByRole('dialog');await dialog.getByLabel('Что заменить?').selectOption(swap.component!);const choice=dialog.getByRole('button').filter({hasText:swap.name});await choice.waitFor();await choice.click();await dialog.getByRole('button',{name:'Выбрать',exact:true}).click();await page.getByText('Приём пищи заменён. КБЖУ и покупки пересчитаны. Остальные приёмы не изменились.',{exact:true}).waitFor({timeout:30000});
  assert.equal(fullSwapCalls,1);await openPrep();await assertGroups();await backToMenu();
  await openShopping();await shop.getByText('Проверено: 8 приёмов пищи.',{exact:true}).waitFor();assert.equal(shoppingCalls.at(-1)?.version,version);await backToMenu();
  await page.goto(prepPath);await prep.waitFor();await prep.getByRole('heading',{name:'План заготовок на неделю',exact:true}).waitFor();await assertGroups();await backToMenu();
  assert.equal(recordCalls,0);assert.equal(undoCalls,0);assert.equal(fullSwapCalls,1);assert.deepEqual(errors,[]);
  console.log('PASS V55 mobile prep: 320px, direct route, browser back/forward, fixed return, source content, current exact groups, replacement refresh, shopping preservation, no fact/stock writes');
 }else if(v51Fixture){
  await openShopping();await shop.getByRole('button',{name:'2 дня'}).click();await calc.click();await shop.getByText('Проверено: 8 приёмов пищи.',{exact:true}).waitFor();await backToMenu();
  const original=structuredClone(week),old=original[0][0].find(p=>by.get(p.id)?.role==='BEVERAGE')!;
  const options=mealReplacementChoicesV44(catalog,target,week,0,blocked,prefs)[0].components.find(c=>c.componentId===old.id)!.options;
  const green=options.find(o=>o.plate.some(p=>p.id==='V51_GREEN_TEA'))!;assert(green);
  const herbal=options.find(o=>o.plate.some(p=>p.id==='V49_CHAMOMILE'))!;assert(herbal);
  await page.setViewportSize({width:320,height:680});
  if(old.id==='V49_DECAF')await page.locator('article').nth(0).getByText('Напиток из ранее сохранённого плана не соответствует текущим настройкам. Его можно заменить.').waitFor();
  await page.locator('article').nth(0).getByRole('button',{name:/Заменить/}).click();
  const dialog=page.getByRole('dialog');await dialog.getByLabel('Что заменить?').selectOption(old.id);
  await dialog.getByRole('button',{name:herbal.name.replace(/Ромашковый чай без сахара/g,'Травяной чай (ромашковый) без сахара'),exact:true}).waitFor();
  assert.equal(await dialog.getByRole('button',{name:/декофеинизированный|безлактоз/i}).count(),0);
  const button=dialog.getByRole('button',{name:green.name,exact:true});await button.waitFor();assert.equal(await button.getAttribute('aria-expanded'),'false');
  await button.click();assert.equal(fullSwapCalls,0);assert.equal(await dialog.evaluate(el=>el.scrollWidth>el.clientWidth),false);
  await dialog.getByRole('button',{name:'Выбрать',exact:true}).click();await page.getByText('Приём пищи заменён. КБЖУ и покупки пересчитаны. Остальные приёмы не изменились.',{exact:true}).waitFor({timeout:30000});
  assert.equal(await page.locator('article').nth(0).getByText('Напиток из ранее сохранённого плана не соответствует текущим настройкам. Его можно заменить.').count(),0);
  assert.equal(fullSwapCalls,1);assert.deepEqual(week[0][0],green.plate);assert.deepEqual(week[0].slice(1),original[0].slice(1));assert.deepEqual(week.slice(1),original.slice(1));
  await openShopping();await shop.getByText('Проверено: 8 приёмов пищи.',{exact:true}).waitFor();assert.equal(shoppingCalls.at(-1)?.version,version);await backToMenu();
  assert.equal(recordCalls,0);await page.getByRole('button',{name:'Поел',exact:true}).first().click();await page.getByText('Приём пищи записан в дневник.').waitFor({timeout:30000});assert.equal(recordCalls,1);
  await page.getByRole('button',{name:'Отменить запись',exact:true}).first().click();await page.getByText('Запись из меню отменена.').waitFor();assert.equal(undoCalls,1);
  assert.deepEqual(errors,[]);console.log('PASS V51 mobile green/herbal labels, exact one-slot update, shopping, explicit fact/undo');
 }else if(v50Fixture){
  await openShopping();await shop.getByRole('button',{name:'2 дня'}).click();await calc.click();await shop.getByText('Проверено: 8 приёмов пищи.',{exact:true}).waitFor();await backToMenu();
  const original=structuredClone(week);
  const choices=mealReplacementChoicesV44(catalog,target,week,0,blocked,prefs)[0].components.find(c=>c.componentId==='V49_DECAF')!.options;
  const black=choices.find(o=>o.plate.some(p=>p.id==='V35_BD02'))!;
  const tea=choices.find(o=>o.plate.some(p=>p.id==='V35_BD01'))!;
  assert.ok(black&&tea);assert.equal(black.plate.filter(p=>original[0][0].some(q=>q.id===p.id&&q.twelfths!==p.twelfths)).length,2);
  await page.setViewportSize({width:320,height:680});await page.locator('article').nth(0).getByRole('button',{name:/Заменить/}).click();
  const dialog=page.getByRole('dialog');await dialog.getByLabel('Что заменить?').selectOption('V49_DECAF');
  const button=dialog.getByRole('button',{name:black.name,exact:true});
  await dialog.getByRole('button',{name:tea.name,exact:true}).waitFor();
  await button.waitFor();assert.equal(await button.getAttribute('aria-expanded'),'false');await button.click();
  const contents=await dialog.innerText();assert.ok(contents.includes('Изменится порция: Овсяная каша')&&contents.includes('Изменится порция: Яйца')&&contents.includes('→'));
  assert.equal(await dialog.evaluate(el=>el.scrollWidth>el.clientWidth),false);assert.equal(fullSwapCalls,0);
  await button.click();assert.equal(await dialog.getByRole('button',{name:'Выбрать',exact:true}).count(),0);
  await button.click();await dialog.getByRole('button',{name:'Выбрать',exact:true}).click();
  await page.getByText('Приём пищи заменён. КБЖУ и покупки пересчитаны. Остальные приёмы не изменились.',{exact:true}).waitFor({timeout:30000});
  assert.equal(fullSwapCalls,1);assert.deepEqual(week[0][0],black.plate);assert.deepEqual(week[0].slice(1),original[0].slice(1));assert.deepEqual(week.slice(1),original.slice(1));
  await openShopping();await shop.getByText('Проверено: 8 приёмов пищи.',{exact:true}).waitFor();assert.equal(shoppingCalls.at(-1)?.version,version);await backToMenu();
  assert.equal(recordCalls,0);await page.getByRole('button',{name:'Поел',exact:true}).first().click();await page.getByText('Приём пищи записан в дневник.').waitFor({timeout:30000});assert.equal(recordCalls,1);
  await page.getByRole('button',{name:'Отменить запись',exact:true}).first().click();await page.getByText('Запись из меню отменена.').waitFor();assert.equal(undoCalls,1);
  assert.deepEqual(errors,[]);console.log('PASS V50 boundary mobile: regular tea/coffee, both changed portions previewed, exact one-slot update, shopping, explicit fact/undo');
 }else if(tight){
  await openShopping();await shop.getByRole('button',{name:'2 дня'}).click();await calc.click();await shop.getByText('Проверено: 8 приёмов пищи.',{exact:true}).waitFor();await backToMenu();
  const original=structuredClone(week),choice=mealReplacementChoicesV44(catalog,target,week,0,blocked,prefs)[0].components.find(c=>c.componentId==='B14')!.options.find(o=>o.plate.some(p=>p.id==='V35_USAL06'&&p.twelfths!==12))!;
  assert.ok(choice,'tight breakfast needs a visible adjacent-portion change');
  await page.locator('article').nth(0).getByRole('button',{name:/Заменить/}).click();const dialog=page.getByRole('dialog');await dialog.getByLabel('Что заменить?').selectOption('B14');
  const button=dialog.getByRole('button').filter({hasText:choice.name});await button.waitFor();assert.equal(await button.getAttribute('aria-expanded'),'false');assert.equal(await dialog.getByText('Новая порция:',{exact:false}).count(),0);await button.click();let contents=await dialog.innerText();assert.ok(contents.includes('Новая порция:')&&contents.includes('Изменится порция:')&&contents.includes('→')&&contents.includes(' г'));await button.click();assert.equal(await dialog.getByRole('button',{name:'Выбрать',exact:true}).count(),0);assert.equal(fullSwapCalls,0);await button.click();
  assert.ok(await dialog.getByRole('heading').isVisible());await dialog.getByRole('button',{name:'Выбрать',exact:true}).click();await page.getByText('Приём пищи заменён. КБЖУ и покупки пересчитаны. Остальные приёмы не изменились.',{exact:true}).waitFor({timeout:30000});assert.equal(fullSwapCalls,1);assert.deepEqual(week[0][0],choice.plate);assert.deepEqual(week[0].slice(1),original[0].slice(1));assert.deepEqual(week.slice(1),original.slice(1));
  await openShopping();await shop.getByText('Проверено: 8 приёмов пищи.',{exact:true}).waitFor();assert.equal(shoppingCalls.at(-1)?.version,version);await backToMenu();
  const beforeDrink=structuredClone(week),drinkChoice=mealReplacementChoicesV44(catalog,target,week,0,blocked,prefs)[0].components.find(c=>c.componentId==='V35_BD05')!.options.find(x=>x.plate.some(p=>p.id==='V35_BD02'));
  assert.ok(drinkChoice,'a selected alternative beverage must be available');
  await page.locator('article').nth(0).getByRole('button',{name:/Заменить/}).click();await dialog.getByLabel('Что заменить?').selectOption('V35_BD05');
  const beverageButton=dialog.getByRole('button',{name:drinkChoice.name,exact:true});await beverageButton.waitFor();assert.equal(await beverageButton.getAttribute('aria-expanded'),'false');assert.equal(await dialog.getByText('Напиток выбирается в разделе «Цель».').count(),0);
  await beverageButton.click();assert.equal(await dialog.getByRole('button',{name:'Выбрать',exact:true}).count(),1);await beverageButton.click();assert.equal(fullSwapCalls,1);await beverageButton.click();await dialog.getByRole('button',{name:'Выбрать',exact:true}).click();
  await page.getByText('Приём пищи заменён. КБЖУ и покупки пересчитаны. Остальные приёмы не изменились.',{exact:true}).waitFor();assert.equal(fullSwapCalls,2);
  assert.deepEqual(week[0][0],drinkChoice.plate);assert.deepEqual(week[0].slice(1),beforeDrink[0].slice(1));assert.deepEqual(week.slice(1),beforeDrink.slice(1));await openShopping();await shop.getByText('Проверено: 8 приёмов пищи.',{exact:true}).waitFor();assert.equal(shoppingCalls.at(-1)?.version,version);await backToMenu();
  console.log('PASS beverage replacement: collapsed detail, no automatic save, explicit choose, only breakfast changed, purchases refreshed');
  assert.equal(recordCalls,0);await page.getByRole('button',{name:'Поел',exact:true}).first().click();await page.getByText('Приём пищи записан в дневник.').waitFor({timeout:30000});assert.equal(recordCalls,1);await page.getByRole('button',{name:'Отменить запись',exact:true}).first().click();await page.getByText('Запись из меню отменена.').waitFor();assert.equal(undoCalls,1);
  assert.deepEqual(errors,[]);console.log('PASS tight breakfast in mobile UI: ingredient grams before click, exactly one slot changed, purchases refreshed, explicit FACT record/undo after flex');
 }else{
assert.equal(await page.locator('input[type=date]').count(),1);assert.equal(await page.getByLabel('Начало меню').inputValue(),today);assert.equal(await page.getByRole('button',{name:'Сохранить дату начала'}).count(),0);assert.equal(await page.getByRole('link',{name:'Настройки питания'}).count(),0);assert.equal(await page.getByRole('button',{name:/Следующая неделя/}).isVisible(),false);const startInput=page.getByLabel('Начало меню');await startInput.fill(dates[1]);await page.getByRole('button',{name:'Сохранить дату начала'}).waitFor();await startInput.fill(today);assert.equal(await page.getByRole('button',{name:'Сохранить дату начала'}).count(),0);await page.setViewportSize({width:320,height:680});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);if(process.env.POTOK_UI_SCREENSHOTS)await page.screenshot({path:process.env.POTOK_UI_SCREENSHOTS+'/compact-320.png'});await page.setViewportSize({width:390,height:844});

 assert.equal(await shop.isVisible(),false);assert.equal(await calc.isVisible(),false);assert.equal(shoppingCalls.length,0);
 await openShopping();await calc.waitFor();assert.equal(shoppingCalls.length,0);assert.equal(await page.getByRole('heading',{name:'Список покупок',exact:true}).evaluate(el=>document.activeElement===el),true);
 await page.goBack();await page.waitForURL(menuPath);await openButton.waitFor();assert.equal(await shop.isVisible(),false);await page.goForward();await page.waitForURL(shoppingPath);await shop.waitFor();await backToMenu();assert.equal(shoppingCalls.length,0);
 // Diary: explicit record/undo, no writes on mount, and future date disabled.
 const eaten=page.getByRole('button',{name:'Поел',exact:true});await eaten.first().waitFor({timeout:30000});assert.equal(recordCalls,0);await eaten.first().click();await page.getByText('Приём пищи записан в дневник.').waitFor({timeout:30000});assert.equal(recordCalls,1);await page.getByRole('button',{name:'Отменить запись',exact:true}).first().click();await page.getByText('Запись из меню отменена.').waitFor();assert.equal(undoCalls,1);
 await page.getByRole('group',{name:'Дни меню'}).getByRole('button').nth(1).click();await page.getByRole('button',{name:'Будущий приём пищи'}).first().waitFor();assert.equal(await page.getByRole('button',{name:'Будущий приём пищи'}).first().isDisabled(),true);
 // Choose a 2-day list; the selected range and calculation must remain after a replacement.
 await openShopping();await shop.getByRole('button',{name:'2 дня'}).click();await shop.getByRole('button',{name:'Рассчитать продукты'}).click();await shop.getByText('Проверено: 8 приёмов пищи.',{exact:true}).waitFor();assert.deepEqual(shoppingCalls,[{version:1,period:{fromDay:1,dayCount:2}}]);
 // The header stays fixed and can take us back even in the middle of the full-page list.
 await purchaseList.waitFor();const beforeReturn=await purchaseList.innerText();
 const viewport=await page.evaluate(()=>{const max=document.documentElement.scrollHeight-innerHeight;window.scrollTo(0,max/2);return {max};});assert.ok(viewport.max>0);await page.waitForFunction(()=>window.scrollY>0);
 const header=await backButton.boundingBox();assert.ok(header&&header.y>=0&&header.y+header.height<100,'return control stays visible mid-list');
 if(process.env.POTOK_UI_SCREENSHOTS)await page.screenshot({path:process.env.POTOK_UI_SCREENSHOTS+'/shopping-page-mid-list.png'});
 await backToMenu();assert.equal(await purchaseList.isVisible(),false);assert.equal(await openButton.evaluate(el=>document.activeElement===el),true);assert.equal(await page.getByRole('group',{name:'Дни меню'}).getByRole('button').nth(1).getAttribute('aria-pressed'),'true');
 assert.equal(shoppingCalls.length,1);await openShopping();await purchaseList.waitFor();assert.equal(await purchaseList.innerText(),beforeReturn);assert.equal(await shop.getByRole('button',{name:'2 дня'}).getAttribute('aria-pressed'),'true');assert.equal(shoppingCalls.length,1);
 // Replacing a meal in the menu refreshes the hidden shopping page for the exact revision.
 await backToMenu();
 await page.getByRole('group',{name:'Дни меню'}).getByRole('button').nth(swap.day).click();
 const meal=page.locator('article').nth(swap.slot);await meal.getByRole('button',{name:/Заменить/}).click();
 const firstDialog=page.getByRole('dialog');
 if(flex){await firstDialog.getByLabel('Что заменить?').selectOption(swap.component!);const choice=firstDialog.getByRole('button').filter({hasText:swap.name});await choice.waitFor();assert.equal(await choice.getAttribute('aria-expanded'),'false');await choice.click();assert.ok((await firstDialog.innerText()).includes('Новая порция:'));await firstDialog.getByRole('button',{name:'Выбрать',exact:true}).click();await page.getByText('Приём пищи заменён. КБЖУ и покупки пересчитаны. Остальные приёмы не изменились.').waitFor({timeout:30000});assert.equal(fullSwapCalls,1);}
 else{await firstDialog.getByRole('button',{name:swap.name,exact:true}).click();await firstDialog.getByRole('button',{name:'Выбрать',exact:true}).click();await page.getByText('Гарнир заменён. Остальные блюда не изменились.').waitFor({timeout:30000});assert.equal(swapCalls,1);}
 assert.equal(await shop.isVisible(),false);assert.equal(await purchaseList.isVisible(),false);assert.equal(await calc.isVisible(),false);
 for(let i=0;i<30&&shoppingCalls.length<2;i++)await new Promise(r=>setTimeout(r,100));assert.deepEqual(shoppingCalls,[{version:1,period:{fromDay:1,dayCount:2}},{version:2,period:{fromDay:1,dayCount:2}}]);
 await openShopping();await shop.getByText('Проверено: 8 приёмов пищи.',{exact:true}).waitFor();await purchaseList.waitFor();assert.equal(await shop.getByRole('button',{name:'2 дня'}).getAttribute('aria-pressed'),'true');assert.equal(shoppingCalls.length,2);await backToMenu();
 console.log('PASS separate shopping URL, browser back/forward, fixed return, same day/range, background refresh without rebuild');
 assert.deepEqual(errors,[]);assert.equal(recordCalls,1);assert.equal(undoCalls,1);console.log('PASS mobile route: no auto diary write, explicit record/undo, future disabled; replacement keeps shopping range and re-fetches exactly one new revision');
 // The actual V41 worker supplies a distinct replacement for each slot.
 // Verify all four controls on a real mobile UI, using the new versions after each save.
 for(let slot=0;slot<4;slot++){
  let selected:{day:number;name:string}|undefined;for(let day=0;day<7&&!selected;day++){const options=(flex?mealReplacementChoicesV44(catalog,target,week,day,blocked,prefs).map(x=>x.whole):mealReplacementsV41(catalog,target,week,day,[],{excludeSoup:true,excludeSmoothie:true,breakfastDrinkId:null}))[slot];if(options.length)selected={day,name:options[0].name};}assert.ok(selected);
  await page.getByRole('group',{name:'Дни меню'}).getByRole('button').nth(selected.day).click();
  assert.equal(await page.locator('article').getByRole('button',{name:/Заменить/}).count(),4);
  const control=page.locator('article').nth(slot).getByRole('button',{name:/Заменить/});
  await control.click({timeout:30000});await page.getByRole('dialog').getByRole('button').filter({hasText:selected.name}).click({timeout:30000});await page.getByRole('dialog').getByRole('button',{name:'Выбрать',exact:true}).click();
  await page.getByText('Приём пищи заменён. КБЖУ и покупки пересчитаны. Остальные приёмы не изменились.',{exact:true}).waitFor({timeout:30000});
  assert.equal(fullSwapCalls,slot+1+Number(flex));assert.equal(version,3+slot);
  await openShopping();await shop.getByText('Проверено: 8 приёмов пищи.',{exact:true}).waitFor({timeout:30000});assert.equal(shoppingCalls.at(-1)?.version,version);await backToMenu();
 }
 console.log('PASS all four mobile meal replacements, exactly one slot changed, purchases revalidated each time');
 // Inspect the menu recipe text and select a single component in a mixed plate.
 let chosenPart:{day:number;slot:number;id:string;name:string;plate:WeekV4[number][number]}|undefined;
 for(let d=0;d<7&&!chosenPart;d++){const choices=mealReplacementChoicesV44(catalog,target,week,d,[],{excludeSoup:true,excludeSmoothie:true,breakfastDrinkId:null});for(let s=0;s<4&&!chosenPart;s++){if(week[d][s].length<2)continue;const c=choices[s].components.find(c=>c.options.length>0&&by.get(c.componentId)?.role!=='CARB_SIDE');if(c){chosenPart={day:d,slot:s,id:c.componentId,name:c.options[0].name,plate:c.options[0].plate};}}}assert.ok(chosenPart,'fixture has a non-garnish component swap');
 await page.getByRole('group',{name:'Дни меню'}).getByRole('button').nth(chosenPart.day).click();const article=page.locator('article').nth(chosenPart.slot);await article.locator('summary').first().click();await article.getByText('Ингредиенты на порцию',{exact:true}).first().waitFor();assert.equal(await article.getByText('выход приготовленного блюда не подтверждён',{exact:false}).count(),0);
 const beforePart=structuredClone(week),startVersion=version;await article.getByRole('button',{name:/Заменить/}).click();const dialog=page.getByRole('dialog');await dialog.getByLabel('Что заменить?').selectOption(chosenPart.id);await dialog.getByRole('button').filter({hasText:chosenPart.name}).click();await dialog.getByRole('button',{name:'Выбрать',exact:true}).click();await page.getByText('Приём пищи заменён. КБЖУ и покупки пересчитаны. Остальные приёмы не изменились.',{exact:true}).waitFor();assert.equal(fullSwapCalls,5+Number(flex));assert.equal(version,startVersion+1);assert.deepEqual(week[chosenPart.day][chosenPart.slot],chosenPart.plate);const retained=beforePart[chosenPart.day][chosenPart.slot].filter(p=>p.id!==chosenPart!.id);assert(retained.every(p=>week[chosenPart!.day][chosenPart!.slot].some(q=>q.id===p.id)));assert(retained.filter(p=>week[chosenPart!.day][chosenPart!.slot].some(q=>q.id===p.id&&q.twelfths!==p.twelfths)).length<=Number(flex));await openShopping();await shop.getByText('Проверено: 8 приёмов пищи.',{exact:true}).waitFor();assert.equal(shoppingCalls.at(-1)?.version,version);await backToMenu();console.log('PASS one selected non-garnish component changed, others identical; no technical yield label');

 const afterSwap=structuredClone(draft),previousVersion=version;await page.getByText('Следующая неделя и история',{exact:true}).click();await page.getByRole('button',{name:/Следующая неделя/}).click();await page.getByText('Следующая неделя сохранена. Предыдущая доступна в истории.',{exact:true}).waitFor({timeout:90000});assert.equal(nextWeekCalls,1);assert.equal(version,previousVersion+1);assert.deepEqual(archived!.draft,afterSwap);
 await openShopping();await shop.getByText('Проверено: 8 приёмов пищи.',{exact:true}).waitFor();assert.equal(shoppingCalls.at(-1)?.version,previousVersion+1);await backToMenu();
 await page.getByRole('button',{name:'Открыть меню на сегодня'}).click();await page.getByText('Предыдущая неделя этой цели.',{exact:true}).waitFor();await openShopping();await shop.getByText('Проверено: 8 приёмов пищи.',{exact:true}).waitFor();assert.equal(shoppingCalls.at(-1)?.version,previousVersion);assert.deepEqual(archived!.draft,afterSwap);await backToMenu();
 await page.getByRole('button',{name:'Вернуться к последней неделе'}).click();await page.getByText('Следующая неделя и история',{exact:true}).waitFor();await page.getByText('Следующая неделя и история',{exact:true}).click();await page.getByRole('button',{name:/Следующая неделя/}).waitFor();assert.equal(nextWeekCalls,1);assert.equal(recordCalls,1);assert.equal(undoCalls,1);assert.deepEqual(errors,[]);console.log('PASS actual worker next-week save + archived prior week remains unchanged + archive shopping');
 await page.goto(shoppingPath);await shop.waitFor({timeout:30000});assert.equal(await page.getByRole('heading',{name:'Твой план питания'}).isVisible(),false);await backToMenu();assert.equal(nextWeekCalls,1);assert.deepEqual(errors,[]);console.log('PASS direct shopping URL and safe return to current menu');
 }
}finally{await browser.close();}
