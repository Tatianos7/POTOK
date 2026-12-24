import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { installGoalWeightFixture } from '../android/goal-weight-fixture.mjs';

// Run against a local build with VITE_SUPABASE_URL=https://potok-workout-fixture.supabase.co.
// All account/catalog data is synthetic, and network requests are blocked outside the app origin.
const app = new URL(process.env.POTOK_QA_URL || 'http://127.0.0.1:4217/POTOK/');
assert.ok(['localhost','127.0.0.1'].includes(app.hostname));
const host = 'potok-workout-fixture.supabase.co';
const cropManifest = JSON.parse(await readFile(new URL('../../src/data/exerciseThumbnailCrops.json',import.meta.url), 'utf8'));

const browserArgs = process.env.POTOK_CHROMIUM_MODULE
  ? await import(process.env.POTOK_CHROMIUM_MODULE).then(async ({default:c}) => ({executablePath:await c.executablePath(),args:c.args}))
  : {executablePath:process.env.POTOK_CHROMIUM_PATH || undefined};
const browser = await chromium.launch({...browserArgs,headless:true});
const context = await browser.newContext({viewport:{width:320,height:640},isMobile:true,serviceWorkers:'block'});
const userId='0bdf0804-0bdf-4080-a0bf-08040bdf0804';
const [legs,back,cardio] = [
  {id:'f17c7849-d83f-45c4-96fb-a5b69133c609',name:'Ноги',order:1},
  {id:'f17c7849-d83f-45c4-96fb-a5b69133c611',name:'Спина',order:2},
  {id:'f17c7849-d83f-45c4-96fb-a5b69133c610',name:'Кардио',order:3},
];
const rows = [
  ['d7bd1c61-07cb-489f-8eb8-14db6602862b','Румынская становая тяга','romanian_deadlift',back],
  ['f4700449-7029-4eba-97d9-33430e0640d7','Ягодичный мост со штангой на скамье','barbell_hip_thrust',legs],
  ['f4700449-7029-4eba-97d9-33430e0640d8','Отведение прямой ноги лёжа на боку','side_lying_hip_abduction',legs],
  ['f4700449-7029-4eba-97d9-33430e0640da','Приседания с поясом в тренажёре','belt_squat',legs],
  ['f4700449-7029-4eba-97d9-33430e0640db','Ракушка с мини-лентой','mini_band_clamshell',legs],
  ['f4700449-7029-4eba-97d9-33430e0640df','Ракушка лёжа на боку','side_lying_clamshell',legs],
  ['f4700449-7029-4eba-97d9-33430e0640de','Гимнастический мостик','gymnastics_bridge',back],
].map(([id,name,catalog_content_id,category])=>({id,name,catalog_content_id,canonical_exercise_id:id,category,category_id:category.id,is_custom:false,muscles:[],exercise_muscles:[]}));
const custom = {id:'f4700449-7029-4eba-97d9-33430e0640e0',name:'Моё личное упражнение',category:legs,category_id:legs.id,is_custom:true,
 created_by_user_id:userId,media:[{type:'image',url:'https://private.example/protected?token=fixture-only',order:1}],exercise_muscles:[]};
