/** Browser contract test with isolated mocked Supabase responses. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
const url = process.env.POTOK_SUPPORT_TEST_URL || 'http://127.0.0.1:4222';
const id = 'a4a00000-0000-4000-8000-000000000001';
const caseId = 'c4a00000-0000-4000-8000-000000000001';
const at = '2026-12-18T12:52:00Z';
const wait = locator => locator.waitFor({ timeout: 12_000 });
const api = /^https:\/\/potok-support-fixture\.invalid\//;
const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
async function account(browser, { allowed = false, number = '1', server, width = 320 } = {}) {
  const page = await browser.newPage({ viewport: { width, height: 850 }, locale: 'ru-RU' });
  const person = { id: id.slice(0,-1) + number, aud:'authenticated', role:'authenticated', email:'fixture@example.invalid',
    user_metadata:{}, app_metadata:{}, created_at:'2026-10-01T10:00:00Z' };
  const exp = Math.floor(Date.now()/1000)+3600;
  const token = [Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url'),
    Buffer.from(JSON.stringify({sub:person.id,exp,role:'authenticated'})).toString('base64url'),'dGVzdA'].join('.');
  await page.addInitScript(({person,exp,token}) => {
    localStorage.setItem('pin_offer_skipped_v2_'+person.id, 'true');
    localStorage.setItem('sb-potok-support-fixture-auth-token', JSON.stringify({
      access_token:token, refresh_token:'local-fixture', expires_at:exp, expires_in:3600, token_type:'bearer',user:person,
    }));
  },{person,exp,token});
  await page.route(api, async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const body = req.postDataJSON?.();
    const rpc = path.split('/').at(-1);
    let response = { json: [] };
    if (path === '/auth/v1/user') response = { json: person };
    else if (rpc === 'support_can_staff_v1') response = { json: allowed };
    else if (rpc?.startsWith('support_')) response = await server(rpc, body, allowed);
    await route.fulfill({ ...response, headers });
  });
  return page;
}

test('phone: requester sends one case, staff handles it, requester sees reply and can respond', async t => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] }); t.after(() => browser.close());
  let ticket;
  let diagnostics;
  const messages = [];
  const log = [];
  const server = async (rpc, p, staff) => {
    if (rpc === 'support_list_cases_v1') return { json: { items: ticket ? [ticket] : [], hasMore: false } };
    if (rpc === 'support_create_case_v1') {
      assert.equal(staff, false);
      assert.equal(p.p_category, 'barcode');
      assert.deepEqual(p.p_diagnostics, { barcodeState: 'not_found' });
      diagnostics = p.p_diagnostics;
      ticket = { id: caseId, category: p.p_category, subject: p.p_subject, status:'new', createdAt:at, updatedAt:at, assigneeCode:null };
      messages.push({ id:'1', author:'user', text:p.p_message, at });
      log.push({action:'created', at, actorCode:null, status:'new'});
      return { json: caseId };
    }
    if (rpc === 'support_get_case_v1') return {
      json:{ ticket: staff ? ticket : {...ticket,assigneeCode:null}, diagnostics, messages, nextBefore:null, events: staff ? log : [] },
    };
    if (rpc === 'support_set_status_v1') {
      assert.ok(staff);
      ticket = { ...ticket, status:p.p_status, assigneeCode:'2ac431d2…c193' };
      log.push({action:'status_changed', at, actorCode:'2ac431d2…c193', status:p.p_status});
      return { status: 204 };
    }
    if (rpc === 'support_reply_v1') {
      assert.equal(p.p_staff, staff);
      messages.push({ id:String(messages.length+1), author:staff?'support':'user', text:p.p_message, at });
      ticket = { ...ticket, status:staff?'waiting_user':'in_progress' };
      return { status: 204 };
    }
    assert.fail(rpc);
  };
  const user = await account(browser, {server});
  await user.goto(url+'/support');
  await wait(user.getByRole('heading', {name:'Мои обращения'}));
  await user.getByRole('button', {name:'Новое обращение'}).click();
  await user.getByLabel('Тема обращения').selectOption('barcode');
  await user.getByLabel('Краткий заголовок').fill('Продукт отсутствует');
  await user.getByLabel('Что произошло?').fill('Камера считала код, но поиск ничего не нашёл.');
  await user.getByLabel('Что случилось со штрихкодом?').selectOption('not_found');
  await user.getByRole('button', {name:'Отправить обращение'}).click();
  await wait(user.getByRole('heading', {name:'Продукт отсутствует'}));
  assert.equal(await user.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  assert.equal(await user.getByText('История действий').count(), 0);

  const staff = await account(browser,{allowed:true,number:'2',server,width:390});
  await staff.goto(url+'/support/workspace');
  await wait(staff.getByRole('heading', {name:'Обращения',exact:true}));
  await staff.getByRole('button',{name:/Продукт отсутствует/}).click();
  await wait(staff.getByText('Код прочитан, продукт не найден'));
  await staff.getByLabel('Статус обращения').selectOption('in_progress');
  await wait(staff.getByText('Ответственный: 2ac431d2…c193'));
  await staff.getByLabel('Ответ',{exact:true}).fill('Проверьте поиск по названию.');
  await staff.getByRole('button',{name:'Отправить ответ'}).click();
  await wait(staff.getByText('Проверьте поиск по названию.'));
  await staff.getByText('История действий').click();
  await wait(staff.getByText(/Изменён статус: В работе/));
  await user.getByRole('button',{name:'Обновить'}).click();
  await wait(user.getByText('Проверьте поиск по названию.'));
  await user.getByLabel('Ответ',{exact:true}).fill('По названию получилось.');
  await user.getByRole('button',{name:'Отправить ответ'}).click();
  await wait(user.getByText('По названию получилось.'));
  await staff.getByRole('button',{name:'Обновить'}).click();
  await staff.getByLabel('Статус обращения').selectOption('closed');
  await wait(staff.getByText('Обращение закрыто.'));
  assert.equal(await staff.getByRole('button',{name:'Отправить ответ'}).count(), 0);
});

test('ordinary account cannot load staff queue and has the separate customer entry', async t => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] }); t.after(() => browser.close());
  let called = false;
  const server = async () => { called = true; return {status:403,json:{code:'42501'}}; };
  const page = await account(browser,{server});
  await page.goto(url+'/support/workspace');
  await wait(page.getByText('Нет доступа к очереди поддержки.'));
  assert.equal(called,false);
  await page.goto(url+'/support');
  await wait(page.getByRole('heading',{name:'Мои обращения'}));
  assert.equal(await page.getByRole('link',{name:'Рабочее место поддержки'}).count(),0);
});

test('login fallback opens a mail draft with request time, never claims delivery or includes the email entered', async t => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] }); t.after(() => browser.close());
  const page = await browser.newPage({ viewport: {width: 350,height: 800} });
  await page.route(api, route => route.fulfill({ json:{}, headers }));
  await page.goto(url+'/auth');
  await page.getByLabel('Email',{exact:true}).fill('not-in-draft@example.invalid');
  await page.getByRole('button',{name:'Получить код',exact:true}).click();
  await wait(page.getByText('Мы отправили код на email. Введите код из письма.'));
  const draft = decodeURIComponent(await page.getByRole('link',{name:'Не приходит код? Написать в поддержку'}).getAttribute('href'));
  assert.ok(draft.startsWith('mailto:potok_sup@mail.ru'));
  assert.match(draft,/Запрос кода: .* МСК/);
  assert.match(draft,/Доставка письма не подтверждена/);
  assert.ok(!draft.includes('not-in-draft'));
});
