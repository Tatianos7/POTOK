import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {build} from 'esbuild';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..');
const owner='11111111-2222-4333-8444-555555555555';
const asset='11111111-2222-4333-8444-555555555556';
const other='11111111-2222-4333-8444-555555555557';
const origin='https://ozidryfvhkcbtpnulakq.supabase.co';
test('actual measurement service loads a fresh protected image in browser and fails closed on revoked session',async()=>{
 const bundled=await build({stdin:{contents:`
 import {measurementsService} from './src/services/measurementsService';
 import {bindPrivateDeviceAccount} from './src/services/privateDeviceCache';
 const owner='${owner}';
 bindPrivateDeviceAccount(owner);measurementsService.bindPrivatePhotoAccount(owner);
 window.mediaTest={read:()=>measurementsService.getPhotoHistoryFromAssets(owner),switchOwner:()=>{bindPrivateDeviceAccount('${other}');measurementsService.bindPrivatePhotoAccount('${other}')}};
 `,resolveDir:root,sourcefile:'measurement-browser-fixture.ts'},bundle:true,write:false,platform:'browser',format:'iife',
 define:{'import.meta.env':JSON.stringify({MODE:'staging-preview',VITE_SUPABASE_URL:origin,VITE_POTOK_STAGING_PREVIEW:'true',VITE_POTOK_PRIVATE_MEASUREMENT_GATEWAY:'true',VITE_SUPABASE_ANON_KEY:'synthetic-public'})},
 plugins:[{name:'synthetic-provider-only',setup(b){
 b.onResolve({filter:/\/lib\/supabaseClient$/},()=>({path:'provider',namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},()=>({loader:'js',contents:`
 export const supabase={auth:{getSession:async()=>({data:{session:{user:{id:'${owner}'},access_token:'synthetic-jwt'}},error:null})},
 rpc(name){if(name!=='private_media_stage_preview_allowed_v1')throw Error('unexpected_rpc');return Promise.resolve({data:window.enrolled===true,error:null});},
 from(table){if(table!=='measurement_photo_assets')throw Error('unexpected_table');return {select(){return this},eq(){return this},order(){return Promise.resolve({data:[{id:'${asset}',day:'2026-12-22',slot:'main_1',storage_path:'user/${owner}/measurements/2026-12-22/main_1.jpg',thumb_path:null,updated_at:'2026-12-22T00:00:00Z'}],error:null})}}},
 storage:{from(){return {download(){throw Error('unsafe direct download')},createSignedUrls(){throw Error('unsafe signing')}}}}};
 export const getSessionCached=async()=>supabase.auth.getSession();`}));
 }}]});
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 try{
 const page=await browser.newPage({viewport:{width:390,height:700}});
 await page.route('**/*',r=>r.abort()); // synthetic only: no outside calls
 await page.setContent('<img id="preview" alt="Фото прогресса"><p id="status"></p>');
 await page.evaluate(({origin,asset})=>{
  const canvas=document.createElement('canvas');canvas.width=2;canvas.height=2;
  const c=canvas.getContext('2d');c.fillStyle='#336699';c.fillRect(0,0,2,2);
  const bytes=Uint8Array.from(atob(canvas.toDataURL('image/jpeg').split(',')[1]),x=>x.charCodeAt(0));
  window.calls=0;window.denied=false;window.enrolled=true;
  window.fetch=async(url,init)=>{
   if(String(url)!==origin+'/functions/v1/measurement-private-media-v1'||JSON.parse(init.body).assetId!==asset||init.cache!=='no-store')throw Error('unexpected route');
   window.calls++;
   return window.denied?new Response(null,{status:403}):new Response(bytes,{headers:{'Content-Type':'image/jpeg','Content-Length':String(bytes.length),'Cache-Control':'private, no-store'}});
  };
 },{origin,asset});
 await page.addScriptTag({content:bundled.outputFiles[0].text});
 const loaded=await page.evaluate(async()=>{
  const rows=await window.mediaTest.read();const img=document.querySelector('#preview');img.src=rows[0].photos[0];await img.decode();
  return {url:img.src,width:img.naturalWidth,calls:window.calls};
 });
 assert.match(loaded.url,/^blob:/);assert.equal(loaded.width,2);assert.equal(loaded.calls,1);
 const denied=await page.evaluate(async()=>{window.denied=true;try{await window.mediaTest.read();return {failed:false,calls:window.calls}}catch{return {failed:true,calls:window.calls}}});
 assert.deepEqual(denied,{failed:true,calls:2});
 const unenrolled=await page.evaluate(async()=>{window.denied=false;window.enrolled=false;try{await window.mediaTest.read();return {failed:false,calls:window.calls}}catch{return {failed:true,calls:window.calls}}});
 assert.deepEqual(unenrolled,{failed:true,calls:2});
 const switched=await page.evaluate(async()=>{window.enrolled=true;window.mediaTest.switchOwner();try{return (await window.mediaTest.read()).length}catch{return 0}});
 assert.equal(switched,0);
 }finally{await browser.close();}
});
