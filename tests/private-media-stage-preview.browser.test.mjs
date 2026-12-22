import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {installGoalWeightFixture} from '../scripts/android/goal-weight-fixture.mjs';
import {installPrivateMediaPreviewFixture,verifyPrivateMediaPreview} from '../scripts/android/private-media-preview-scenario.mjs';
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.json':'application/json','.png':'image/png','.woff2':'font/woff2'};
test('real built protected preview renders old-format photo then denies enrollment in browser using exact Android smoke scenario',async()=>{
 const root=resolve('dist');
 const server=createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,'http://127.0.0.1'),path=resolve(root,'.'+url.pathname);
   if(path!==root&&!path.startsWith(root+'/'))throw Error('invalid path');
   const target=extname(path)?path:resolve(root,'index.html');
   res.setHeader('content-type',types[extname(target)]??'application/octet-stream');res.end(await readFile(target));
  }catch{res.statusCode=404;res.end();}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 try{
  const page=await browser.newPage({viewport:{width:390,height:700}});
  // No real Supabase, public data, or network fallback in this fixture.
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.addInitScript({content:`(${installGoalWeightFixture})('ozidryfvhkcbtpnulakq.supabase.co');(${installPrivateMediaPreviewFixture})('ozidryfvhkcbtpnulakq.supabase.co');`});
  await page.goto(origin+'/progress/measurements');
  const evaluate=expression=>page.evaluate(expression);
  const waitFor=async(label,check,ms=20000)=>{const end=Date.now()+ms;while(Date.now()<end){if(await check())return;await new Promise(r=>setTimeout(r,150));}throw Error('Timed out: '+label)};
  const go=path=>page.evaluate(p=>{const state={...history.state,usr:null,key:Math.random().toString(36),idx:(history.state?.idx??0)+1};history.pushState(state,'',p);dispatchEvent(new PopStateEvent('popstate',{state}));},path);
  await verifyPrivateMediaPreview({evaluate,waitFor,go,reload:()=>page.reload()});
  assert.equal(await page.evaluate('window.__potokMediaPreviewFixture.legacyCalls'),0);
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
});
