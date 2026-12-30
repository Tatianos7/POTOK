import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { chromium } from 'playwright';
import { installGoalWeightFixture } from '../android/goal-weight-fixture.mjs';

// Run against built Production or all-flags Staging bundle using synthetic auth + RPC-denied Free scope.
// Every external request is intercepted; no hosted server/account is touched.
const dir=resolve(process.argv[2]??'dist'), stage=process.argv[3]==='staging';
const base=stage?'/':'/POTOK/';
const origin='https://potok-free-isolation.test';
const host=stage?'ozidryfvhkcbtpnulakq.supabase.co':'dtsdnhbcwpbfrhcazqkb.supabase.co';
const mime={'.js':'application/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
const routes=['goal/ready','staging-nutrition-variety','staging-nutrition-goals','staging-source-review','staging-snack-source-review','staging-dairy-source-review','staging-menu-source-review','staging-smoothie-source-review','staging-nutrition-personal-goal','staging-nutrition-personal-goal/shopping','staging-nutrition-components','staging-nutrition-pilot'];
const runtime=process.env.POTOK_CHROMIUM_MODULE?(await import(process.env.POTOK_CHROMIUM_MODULE)).default:null;
const browser=await chromium.launch({executablePath:runtime?await runtime.executablePath():process.env.POTOK_CHROMIUM || undefined,args:runtime?.args??['--no-sandbox','--disable-dev-shm-usage']});
try {
 const page=await browser.newPage({viewport:{width:360,height:800},serviceWorkers:'block'});
 const errors=[],network=[],premiumReads=[],premiumWrites=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url());if(u.origin!==origin){network.push(u.hostname);return route.abort();}
  const relative=route.request().isNavigationRequest()?(base==='/POTOK/'&&u.pathname!==base?'404.html':'index.html'):u.pathname.slice(base.length);
  const f=resolve(dir,relative);if(!f.startsWith(dir+sep))return route.abort();
  try{await route.fulfill({body:await readFile(f),contentType:mime[extname(f)]??'application/octet-stream'});}catch{await route.fulfill({status:404});}
 });
 await page.exposeFunction('premiumIsolationV40',name=>{if(/(set|save|activate|preview|publish|generate|exclusions|commit|retract|undo|confirm)/.test(name))premiumWrites.push(name);else premiumReads.push(name);});
 await page.addInitScript({content:`(${installGoalWeightFixture.toString()})(${JSON.stringify(host)});const fallback=window.fetch.bind(window);window.fetch=async (input,init)=>{const req=new Request(input,init),u=new URL(req.url);if(u.hostname===${JSON.stringify(host)}){const j=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});const name=u.pathname.split('/').at(-1);if(name==='get_entitlements')return j({tier:'free',flags:{}});if(name.startsWith('staging_')){await window.premiumIsolationV40(name);return j({code:'42501',message:'V5_ACCESS'},403);}if(name==='user_profiles'&&req.method==='GET'){const row={id_user:'0bdf0804-0bdf-4080-a0bf-08040bdf0804',user_id:'0bdf0804-0bdf-4080-a0bf-08040bdf0804',first_name:'Тест',is_admin:false};return j(req.headers.get('accept')?.includes('vnd.pgrst.object')?row:[row]);}}return fallback(input,init);};`});
 await page.goto(origin+base+'goal');
 const edit=page.getByRole('button',{name:stage?'Изменить цель':'ИЗМЕНИТЬ ЦЕЛЬ',exact:true});await edit.waitFor({timeout:30000});
 assert.equal(await page.locator('#food-preferences').count(),0);assert.equal(await page.getByRole('button',{name:'Открыть меню',exact:true}).count(),0);
 await edit.click();await page.locator('input[name=goal]').first().waitFor();
 assert.deepEqual(await page.locator('input[name=goal]').evaluateAll(els=>els.map(el=>el.value)),['weight-loss','maintain','gain']);
 assert.equal(await page.locator('input[name=trainingKind]').count(),0);assert.equal(await page.locator('#food-preferences').count(),0);
 await page.getByRole('button',{name:'Закрыть',exact:true}).last().click();
 await page.goto(origin+base+'nutrition');await page.getByRole('heading',{name:'Дневник питания',exact:true}).waitFor();
 assert.equal(await page.getByText('Из меню',{exact:true}).count(),0);assert.equal(await page.getByText('Отменить приём из меню',{exact:true}).count(),0);
 await page.goto(origin+base+'workouts');await page.getByRole('heading',{name:'Дневник тренировок',exact:true}).waitFor();
 await page.goto(origin+base+'profile');await page.getByRole('heading',{name:'Профиль',exact:true}).waitFor();await page.getByText('Тариф: FREE',{exact:true}).waitFor();
 if(stage){
  await page.goto(origin+base+'staging-nutrition-personal-goal');await page.getByText('Тест недоступен. Проверьте вход или обновите страницу.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:/Сгенерировать/i}).count(),0);
  assert(premiumReads.includes('staging_premium_goal_scope_v19'));assert(premiumReads.includes('staging_personal_calendar_read_v17'));
  await page.goto(origin+base+'staging-nutrition-personal-goal/shopping');await page.getByText('Не удалось подтвердить меню. Обнови данные.',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Рассчитать продукты'}).count(),0);assert(!premiumReads.includes('staging_menu_preferences_read_v36'));assert(!premiumReads.some(n=>n.includes('shopping'))); // denied context cannot fetch shopping
 }else{
  for(const path of routes){await page.goto(origin+base+path);await page.waitForURL(u=>u.pathname===base,{timeout:15000});}
  assert.deepEqual(premiumReads,[]);
 }
 assert.deepEqual(premiumWrites,[]);assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
 console.log('PASS',stage?'Staging Free denied':'Production all pilot flags','three Free goals, no food editor, no privileged data/operations, nutrition, workouts, Free profile, protected pilot paths');
} finally {await browser.close();}
