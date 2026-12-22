import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {existsSync} from 'node:fs';
const path=process.env.POTOK_CHROMIUM??'/usr/bin/chromium';
test('isolated mobile viewport: undated PNG is rendered separately, no prior-account image after switch',{skip:!existsSync(path)},async()=>{
 const bundle=await build({stdin:{contents:`
 import React from 'react';import {createRoot} from 'react-dom/client';
 import {UndatedProgressArchiveCandidate} from './src/components/UndatedProgressArchiveCandidate';
 const a='owner-a',b='owner-b';
 const raw=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII='),c=>c.charCodeAt(0));
 let deleted=false; const load=async owner=>owner===a&&!deleted?[{id:'p',slot:'main_1',label:'Без даты',day:null,blob:new Blob([raw],{type:'image/png'})}]:[];
 const remove=async(owner,id)=>{if(owner!==a||id!=='p')throw Error('wrong owner');deleted=true;};
 const root=createRoot(document.querySelector('#root'));
 window.display=owner=>root.render(<><div data-dated="true">20.12.2026</div><UndatedProgressArchiveCandidate key={owner} owner={owner} load={load} remove={remove}/></>);
 window.display(a);
 `,resolveDir:process.cwd(),loader:'tsx'},bundle:true,jsx:'automatic',write:false,platform:'browser',format:'iife'});
 const browser=await chromium.launch({executablePath:path,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1});
  await page.setContent('<main id="root"></main>');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  await page.getByRole('region',{name:'Без даты'}).waitFor();
  await page.waitForFunction(()=>document.querySelector('img')?.complete&&document.querySelector('img')?.naturalWidth===1);
  assert.equal(await page.locator('[data-dated]').locator('img').count(),0);
  assert.equal(await page.getByRole('region',{name:'Без даты'}).locator('img').count(),1);
  const old=await page.locator('img').getAttribute('src');assert(old?.startsWith('blob:'));
  await page.evaluate(()=>window.display('owner-b'));
  await page.getByRole('region',{name:'Без даты'}).waitFor({state:'detached'});
  assert.equal(await page.locator('img').count(),0);
  assert.equal(await page.evaluate(async url=>{try{await fetch(url);return true;}catch{return false;}},old),false);
  await page.evaluate(()=>window.display('owner-a'));
  await page.getByRole('region',{name:'Без даты'}).waitFor();
  await page.getByRole('button',{name:'Удалить фото'}).click();
  await page.getByRole('button',{name:'Отмена'}).click();
  assert.equal(await page.locator('img').count(),1);
  const deletingUrl=await page.locator('img').getAttribute('src');
  await page.getByRole('button',{name:'Удалить фото'}).click();
  await page.getByRole('button',{name:'Подтвердить удаление'}).click();
  await page.getByRole('region',{name:'Без даты'}).waitFor({state:'detached'});
  assert.equal(await page.locator('img').count(),0);
  assert.equal(await page.evaluate(async url=>{try{await fetch(url);return true;}catch{return false;}},deletingUrl),false);
 }finally{await browser.close();}
});
