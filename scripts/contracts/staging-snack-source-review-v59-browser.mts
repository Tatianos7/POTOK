/** Synthetic mobile account only: verify V59 route and two separate reviewer clicks. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {chromium} from 'playwright';
import {installGoalWeightFixture} from '../android/goal-weight-fixture.mjs';
const [distPath,executablePath]=process.argv.slice(2);if(!distPath)throw Error('Provide Stage preview build');
const sql=await readFile(new URL('../../docs/premium/drafts/20261230_staging_snack_source_review_v59.sql',import.meta.url),'utf8');
const payload=JSON.parse(sql.split('$data$')[1]);
const items=payload.newSources.map((s:any)=>({key:s.key,name:s.proposal.identitySnapshot.name,state:s.proposal.foodState,nutrition:s.numericInput.mappedDecimalText}));
const keys=items.map((i:any)=>i.key),identity=new Set<string>(),nutrition=new Set<string>();let dossiers=false,denied=false,reads=0;
const status=()=>({contract:'potok-staging-source-review-v59',total:12,items,identities:identity.size,dossiers:dossiers?12:0,nutrition:nutrition.size,identityPending:keys.filter((k:string)=>!identity.has(k)),nutritionPending:dossiers?keys.filter((k:string)=>identity.has(k)&&!nutrition.has(k)):[]});
const origin='https://potok-source-review-v59.test',dist=resolve(distPath),mime:Record<string,string>={'.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.html':'text/html'};
const browser=await chromium.launch({...(executablePath?{executablePath}:{}),args:['--no-sandbox','--disable-dev-shm-usage']});
try {
 const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();const file=resolve(dist,route.request().isNavigationRequest()?'index.html':url.pathname.replace(/^\//,''));if(!file.startsWith(dist+sep))return route.abort();try{await route.fulfill({body:await readFile(file),contentType:mime[extname(file)]??'application/octet-stream'});}catch{await route.fulfill({status:404});}});
 await page.exposeFunction('rpcV59',async(name:string,p:any)=>{
  if(denied)throw Error('V59_SCOPE_DENIED');
  if(name==='staging_source_review_read_v59'){reads++;return status();}
  assert.equal(name,'staging_source_review_apply_v59');assert.ok(keys.includes(p.p_key));
  if(p.p_phase==='identity'){assert.equal(dossiers,false);assert.equal(nutrition.size,0);assert.ok(!identity.has(p.p_key));identity.add(p.p_key);}
  else {assert.equal(p.p_phase,'nutrition');assert.equal(dossiers,true);assert.equal(identity.size,12);assert.ok(!nutrition.has(p.p_key));nutrition.add(p.p_key);}
  return status();
 });
 await page.addInitScript({content:'('+installGoalWeightFixture.toString()+')("ozidryfvhkcbtpnulakq.supabase.co");const fallback=window.fetch.bind(window);window.fetch=async (input,init)=>{const req=new Request(input,init),url=new URL(req.url);let name=url.pathname.split("/").at(-1);if(url.hostname==="ozidryfvhkcbtpnulakq.supabase.co"&&/^staging_source_review_/.test(name)){try{return new Response(JSON.stringify(await window.rpcV59(name,await req.json())),{status:200,headers:{"content-type":"application/json"}});}catch(e){return new Response(JSON.stringify({message:String(e)}),{status:400,headers:{"content-type":"application/json"}});}}return fallback(input,init)};'});
 await page.goto(origin+'/staging-snack-source-review-v59');
 const card=page.getByRole('button',{name:'Подтвердить карточки (12)'});
 await card.waitFor();assert.equal(identity.size,0);assert.equal(nutrition.size,0);
 await page.getByText('Список 12 продуктов и КБЖУ на 100 г').click();
 await page.getByText('Клетчатка пшеничная',{exact:false}).first().waitFor();
 await card.click();await page.getByText('Карточки подтверждены.',{exact:false}).waitFor();assert.equal(identity.size,12);assert.equal(nutrition.size,0);
 assert.equal(await page.getByRole('button',{name:'Подтвердить КБЖУ (12)'}).count(),0);
 dossiers=true;await page.getByRole('button',{name:'Обновить'}).click();
 const nut=page.getByRole('button',{name:'Подтвердить КБЖУ (12)'});await nut.waitFor();await nut.click();
 await page.getByText('Все 12 источников подтверждены.',{exact:false}).waitFor();assert.equal(nutrition.size,12);assert.ok(reads>=2);
 denied=true;await page.getByRole('button',{name:'Обновить'}).click();await page.getByText('Доступ к подтверждению не открыт',{exact:false}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Подтвердить КБЖУ (12)'}).count(),0);assert.deepEqual(errors,[]);
 console.log('V59 mobile: exact source list, separate identity and nutrition, approval order and expired access verified (synthetic only)');
}finally{await browser.close();}
