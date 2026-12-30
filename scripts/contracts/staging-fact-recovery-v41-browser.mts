import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {installGoalWeightFixture} from '../android/goal-weight-fixture.mjs';
import {decodePersonalCatalogV28,personalCatalogDigestV35} from '../../src/services/stagingMultiGoalPilotV4';
import {decodePersonalGoalTargetV5,personalGoalContractV5,personalGoalPolicyRevisionV5} from '../../src/services/stagingPersonalGoalTargetV5';
import {canonicalJsonV1} from '../../src/utils/adaptiveNutritionWireV1';
import {generateVariedPersonalReferenceWeekV31,swapPersonalReferenceSideV5,verifyPersonalReferenceWeekV5,type WeekV4} from '../../src/services/stagingMultiGoalVarietyV4';
import {derivePersonalShoppingV6,type ShoppingFactV6,type ShoppingPeriodV6} from '../../src/services/stagingPersonalShoppingV6';
import {localCalendarTodayV17,rollingCalendarDatesV17} from '../../src/services/stagingPersonalCalendarV17';
import {decodePersonalDraftV5,eligiblePersonalSwapsV5} from '../../src/services/stagingPersonalGoalPilotV5';
// Actual mobile route against an intercepted, disposable synthetic account. No network writes.
// Usage: node --import tsx scripts/contracts/staging-fact-recovery-v41-browser.mts <dist> <catalog.json> [chromium executable]
const [distPath,catalogPath,executablePath]=process.argv.slice(2);if(!distPath||!catalogPath)throw Error('dist and catalog required');
const catalog=await decodePersonalCatalogV28(JSON.parse(await readFile(catalogPath,'utf8')).catalog,personalCatalogDigestV35);
const snapshot={contract:personalGoalContractV5,goalRevision:'a1111111-1111-4111-8111-111111111111',goal:'loss',targetPolicyRevision:personalGoalPolicyRevisionV5,calories:'1712',protein:'112',fat:'60',carbs:'181'};
const targetWire={snapshot,targetDigest:createHash('sha256').update(canonicalJsonV1({domain:personalGoalContractV5,payload:snapshot})).digest('hex')};const target=await decodePersonalGoalTargetV5(targetWire);
const owner='0bdf0804-0bdf-4080-a0bf-08040bdf0804',zone='Europe/Moscow',today=localCalendarTodayV17(zone),dates=rollingCalendarDatesV17(today),by=new Map(catalog.map(x=>[x.id,x])),axes=['calories','protein','fat','carbs','fiber'] as const,slots=['breakfast','lunch','dinner','snack'] as const;
const gen=generateVariedPersonalReferenceWeekV31(catalog,target,{startDate:today,baseVersion:0,includeSoup:false,includeSmoothies:false});assert.equal(gen.status,'WITNESS');if(gen.status!=='WITNESS')throw Error('fixture week');
let factAfterSwapCalls=0,factMode:'normal'|'persistent'|'invalid'='normal',recordFailure=false;
let week=gen.week,version=1,startDate=today,nextWeekCalls=0,shoppingCalls:{version:number;period:ShoppingPeriodV6}[]=[],swapCalls=0,recordCalls=0,undoCalls=0,recorded:{date:string;mealType:typeof slots[number];eventId:string;sameGoal:boolean}[]=[];
const nutrition=(plate:WeekV4[number][number])=>Object.fromEntries(axes.map(k=>[k,plate.reduce((s,p)=>s+Math.round(Number(by.get(p.id)!.nutrition[k])*1000)*p.twelfths,0)/12000]));
const makeDraft=(w:WeekV4,v:number)=>({contract:'potok-staging-personal-goal-draft-v5',catalogDigest:personalCatalogDigestV35,target:targetWire,goal:'loss',status:'REFERENCE_ONLY',mayActivate:false,createsDiaryFact:false,createsCookEvent:false,claimsPreparedBatch:false,version:v,createdAt:'2026-12-29T00:00:00Z',days:w.map((d,i)=>({day:i+1,totals:verifyPersonalReferenceWeekV5(catalog,target,w).totals[i],meals:d.map((m,j)=>({mealType:slots[j],portions:m,nutrition:nutrition(m)}))}))});
let draft=makeDraft(week,version);const calendar=()=>({contract:'potok-staging-calendar-v17',goalRevision:snapshot.goalRevision,version,revision:1,startDate,timeZone:zone,dates:rollingCalendarDatesV17(startDate),today,mayActivate:false,createsDiaryFact:false});
 let archived:{draft:typeof draft;calendar:ReturnType<typeof calendar>}|null=null;
 const shown=(v:number)=>v===version?{draft,calendar:calendar()}:archived&&archived.draft.version===v?archived:null;
