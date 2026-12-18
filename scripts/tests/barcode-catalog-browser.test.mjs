/** Run against Vite configured with https://potok-barcode-fixture.invalid. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const url = process.env.POTOK_BARCODE_TEST_URL || 'http://127.0.0.1:4219';
const ownerId = 'a5a00000-0000-4000-8000-000000000001';
const otherId = 'a5a00000-0000-4000-8000-000000000002';
const code = '4601234567893';
const personal = {id:'a5a00000-0000-4000-8000-000000000003',name:'Тестовая гречка',
  source:'user',created_by_user_id:ownerId,barcode:code,unit:'g',calories:390,protein:10,fat:10,carbs:65};
const shared = {...personal,id:'a5a00000-0000-4000-8000-000000000004',
  source:'brand',created_by_user_id:null,verified:true};
async function makeFakeCamera(t) {
  const l=['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
  const invert = s => s.replace(/[01]/g, b => b==='0'?'1':'0');
  // First digit 4: LGLLGG. Other digits on the right use inverted L codes.
  const bits='101'+code.slice(1,7).split('').map((d,i)=>'LGLLGG'[i]==='L'?l[d]:invert(l[d]).split('').reverse().join('')).join('')+
    '01010'+code.slice(7).split('').map(d=>invert(l[d])).join('')+'101';
  const w=640,h=480;
  const frame=Buffer.alloc(w*h*3/2,128);
  frame.fill(235,0,w*h);
  const x0=Math.floor((w-bits.length*3)/2);
  for(let y=145;y<335;y++) for(let i=0;i<bits.length;i++) if(bits[i]==='1') frame.fill(16,y*w+x0+i*3,y*w+x0+i*3+3);
  const dir=await mkdtemp(join(tmpdir(),'potok-barcode-video-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const file=join(dir,'ean13.y4m');
  await writeFile(file,Buffer.concat([Buffer.from('YUV4MPEG2 W640 H480 F10:1 Ip A1:1 C420\nFRAME\n'),frame]));
  return file;
}
test('real barcode dialog distinguishes owned, not found, published, and unavailable', async t => {
  const video=await makeFakeCamera(t);
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium',
    args:['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream',
      '--use-file-for-fake-video-capture='+video]});
  t.after(()=>browser.close());
  let publicRows=[];
  let offline=false;
  async function open(id) {
    const page=await browser.newPage({viewport:{width:375,height:720},locale:'ru-RU'});
    page.setDefaultTimeout(15000);
    const person={id,aud:'authenticated',role:'authenticated',email:'fixture@example.invalid',
      user_metadata:{},app_metadata:{},created_at:'2026-10-01T10:00:00Z'};
    const exp=Math.floor(Date.now()/1000)+3600;
    const token=[Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url'),
      Buffer.from(JSON.stringify({sub:id,exp,role:'authenticated'})).toString('base64url'),'dGVzdA'].join('.');
    await page.addInitScript(({person,exp,token})=>{
      localStorage.setItem('pin_offer_skipped_v2_'+person.id,'true');
      localStorage.setItem('sb-potok-barcode-fixture-auth-token',JSON.stringify({
        access_token:token,refresh_token:'local-fixture',expires_at:exp,expires_in:3600,token_type:'bearer',user:person}));
    },{person,exp,token});
    await page.route(/https:\/\/potok-barcode-fixture\.invalid\//,async route=>{
      const p=new URL(route.request().url());
      let data=[];
      let status=200;
      if(p.pathname==='/auth/v1/user') data=person;
      if(p.pathname.endsWith('/has_verified_entitlement_v1')) data=false;
      if(p.pathname==='/rest/v1/foods' && p.searchParams.has('barcode')) {
        const owner=p.searchParams.get('created_by_user_id');
        const source=p.searchParams.get('source');
        assert.equal(p.searchParams.get('barcode'),'eq.'+code);
        assert.equal(p.searchParams.get('limit'),'2');
        if(offline) {status=503;data={message:'Fixture unavailable'};}
        else if(source==='eq.user') {
          assert.equal(owner,'eq.'+id);
          data=id===ownerId?[personal]:[];
        } else {
          assert.equal(owner,'is.null');
          assert.match(source,/^in\.\(core,brand\)$/);
          data=publicRows;
        }
      }
      await route.fulfill({status,json:data,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}});
    });
    await page.goto(url+'/nutrition/search');
    await page.getByRole('button',{name:/^(Поиск по штрихкоду|Сканировать штрих-код)$/}).click();
    return page;
  }
  async function lookup(page) {
    await page.getByPlaceholder('Введите штрих-код').fill(code);
    await page.getByRole('button',{name:'Найти',exact:true}).click();
  }
  const owner=await open(ownerId);
  await lookup(owner);
  await owner.getByRole('heading',{name:personal.name}).waitFor();
  await owner.getByText('Мой',{exact:true}).waitFor();
  await owner.close();
  const other=await open(otherId);
  await lookup(other);
  await other.getByText('Продукт не найден',{exact:true}).waitFor();
  await other.close();
  publicRows=[shared];
  const clean=await open(otherId);
  await lookup(clean);
  await clean.getByRole('heading',{name:shared.name}).waitFor();
  for(const text of ['390','Б: 10.0г','Ж: 10.0г','У: 65.0г']) await clean.getByText(text,{exact:true}).waitFor();
  assert.equal(await clean.getByText('Мой',{exact:true}).count(),0);
  await clean.close();
  const camera=await open(otherId);
  await camera.getByRole('button',{name:'Сканировать через камеру'}).click();
  await camera.getByText(shared.name,{exact:true}).waitFor();
  await camera.close();
  offline=true;
  const disconnected=await open(otherId);
  await lookup(disconnected);
  await disconnected.getByText('Не удалось проверить штрихкод. Попробуйте ещё раз.').waitFor();
});
