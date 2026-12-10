import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { installGoalWeightFixture } from '../android/goal-weight-fixture.mjs';

const origin = 'https://potok-profile.test';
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
    const initial = { [idColumn]: session.user.id, first_name: 'Тест', avatar_url: 'data:image/png;base64,b2xk', last_name: 'Фамилия', phone: '+79991234567', height: 171 };
    const storageProfile = 'isolated-test-server-profile';
    window.profileTest = { avatars: [], rejectAvatar: true, writes: [], otp: [], failProfile: false, failLogout: false, logoutCalls: 0 };
    const state = window.profileTest;
    const fallback = window.fetch.bind(window);
    const respond = (body, status=200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    window.fetch = async (input, init) => {
      const req = new Request(input, init), url = new URL(req.url);
      if (url.hostname !== host) return fallback(input, init);
      if (url.pathname === '/auth/v1/otp') { state.otp.push(await req.json()); return respond({}); }
      if (url.pathname === '/auth/v1/verify') {
        const { token } = await req.json();
        if (token !== '123456') return respond({code:'otp_expired',msg:'Invalid OTP'},400);
        return respond(session);
      }
      if (url.pathname === '/auth/v1/logout') {
        state.logoutCalls++;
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
          if ('avatar_url' in patch) {
            state.avatars.push(patch);
            if (state.rejectAvatar) return respond({message:'Not saved'},503);
            Object.assign(profile, patch);
            localStorage.setItem(storageProfile, JSON.stringify(profile));
            return respond(req.headers.get('accept')?.includes('vnd.pgrst.object') ? profile : [profile],201);
          }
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
  const button = name => page.getByRole('button',{name,exact:typeof name==='string'});
  const otp = () => page.locator('#otpCodeEmail');
  const pin = () => page.evaluate(() => localStorage.getItem('pin_lock_v2_0bdf0804-0bdf-4080-a0bf-08040bdf0804'));
  const cooldown = () => page.evaluate(() => sessionStorage.getItem('otp_cooldown_until_v1'));
  await page.goto(origin + '/auth');
  assert.equal(await button('Войти через Google').count(),0);
  assert.equal(await button('Телефон').count(),0);
  await page.locator('#email').fill('android-ci@example.invalid');
  await button('Получить код').click();
  await otp().waitFor();
  const firstDeadline=await cooldown();
  assert.ok(firstDeadline);
  for (let i=0;i<2;i++) {
    await page.reload();
    await page.locator('#email').fill('android-ci@example.invalid');
    await otp().waitFor();
    assert.equal(await cooldown(),firstDeadline);
    assert.equal(await button(/Получить код повторно через/).isDisabled(),true);
    assert.equal(await page.evaluate(()=>window.profileTest.otp.length),0);
  }
  await otp().fill('123456');
  await button('Войти').click();
  await page.waitForURL(u=>u.pathname==='/');
  await page.goto(origin + '/pin/setup');
  await page.locator('#pinSetup').fill('2468');
  await page.locator('#pinSetupConfirm').fill('2468');
  await button('Сохранить PIN').click();
  await page.waitForURL(u=>u.pathname==='/');
  const originalPin=await pin();
  assert.ok(originalPin);
  await page.evaluate(()=>{
    sessionStorage.removeItem('pin_lock_unlocked_v2');
    sessionStorage.setItem('otp_cooldown_until_v1', String(Date.now()-1000));
  });
  await page.goto(origin + '/');
  await page.getByRole('heading',{name:'Введите PIN',exact:true}).waitFor();
  await button('Восстановить через email').click();
  await page.getByRole('heading',{name:'Восстановление PIN',exact:true}).waitFor();
  assert.equal(await page.locator('#email').getAttribute('readonly'),'');
  await button('Получить код').click();
  await otp().waitFor();
  assert.equal((await page.evaluate(()=>window.profileTest.otp.at(-1))).create_user,false);
  await otp().fill('000000'); await button('Подтвердить код').click();
  await page.getByRole('alert').filter({hasText:'Код неверный или истёк'}).waitFor();
  assert.equal(await pin(),originalPin);
  await otp().fill('123456'); await button('Подтвердить код').click();
  await page.waitForURL(/\/pin\/offer$/);
  assert.equal(await pin(),null);
  await button('Пропустить').click();
  await page.waitForURL(u=>u.pathname==='/');
  console.log('PASS email-only screen, cooldown across two reloads, PIN survives wrong OTP and resets on fresh successful OTP');

  await page.goto(origin + '/profile');
  const avatar = page.getByRole('img',{name:'Avatar',exact:true});
  await avatar.waitFor();
  const previous = await avatar.getAttribute('src');
  const pixels=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==','base64');
  const newAvatar = 'data:image/png;base64,'+pixels.toString('base64');
  const input = page.locator('input[type=file]');
  const file={name:'avatar.png',mimeType:'image/png',buffer:pixels};
  await input.setInputFiles(file);
  await page.getByRole('alert').filter({hasText:'Не удалось сохранить аватар'}).waitFor();
  assert.equal(await avatar.getAttribute('src'),previous);
  assert.equal(await page.evaluate(()=>window.profileTest.avatars.length),1);
  await page.evaluate(()=>{window.profileTest.rejectAvatar=false;});
  await input.setInputFiles(file);
  await page.locator('img[src="'+newAvatar+'"]').waitFor();
  await page.reload();
  await page.locator('img[src="'+newAvatar+'"]').waitFor();
  assert.equal(await page.getByRole('alert').filter({hasText:'Не удалось сохранить аватар'}).count(),0);
  console.log('PASS a rejected avatar leaves the prior one; exact server confirmation survives reload');
} finally { await browser.close(); }