const context=()=>({contract:'potok-staging-personal-goal-pilot-v5',catalogDigest:personalCatalogDigestV35,status:'CONFIRMED',target:targetWire,draft,history:[],catalog,exclusions:{revision:0,keys:[],blocked:[]},baseVersion:version,previousPlanIncompatible:false,calendar:calendar()});
// The recipe quantities are the real catalog; identities are synthetic for this local UI test.
const names=new Map<string,string>();let idx=40000;
const facts=catalog.map(r=>({id:r.id,ingredients:r.ingredients.map(i=>{const key=[i.name,i.state,i.unit].join('|');if(!names.has(key))names.set(key,`reference:${++idx}`);return {identity:names.get(key)!,name:i.name,state:i.state,unit:i.unit,milli:Math.round(Number(i.amount)*1000),kind:'food'};})})) as ShoppingFactV6[];
const round=(p:Record<string,number>)=>Object.fromEntries(axes.map(k=>[k,Math.round(p[k]*100)/100]));
const preview=(dft=draft)=>dft.days.map(d=>{const meals=d.meals.map(m=>{const parts=m.portions.map(p=>({...p,nutrition:round(nutrition([p]))}));return {mealType:m.mealType,parts,nutrition:Object.fromEntries(axes.map(k=>[k,parts.reduce((s,p)=>s+p.nutrition[k],0)]))};});return {day:d.day,meals,totals:Object.fromEntries(axes.map(k=>[k,meals.reduce((s,m)=>s+m.nutrition[k],0)]))};});
const initial=await decodePersonalDraftV5(draft,catalog,target);
let swap:{day:number;slot:number;id:string;name:string}|undefined;for(const day of [0,1])for(const slot of [1,2]){const opt=eligiblePersonalSwapsV5(catalog,initial,day,slot)[0];if(!swap&&opt)swap={day,slot,id:opt.id,name:opt.name};}assert.ok(swap,'fixture needs one compatible side swap');
const origin='https://potok-shopping-v40.test',dist=resolve(distPath),mime:Record<string,string>={'.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.html':'text/html'};
const browser=await chromium.launch({...(executablePath?{executablePath}:{}),args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const page=await browser.newPage({viewport:{width:390,height:844},timezoneId:zone,serviceWorkers:'block'});const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();const file=resolve(dist,route.request().isNavigationRequest()?'index.html':url.pathname.replace(/^\//,''));if(!file.startsWith(dist+sep))return route.abort();try{await route.fulfill({body:await readFile(file),contentType:mime[extname(file)]??'application/octet-stream'});}catch{await route.fulfill({status:404});}});
 await page.exposeFunction('rpcV40',async(name:string,p:any)=>{
  if(name==='staging_personal_calendar_read_v17')return context();
  if(name==='staging_personal_periods_v32')return {contract:'potok-staging-periods-v32',periods:[{goalRevision:snapshot.goalRevision,version,firstVersion:archived?version:1,target:targetWire,createdAt:draft.createdAt,calendar:calendar()},...(archived?[{goalRevision:snapshot.goalRevision,version:archived.draft.version,firstVersion:1,target:targetWire,createdAt:archived.draft.createdAt,calendar:archived.calendar}]:[])],total:archived?2:1,offset:0};
  if(name==='staging_menu_preferences_read_v36')return {contract:'potok-staging-menu-preferences-v36',revision:1,excludeSoup:true,excludeSmoothie:true,breakfastDrinkId:null};
  if(name==='staging_personal_fact_status_v25'){if(p.p_version===2&&(++factAfterSwapCalls===1||factMode==='persistent'))return {__retry503:true};const show=shown(p.p_version);assert.ok(show);return {contract:'potok-staging-fact-status-v25',goalRevision:snapshot.goalRevision,version:factMode==='invalid'?p.p_version+1:p.p_version,calendarRevision:1,sourceReady:true,today,dateLocked:recorded.length>0,preview:preview(show.draft),recorded};}
  if(name==='staging_personal_fact_record_v25'){assert.equal(p.p_version,version);assert.equal(p.p_day,1);assert.equal(p.p_slot,1);assert.equal(recorded.length,0);recordCalls++;const eventId=randomUUID();recorded=[{date:today,mealType:'breakfast',eventId,sameGoal:true}];if(recordFailure)return {__retry503:true};return {contract:'potok-staging-fact-receipt-v25',status:'RECORDED',date:today,mealType:'breakfast',eventId,entryIds:week[0][0].map(()=>randomUUID()),nutrition:preview()[0].meals[0].nutrition};}
  if(name==='staging_personal_fact_undo_v25'){assert.equal(recorded[0].eventId,p.p_event);undoCalls++;recorded=[];return {contract:'potok-staging-fact-receipt-v25',status:'RETRACTED',date:today,mealType:'breakfast',eventId:p.p_event};}
  if(name==='staging_personal_exclusion_shopping_v12'){const show=shown(p.p_version);assert.ok(show);const period={fromDay:p.p_from_day,dayCount:p.p_day_count} as ShoppingPeriodV6;shoppingCalls.push({version:p.p_version,period});if(p.p_version>1)await new Promise(r=>setTimeout(r,500));return {contract:'potok-staging-personal-shopping-v6',catalogDigest:personalCatalogDigestV35,goalRevision:snapshot.goalRevision,version:p.p_version,targetDigest:target.targetDigest,facts,...derivePersonalShoppingV6(await decodePersonalDraftV5(show.draft,catalog,target),catalog,facts,period)};}
  if(name==='staging_personal_calendar_swap_v17'){assert.equal(p.p_version,version);assert.equal(p.p_day,swap.day+1);assert.equal(p.p_slot,swap.slot+1);assert.equal(p.p_new_side,swap.id);swapCalls++;week=swapPersonalReferenceSideV5(catalog,target,week,swap.day,swap.slot,swap.id).week;version++;draft=makeDraft(week,version);return {draft,calendar:calendar()};}
  if(name==='staging_menu_next_week_v36'){assert.equal(p.p_base_version,version);assert.equal(p.p_calendar_revision,1);assert.equal(p.p_preference_revision,1);assert.equal(p.p_start_date,rollingCalendarDatesV17(dates[6])[1]);assert.equal(p.p_time_zone,zone);assert.notDeepEqual(p.p_week,week);verifyPersonalReferenceWeekV5(catalog,target,p.p_week);archived=structuredClone({draft,calendar:calendar()});nextWeekCalls++;week=p.p_week;version++;startDate=p.p_start_date;draft=makeDraft(week,version);return {draft,calendar:calendar()};}
  if(name==='staging_personal_period_history_v32'){assert.equal(p.p_goal_revision,snapshot.goalRevision);assert.ok(archived&&archived.draft.version===p.p_version);return archived;}
  throw Error('unexpected RPC '+name);
 });
 await page.addInitScript({content:'('+installGoalWeightFixture.toString()+')("ozidryfvhkcbtpnulakq.supabase.co",'+JSON.stringify(owner)+');const fallback=window.fetch.bind(window);window.fetch=async (input,init)=>{const req=new Request(input,init),url=new URL(req.url);if(url.hostname==="ozidryfvhkcbtpnulakq.supabase.co"){let name=url.pathname.split("/").at(-1);if(/^staging_(personal|menu)_/.test(name)){try{const result=await window.rpcV40(name,await req.json());if(result.__retry503)return new Response(JSON.stringify({message:"synthetic connection failure"}),{status:503,headers:{"content-type":"application/json"}});return new Response(JSON.stringify(result),{status:200,headers:{"content-type":"application/json"}});}catch(e){return new Response(JSON.stringify({message:String(e)}),{status:400,headers:{"content-type":"application/json"}});}}}return fallback(input,init)};'});
 await page.goto(origin+'/staging-nutrition-personal-goal');
 const shop=page.getByRole('region',{name:'Покупки'});await shop.waitFor({timeout:30000});
 // Diary: explicit record/undo, no writes on mount, and future date disabled.
 const eaten=page.getByRole('button',{name:'Поел',exact:true});await eaten.first().waitFor({timeout:30000});assert.equal(recordCalls,0);await eaten.first().click();await page.getByText('Приём пищи записан в дневник.').waitFor({timeout:30000});assert.equal(recordCalls,1);await page.getByRole('button',{name:'Отменить запись',exact:true}).first().click();await page.getByText('Запись из меню отменена.').waitFor();assert.equal(undoCalls,1);
 await page.getByRole('group',{name:'Дни меню'}).getByRole('button').nth(1).click();await page.getByRole('button',{name:'Будущий приём пищи'}).first().waitFor();assert.equal(await page.getByRole('button',{name:'Будущий приём пищи'}).first().isDisabled(),true);
 // Choose a 2-day list; the selected range and calculation must remain after a replacement.
 await shop.getByRole('button',{name:'Развернуть покупки',exact:true}).click();await shop.getByRole('button',{name:'2 дня'}).click();await shop.getByRole('button',{name:'Рассчитать продукты'}).click();await shop.getByText('Проверено: 8 приёмов пищи.',{exact:true}).waitFor();assert.deepEqual(shoppingCalls,[{version:1,period:{fromDay:1,dayCount:2}}]);
 await page.getByRole('group',{name:'Дни меню'}).getByRole('button').nth(swap.day).click();
 const meal=page.locator('article').nth(swap.slot);await meal.getByRole('button',{name:/Заменить/}).click();await page.getByRole('dialog').getByRole('button',{name:swap.name,exact:true}).click();await page.getByText('Гарнир заменён. Остальные блюда не изменились.').waitFor({timeout:30000});assert.equal(swapCalls,1);
 await shop.getByText('Проверено: 8 приёмов пищи.',{exact:true}).waitFor({timeout:10000});assert.deepEqual(shoppingCalls,[{version:1,period:{fromDay:1,dayCount:2}},{version:2,period:{fromDay:1,dayCount:2}}]);assert.equal(await shop.getByRole('button',{name:'2 дня'}).getAttribute('aria-pressed'),'true');
 assert.deepEqual(errors,[]);assert.equal(recordCalls,1);assert.equal(undoCalls,1);console.log('PASS mobile route: no auto diary write, explicit record/undo, future disabled; replacement keeps shopping range and re-fetches exactly one new revision');
 await page.getByRole('group',{name:'Дни меню'}).getByRole('button').nth(1).click();
 await page.getByRole('button',{name:'Будущий приём пищи'}).first().waitFor({timeout:15000});
 assert.equal(await page.getByRole('button',{name:'Будущий приём пищи'}).first().isDisabled(),true);
 assert.equal(factAfterSwapCalls,2,'read-only status retried exactly once after transient failure');
 assert.equal(await page.getByText('Не удалось проверить записи дневника.',{exact:false}).count(),0);
 assert.equal(recordCalls,1);assert.equal(undoCalls,1);assert.deepEqual(errors,[]);
 console.log('PASS 503 on first status after replacement recovers automatically; no additional writes, future disabled');
 const reloadMenu=page.getByRole('button',{name:'Обновить меню',exact:true});const retryStatus=page.getByRole('button',{name:'Обновить статус дневника',exact:true});
 factMode='persistent';let reads=factAfterSwapCalls;await reloadMenu.click();await page.getByText('Не удалось проверить записи дневника. Обнови статус.',{exact:true}).waitFor({timeout:15000});await retryStatus.waitFor({timeout:15000});assert.equal(factAfterSwapCalls,reads+2,'persistent transport calls are bounded');assert.equal(await eaten.count(),0,'no write controls on unknown status');
 factMode='normal';await retryStatus.click();await eaten.first().waitFor({timeout:15000});
 factMode='invalid';reads=factAfterSwapCalls;await reloadMenu.click();await page.getByText('Не удалось проверить записи дневника. Обнови статус.',{exact:true}).waitFor({timeout:15000});await retryStatus.waitFor({timeout:15000});assert.equal(factAfterSwapCalls,reads+1,'invalid decoded contract is never retried');assert.equal(await eaten.count(),0);
 factMode='normal';await retryStatus.click();await eaten.first().waitFor({timeout:15000});
 recordFailure=true;await eaten.first().click();await page.getByText('Результат не подтверждён. Обнови статус перед повтором.').waitFor({timeout:15000});assert.equal(recordCalls,2,'mutation itself was attempted once');assert.equal(await eaten.count(),0,'cannot repeat unknown mutation before status check');
 recordFailure=false;await retryStatus.click();await page.getByRole('button',{name:'Отменить запись',exact:true}).first().waitFor({timeout:15000});assert.equal(recordCalls,2,'status recovery proved server recorded exactly once');await page.getByRole('button',{name:'Отменить запись',exact:true}).first().click();await page.getByText('Запись из меню отменена.').waitFor({timeout:15000});assert.equal(undoCalls,2);assert.deepEqual(errors,[]);
 console.log('PASS persistent 503 bounded, invalid payload fail-closed, unknown mutation never retried; recovery verifies receipt');
}finally{await browser.close();}
