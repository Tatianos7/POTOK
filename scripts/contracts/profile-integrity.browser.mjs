import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { installGoalWeightFixture } from '../android/goal-weight-fixture.mjs';

const origin = 'http://potok-profile-integrity.test';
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
  const page = await browser.newPage({ viewport: { width: 360, height: 800 }, timezoneId: 'America/Los_Angeles', serviceWorkers: 'block' });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const relative = url.pathname.replace(/^\/(?:POTOK\/)?/, '');
    const file = resolve(dir, route.request().isNavigationRequest() ? 'index.html' : relative);
    if (!file.startsWith(dir + sep)) return route.abort();
    try { await route.fulfill({ body: await readFile(file), contentType: mime[extname(file)] ?? 'application/octet-stream' }); }
    catch { await route.fulfill({ status: 404 }); }
  });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const host = 'ozidryfvhkcbtpnulakq.supabase.co';
  const idColumn = process.env.POTOK_TEST_PROFILE_ID_COLUMN ?? 'user_id';
  assert.ok(['id_user', 'user_id'].includes(idColumn));

  await page.addInitScript({ content: `
    const host = ${JSON.stringify(host)};
    const idColumn = ${JSON.stringify(idColumn)};
    const account = localStorage.getItem('fixture-account') || 'a';
    const owner = account === 'a' ? 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa' : 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
    (${installGoalWeightFixture.toString()})(host, owner);
    const storageKey = 'fixture-profile-' + account;
    const initial = {
      [idColumn]: owner, first_name: account === 'a' ? 'Анна' : 'Борис',
      last_name: account === 'a' ? 'Алексеева' : 'Борисов',
      middle_name: account === 'a' ? 'Ивановна' : 'Петрович',
      birth_date: '1997-02-10', email: 'contact@example.invalid',
      coach_settings: { coach_enabled: true, coach_mode: 'support' },
    };
    const mode = localStorage.getItem('fixture-load-mode');
    window.profileTest = { writes: [], writeMode: 'error', coachUnavailable: mode === 'coach' };
    const state = window.profileTest;
    const fallback = window.fetch.bind(window);
    const respond = (body, status=200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    window.fetch = async (input, init) => {
      const req = new Request(input, init), url = new URL(req.url);
      if (url.hostname !== host || url.pathname !== '/rest/v1/user_profiles') return fallback(input, init);
      const body = req.method !== 'GET' ? await req.json() : null;
      const column = url.searchParams.has('id_user') ? 'id_user' : url.searchParams.has('user_id') ? 'user_id'
        : body && ('id_user' in body ? 'id_user' : 'user_id' in body ? 'user_id' : null);
      if (column && column !== idColumn) return respond({code:'42703', message:'column user_profiles.' + column + ' does not exist'}, 400);
      if (mode === 'profile') return respond({ message:'Unavailable' },503);
      const queryOwner = column ? url.searchParams.get(column)?.replace(/^eq\\./,'') || body?.[column] : null;
      if (queryOwner && queryOwner !== owner) return respond({message:'Foreign account'},403);
      const profile = JSON.parse(localStorage.getItem(storageKey) || JSON.stringify(initial));
      const select = url.searchParams.get('select');
      const reply = row => respond(req.headers.get('accept')?.includes('vnd.pgrst.object') ? row : row ? [row] : []);
      if (req.method === 'GET') {
        if (state.coachUnavailable && select === 'coach_settings') return respond({message:'Unavailable'},503);
        if (state.coachUnavailable && select === '*') delete profile.coach_settings;
        return reply(select === 'coach_settings' ? {coach_settings: profile.coach_settings} : profile);
      }
      state.writes.push({ method:req.method, body });
      if (req.method === 'PATCH' && state.writeMode === 'error') return respond({message:'Unavailable'},503);
      if (req.method === 'PATCH' && state.writeMode === 'no-row') return reply(null);
      Object.assign(profile, body);
      localStorage.setItem(storageKey, JSON.stringify(profile));
      return req.method === 'PATCH' ? reply({coach_settings:profile.coach_settings}) : new Response(null,{status:201});
    };
  ` });
  const coach = page.getByRole('button', { name: 'Коуч включён', exact: true });
  const failure = page.getByRole('alert').filter({ hasText: 'Не удалось подтвердить настройки коуча.' });
  const heading = (name) => page.getByRole('heading', { name, exact: true });
  const waitEnabled = () => page.waitForFunction(() => {
    const button = document.querySelector('button[aria-label="Коуч включён"]');
    return button && !button.disabled;
  });

  await page.goto(origin + '/profile');
  try { await heading('Алексеева Анна Ивановна').waitFor(); }
  catch (error) { console.error(page.url(), errors, await page.locator('body').innerText()); throw error; }
  await page.getByText('10.02.1997', { exact: true }).waitFor();
  await waitEnabled();
  assert.equal(await coach.getAttribute('aria-pressed'), 'true');
  await coach.click();
  await failure.waitFor();
  assert.equal(await coach.getAttribute('aria-pressed'), 'true');
  await page.evaluate(() => { window.profileTest.writeMode = 'no-row'; });
  await coach.click();
  await failure.waitFor();
  assert.equal(await coach.getAttribute('aria-pressed'), 'true');
  await page.evaluate(() => { window.profileTest.writeMode = 'success'; });
  await coach.click();
  await page.waitForFunction(() => document.querySelector('button[aria-label="Коуч включён"]')?.getAttribute('aria-pressed') === 'false');
  await page.reload();
  await waitEnabled();
  assert.equal(await coach.getAttribute('aria-pressed'), 'false');
  console.log('PASS profile name/date; failed and unconfirmed coach writes preserve old state; confirmed state survives reload');

  await page.evaluate(() => {
    localStorage.setItem('fixture-load-mode', 'coach');
    localStorage.setItem('potok_coach_settings', JSON.stringify({ coach_enabled:false, coach_mode:'off' }));
    localStorage.setItem('fixture-account', 'b');
  });
  await page.reload();
  await heading('Борисов Борис Петрович').waitFor();
  await page.getByRole('alert').filter({hasText:'Не удалось загрузить настройки коуча.'}).waitFor();
  assert.equal(await coach.count(), 0);
  assert.equal(await heading('Алексеева Анна Ивановна').count(), 0);
  await page.evaluate(() => { window.profileTest.coachUnavailable = false; });
  await page.getByRole('button',{name:'Обновить настройки коуча'}).click();
  await waitEnabled();
  assert.equal(await coach.getAttribute('aria-pressed'), 'true');
  console.log('PASS two accounts in one browser: no borrowed settings during failure; retry reads the correct account');

  await page.evaluate(() => { localStorage.setItem('fixture-load-mode', 'profile'); });
  await page.reload();
  await page.getByText('Не удалось обновить профиль. Показываем последние сохранённые данные.',{exact:true}).waitFor();
  await heading('Борисов Борис Петрович').waitFor();
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) if (key.startsWith('profile_cache_v1_')) localStorage.removeItem(key);
  });
  await page.reload();
  await page.getByText('Не удалось загрузить профиль.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Редактировать'}).count(),0);
  assert.equal(await page.getByRole('button',{name:'Повторить'}).count(),1);
  await heading('PIN-код').waitFor();
  console.log('PASS failed load with and without own cache; PIN and support remain available');

  await page.evaluate(() => localStorage.removeItem('fixture-load-mode'));
  await page.reload();
  await heading('Борисов Борис Петрович').waitFor();
  const exportButton = page.getByRole('button',{name:'Экспорт данных Free (JSON)',exact:true});
  await exportButton.waitFor();
  assert.equal(await exportButton.isEnabled(),true);
  assert.equal(await page.getByText('Экспорт данных: недоступно в приложении',{exact:true}).count(),0);
  for (const label of ['Оферта и условия','Юридические согласия (РФ)','Активные сессии','Устройства']) {
    await page.getByText(label + ': недоступно в приложении',{exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:label,exact:true}).count(),0);
  }
  assert.equal(await page.getByRole('button',{name:'Сменить пароль'}).count(),0);
  await page.getByRole('button',{name:'Политика конфиденциальности'}).click();
  await heading('Политика конфиденциальности').waitFor();
  assert.equal(await page.getByText('Дата последнего обновления:',{exact:false}).count(),0);
  await page.getByRole('heading',{name:'Политика конфиденциальности',exact:true}).locator('..').getByRole('button',{name:'Закрыть'}).click();
  await page.getByRole('button',{name:'Запросить удаление аккаунта через поддержку'}).click();
  assert.match(await page.getByRole('link',{name:'Написать письмо'}).last().getAttribute('href'), /^mailto:/);
  await page.getByRole('button',{name:'Отмена',exact:true}).click();
  await page.getByRole('button',{name:'Редактировать'}).click();
  await page.getByLabel('Дата рождения',{exact:true}).fill('2099-01-01');
  await page.getByRole('button',{name:'Подтвердить изменения'}).click();
  assert.equal(await page.locator('#edit-birthDate').evaluate(el=>el.validity.rangeOverflow), true);
  assert.equal((await page.evaluate(() => window.profileTest.writes)).length,0);
  await page.getByLabel('Дата рождения',{exact:true}).fill('1999-02-11');
  await page.getByLabel('Контактный e-mail',{exact:true}).fill('another@example.invalid');
  await page.getByRole('button',{name:'Подтвердить изменения'}).click();
  await page.getByText('11.02.1999',{exact:true}).waitFor();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('fixture-profile-b')).email),'another@example.invalid');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('sb-ozidryfvhkcbtpnulakq-auth-token')).user.email),'android-ci@example.invalid');
  await page.getByRole('button',{name:'Редактировать'}).click();
  await page.getByLabel('Контактный e-mail',{exact:true}).fill('');
  await page.getByRole('button',{name:'Подтвердить изменения'}).click();
  await page.waitForURL(/\/profile$/);
  await page.goto(origin + '/profile/edit');
  await page.getByLabel('Контактный e-mail',{exact:true}).waitFor();
  assert.equal(await page.getByLabel('Контактный e-mail',{exact:true}).inputValue(),'');
  await page.goto(origin + '/');
  await page.getByRole('button',{name:'Меню',exact:true}).click();
  await page.getByText('ОБЩИЕ НАСТРОЙКИ',{exact:true}).click();
  await page.getByText('Напоминания пока не отправляются. Включить их в этой версии нельзя.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('switch').count(),0);
  console.log('PASS nonfunctional controls are not clickable; privacy/support open; future date blocked, contact email does not change sign-in');
} finally { await browser.close(); }
