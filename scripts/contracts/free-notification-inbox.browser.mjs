import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { installGoalWeightFixture } from '../android/goal-weight-fixture.mjs';

const origin = 'http://potok-notification-inbox.test';
const dir = resolve(process.env.POTOK_TEST_DIST ?? 'dist');
const mime = { '.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.html':'text/html' };
const runtime = process.env.POTOK_CHROMIUM_MODULE ? (await import(pathToFileURL(process.env.POTOK_CHROMIUM_MODULE).href)).default : null;
const browser = await chromium.launch({executablePath:runtime?await runtime.executablePath():process.env.POTOK_CHROMIUM||undefined,args:runtime?.args??['--no-sandbox','--disable-dev-shm-usage']});
try {
  const page = await browser.newPage({ viewport:{width:360,height:800},serviceWorkers:'block' });
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin) return route.abort();
    const file=resolve(dir,route.request().isNavigationRequest()?'index.html':url.pathname.replace(/^\/(?:POTOK\/)?/,''));
    if(!file.startsWith(dir+sep)) return route.abort();
    try{await route.fulfill({body:await readFile(file),contentType:mime[extname(file)]??'application/octet-stream'});}catch{await route.fulfill({status:404});}
  });
  page.setDefaultTimeout(15000);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript({content:`
    const host=${JSON.stringify(process.env.POTOK_TEST_PAGES==='true'?'dtsdnhbcwpbfrhcazqkb.supabase.co':'ozidryfvhkcbtpnulakq.supabase.co')};
    const account=localStorage.getItem('fixture-notification-owner')||'a';
    const owner=account==='a'?'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa':'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
    (${installGoalWeightFixture.toString()})(host,owner);
    const state=window.notificationFixture={owner,readMode:'error',threadMode:'ready',writeMode:'error',writes:[],reads:0};
    const rows=[{id:'11111111-1111-4111-8111-111111111111',user_id:owner,created_at:'2026-12-21T12:00:00Z',status:'delivered',channel:'support',message:'Личное уведомление '+account,explainability:{title:'Тест '+account,category:'support',isRead:false,isDeleted:false,isArchived:false,thread:[{id:'original',text:'Исходная история '+account,isUser:false,date:'2026-12-21T12:00:00Z'}],extra:'keep'}}];
    const fallback=window.fetch.bind(window);
    const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
    window.fetch=async (input,init)=>{
      const req=new Request(input,init), url=new URL(req.url);
      if(url.hostname!==host)return fallback(input,init);
      if(url.pathname==='/rest/v1/notification_history'){
        if(req.method!=='GET') throw new Error('Inbox must not directly write the table');
        if(url.searchParams.get('user_id')!=='eq.'+owner)return json({message:'foreign owner'},403);
        state.reads++;
        const id=url.searchParams.get('id');
        const mode=id?state.threadMode:state.readMode;
        if(mode==='error')return json({message:'network error'},503);
        if(mode==='missing')return json({code:'PGRST205',message:'missing table'},404);
        if(mode==='empty')return json([]);
        const selected=id?rows.filter(row=>'eq.'+row.id===id):rows;
        return json(req.headers.get('accept')?.includes('vnd.pgrst.object')?selected[0]??null:selected);
      }
      if(url.pathname==='/rest/v1/rpc/update_own_notification_flags_v1'){
        const body=await req.json(); state.writes.push(body);
        if(state.writeMode==='error')return json({message:'unconfirmed'},503);
        if(state.writeMode==='conflict')return json({code:'40001',message:'state changed'},409);
        if(state.writeMode==='missing')return json(null);
        const row=rows.find(r=>r.id===body.p_notification_id);
        if(!row)return json(null);
        const patch={read:{isRead:true},unread:{isRead:false},trash:{isDeleted:true,isArchived:false},restore:{isDeleted:false}}[body.p_action];
        if(!patch)return json({message:'bad action'},400);
        Object.assign(row.explainability,patch);
        return json(row);
      }
      return fallback(input,init);
    };
  `});
  const entry = process.env.POTOK_TEST_PAGES === 'true' ? '/POTOK/?spa=1&p=notifications' : '/notifications';
  await page.goto(origin+entry);
  const refresh=page.getByRole('button',{name:'Обновить список'});
  const error=page.getByRole('alert').filter({hasText:'Не удалось загрузить уведомления'});
  await error.waitFor();
  assert.equal(await page.getByText('Нет уведомлений в этой категории',{exact:true}).count(),0);
  await page.evaluate(()=>window.notificationFixture.readMode='missing'); await refresh.click(); await error.waitFor();
  await page.evaluate(()=>window.notificationFixture.readMode='ready');await refresh.click();
  await page.getByText('Личное уведомление a',{exact:true}).waitFor();
  const unread=page.getByRole('button',{name:'Пометить прочитанным'});
  await unread.click();
  await page.getByRole('alert').filter({hasText:'Не удалось подтвердить изменение'}).waitFor();
  assert.equal(await unread.count(),1); assert.equal(await unread.isDisabled(),true);
  await page.evaluate(()=>window.notificationFixture.writeMode='conflict');await refresh.click();
  await unread.click();await page.getByRole('alert').filter({hasText:'Уведомление уже изменилось'}).waitFor();
  await page.evaluate(()=>window.notificationFixture.writeMode='missing');await refresh.click();
  await unread.click();await page.getByRole('alert').filter({hasText:'Уведомление уже изменилось'}).waitFor();
  await page.evaluate(()=>window.notificationFixture.writeMode='ready');await refresh.click();await unread.click();
  await page.getByRole('button',{name:'Сделать непрочитанным'}).waitFor();
  const writes=await page.evaluate(()=>window.notificationFixture.writes);
  assert.equal(writes.length,4);assert.ok(writes.every(item=>Object.keys(item).length===5&&item.p_action==='read'));
  await page.evaluate(()=>window.notificationFixture.threadMode='error');
  await page.getByText('Личное уведомление a',{exact:true}).click();
  await page.getByRole('alert').filter({hasText:'Не удалось загрузить историю'}).waitFor();
  assert.equal(await page.getByText('Исходная история a',{exact:true}).count(),0);
  await page.evaluate(()=>window.notificationFixture.threadMode='ready');
  await page.getByRole('button',{name:'Повторить',exact:true}).click();
  await page.getByText('Исходная история a',{exact:true}).waitFor();
  assert.ok(await page.getByText('Это история уведомления.',{exact:false}).isVisible());
  assert.ok(await page.getByRole('button',{name:'Открыть обращения'}).count()||await page.getByRole('link',{name:'Написать в поддержку'}).count());
  assert.equal(await page.evaluate(()=>window.notificationFixture.writes.length),4);
  await page.getByRole('button',{name:'Закрыть',exact:true}).last().click();
  await page.getByRole('button',{name:'Удалить',exact:true}).click();
  await page.getByText('Нет уведомлений в этой категории',{exact:true}).waitFor();
  await page.getByRole('button',{name:'корзина',exact:true}).click();
  await page.getByText('Личное уведомление a',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Вернуть',exact:true}).click();
  await page.getByText('Личное уведомление a',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Удалить',exact:true}).waitFor();
  await page.evaluate(()=>localStorage.setItem('fixture-notification-owner','b'));await page.reload();
  await error.waitFor(); assert.equal(await page.getByText('Личное уведомление a',{exact:true}).count(),0);
  await page.evaluate(()=>window.notificationFixture.readMode='empty');await refresh.click();
  await page.getByText('Нет уведомлений в этой категории',{exact:true}).waitFor();
  await page.evaluate(()=>window.notificationFixture.readMode='ready');await refresh.click();
  await page.getByText('Личное уведомление b',{exact:true}).waitFor();assert.equal(await page.getByText('Личное уведомление a',{exact:true}).count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS notifications '+(process.env.POTOK_TEST_PAGES==='true'?'Pages':'mobile')+' route: explicit retry, rejected/unconfirmed/stale writes, read/trash/restore, read-only support history, and two account isolation');
} finally { await browser.close(); }
