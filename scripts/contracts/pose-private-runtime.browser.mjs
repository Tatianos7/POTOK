import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { installGoalWeightFixture } from '../android/goal-weight-fixture.mjs';

const origin = 'http://localhost:4627';
const base = process.env.POTOK_POSE_BASE ?? '/';
const dir = resolve(process.env.POTOK_TEST_DIST ?? 'dist');
const mime = { '.js':'application/javascript','.css':'text/css','.wasm':'application/wasm','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp' };
const runtime = process.env.POTOK_CHROMIUM_MODULE ? (await import(pathToFileURL(process.env.POTOK_CHROMIUM_MODULE).href)).default : null;
const args = [...(runtime?.args ?? ['--no-sandbox','--disable-dev-shm-usage']),
  '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--enable-unsafe-swiftshader','--use-angle=swiftshader'];
const browser = await chromium.launch({executablePath:runtime ? await runtime.executablePath() : process.env.POTOK_CHROMIUM || undefined,args});
try {
  const page = await browser.newPage({viewport:{width:360,height:800},serviceWorkers:'block'});
  const outside=[], assets=[], errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin) { outside.push(url.hostname); return route.abort(); }
    const relative=url.pathname.replace(base,'');
    const file=resolve(dir,route.request().isNavigationRequest()?'index.html':relative);
    if(!file.startsWith(dir+sep)) return route.abort();
    try {
      const body=await readFile(file);
      if(relative.includes('pose-runtime-')) assets.push(relative.split('/').pop());
      return route.fulfill({body,contentType:mime[extname(file)]??'application/octet-stream'});
    } catch { return route.fulfill({status:404}); }
  });
  const host=process.env.POTOK_POSE_FIXTURE_HOST??'ozidryfvhkcbtpnulakq.supabase.co';
  await page.addInitScript({content:`
    const host=${JSON.stringify(host)};
    (${installGoalWeightFixture.toString()})(host);
    const original=window.fetch.bind(window);
    const json=(body)=>new Response(JSON.stringify(body),{headers:{'content-type':'application/json'}});
    window.fetch=async (input,init)=>{
      const req=new Request(input,init), url=new URL(req.url);
      if(url.hostname===host) {
        if(url.pathname==='/rest/v1/rpc/get_entitlements') return json({tier:'free',flags:{}});
        if(url.pathname==='/rest/v1/ai_trust_scores') return json({trust_score:50});
        if(url.pathname==='/rest/v1/pose_sessions'||url.pathname==='/rest/v1/pose_3d_sessions') {
          return json({id:'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'});
        }
      }
      return original(input,init);
    };
  `});
  await page.goto(origin+base+'pose');
  await page.getByRole('heading',{name:'Pose Coach',exact:true}).waitFor({timeout:20000});
  await page.waitForFunction(()=>document.querySelector('video')?.videoWidth>0,null,{timeout:30000});
  const deadline=Date.now()+45000;
  while (Date.now()<deadline&&!assets.some(f=>f.endsWith('.wasm'))) await new Promise(r=>setTimeout(r,200));
  assert.ok(assets.includes('pose_web.binarypb'),JSON.stringify({assets,outside,errors}));
  assert.ok(assets.some(x=>x.endsWith('.wasm')),JSON.stringify({assets,outside,errors}));
  assert.ok(assets.includes('pose_landmark_lite.tflite')||assets.includes('pose_landmark_full.tflite'),JSON.stringify({assets,outside,errors}));
  await page.waitForTimeout(3000);
  assert.deepEqual(outside,[]);
  assert.deepEqual(errors,[]);
  console.log('PASS actual /pose page with synthetic camera, local graph/model/WASM, no external browser requests',assets);
} finally { await browser.close(); }
