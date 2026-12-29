import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {installGoalWeightFixture} from '../android/goal-weight-fixture.mjs';
import {decodePersonalCatalogV28,personalCatalogDigestV35} from '../../src/services/stagingMultiGoalPilotV4';
import {decodePersonalGoalTargetV5,personalGoalContractV5,personalGoalPolicyRevisionV5} from '../../src/services/stagingPersonalGoalTargetV5';
import {generateVariedPersonalReferenceWeekV31,verifyPersonalReferenceWeekV5} from '../../src/services/stagingMultiGoalVarietyV4';
import {decodePersonalDraftV5} from '../../src/services/stagingPersonalGoalPilotV5';
// Usage: node --import tsx scripts/contracts/staging-recipe-egg-display-v40-browser.mts <dist> <catalog-json> <chromium-module>
// Read-only exact reviewed catalog + locally generated verified week. No real account/RPC writes.
const [distPath,catalogPath,binaryModule]=process.argv.slice(2);if(!distPath||!catalogPath||!binaryModule)throw Error('dist, catalog fixture and Chromium module required');
const catalog=await decodePersonalCatalogV28(JSON.parse(await readFile(catalogPath,'utf8')).catalog,personalCatalogDigestV35),map=new Map(catalog.map(r=>[r.id,r]));
const snapshot={contract:personalGoalContractV5,goalRevision:'a1111111-1111-4111-8111-111111111111',goal:'loss',targetPolicyRevision:personalGoalPolicyRevisionV5,calories:'1712',protein:'112',fat:'60',carbs:'181'};
const canonical=(x:unknown):string=>typeof x==='object'&&x!==null?Array.isArray(x)?'['+x.map(canonical).join(',')+']':'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical((x as Record<string,unknown>)[k])).join(',')+'}':JSON.stringify(x);
const wire={snapshot,targetDigest:createHash('sha256').update(canonical({domain:snapshot.contract,payload:snapshot})).digest('hex')};
const target=await decodePersonalGoalTargetV5(wire),eggName='Яйцо куриное, целое, без скорлупы';
const startDate='2026-12-29';
let week:ReturnType<typeof generateVariedPersonalReferenceWeekV31>['week']|undefined,selected:{day:number,id:string,twelfths:number}|undefined;
for(let v=0;v<8&&!selected;v++){
 const result=generateVariedPersonalReferenceWeekV31(catalog,target,{startDate,baseVersion:v,includeSoup:false,includeSmoothies:false});
 if(result.status!=='WITNESS')continue;week=result.week;
 for(let day=0;day<7&&!selected;day++)for(const p of week[day].flat()){
  const r=map.get(p.id)!;if(!r.referenceOnly&&r.ingredients.some(x=>x.name===eggName&&x.state==='raw'&&x.unit==='g')){selected={day:day+1,id:p.id,twelfths:p.twelfths};break;}
 }
}
assert(week&&selected,'Expected valid generated week with an exact legacy whole egg');
const totals=verifyPersonalReferenceWeekV5(catalog,target,week).totals,axes=['calories','protein','fat','carbs','fiber'] as const,slots=['breakfast','lunch','dinner','snack'];
const amount=(p:{id:string,twelfths:number},axis:typeof axes[number])=>Math.round(Number(map.get(p.id)!.nutrition[axis])*1000)*p.twelfths;
const draft={contract:'potok-staging-personal-goal-draft-v5',catalogDigest:personalCatalogDigestV35,status:'REFERENCE_ONLY',goal:'loss',mayActivate:false,createsDiaryFact:false,createsCookEvent:false,claimsPreparedBatch:false,createdAt:startDate+'T00:00:00Z',version:1,target:wire,days:week.map((d,i)=>({day:i+1,totals:totals[i],meals:d.map((portions,k)=>({mealType:slots[k],portions,nutrition:Object.fromEntries(axes.map(axis=>[axis,portions.reduce((s,p)=>s+amount(p,axis),0)/12000]))}))}))};
await decodePersonalDraftV5(draft,catalog,target);
console.log('Verified fixture',selected,map.get(selected.id)!.name);if(process.env.POTOK_FIXTURE_ONLY==='1')process.exit(0);
const ctx={contract:'potok-staging-personal-goal-pilot-v5',catalogDigest:personalCatalogDigestV35,status:'CONFIRMED',target:wire,draft,history:[],catalog,exclusions:{revision:0,keys:[],blocked:[]},baseVersion:1,previousPlanIncompatible:false,calendar:null};
const origin='https://potok-v40-egg.test',host='ozidryfvhkcbtpnulakq.supabase.co',dist=resolve(distPath),mime:Record<string,string>={'.js':'application/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
const binary=(await import(binaryModule)).default,browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args??['--no-sandbox','--disable-dev-shm-usage']});
try{
 const page=await browser.newPage({viewport:{width:360,height:800},serviceWorkers:'block'}),errors:string[]=[],writes:string[]=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();const file=resolve(dist,route.request().isNavigationRequest()?'index.html':url.pathname.replace(/^\//,''));if(!file.startsWith(dist+sep))return route.abort();try{await route.fulfill({body:await readFile(file),contentType:mime[extname(file)]??'application/octet-stream'});}catch{await route.fulfill({status:404});}});
 await page.exposeFunction('eggFixtureV40',(name:string)=>{
  if(name==='staging_personal_calendar_read_v17')return ctx;
  if(name==='staging_personal_periods_v32')return {contract:'potok-staging-periods-v32',periods:[],total:0,offset:0};
  if(name==='staging_menu_preferences_read_v36')return {contract:'potok-staging-menu-preferences-v36',revision:0,excludeSoup:true,excludeSmoothie:true,breakfastDrinkId:null};
  writes.push(name);throw Error('Unexpected RPC '+name);
 });
 await page.addInitScript({content:`(${installGoalWeightFixture.toString()})(${JSON.stringify(host)});const fallback=window.fetch.bind(window);window.fetch=async (input,init)=>{const req=new Request(input,init),u=new URL(req.url);const name=u.pathname.split('/').at(-1);if(u.hostname===${JSON.stringify(host)}&&name.startsWith('staging_')){const j=(x,status=200)=>new Response(JSON.stringify(x),{status,headers:{'content-type':'application/json'}});try{return j(await window.eggFixtureV40(name));}catch(e){return j({message:String(e)},400);}}return fallback(input,init);};`});
 await page.goto(origin+'/staging-nutrition-personal-goal');
 const group=page.getByRole('group',{name:'Дни меню'});await group.waitFor({timeout:30000});await group.getByRole('button',{name:String(selected.day),exact:true}).click();
 const recipe=map.get(selected.id)!,ingredient=recipe.ingredients.find(x=>x.name===eggName)!,grams=Number(ingredient.amount)*selected.twelfths/12,fmt=(v:number)=>v.toLocaleString('ru-RU',{maximumFractionDigits:2});
 const details=page.locator('details').filter({has:page.locator('summary').filter({hasText:recipe.name})});await details.locator('summary').click();
 const row=details.getByRole('listitem').filter({hasText:eggName});await row.getByText('≈ '+fmt(grams/50)+' шт. ('+fmt(grams)+' г)',{exact:true}).waitFor();
 const method=await details.locator('p').filter({hasNotText:'Расчётная порция; выход приготовленного блюда не подтверждён.'}).allTextContents();assert(method.some(x=>x.trim().length>20),'verified legacy recipe must show a cooking method');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
 console.log('PASS actual saved-menu route, day',selected.day,recipe.name,fmt(grams),'g, approximate pieces and retained grams, cooking method present, zero mutations');
}finally{await browser.close();}
