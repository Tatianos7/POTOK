/** Exact draft SQL on disposable PGlite; only the Stage cluster guard is replaced
 * with a constant that represents the local test fixture. No live auth or database. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {generateStagingNutritionPilotWeekV1,decodePilotDraftV1,pilotCatalogDigest} from '../../src/services/stagingNutritionPilotV1';
import {decodeAdaptiveNutritionCandidateManifestV2} from '../../src/utils/adaptiveNutritionAuthoritiesV1';
import {scalePremiumRecipeCollectionV1} from '../../src/utils/adaptiveNutritionGraphV1';
const m=process.env.POTOK_PGLITE_MODULE;assert.ok(m);const path=process.argv[2];assert.ok(path);
const manifest=await decodeAdaptiveNutritionCandidateManifestV2(JSON.parse(await readFile(path,'utf8')));assert.equal(manifest.digest,pilotCatalogDigest);
const {PGlite}=await import(pathToFileURL(m).href);const db=await PGlite.create();
const owner='a1111111-1111-4111-8111-111111111111',other='b2222222-2222-4222-8222-222222222222',session='f1111111-1111-4111-8111-111111111111',otherSession='f2222222-2222-4222-8222-222222222222';
try{
 await db.exec(`create role anon nologin;create role authenticated nologin;create role service_role nologin;create schema auth;create schema potok_nutrition;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('session_id',nullif(current_setting('request.jwt.claim.session_id',true),''))$$;grant usage on schema auth to authenticated;grant execute on function auth.uid(),auth.jwt() to authenticated;create table potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2(current_manifest_revision uuid);create table potok_nutrition.adaptive_nutrition_candidate_manifests_v2(manifest_revision uuid primary key,canonical_digest bytea,manifest_snapshot jsonb,publication_state text);create table public.food_diary_entries(id int);create table public.adaptive_nutrition_graph_revisions(id int);`);
 await db.query('insert into auth.users values($1),($2)',[owner,other]);await db.query('insert into auth.sessions values($1,$2),($3,$4)',[session,owner,otherSession,other]);
 await db.query('insert into potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2 values($1)',[manifest.manifestRevision]);await db.query('insert into potok_nutrition.adaptive_nutrition_candidate_manifests_v2 values($1,decode($2,\'hex\'),$3::jsonb,\'PUBLISHED\')',[manifest.manifestRevision,manifest.digest,JSON.stringify(manifest)]);
 const sql=await readFile(new URL('../../docs/premium/drafts/20261225_staging_nutrition_pilot_draft_v1.sql',import.meta.url),'utf8');const guard='(SELECT system_identifier::text FROM pg_control_system())';assert.equal(sql.split(guard).length,3);await assert.rejects(db.exec(sql));await db.exec('ROLLBACK');assert.equal((await db.query("select to_regclass('potok_nutrition.staging_nutrition_pilot_drafts_v1') r")).rows[0].r,null);await db.exec(sql.replaceAll(guard,"'7642734024280108049'"));
 await db.query("insert into potok_nutrition.staging_nutrition_pilot_access_v1(account_id,expires_at) values ($1,now()+interval '1 hour')",[owner]);
 async function actor(who:string,sessionId:string){await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE; SET SESSION AUTHORIZATION authenticated');await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.session_id',$2,false)",[who,sessionId]);}
 const read=async()=> (await db.query<{r:unknown}>('select public.staging_nutrition_pilot_read_v1() r')).rows[0].r;
 const save=async(week:unknown,digest=manifest.digest)=>(await db.query<{r:unknown}>('select public.staging_nutrition_pilot_save_v1($1,$2::jsonb) r',[digest,JSON.stringify(week)])).rows[0].r;
 for(const role of ['anon','service_role']){await db.exec('SET SESSION AUTHORIZATION '+role);await assert.rejects(read(),{code:'42501'});await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE');}
 await actor(other,otherSession);await assert.rejects(read(),/STAGING_PILOT_ACCESS_REQUIRED/);
 await actor(owner,otherSession);await assert.rejects(read(),/STAGING_PILOT_ACCESS_REQUIRED/);
 await actor(owner,session);const response=await read() as any;assert.equal(response.draft,null);assert.equal(response.catalog.length,24);
 for(const row of response.catalog){const e=manifest.entries.find(e=>e.recipeRevisionId===row.recipeRevision)!;assert.ok(e);assert.deepEqual(row.nutrition,scalePremiumRecipeCollectionV1(e.recipeSnapshot,'1.000').nutrition);}
 await assert.rejects(db.query('select * from potok_nutrition.staging_nutrition_pilot_drafts_v1'),{code:'42501'});
 const week=generateStagingNutritionPilotWeekV1(response);assert.equal(week.length,7);assert.equal(week.flat().length,28);
 const bad=structuredClone(week);bad[0][1]=bad[0][0];await assert.rejects(save(bad),/STAGING_PILOT_DAY_SLOTS/);
 await assert.rejects(save(week,'f'.repeat(64)),/STAGING_PILOT_INVALID_WEEK/);
 const bad2=structuredClone(week);bad2[0][0]='11111111-1111-4111-8111-111111111111';await assert.rejects(save(bad2),/STAGING_PILOT_RECIPE_NOT_ELIGIBLE/);
 await assert.rejects(save(Array.from({length:7},()=>week[0])),/STAGING_PILOT_REPEAT_LIMIT/);
 const draft=await save(week);assert.equal(decodePilotDraftV1(draft).days.length,7);assert.deepEqual(await save(week),draft);assert.deepEqual((await read() as any).draft,draft);
 await assert.rejects(save(bad),/STAGING_PILOT_DRAFT_EXISTS/);
 await actor(other,otherSession);await assert.rejects(read(),/STAGING_PILOT_ACCESS_REQUIRED/);await assert.rejects(save(week),/STAGING_PILOT_ACCESS_REQUIRED/);
 await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE');await db.query("insert into potok_nutrition.staging_nutrition_pilot_access_v1(account_id,expires_at) values ($1,now()+interval '1 hour')",[other]);
 await actor(other,otherSession);assert.equal((await read() as any).draft,null);await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE');
 assert.equal((await db.query('select count(*)::int n from potok_nutrition.staging_nutrition_pilot_drafts_v1')).rows[0].n,1);
 assert.equal((await db.query('select count(*)::int n from public.food_diary_entries')).rows[0].n,0);assert.equal((await db.query('select count(*)::int n from public.adaptive_nutrition_graph_revisions')).rows[0].n,0);
 await db.query('update potok_nutrition.staging_nutrition_pilot_access_v1 set expires_at=now() where account_id=$1',[owner]);await actor(owner,session);await assert.rejects(read(),/STAGING_PILOT_ACCESS_REQUIRED/);
 console.log('PASS real pinned recipe arithmetic 24/24, search 7 days/28 meals, SQL recomputation, retry, owner isolation, expiry, no diary or graph writes');
 if(process.env.POTOK_PILOT_BROWSER_DIST){
  const {chromium}=await import('playwright');const {resolve,extname,sep}=await import('node:path');const {installGoalWeightFixture}=await import('../android/goal-weight-fixture.mjs');
  const origin='http://potok-stage-pilot.test',dir=resolve(process.env.POTOK_PILOT_BROWSER_DIST);
  const mime:Record<string,string>={'.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.html':'text/html'};
  const browser=await chromium.launch({executablePath:process.env.POTOK_CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
  try{
   await actor(other,otherSession);let writes=0,reads=0;const page=await browser.newPage({viewport:{width:360,height:800},serviceWorkers:'block'});
   const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',async route=>{const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();const file=resolve(dir,route.request().isNavigationRequest()?'index.html':url.pathname.replace(/^\//,''));if(!file.startsWith(dir+sep))return route.abort();try{await route.fulfill({body:await readFile(file),contentType:mime[extname(file)]??'application/octet-stream'});}catch{await route.fulfill({status:404});}});
   await page.exposeFunction('pilotLocalRpc',async(name:string,body:any)=>{if(name==='read'){reads++;return read();}if(name==='save'){writes++;return save(body.p_recipe_revisions,body.p_catalog_digest);}throw Error('wrong RPC');});
   await page.addInitScript({content:`(${installGoalWeightFixture.toString()})('ozidryfvhkcbtpnulakq.supabase.co',${JSON.stringify(other)});const fallback=window.fetch.bind(window);window.fetch=async (input,init)=>{const req=new Request(input,init),url=new URL(req.url);if(url.hostname==='ozidryfvhkcbtpnulakq.supabase.co'&&url.pathname.startsWith('/rest/v1/rpc/staging_nutrition_pilot_')){const name=url.pathname.endsWith('_read_v1')?'read':url.pathname.endsWith('_save_v1')?'save':'unknown';try{const data=await window.pilotLocalRpc(name,await req.json());return new Response(JSON.stringify(data),{status:200,headers:{'content-type':'application/json'}});}catch{return new Response(JSON.stringify({message:'denied'}),{status:403,headers:{'content-type':'application/json'}});}}return fallback(input,init);};`});
   await page.goto(origin+'/staging-nutrition-pilot');const button=page.getByRole('button',{name:'Сгенерировать и сохранить неделю'});await button.waitFor({timeout:30000});await button.click();await page.getByText('Сохранён на тестовом сервере',{exact:false}).waitFor({timeout:90000});
   assert.equal(writes,1);assert.equal(await page.getByRole('group',{name:'Дни недели'}).getByRole('button').count(),7);await page.getByRole('button',{name:'7',exact:true}).click();await page.getByRole('heading',{name:'День 7'}).waitFor();await page.getByText('Состав порции',{exact:true}).first().click();assert.ok(await page.locator('details[open] li').count()>0);
   await page.reload();await page.getByText('Сохранён на тестовом сервере',{exact:false}).waitFor({timeout:30000});assert.equal(writes,1);assert.ok(reads>=2);assert.deepEqual(errors,[]);
   await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE');assert.equal((await db.query('select count(*)::int n from potok_nutrition.staging_nutrition_pilot_drafts_v1')).rows[0].n,2);assert.equal((await db.query('select count(*)::int n from public.food_diary_entries')).rows[0].n,0);assert.equal((await db.query('select count(*)::int n from public.adaptive_nutrition_graph_revisions')).rows[0].n,0);
   console.log('PASS 360px actual built test route → Web Worker → real isolated SQL save → day selection → reload without duplicate');
  }finally{await browser.close();}
 }

} finally {await db.close();}
