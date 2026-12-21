/** Synthetic server responses, real app route. Use a dev server with VITE_SUPABASE_URL=https://potok-admin-fixture.invalid. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';

const url = process.env.POTOK_ADMIN_TEST_URL || 'http://127.0.0.1:4218';
const id = 'a5a00000-0000-4000-8000-000000000001';
const product = (key, name, issue) => ({ key, date:'2026-12-17', issue, product:{
  name, brand:null, barcode:null, basis:'grams',calories:120,protein:3,fat:4,carbs:18,
}});
const clean = product('1'.repeat(32),'Гречка тест',null);
const dupe = { ...product('2'.repeat(32),'Чай тест','duplicate_catalog'), conflict:{name:'Чай в каталоге',brand:null,barcode:null} };
const wait = (loc, options = {}) => loc.waitFor({ timeout:15000, ...options });

async function loginTestPage(browser,viewport,allowed,reviewDelay=0,withDisputed=false) {
  const page = await browser.newPage({ viewport, locale:'ru-RU' });
  const commands = [];
  const disputed = product('3'.repeat(32),'Спорные мюсли','check_nutrition');
  disputed.product.calories=900;
  const states = { pending:[clean,dupe,...(withDisputed?[disputed]:[])], accepted:[], rejected:[] };
  const audit=[];
  const person = { id, aud:'authenticated', role:'authenticated', email:'admin@example.invalid',
    user_metadata:{}, app_metadata:{}, created_at:'2026-10-01T10:00:00Z' };
  const exp = Math.floor(Date.now()/1000)+3600;
  const token = [Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url'),
    Buffer.from(JSON.stringify({sub:id,exp,role:'authenticated'})).toString('base64url'),'dGVzdA'].join('.');
  await page.addInitScript(({person,exp,token}) => {
    localStorage.setItem('pin_offer_skipped_v2_'+person.id,'true');
    localStorage.setItem('sb-potok-admin-fixture-auth-token', JSON.stringify({
      access_token:token, refresh_token:'local-fixture', expires_at:exp, expires_in:3600, token_type:'bearer',user:person,
    }));
  },{person,exp,token});
  await page.route(/https:\/\/potok-admin-fixture\.invalid\//,async route => {
    const req=route.request();
    const path=new URL(req.url()).pathname;
    const body=req.postDataJSON?.();
    let data=[];
    if (path === '/auth/v1/user') data=person;
    if (path.endsWith('/has_verified_entitlement_v1')) data=body?.p_capability==='admin' && allowed;
    if (path.endsWith('/admin_workspace_overview_v1')) data={
      registered:42,premiumAccess:3,online:null,inactive:12,noSignIn:0,deletions:null,deletionsSince:null,
      nutrition:20,workouts:11,goals:9,measurements:2,
    };
    if (path.endsWith('/admin_aggregate_usage_metrics_v1')) data={
      textFound:8,textMissed:3,barcodeFound:7,barcodeMissed:2,
      usage:{addFood:20,saveRecipe:4,createHabit:2,completeHabit:12},
    };
    if (path.endsWith('/admin_workspace_accounts_v1')) data={items:[{code:'a5a00000…0001',lastSignInDay:'2026-11-08',online:true}],hasMore:false,presenceAvailable:true};
    if (path.endsWith('/admin_workspace_offers_v1')) data={items:states[body.p_status],hasMore:false};
    if (path.endsWith('/admin_workspace_audit_v1')) data={items:audit,hasMore:false};
    if (path.endsWith('/admin_workspace_hide_offer_v1')) {
      commands.push(body);
      const offer=states.accepted.find(i=>i.key===body.p_key&&i.published&&!i.hidden);
      if (offer) {
        offer.hidden=true;
        audit.unshift({action:'hidden',key:offer.key,at:'2026-12-18T10:30:00Z',actorCode:'a5a00000…0001',
          isCurrentActor:true,productName:offer.product.name});
      }
      data={changed:Boolean(offer)};
    }
    if (path.endsWith('/admin_workspace_correct_offer_v1')) {
      commands.push(body);
      const old=states.pending.find(i=>i.key===body.p_key);
      assert.ok(old,'corrections only target live pending records');
      const corrected={...old,key:'4'.repeat(32),issue:null,product:body.p_product};
      states.pending=states.pending.map(i=>i===old?corrected:i);
      data={key:corrected.key,changed:true};
    }
    if (path.endsWith('/admin_workspace_review_v1') || path.endsWith('/admin_workspace_publish_offers_v1')) {
      const action = path.endsWith('/admin_workspace_publish_offers_v1') ? 'accepted' : body.p_action;
      commands.push(body);
      if (reviewDelay) await new Promise(resolve=>setTimeout(resolve,reviewDelay));
      const eligible=states.pending.filter(i=>body.p_keys.includes(i.key) && (action==='rejected' || !i.issue));
      states.pending=states.pending.filter(i=>!eligible.includes(i));
      states[action].push(...eligible.map(i=>({...i,issue:null,published:action==='accepted'})));
      data={changed:eligible.length,skipped:body.p_keys.length-eligible.length};
    }
    await route.fulfill({ json:data,headers:{ 'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*' }});
  });
  await page.goto(url+'/admin');
  return {page,commands};
}

test('small phone: overview, online filter, approve clean, reject duplicate, retained statuses',async t=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium', args:['--no-sandbox']});
  t.after(()=>browser.close());
  const {page,commands}=await loginTestPage(browser,{width:320,height:680},true);
  await wait(page.getByRole('heading',{name:'Панель администратора'}));
  await wait(page.getByText('42',{exact:true}));
  await wait(page.getByText('Доступной истории нет'));
  await wait(page.getByText('Поиск по названию: найдено'));
  assert.equal(await page.getByText('Поиск по названию: найдено').locator('..').getByText('8',{exact:true}).count(),1);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  assert.equal(await page.getByText('admin@example.invalid').count(),0);
  await page.getByRole('button',{name:'Пользователи',exact:true}).click();
  await page.getByLabel('Показать').selectOption('online');
  await wait(page.getByText('Аккаунт · a5a00000…0001'));
  await page.getByRole('button',{name:'Заявки на продукты',exact:true}).click();
  await wait(page.getByText('Возможный дубль в каталоге'));
  await wait(page.getByText('Совпадение: Чай в каталоге'));
  await page.getByRole('button',{name:'Опубликовать все без замечаний (1)',exact:true}).click();
  await wait(page.getByRole('dialog'));
  await page.keyboard.press('Escape');
  assert.equal(commands.length,0);
  await page.getByRole('button',{name:'Опубликовать все без замечаний (1)',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:'Опубликовать',exact:true}).click();
  await wait(page.getByText('1 опубликовано.'));
  assert.deepEqual(commands[0],{p_keys:[clean.key]});
  await page.getByRole('button',{name:'Удалить из очереди',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:'Удалить из очереди',exact:true}).click();
  await wait(page.getByText('Заявок в этом разделе нет.'));
  assert.deepEqual(commands[1],{p_keys:[dupe.key],p_action:'rejected'});
  await page.getByRole('button',{name:'Отклонённые',exact:true}).click();
  await wait(page.getByRole('heading',{name:'Чай тест'}));
  await page.getByRole('button',{name:'Подтверждённые',exact:true}).click();
  await wait(page.getByRole('heading',{name:'Гречка тест'}));
  await wait(page.getByText('В общем каталоге',{exact:true}));
});

test('desktop: normal account is routed away from admin',async t=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium',args:['--no-sandbox']});
  t.after(()=>browser.close());
  const {page,commands}=await loginTestPage(browser,{width:1280,height:850},false);
  await page.waitForURL(u=>!u.pathname.endsWith('/admin'),{timeout:15000});
  assert.equal(await page.getByRole('heading',{name:'Панель администратора'}).count(),0);
  assert.equal(commands.length,0);
});

test('mobile correction refreshes the issue without publishing and hides legacy tools',async t=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium', args:['--no-sandbox']});
  t.after(()=>browser.close());
  const {page,commands}=await loginTestPage(browser,{width:320,height:540},true,0,true);
  await page.getByRole('button',{name:'Заявки на продукты',exact:true}).click();
  await wait(page.getByText('Нужно сверить КБЖУ'));
  assert.equal(await page.getByText('Служебные инструменты каталога').count(),0);
  const card=page.getByRole('listitem').filter({has:page.getByRole('heading',{name:'Спорные мюсли'})});
  assert.equal(await card.getByRole('button',{name:'Подтвердить и опубликовать'}).count(),0);
  assert.equal(await page.getByRole('button',{name:'Опубликовать все без замечаний (1)',exact:true}).count(),1);
  await card.getByRole('button',{name:'Исправить',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Исправить заявку'});
  await wait(dialog);
  await dialog.getByLabel('Калории, ккал').fill('120,5');
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await dialog.getByRole('button',{name:'Сохранить исправление'}).click();
  await wait(page.getByText('Исправление сохранено. Заявка осталась на проверке.'));
  await wait(card.getByRole('button',{name:'Подтвердить и опубликовать'}));
  assert.deepEqual(commands,[{
    p_key:'3'.repeat(32),p_product:{name:'Спорные мюсли',brand:null,barcode:null,basis:'grams',calories:120.5,protein:3,fat:4,carbs:18},
  }]);
});

test('staging mobile hides a published card with separate confirmation and shows its journal event',async t=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium', args:['--no-sandbox']});
  t.after(()=>browser.close());
  const {page,commands}=await loginTestPage(browser,{width:320,height:540},true);
  await page.getByRole('button',{name:'Заявки на продукты',exact:true}).click();
  await page.getByRole('button',{name:'Подтвердить и опубликовать',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:'Опубликовать',exact:true}).click();
  await wait(page.getByText('1 опубликовано.',{exact:true}));
  await page.getByRole('button',{name:'Подтверждённые',exact:true}).click();
  await page.getByRole('button',{name:'Снять с публикации',exact:true}).click();
  await wait(page.getByRole('dialog').getByText(/Старые записи в дневниках/));
  await page.getByRole('dialog').getByRole('button',{name:'Отмена',exact:true}).click();
  assert.equal(commands.length,1);
  await page.getByRole('button',{name:'Снять с публикации',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:'Снять с публикации',exact:true}).click();
  await wait(page.getByText('Снята с публикации',{exact:true}));
  assert.deepEqual(commands[1],{p_key:clean.key});
  assert.equal(await page.getByRole('button',{name:'Снять с публикации',exact:true}).count(),0);
  await page.getByRole('button',{name:'Журнал',exact:true}).click();
  await wait(page.getByRole('heading',{name:'Журнал действий'}));
  await wait(page.getByRole('heading',{name:'Снята с публикации'}));
  await wait(page.getByText(clean.product.name,{exact:true}));
  await wait(page.getByText('Вы',{exact:true}));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  assert.equal(await page.getByText('admin@example.invalid',{exact:true}).count(),0);
});
