import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { installGoalWeightFixture } from '../android/goal-weight-fixture.mjs';

const origin = 'https://potok-profile-extra.test';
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
  const page = await browser.newPage({ viewport: { width: 320, height: 650 }, timezoneId: 'America/Los_Angeles', serviceWorkers: 'block' });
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
    window.profileTest = { writes: [], writeMode: 'success', coachUnavailable: mode === 'coach' };
    const state = window.profileTest;
    const fallback = window.fetch.bind(window);
    const respond = (body, status=200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    window.fetch = async (input, init) => {
      const req = new Request(input, init), url = new URL(req.url);
      if (url.hostname === host && url.pathname === '/auth/v1/logout') return new Response(null,{status:204});
      if (url.hostname === host && url.pathname === '/auth/v1/otp') return respond({});
      if (url.hostname === host && url.pathname === '/auth/v1/verify') {
        return (await req.json()).token === '123456'
          ? respond(JSON.parse(localStorage.getItem('sb-' + host.split('.')[0] + '-auth-token')))
          : respond({code:'otp_expired',msg:'Invalid OTP'},400);
      }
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
      if (body && 'avatar_url' in body) {
        if (state.rejectAvatar) return respond({message:'Not saved'},503);
        Object.assign(profile, body);
        localStorage.setItem(storageKey, JSON.stringify(profile));
        return reply(profile);
      }
      if (req.method === 'PATCH' && state.writeMode === 'error') return respond({message:'Unavailable'},503);
      if (req.method === 'PATCH' && state.writeMode === 'no-row') return reply(null);
      Object.assign(profile, body);
      localStorage.setItem(storageKey, JSON.stringify(profile));
      return req.method === 'PATCH' ? reply({coach_settings:profile.coach_settings}) : new Response(null,{status:201});
    };
  ` });
  const b = (name) => page.getByRole('button',{name,exact:true});
  const h = (name) => page.getByRole('heading',{name,exact:true});
  const L = (name) => page.getByLabel(name,{exact:true});
  const text = (value) => page.getByText(value,{exact:true});
  const findings = [];
  const group = async (label, run) => {
    try { await run(); console.log('PASS', label); }
    catch (err) { findings.push(label); console.log('FAIL', label, String(err).slice(0,800), new URL(page.url()).pathname); }
  };
  const toProfile = async () => { await page.goto(origin+'/profile'); await h('Профиль').waitFor(); };
  const selectCoach = async (label, enabled) => {
    await b(label).click();
    await page.waitForFunction(([name, expected]) => {
      const byText = [...document.querySelectorAll('button')].find(x => x.textContent.trim()===name);
      return byText?.getAttribute('aria-pressed')==='true' && document.querySelector('[aria-label="Коуч включён"]')?.getAttribute('aria-pressed')===String(expected);
    },[label,enabled]);
  };
  await group('all four coach choices plus switch, after refresh', async () => {
    await toProfile();
    for (const [label, enabled] of [['Только по запросу',true],['Только при риске',true],['Выключен',false],['Поддержка',true]]) {
      await selectCoach(label,enabled);
      await page.reload();
      await b(label).waitFor();
      assert.equal(await b(label).getAttribute('aria-pressed'),'true');
    }
    await b('Коуч включён').click();
    await page.waitForFunction(() => document.querySelector('[aria-label="Коуч включён"]')?.getAttribute('aria-pressed')==='false');
    await b('Коуч включён').click();
    await page.waitForFunction(() => document.querySelector('[aria-label="Коуч включён"]')?.getAttribute('aria-pressed')==='true');
  });
  await group('edit every field, preserve on refresh, clearing optional, close without save', async () => {
    await toProfile(); await b('Редактировать').click();
    const pairs = [['Имя','Елена'],['Фамилия','Ветрова'],['Отчество','Ильинична'],['Дата рождения','1999-02-11'],['Контактный e-mail','review@example.invalid'],['Телефон','+79991234567']];
    for(const [label,value] of pairs) await L(label).fill(value);
    await L('Цель в профиле').selectOption({ label:'Похудение' });
    await b('Подтвердить изменения').click();
    await h('Ветрова Елена Ильинична').waitFor();
    await text('11.02.1999').waitFor();
    await text('Цель в профиле: Похудение').waitFor();
    await page.reload();
    await h('Ветрова Елена Ильинична').waitFor();
    await b('Редактировать').click();
    for(const [label,value] of pairs) assert.equal(await L(label).inputValue(),value);
    await L('Фамилия').fill('Отмена');
    await b('Закрыть').click();
    await h('Ветрова Елена Ильинична').waitFor();
  });
  await group('name and email reject invalid values; birthday calendar handler and exact date', async () => {
    await toProfile(); await b('Редактировать').click();
    const pageErrors=[];
    page.on('pageerror', e => pageErrors.push(e.message));
    await b('Открыть календарь').click();
    assert.equal(pageErrors.length,0);
    await L('Имя').fill('   ');
    await b('Подтвердить изменения').click();
    await text('Укажите имя.').waitFor();
    await L('Имя').fill('Елена');
    await L('Контактный e-mail').fill('invalid');
    await b('Подтвердить изменения').click();
    assert.equal(await L('Контактный e-mail').evaluate(e=>e.validity.typeMismatch),true);
    await L('Контактный e-mail').fill('review@example.invalid');
    await L('Дата рождения').fill('2099-01-01');
    assert.equal(await L('Дата рождения').evaluate(e=>e.validity.rangeOverflow),true);
    await b('Закрыть').click();
  });
  await group('derived age cannot be edited; invalid phone and standalone age are rejected', async () => {
    await toProfile(); await b('Редактировать').click();
    assert.equal(await L('Лет').evaluate(e=>e.readOnly),true);
    await L('Телефон').fill('текст вместо телефона');
    await b('Подтвердить изменения').click();
    await page.getByRole('alert').filter({hasText:'Введите номер телефона'}).waitFor();
    assert.deepEqual(await page.evaluate(() => window.profileTest.writes),[]);
    await L('Телефон').fill('+31 6 1234 5678');
    await L('Дата рождения').fill('');
    assert.equal(await L('Лет').evaluate(e=>e.readOnly),false);
    await L('Лет').fill('300');
    await b('Подтвердить изменения').click();
    assert.equal(await L('Лет').evaluate(e=>e.validity.rangeOverflow),true);
    await L('Лет').fill('33');
    await b('Подтвердить изменения').click();
    await page.waitForURL(/\/profile$/);
    const saved=await page.evaluate(() => JSON.parse(localStorage.getItem('fixture-profile-a')));
    assert.equal(saved.age,33);
    assert.equal(saved.birth_date,null);
    assert.equal(saved.phone,'+31 6 1234 5678');
  });
  const image={name:'pixel.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jC1sAAAAASUVORK5CYII=','base64')};
  await group('avatar button opens chooser, wrong type rejected, server confirms image and refresh retains it', async () => {
    await toProfile();
    const chooser=page.waitForEvent('filechooser');
    await b('Загрузить фото').click(); await chooser;
    const input=page.locator('input[type=file]');
    await input.setInputFiles({name:'invalid.txt',mimeType:'text/plain',buffer:Buffer.from('fixture')});
    await page.getByRole('alert').filter({hasText:'Не удалось сохранить аватар'}).waitFor();
    await input.setInputFiles(image);
    await page.locator('img[alt="Avatar"]').waitFor();
    const expected=await page.locator('img[alt="Avatar"]').getAttribute('src');
    await page.reload(); await page.locator('img[alt="Avatar"]').waitFor();
    assert.equal(await page.locator('img[alt="Avatar"]').getAttribute('src'),expected);
  });
  await group('support and account deletion links, close/scroll controls, narrow screen, theme help', async () => {
    await toProfile();
    const support=page.getByRole('link',{name:'Написать письмо',exact:true});
    assert.match(await support.getAttribute('href'),/^mailto:potok_sup@mail\.ru\?/);
    await b('Запросить удаление аккаунта через поддержку').click();
    await h('Запрос на удаление аккаунта').waitFor();
    assert.match(await support.first().getAttribute('href'),/^mailto:/);
    await b('Отмена').click();
    assert.equal(await h('Запрос на удаление аккаунта').count(),0);
    await b('Политика конфиденциальности').click();
    await h('Политика конфиденциальности').waitFor();
    await page.getByRole('heading',{name:'13. Заключительные положения'}).scrollIntoViewIfNeeded();
    const policy = page.getByRole('dialog',{name:'Политика конфиденциальности'});
    for (let i=0;i<5;i++) {
      await page.keyboard.press('Tab');
      assert.equal(await policy.evaluate(el => el.contains(document.activeElement) || document.activeElement===document.body),true);
    }
    await page.keyboard.press('Escape');
    await policy.waitFor({state:'hidden'});
    assert.equal(await b('Политика конфиденциальности').evaluate(el=>document.activeElement===el),true);
    await b('Запросить удаление аккаунта через поддержку').click();
    const deletion = page.getByRole('dialog',{name:'Запрос на удаление аккаунта'});
    await deletion.waitFor();
    assert.equal(await b('Отмена').evaluate(el=>document.activeElement===el),true);
    await page.keyboard.press('Escape');
    await deletion.waitFor({state:'hidden'});
    const dimensions=await page.evaluate(() => [document.documentElement.clientWidth,document.documentElement.scrollWidth]);
    assert.deepEqual(dimensions,[320,320]);
    await b('Закрыть').click(); await page.waitForURL(u=>u.pathname==='/');
    await b('Меню').click(); await text('ОБЩИЕ НАСТРОЙКИ').click();
    await page.getByRole('button',{name:/Тёмная тема/}).click();
    await text('Тёмная тема появится в одном из следующих обновлений POTOK.').waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog',{name:'Общие настройки'}).waitFor({state:'hidden'});
    await toProfile(); await b('Редактировать').click(); await b('Запросить удаление аккаунта').click();
    await page.getByText('Чтобы запросить удаление аккаунта, откройте «Данные и права» в профиле. Отправка запроса не удаляет аккаунт автоматически.',{exact:true}).waitFor();
  });
  const enterPin = async (pin, confirmation) => {
    await L('PIN').fill(pin); await L('Подтвердите PIN').fill(confirmation); await b('Сохранить PIN').click();
  };
  await group('PIN create, mismatch, change, reject old PIN, new PIN, disable', async () => {
    await toProfile();
    await b('Создать PIN').click();
    await b('Отмена').click();
    await page.waitForURL(u=>u.pathname==='/');
    await toProfile(); await b('Создать PIN').click();
    await enterPin('1234','1235'); await text('PIN не совпадает').waitFor();
    assert.equal(await L('PIN').getAttribute('type'),'password');
    assert.equal(await L('Подтвердите PIN').getAttribute('type'),'password');
    await enterPin('1234','1234');
    await page.waitForURL(u=>u.pathname==='/');
    await toProfile(); await b('Сменить PIN').click(); await enterPin('5678','5678');
    await page.waitForURL(u=>u.pathname==='/');
    await page.evaluate(() => sessionStorage.clear());
    await page.reload();
    await h('Введите PIN').waitFor();
    assert.equal(await L('PIN').getAttribute('type'),'password');
    await L('PIN').fill('1234'); await b('Разблокировать').click();
    await page.getByText('Неверный PIN',{exact:false}).waitFor();
    await L('PIN').fill('5678'); await b('Разблокировать').click();
    await page.waitForURL(u=>u.pathname==='/');
    await toProfile(); await b('Отключить PIN').click(); await text('PIN отключён').waitFor();
    await page.reload(); await b('Создать PIN').waitFor();
  });
  await group('PIN of first test account does not block a second account on the same browser', async () => {
    await toProfile(); await b('Создать PIN').click(); await enterPin('2468','2468');
    await page.waitForURL(u=>u.pathname==='/');
    await page.evaluate(() => { localStorage.setItem('fixture-account','b'); sessionStorage.clear(); });
    await page.goto(origin+'/profile');
    await page.waitForURL(u=>u.pathname==='/profile'||u.pathname==='/pin/unlock');
    await page.waitForFunction(() => /Введите PIN|Борисов Борис Петрович/.test(document.body.innerText));
    assert.notEqual(new URL(page.url()).pathname,'/pin/unlock','Второй подтверждённый тестовый аккаунт получил PIN-экран первого');
    await h('Борисов Борис Петрович').waitFor();
    await b('Создать PIN').click(); await enterPin('1357','1357');
    await page.waitForURL(u=>u.pathname==='/');
    await toProfile(); await b('Отключить PIN').click(); await text('PIN отключён').waitFor();
    await page.evaluate(() => { localStorage.setItem('fixture-account','a'); sessionStorage.clear(); });
    await page.goto(origin+'/profile');
    await h('Введите PIN').waitFor();
    await L('PIN').fill('2468'); await b('Разблокировать').click();
    await page.waitForURL(u=>u.pathname==='/');
  });
  await group('legacy PIN requires fresh email for this account, without using or reassigning the old PIN', async () => {
    const owner = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
    await page.evaluate(owner => {
      const key = 'pin_lock_v2_' + owner;
      localStorage.setItem('pin_lock_v1',localStorage.getItem(key));
      localStorage.removeItem(key);
      sessionStorage.clear();
    },owner);
    await page.goto(origin+'/profile');
    await h('Подтвердите аккаунт').waitFor();
    assert.equal(await L('PIN').count(),0);
    await b('Подтвердить по почте').click();
    await b('Получить код').click();
    const code = page.locator('#otpCodeEmail');
    await code.fill('111111'); await b('Подтвердить код').click();
    await page.getByRole('alert').filter({hasText:'Код неверный'}).waitFor();
    assert.equal(await page.evaluate(owner => localStorage.getItem('pin_legacy_confirmed_v2_'+owner),owner),null);
    await code.fill('123456'); await b('Подтвердить код').click();
    await h('Создать PIN-код?').waitFor();
    assert.equal(await page.evaluate(owner => localStorage.getItem('pin_legacy_confirmed_v2_'+owner) === JSON.parse(localStorage.getItem('pin_lock_v1')).salt,owner),true);
    assert.equal(await page.evaluate(() => localStorage.getItem('pin_legacy_confirmed_v2_bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb')),null);
    await b('Пропустить').click();
    await page.waitForURL(u=>u.pathname==='/');
  });
  assert.equal(findings.length,0,findings.join('; '));
} finally { await browser.close(); }
