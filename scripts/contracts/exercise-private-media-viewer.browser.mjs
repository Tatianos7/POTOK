import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {build} from 'esbuild';
import {pathToFileURL} from 'node:url';
const origin='https://potok-private-workout.test';
// Bundle the actual app viewer and protected loader; transport is synthetic.
const output=await build({stdin:{sourcefile:'exercise-viewer-fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import ExerciseMediaViewerOverlay from './src/components/ExerciseMediaViewerOverlay';
import {ExercisePrivateMediaCandidate} from './src/services/exercisePrivateMediaCandidate';
const A='10000000-0000-4000-8000-000000000001',S='10000000-0000-4000-8000-000000000003',M='10000000-0000-4000-8000-000000000004';
const state=window.fixture={calls:[],revoked:[],deny:false,hold:false,release:null};
function openPrivateMedia(selection,kind){
 const loader=new ExercisePrivateMediaCandidate({
  origin:'https://ozidryfvhkcbtpnulakq.supabase.co',publicKey:'public',getSession:async()=>({owner:A,sessionId:S,accessToken:'token'}),
  revoke:url=>{state.revoked.push(url);URL.revokeObjectURL(url)},
  fetchImpl:async(_url,init)=>{
   const {offset,revision}=JSON.parse(init.body);state.calls.push({offset,revision});
   if(state.hold)await new Promise(r=>{state.release=r});
   if(state.deny)return new Response(null,{status:403});
   const total=50*1024*1024,length=Math.min(4*1024*1024,total-offset);
   return new Response(new Uint8Array(length),{headers:{'Cache-Control':'private, no-store','Content-Type':'video/mp4','Content-Length':String(length),'X-Potok-Media-Offset':String(offset),'X-Potok-Media-Size':String(total),'X-Potok-Media-Revision':'a'.repeat(64)}});
  }
 });
 return {promise:loader.open(selection.owner,selection.mediaId,kind),release:()=>loader.clear()};
}
const item={id:M,kind:'video',previewUrl:'https://must-not-render.example/old',privateMediaSelection:{owner:A,mediaId:M}};
function App(){const [selected,setSelected]=useState(null);return <><button onClick={()=>setSelected(item)}>Открыть видео</button><ExerciseMediaViewerOverlay item={selected} onClose={()=>setSelected(null)} openPrivateMedia={openPrivateMedia}/></>}
createRoot(document.getElementById('root')).render(<App/>);
`},bundle:true,format:'esm',jsx:'automatic',write:false,define:{'import.meta.env':'{}','process.env.NODE_ENV':'"production"'}});
const js=output.outputFiles[0].text;
const runtime=process.env.POTOK_CHROMIUM_MODULE?(await import(pathToFileURL(process.env.POTOK_CHROMIUM_MODULE).href)).default:null;
const browser=await chromium.launch({executablePath:runtime?await runtime.executablePath():process.env.POTOK_CHROMIUM||undefined,args:runtime?.args??['--no-sandbox','--disable-dev-shm-usage']});
try {
 const page=await browser.newPage({viewport:{width:360,height:720}});
 await page.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.origin!==origin)return route.abort();
   return url.pathname==='/app.js'?route.fulfill({contentType:'application/javascript',body:js}):route.fulfill({contentType:'text/html',body:'<!doctype html><html><div id="root"></div><script type="module" src="/app.js"></script></html>'});
 });
 await page.goto(origin);
 await page.getByRole('button',{name:'Открыть видео'}).waitFor();
 assert.equal(await page.evaluate(()=>window.fixture.calls.length),0);
 await page.getByRole('button',{name:'Открыть видео'}).click();
 const video=page.locator('video');await video.waitFor();
 const src=await video.getAttribute('src');assert.match(src,/^blob:/);
 assert.equal(await page.evaluate(()=>window.fixture.calls.length),13);
 await page.getByRole('button',{name:'Закрыть просмотр медиа'}).click();
 assert.equal(await video.count(),0);await page.waitForFunction(()=>window.fixture.revoked.length===1);
 assert.equal(await page.evaluate(()=>window.fixture.revoked[0]),src);
 await page.evaluate(()=>{window.fixture.deny=true});
 await page.getByRole('button',{name:'Открыть видео'}).click();
 await page.getByText('Не удалось загрузить файл.',{exact:false}).waitFor();assert.equal(await video.count(),0);
 await page.getByRole('button',{name:'Закрыть просмотр медиа'}).click();
 await page.evaluate(()=>{window.fixture.deny=false;window.fixture.hold=true;window.fixture.release=null});
 await page.getByRole('button',{name:'Открыть видео'}).click();
 await page.getByText('Загружаем файл...').waitFor();
 await page.waitForFunction(()=>window.fixture.release);
 await page.getByRole('button',{name:'Закрыть просмотр медиа'}).click();
 await page.evaluate(()=>{window.fixture.release();window.fixture.hold=false});
 await page.waitForTimeout(100);
 assert.equal(await video.count(),0);
 assert.equal(await page.evaluate(()=>window.fixture.revoked.length),1);
 console.log('Exercise private media viewer: no eager load; 13 chunks; blob cleanup; denied and canceled selection safe');
} finally {await browser.close()}