let profileSex='female';
let definitionReads=0;
const blocked=[];
await context.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.origin===app.origin){
    // Deliberately fail one reviewed thumbnail to exercise the icon fallback.
    if(url.pathname.endsWith('/belt_squat-female.webp')) return route.abort();
    return route.continue();
  }
  blocked.push(url.hostname); return route.abort();
});
await context.exposeFunction('__compactBackend',request=>{
  const {pathname,searchParams}=new URL(request.url); const table=pathname.split('/').at(-1);
  let result=[];
  if(table==='user_profiles') result=[{id_user:userId,user_id:userId,first_name:'QA',age:30,exercise_visual_sex:profileSex,profile_intro_status:'completed',created_at:'2020-01-01T00:00:00Z',updated_at:'2026-01-01T00:00:00Z'}];
  if(table==='exercise_categories') result=[legs,back,cardio];
  if(table==='exercises_full_view') result=rows.map(row=>({id:row.id,exercise_name:row.name,category:row.category.name,muscles:[],canonical_exercise_id:row.id,catalog_content_id:row.catalog_content_id}));
  if(table==='exercise_definition_cards'){definitionReads++;result=[];}
  if(table==='exercises') result=searchParams.has('id') ? rows.filter(row=>searchParams.get('id')==='eq.'+row.id)
    : searchParams.get('is_custom')==='eq.true' ? [custom] : [];
  return {status:200,body:request.single?result[0]??null:result};
});
await context.addInitScript(`(${installGoalWeightFixture.toString()})(${JSON.stringify(host)},${JSON.stringify(userId)});
(${((host)=>{
  const original=window.fetch.bind(window);
  window.fetch=async (input,init)=>{
    const request=new Request(input,init);const url=new URL(request.url);
    if(url.host!==host||!url.pathname.startsWith('/rest/v1/'))return original(input,init);
    const result=await window.__compactBackend({url:request.url,single:request.headers.get('accept')?.includes('vnd.pgrst.object')??false});
    return new Response(JSON.stringify(result.body),{status:result.status,headers:{'content-type':'application/json'}});
  };
}).toString()})(${JSON.stringify(host)});`);
const page=await context.newPage();
page.setDefaultTimeout(10_000);
const btn=name=>page.getByRole('button',{name,exact:true});
const row=name=>page.locator('[data-exercise-list-row]').filter({has:btn('Открыть карточку упражнения '+name)});
const rdl='Румынская становая тяга';
const clamshell='Ракушка с мини-лентой';
const scope=()=>page.getByRole('checkbox',{name:'Учитывать вспомогательные мышцы'});
const open=async category=>{await page.goto(new URL('workouts',app).href);await btn('ДОБАВИТЬ').click();await btn(category).click();await page.locator('[data-exercise-list-row]').first().waitFor();};
const shotDir=process.env.POTOK_COMPACT_QA_SCREENSHOT_DIR;
const shot=async name=>{if(shotDir){await mkdir(shotDir,{recursive:true});await page.screenshot({path:join(shotDir,name+'.png')});}};
try {
  await open('НОГИ');
  const thumb=row(rdl).locator('img');
  await thumb.waitFor();
  assert.match(await thumb.getAttribute('src'),/romanian_deadlift-female\.webp$/);
  assert.equal(await thumb.getAttribute('loading'),'lazy');
  await thumb.scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>[...document.querySelectorAll('[data-exercise-list-thumbnail] img')].some(img=>img.src.endsWith('/romanian_deadlift-female.webp')&&img.complete&&img.naturalWidth>0));
  const assertCrop = async (item, path) => {
    const expected = cropManifest[path];
    assert.ok(expected, 'fixture illustration has a reviewed crop');
    const [w,h,l,t,r,b] = expected;
    await item.locator('[data-exercise-thumbnail-crop] img').scrollIntoViewIfNeeded();
    await item.locator('[data-exercise-thumbnail-crop] img').evaluate(img=>img.decode());
    const fill=item.locator('[data-exercise-list-thumbnail][data-exercise-thumbnail-fill="matched"]');
    await fill.waitFor();
    assert.match(await fill.evaluate(el=>getComputedStyle(el).backgroundImage),/linear-gradient/,'background sampled from the reviewed image');
    assert.equal(await fill.evaluate(el=>getComputedStyle(el).borderTopColor),'rgba(0, 0, 0, 0)','no visible frame');
    const geometry = await item.locator('[data-exercise-thumbnail-crop]').evaluate(clip=>{
      const image=clip.querySelector('img'),c=clip.getBoundingClientRect(),i=image.getBoundingClientRect(),p=clip.parentElement.getBoundingClientRect();
      return {cw:c.width,ch:c.height,iw:i.width,ih:i.height,dx:i.left-c.left,dy:i.top-c.top,w:image.naturalWidth,h:image.naturalHeight,
        inside:c.left>=p.left&&c.right<=p.right&&c.top>=p.top&&c.bottom<=p.bottom,overflow:getComputedStyle(clip).overflow,style:getComputedStyle(image).position};
    });
    const close=(actual,expected)=>Math.abs(actual-expected)<1;
    assert.equal(geometry.w,w);assert.equal(geometry.h,h);
    assert.ok(geometry.inside&&geometry.overflow==='hidden'&&geometry.style==='absolute');
    assert.ok(close(geometry.iw,geometry.cw*w/(r-l))&&close(geometry.ih,geometry.ch*h/(b-t))
      &&close(geometry.dx,-geometry.cw*l/(r-l))&&close(geometry.dy,-geometry.ch*t/(b-t)), JSON.stringify(geometry));
    assert.ok(close(geometry.cw,geometry.ch*(r-l)/(b-t)), 'crop aspect ratio must be preserved');
  };
  await assertCrop(row(rdl),'/exercises-variants/romanian_deadlift-female.webp');
  assert.equal(definitionReads,0,'list never fetches individual card definitions');
  const failed=row('Приседания с поясом в тренажёре');
  await failed.scrollIntoViewIfNeeded();
  await failed.locator('[data-exercise-list-thumbnail] svg').waitFor();
  assert.equal(await failed.locator('[data-exercise-list-thumbnail] img').count(),0);
  for(const width of [320,360,430]){
    await page.setViewportSize({width,height:700});
    await page.locator('[data-exercise-list-row]').first().scrollIntoViewIfNeeded();
    await assertCrop(row(rdl),'/exercises-variants/romanian_deadlift-female.webp');
    const geometry=await page.locator('[data-exercise-list-row]').evaluateAll(nodes=>{
      const container=nodes[0].parentElement.parentElement.getBoundingClientRect();
      return {viewport:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,
        rows:nodes.map(n=>{const b=n.getBoundingClientRect();const selection=n.querySelector('button[aria-pressed]')?.getBoundingClientRect();return {height:b.height,left:b.left,right:b.right,scroll:n.scrollWidth,client:n.clientWidth,
          selectionWidth:selection?.width??0,selectionHeight:selection?.height??0,fullyVisible:b.top>=container.top-1&&b.bottom<=container.bottom+1};})};
    });
    assert.ok(geometry.scroll <= geometry.viewport+1,JSON.stringify(geometry));
    assert.ok(geometry.rows.every(r=>r.left>=0 && r.right<=width+1 && r.scroll<=r.client+1 && r.height<=110 && r.selectionWidth>=44 && r.selectionHeight>=44),JSON.stringify(geometry));
    assert.ok(geometry.rows.filter(r=>r.fullyVisible).length>=4,`not enough fully visible rows at ${width}px`);
    console.log('PASS layout',width,'px',geometry.rows.map(r=>Math.round(r.height)));
    await shot('exercise-list-'+width);
  }
  await page.setViewportSize({width:320,height:640});
  await btn('Открыть карточку упражнения '+rdl).click();
  const card=page.getByRole('dialog',{name:'Карточка упражнения'});
  await card.waitFor();
  assert.equal(await card.locator('[data-exercise-thumbnail-crop]').count(),0,'full technique card stays uncropped');
  await card.getByText('Задняя поверхность бедра',{exact:false}).first().waitFor();
  await card.getByText('Большая ягодичная мышца',{exact:false}).first().waitFor();
  await card.getByText('Разгибатели спины',{exact:false}).first().waitFor();
  await btn('Закрыть карточку упражнения').click();
  await card.waitFor({state:'hidden'});
  await btn('Выбрать '+rdl).click();
  assert.equal(await btn('Убрать '+rdl).getAttribute('aria-pressed'),'true');
  assert.equal(await card.count(),0);
  await btn('Фильтр по мышцам и инвентарю').click();
  await btn('Средняя ягодичная мышца').click();
  await btn('Инвентарь').click();
  await btn('Резинка (короткая петля)').click();
  await btn('ОК').click();
  await row(clamshell).waitFor();
  assert.equal(await row(rdl).count(),0);
  await page.getByPlaceholder('Поиск упражнений...').fill('ракушка с резинкой');
  await row(clamshell).waitFor();
  await btn('Выбрать '+clamshell).click();
  await page.getByRole('button',{name:/далее/i}).click();
  await page.getByText('ВЫБРАННЫЕ УПРАЖНЕНИЯ',{exact:true}).waitFor();
  await page.getByText(rdl,{exact:true}).first().waitFor();
  await page.getByText(clamshell,{exact:true}).first().waitFor();
  console.log('PASS full card data remains, checkbox and combined search/filter retain selection into editor');
  // The selected exercise editor intentionally retains unsaved drafts across reloads.
  // Discard only this synthetic QA draft before starting an unrelated scenario.
  page.once('dialog', dialog => dialog.accept());
  await btn('Удалить черновик').click();
  await btn('ДОБАВИТЬ').waitFor();
  await open('СПИНА');
  assert.equal(await row(rdl).count(),0);
  await scope().click();
  await row(rdl).locator('[data-secondary-match]').waitFor();
  assert.doesNotMatch(await row(rdl).innerText(),/Разгибатели спины, Мышцы кора/);
  assert.equal(await row('Гимнастический мостик').locator('[data-secondary-match]').count(),0);
  await shot('exercise-list-secondary-320');
  await scope().click();
  assert.equal(await row(rdl).count(),0);
  console.log('PASS secondary-only badges and immediate scope toggle');
  profileSex='male';
  await open('НОГИ');
  assert.match(await row(rdl).locator('img').getAttribute('src'),/romanian_deadlift\.png$/);
  await assertCrop(row(rdl),'/exercises/back/romanian_deadlift.png');
  console.log('PASS female/male reviewed single-pose geometry');
  await open('МОИ УПРАЖНЕНИЯ');
  await row(custom.name).locator('[data-exercise-list-thumbnail] svg').waitFor();
  assert.equal(await row(custom.name).locator('img').count(),0);
  assert.ok(!blocked.includes('private.example'));
  console.log('PASS personal exercise uses neutral fallback and no private media load');
} finally { await browser.close(); }
