import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {installGoalWeightFixture} from '../android/goal-weight-fixture.mjs';
import {chromium} from 'playwright';
type Opts={owner:string;dist:string;rpc:(name:string,args?:any[])=>Promise<any>;module:string;row:()=>Promise<any>};
export async function rehearseNextWeekBrowserV32(opts:Opts){
 const binary=(await import(opts.module)).default;
 const browser=await chromium.launch({executablePath:await binary.executablePath(),args:['--no-sandbox','--disable-dev-shm-usage']});
 const origin='https://potok-stage-period.test',dist=resolve(opts.dist),mime:Record<string,string>={'.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.html':'text/html'};
 const {rpc}=opts;try{
 const page=await browser.newPage({viewport:{width:390,height:844},timezoneId:'Europe/Moscow',serviceWorkers:'block'});const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();const file=resolve(dist,route.request().isNavigationRequest()?'index.html':url.pathname.replace(/^\//,''));if(!file.startsWith(dist+sep))return route.abort();try{await route.fulfill({body:await readFile(file),contentType:mime[extname(file)]??'application/octet-stream'});}catch{await route.fulfill({status:404});}});
 await page.exposeFunction('periodRpc',async(name:string,p:any)=>{
  if(name==='row')return opts.row();
  if(name==='staging_personal_calendar_read_v17')return rpc(name);
  if(name==='staging_personal_periods_v32')return rpc(name,[p.p_offset]);
  if(name==='staging_personal_period_history_v32')return rpc(name,[p.p_goal_revision,p.p_version]);
  if(name==='staging_personal_next_week_v32')return rpc(name,[p.p_goal_revision,p.p_target_digest,p.p_catalog_digest,JSON.stringify(p.p_week),p.p_exclusion_revision,p.p_base_version,p.p_calendar_revision,p.p_start_date,p.p_time_zone]);
  if(name==='staging_personal_fact_status_v25')return rpc(name,[p.p_goal,p.p_digest,p.p_version,p.p_calendar,p.p_exclusion]);
  if(name==='staging_personal_fact_record_v25')return rpc(name,[p.p_goal,p.p_digest,p.p_version,p.p_calendar,p.p_exclusion,p.p_day,p.p_slot,p.p_request]);
  if(name==='staging_personal_fact_undo_v25')return rpc(name,[p.p_event,p.p_request]);
  if(name==='staging_personal_exclusion_shopping_v12')return rpc(name,[p.p_goal_revision,p.p_version,p.p_from_day,p.p_day_count,p.p_exclusion_revision]);
  throw Error('unexpected RPC '+name);
 });
 await page.addInitScript({content:'('+installGoalWeightFixture.toString()+')("ozidryfvhkcbtpnulakq.supabase.co",'+JSON.stringify(opts.owner)+');const fallback=window.fetch.bind(window);window.fetch=async (input,init)=>{const req=new Request(input,init),url=new URL(req.url);if(url.hostname==="ozidryfvhkcbtpnulakq.supabase.co"){let name=url.pathname.split("/").at(-1);if(url.pathname.endsWith("/user_goals")&&req.method==="GET")name="row";if(name==="row"||/^(staging_personal_(calendar_read_v17|periods_v32|period_history_v32|next_week_v32|fact_(status|record|undo)_v25|exclusion_shopping_v12))$/.test(name)){try{let data=await window.periodRpc(name,req.method==="GET"?{}:await req.json());if(name==="row"&&!req.headers.get("accept")?.includes("vnd.pgrst.object"))data=[data];return new Response(JSON.stringify(data),{status:200,headers:{"content-type":"application/json"}});}catch(e){return new Response(JSON.stringify({message:String(e)}),{status:400,headers:{"content-type":"application/json"}});}}}return fallback(input,init);};'});
 const before=await rpc('staging_personal_calendar_read_v17');
 await page.goto(origin+'/staging-nutrition-personal-goal');
 const next=page.getByRole('button',{name:/Следующая неделя/});await next.waitFor({timeout:60000});
 await page.getByRole('button',{name:'Открыть меню на сегодня'}).click({timeout:30000});
 await page.getByText('Предыдущая неделя этой цели.',{exact:true}).waitFor({timeout:30000});
 await page.getByRole('button',{name:'Поел',exact:true}).first().waitFor({timeout:30000});
 await page.getByRole('button',{name:'Рассчитать продукты'}).click();await page.getByText('Проверено: 28 приёмов пищи.',{exact:true}).waitFor({timeout:30000});
 await page.getByRole('button',{name:'Вернуться к последней неделе'}).click();
 await next.waitFor({timeout:30000});await next.click({timeout:30000});
 await page.getByText('Следующая неделя сохранена. Предыдущая доступна в истории.',{exact:true}).waitFor({timeout:90000});
 const after=await rpc('staging_personal_calendar_read_v17');assert.equal(after.draft.version,before.draft.version+1);assert.deepEqual(after.target,before.target);
 assert.equal(after.calendar.startDate,new Date(Date.parse(before.calendar.startDate+'T00:00:00Z')+7*86400000).toISOString().slice(0,10));
 const archived=await rpc('staging_personal_period_history_v32',[before.target.snapshot.goalRevision,before.draft.version]);assert.deepEqual(archived.draft,before.draft);
 assert.deepEqual(errors,[]);console.log('PASS mobile 390px actual route: active prior week + shopping, explicit next week worker/save and prior history preserved');
 }finally{await browser.close();}
}
