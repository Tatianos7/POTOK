import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { installGoalWeightFixture } from '../android/goal-weight-fixture.mjs';

const origin = 'http://potok-profile.test';
const dir = resolve(process.env.POTOK_TEST_DIST ?? 'dist');
const mime = { '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.html': 'text/html' };
const runtime = process.env.POTOK_CHROMIUM_MODULE
  ? (await import(pathToFileURL(process.env.POTOK_CHROMIUM_MODULE).href)).default
  : null;
const browser = await chromium.launch({
  executablePath: runtime ? await runtime.executablePath() : process.env.POTOK_CHROMIUM || undefined,
  args: runtime?.args ?? ['--no-sandbox', '--disable-dev-shm-usage'],
});
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 }, serviceWorkers: 'block' });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const relative = url.pathname.replace(/^\/(?:POTOK\/)?/, '');
    const file = resolve(dir, route.request().isNavigationRequest() ? 'index.html' : relative);
    if (!file.startsWith(dir + sep)) return route.abort();
    try { await route.fulfill({ body: await readFile(file), contentType: mime[extname(file)] ?? 'application/octet-stream' }); }
    catch { await route.fulfill({ status: 404 }); }
  });
  const host = 'ozidryfvhkcbtpnulakq.supabase.co';
  const idColumn = process.env.POTOK_TEST_PROFILE_ID_COLUMN ?? 'user_id';
  assert.ok(['id_user', 'user_id'].includes(idColumn));

  await page.addInitScript({ content: `
    const host = ${JSON.stringify(host)};
    const storageKey = 'sb-' + host.split('.')[0] + '-auth-token';
    const prior = localStorage.getItem(storageKey);
    (${installGoalWeightFixture.toString()})(host);
    const session = JSON.parse(localStorage.getItem(storageKey));
    if (prior === null) localStorage.removeItem(storageKey);
    else localStorage.setItem(storageKey, prior);
    const idColumn = ${JSON.stringify(idColumn)};
    const initial = { [idColumn]: session.user.id, first_name: 'Тест', last_name: 'Фамилия', phone: '+79991234567', height: 171 };
    const storageProfile = 'isolated-test-server-profile';
    window.profileTest = { writes: [], otp: [], failProfile: false, failLogout: false, logoutCalls: 0, logoutScopes: [] };
    const state = window.profileTest;
    const fallback = window.fetch.bind(window);
    const respond = (body, status=200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    window.fetch = async (input, init) => {
      const req = new Request(input, init), url = new URL(req.url);
      if (url.hostname !== host) return fallback(input, init);
      if (url.pathname === '/auth/v1/otp') { state.otp.push(await req.json()); return respond({}); }
      if (url.pathname === '/auth/v1/verify') return respond(session);
      if (url.pathname === '/auth/v1/logout') {
        state.logoutCalls++;
        state.logoutScopes.push(url.searchParams.get('scope'));
        return state.failLogout ? respond({msg:'Unavailable'},503) : new Response(null,{status:204});
      }
      if (url.pathname === '/rest/v1/user_profiles') {
        const payload = req.method === 'POST' ? await req.json() : null;
        const column = payload ? Object.keys(payload).find(key => key === 'id_user' || key === 'user_id')
          : url.searchParams.has('id_user') ? 'id_user' : url.searchParams.has('user_id') ? 'user_id' : null;
        if (column && column !== idColumn) return respond({code:'42703', message:'column user_profiles.' + column + ' does not exist'}, 400);
        const profile = JSON.parse(localStorage.getItem(storageProfile) || JSON.stringify(initial));
        if (req.method === 'POST') {
          const patch = payload;
          state.writes.push(patch);
          if (state.failProfile) throw new TypeError('Fixture offline');
          Object.assign(profile, patch);
          localStorage.setItem(storageProfile, JSON.stringify(profile));
          return new Response(null,{status:201});
        }
        if (req.method === 'GET') return respond(req.headers.get('accept')?.includes('vnd.pgrst.object') ? profile : [profile]);
      }
      return fallback(input, init);
    };
  `});
  await page.goto(origin + '/auth');
  await page.locator('#email').waitFor();
  await page.locator('#email').fill('android-ci@example.invalid');
  await page.getByRole('button', { name: 'Получить код', exact: true }).click();
  await page.locator('#otpCodeEmail').fill('123456');
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.waitForURL(u => u.pathname === '/', { timeout: 15000 });
  await page.getByRole('button', { name: 'Меню', exact: true }).waitFor();
  console.log('PASS email code and open private screen');
  await page.goto(origin + '/profile/edit');
  await page.getByLabel('Фамилия', { exact: true }).fill('');
  await page.getByLabel('Имя', { exact: true }).fill('Анна');
  await page.evaluate(() => { window.profileTest.failProfile = true; });
  await page.getByRole('button', { name: 'Подтвердить изменения' }).click();
  await page.getByRole('status').filter({ hasText: 'ещё не синхронизированы' }).waitFor();
  assert.equal(await page.getByLabel('Имя', { exact: true }).inputValue(), 'Анна');
  assert.match(page.url(), /\/profile\/edit$/);
  for (const patch of await page.evaluate(() => window.profileTest.writes)) {
    assert.deepEqual(Object.keys(patch).sort(), ['first_name', idColumn, 'last_name'].sort());
    assert.equal(patch.last_name, null);
  }
  console.log('PASS failed write keeps draft and queues only touched fields including clear');
  await page.evaluate(() => { window.profileTest.failProfile = false; });
  await page.getByRole('button', { name: 'Подтвердить изменения' }).click();
  await page.waitForURL(/\/profile$/);
  await page.goto(origin + '/profile/edit');
  assert.equal(await page.getByLabel('Имя', { exact: true }).inputValue(), 'Анна');
  assert.equal(await page.getByLabel('Фамилия', { exact: true }).inputValue(), '');
  assert.equal(await page.getByLabel('Телефон', { exact: true }).inputValue(), '+79991234567');
  console.log('PASS retry and reload preserve untouched fields and confirmed edit');
  await page.goto(origin + '/');
  const accountId = '0bdf0804-0bdf-4080-a0bf-08040bdf0804';
  const tokenKey = 'sb-ozidryfvhkcbtpnulakq-auth-token';
  const draftKey = 'potok:recipe-analyzer-draft:v1:' + accountId;
  const snapshotKey = 'recent_food_searches_' + accountId;
  const foreignDraftKey = 'potok:recipe-analyzer-draft:v1:11111111-1111-4111-8111-111111111111';
  await page.evaluate(({draftKey,snapshotKey,foreignDraftKey}) => {
    localStorage.setItem(draftKey, '{"fixture":"unsynced"}');
    localStorage.setItem(snapshotKey, '["fixture"]');
    localStorage.setItem(foreignDraftKey, '{"fixture":"other owner"}');
    window.profileTest.failLogout = true;
  },{draftKey,snapshotKey,foreignDraftKey});
  const exit = page.getByRole('button', { name: 'ВЫХОД', exact: true });
  let dialogCount = 0;
  let acceptNextDialog = false;
  page.on('dialog', async d => {
    assert.match(d.message(), /не сохранённые на сервере/);
    dialogCount++;
    if (acceptNextDialog) await d.accept(); else await d.dismiss();
  });
  const clickExit = async (accept) => {
    await exit.waitFor();
    acceptNextDialog = accept;
    const before = dialogCount;
    await exit.click();
    assert.equal(dialogCount, before + 1);
  };
  // The new explicit confirmation is intentional; the old CI implicitly
  // dismissed the dialog, so it never actually issued the logout request.
  await page.getByRole('button', { name: 'Меню', exact: true }).click();
  await clickExit(false);
  assert.equal(new URL(page.url()).pathname, '/');
  assert.equal(await page.evaluate(() => window.profileTest.logoutCalls),0);
  assert.notEqual(await page.evaluate(key=>localStorage.getItem(key),draftKey),null);
  await clickExit(true);
  await page.getByRole('alert').filter({ hasText: 'Не удалось выйти' }).waitFor();
  assert.equal(new URL(page.url()).pathname, '/');
  assert.deepEqual(await page.evaluate(() => window.profileTest.logoutScopes),['global']);
  assert.notEqual(await page.evaluate(key=>localStorage.getItem(key),tokenKey),null);
  assert.notEqual(await page.evaluate(key=>localStorage.getItem(key),draftKey),null);

  await page.evaluate(() => { window.profileTest.failLogout = false; });
  await page.getByRole('button', { name: 'Меню', exact: true }).click();
  await clickExit(true);
  await page.waitForURL(/\/(?:auth|login)$/);
  assert.deepEqual(await page.evaluate(() => window.profileTest.logoutScopes),['global','global']);
  assert.equal(await page.evaluate(key=>localStorage.getItem(key),tokenKey),null);
  assert.equal(await page.evaluate(key=>localStorage.getItem(key),draftKey),null);
  assert.equal(await page.evaluate(key=>localStorage.getItem(key),snapshotKey),null);
  assert.notEqual(await page.evaluate(key=>localStorage.getItem(key),foreignDraftKey),null);
  await page.goto(origin + '/profile/edit');
  await page.waitForURL(/\/auth$/);
  await page.reload();
  await page.getByRole('heading', { name:'ПОТОК',exact:true }).waitFor();
  assert.equal(await page.evaluate(key=>localStorage.getItem(key),tokenKey),null);
  console.log('PASS cancel leaves session and drafts; global server failure preserves both; confirmed logout cleans own cache, retains foreign draft, protects routes after reload');
  // Simulate waiting out the existing resend interval in the isolated browser.
  await page.evaluate(() => sessionStorage.setItem('otp_cooldown_until_v1', String(Date.now() - 1000)));
  await page.goto(origin + '/register');
  await page.locator('#firstName').fill('Новый пользователь');
  await page.locator('#contact').fill('new-ci@example.invalid');
  await page.getByRole('button', { name: 'Получить код', exact: true }).click();
  await page.getByText('Мы отправили код на email. Введите код из письма.').waitFor();
  assert.equal((await page.evaluate(() => window.profileTest.otp.at(-1))).create_user, true);
  await page.locator('#otpCode').fill('123456');
  await page.getByRole('button', { name: 'Подтвердить', exact: true }).click();
  await page.waitForURL(u => u.pathname === '/', { timeout: 15000 });
  await page.getByRole('button', { name: 'Меню', exact: true }).waitFor();
  console.log('PASS registration requests an account and verifies email code in the offline fixture');

} finally { await browser.close(); }
