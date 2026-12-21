/** Browser contract test with isolated mocked Supabase responses. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
const url = process.env.POTOK_SUPPORT_TEST_URL || 'http://127.0.0.1:4222';
const id = 'a4a00000-0000-4000-8000-000000000001';
const caseId = 'c4a00000-0000-4000-8000-000000000001';
const at = '2026-12-18T12:52:00Z';
const wait = locator => locator.waitFor({ timeout: 12_000 });
const chromiumOptions = { args: ['--no-sandbox'], executablePath: process.env.POTOK_CHROMIUM_PATH };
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

test('phone: sign out from support safely even with unconfirmed server revoke, then sign in as requester', async t => {
  const browser = await chromium.launch(chromiumOptions); t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 320, height: 850 }, locale: 'ru-RU' });
  const session = (last, email) => {
    const user = { id: id.slice(0, -1) + last, email, aud: 'authenticated', role: 'authenticated',
      app_metadata: {}, user_metadata: {}, created_at: at };
    const exp = Math.floor(Date.now()/1000) + 3600;
    const token = [Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url'),
      Buffer.from(JSON.stringify({ sub: user.id, exp, role: 'authenticated' })).toString('base64url'), 'dGVzdA'].join('.');
    return { user, access_token: token, refresh_token: 'fixture-' + last, expires_at: exp, expires_in: 3600, token_type: 'bearer' };
  };
  const staff = session('1', 'support@example.invalid');
  const customer = session('2', 'customer@example.invalid');
  await page.addInitScript(({ staff, customer }) => {
    if (sessionStorage.getItem('potok-seeded')) return;
    sessionStorage.setItem('potok-seeded', 'true');
    for (const { user } of [staff, customer]) localStorage.setItem('pin_offer_skipped_v2_' + user.id, 'true');
    localStorage.setItem('sb-potok-support-fixture-auth-token', JSON.stringify(staff));
  }, { staff, customer });
  let active = staff;
  let logoutAttempts = 0;
  let queueReads = 0;
  await page.route(api, async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    let response = { json: [] };
    if (path === '/auth/v1/user') response = { json: active.user };
    else if (path === '/auth/v1/logout') {
      assert.equal(new URL(request.url()).searchParams.get('scope'), 'local');
      logoutAttempts++;
      response = logoutAttempts === 1 ? { status: 422, json: { msg: 'Fixture logout failure' } } : { status: 204 };
    } else if (path === '/auth/v1/otp') response = { json: {} };
    else if (path === '/auth/v1/verify') {
      const email = request.postDataJSON().email;
      assert.ok(email === staff.user.email || email === customer.user.email);
      active = email === staff.user.email ? staff : customer;
      response = { json: active };
    } else if (path.endsWith('/support_can_staff_v1')) response = { json: active === staff };
    else if (path.endsWith('/support_list_cases_v1')) {
      if (request.postDataJSON().p_staff) queueReads++;
      response = { json: { items: [], hasMore: false } };
    }
    await route.fulfill({ ...response, headers });
  });

  await page.goto(url + '/support');
  await page.getByRole('link', { name: 'Рабочее место поддержки' }).click();
  const logout = page.getByRole('button', { name: 'Выйти из аккаунта' });
  const aCache = 'recent_food_searches_' + staff.user.id;
  const aDraft = 'potok:recipe-analyzer-draft:v1:' + staff.user.id;
  const bDraft = 'potok:recipe-analyzer-draft:v1:' + customer.user.id;
  await page.evaluate(({aCache,aDraft,bDraft}) => {
    localStorage.setItem(aCache, '["private history"]');
    localStorage.setItem(aDraft, '{"name":"draft A","ingredients":"test"}');
    localStorage.setItem(bDraft, '{"name":"draft B","ingredients":"test"}');
  }, {aCache,aDraft,bDraft});
  // Cancel stays signed in and neither loses draft data nor sends logout.
  page.once('dialog', async dialog => {
    assert.match(dialog.message(), /не сохранённые на сервере/);
    await dialog.dismiss();
  });
  await logout.click();
  assert.equal(logoutAttempts, 0);
  assert.notEqual(await page.evaluate(key=>localStorage.getItem(key),aDraft),null);
  page.once('dialog', dialog => dialog.accept());
  await logout.click();
  // Current SDK may complete local sign-out before remote revocation. Missing
  // server confirmation must be explicit, and the draft must survive.
  await page.waitForURL('**/auth');
  await wait(page.getByText(/сервер не подтвердил завершение сессии/));
  assert.equal(await page.evaluate(() => localStorage.getItem('sb-potok-support-fixture-auth-token')), null);
  assert.equal(await page.evaluate(key=>localStorage.getItem(key),aCache),null);
  assert.notEqual(await page.evaluate(key=>localStorage.getItem(key),aDraft),null);
  assert.equal(logoutAttempts,1);
  // A full reload and an attempted protected route must not resurrect the
  // local session or hide the unresolved server warning.
  await page.reload();
  await wait(page.getByText(/сервер не подтвердил завершение сессии/));
  await page.goto(url + '/support/workspace');
  await page.waitForURL('**/auth');
  await wait(page.getByText(/сервер не подтвердил завершение сессии/));
  assert.equal(await page.evaluate(() => localStorage.getItem('sb-potok-support-fixture-auth-token')), null);
  assert.notEqual(await page.evaluate(key=>localStorage.getItem(key),aDraft),null);

  await page.getByLabel('Email', {exact:true}).fill(staff.user.email);
  await page.getByRole('button', {name:'Получить код',exact:true}).click();
  await page.getByLabel('Код из письма').fill('123456');
  await page.getByRole('button', {name:'Войти',exact:true}).click();
  await page.waitForURL(url + '/');
  // Simulate the fixture's next permissible OTP time without changing production cooldown.
  await page.evaluate(()=>sessionStorage.removeItem('otp_cooldown_until_v1'));
  await page.goto(url + '/support/workspace');
  await wait(logout);
  page.once('dialog', dialog => dialog.accept());
  await logout.click();
  await page.waitForURL('**/auth');
  await wait(page.getByRole('button', { name: 'Получить код', exact: true }));
  assert.equal(logoutAttempts, 2);
  assert.equal(await page.evaluate(() => localStorage.getItem('sb-potok-support-fixture-auth-token')), null);
  assert.equal(await page.evaluate(key=>localStorage.getItem(key),aCache),null);
  assert.equal(await page.evaluate(key=>localStorage.getItem(key),aDraft),null);
  assert.notEqual(await page.evaluate(key=>localStorage.getItem(key),bDraft),null);
  const oldQueueReads = queueReads;
  await page.goBack();
  await page.waitForURL('**/auth');
  assert.equal(await page.getByRole('heading', { name: 'Обращения', exact: true }).count(), 0);

  await page.getByLabel('Email', { exact: true }).fill(customer.user.email);
  await page.getByRole('button', { name: 'Получить код', exact: true }).click();
  await page.getByLabel('Код из письма').fill('123456');
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.waitForURL(url + '/');
  await page.goto(url + '/support/workspace');
  await wait(page.getByText('Нет доступа к очереди поддержки.'));
  assert.equal(queueReads, oldQueueReads);
  await page.goto(url + '/support');
  await wait(page.getByRole('heading', { name: 'Мои обращения' }));
});

test('phone: requester sends one case, staff handles it, requester sees reply and can respond', async t => {
  const browser = await chromium.launch(chromiumOptions); t.after(() => browser.close());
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
  const browser = await chromium.launch(chromiumOptions); t.after(() => browser.close());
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
  const browser = await chromium.launch(chromiumOptions); t.after(() => browser.close());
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
