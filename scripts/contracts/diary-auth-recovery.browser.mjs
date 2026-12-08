import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { installGoalWeightFixture } from '../android/goal-weight-fixture.mjs';

const origin = new URL(process.env.POTOK_TEST_ORIGIN ?? 'http://127.0.0.1:4625');
assert.equal(origin.hostname, '127.0.0.1', 'Use a local server; never test with a real account');
const host = 'ozidryfvhkcbtpnulakq.supabase.co';
const project = host.split('.')[0];
const storageKey = 'sb-' + project + '-auth-token';
const { default: runtime } = await import(pathToFileURL(process.env.POTOK_CHROMIUM_MODULE).href);
async function scenario(mode) {
  // The headless shell in CI runs in single-process mode. Recreate it for each
  // isolated context, as the other diary suites do.
  const browser = await chromium.launch({ executablePath: await runtime.executablePath(), args: runtime.args });
  try {
    const page = await browser.newPage({ viewport: { width: 360, height: 800 }, timezoneId: 'UTC' });
    await page.route('**/*', r => new URL(r.request().url()).origin === origin.origin ? r.continue() : r.abort());
    await page.addInitScript({ content: `
      // The helper installs an isolated API fixture. Preserve the existing
      // stored session across reload instead of having it reseed credentials.
      const storageKey = ${JSON.stringify(storageKey)};
      const mode = ${JSON.stringify(mode)};
      const prior = localStorage.getItem(storageKey);
      (${installGoalWeightFixture.toString()})(${JSON.stringify(host)});
      const fixtureSession = JSON.parse(localStorage.getItem(storageKey));
      if (sessionStorage.getItem('seeded-auth-fixture')) {
        if (prior === null) localStorage.removeItem(storageKey);
        else localStorage.setItem(storageKey, prior);
      } else {
        sessionStorage.setItem('seeded-auth-fixture','1');
        if (mode === 'signed-out' || mode === 'otp-success') localStorage.removeItem(storageKey);
      }
      const normal = window.fetch.bind(window);
      const respond = (body,status=200) => new Response(JSON.stringify(body),{status, headers:{'content-type':'application/json'}});
      window.fetch = async (input, init) => {
        const req = new Request(input, init), url = new URL(req.url);
        if (url.hostname !== ${JSON.stringify(host)}) return normal(input,init);
        if (mode === 'otp-success' && req.method === 'POST' && url.pathname === '/auth/v1/otp') return respond({});
        if (mode === 'otp-success' && req.method === 'POST' && url.pathname === '/auth/v1/verify') return respond(fixtureSession);
        if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'refresh_token') {
          if (mode === 'revoked') return respond({code:'refresh_token_not_found',msg:'Refresh Token Not Found'},400);
          // Simulate a request that hangs during startup; no network or OTP.
          if (!sessionStorage.getItem('network-recovered')) return new Promise(() => {});
          return respond(fixtureSession);
        }
        if (url.pathname === '/rest/v1/food_diary_entries') return respond([]);
        if (url.pathname.startsWith('/rest/v1/rpc/read_')) return respond([]);
        return normal(input,init);
      };
    `});
    await page.goto(new URL('/nutrition', origin).href, { waitUntil: 'domcontentloaded' });
    if (mode === 'signed-out') {
      await page.waitForURL(/\/auth$/, { timeout: 10000 });
      return;
    }
    const diary = page.getByLabel('Итого за день');
    if (mode === 'otp-success') {
      await page.waitForURL(/\/auth$/, { timeout: 10000 });
      await page.getByRole('button', { name: 'Email', exact: true }).click();
      await page.locator('#email').fill('android-ci@example.invalid');
      await page.getByRole('button', { name: 'Получить код', exact: true }).click();
      await page.locator('#otpCodeEmail').fill('123456');
      await page.getByRole('button', { name: 'Войти', exact: true }).click();
      await page.waitForURL(url => url.pathname === '/', { timeout: 15000 });
      await page.goto(new URL('/nutrition', origin).href, { waitUntil: 'domcontentloaded' });
    }
    await diary.waitFor({ timeout: 15000 });
    if (mode === 'healthy' || mode === 'otp-success') {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await diary.waitFor({ timeout: 15000 });
      assert.match(page.url(), /\/nutrition$/);
      return;
    }
    if (mode === 'transient') {
      await page.getByRole('button', { name: 'Стаканов: 3', exact: true }).click();
      await page.getByText('3 ст. · 0.9 л', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Меню приёма пищи: обед', exact: true }).click();
      await page.getByRole('button', { name: 'Заметка', exact: true }).click();
      await page.getByPlaceholder('Заметка...').fill('Заметка после восстановления QA');
      await page.getByRole('button', { name: 'ОК', exact: true }).click();
      await page.getByText('Заметка после восстановления QA', { exact: true }).waitFor();
    }
    await page.evaluate(key => {
      const session = JSON.parse(localStorage.getItem(key));
      session.expires_at = Math.floor(Date.now()/1000)-10;
      localStorage.setItem(key, JSON.stringify(session));
    }, storageKey);
    await page.reload({ waitUntil: 'domcontentloaded' });
    if (mode === 'revoked' || process.env.POTOK_EXPECT_OLD_AUTH === 'true') {
      await page.waitForURL(/\/auth$/, { timeout: 27000 });
      return;
    }
    await page.getByRole('heading', { name: 'Не удалось восстановить вход' }).waitFor({ timeout: 27000 });
    assert.match(page.url(), /\/nutrition$/);
    assert.equal(await diary.count(), 0, 'Pending recovery must never unlock private content');
    assert.equal(await page.evaluate(key => Boolean(localStorage.getItem(key)), storageKey), true);
    await page.evaluate(() => sessionStorage.setItem('network-recovered','1'));
    await page.getByRole('button', { name: 'Повторить' }).click();
    await diary.waitFor({ timeout: 15000 });
    assert.match(page.url(), /\/nutrition$/);
    await page.getByText('Заметка после восстановления QA', { exact: true }).waitFor();
    await page.getByText('3 ст. · 0.9 л', { exact: true }).waitFor();
  } finally { await browser.close(); }
}

const modes = process.argv[2] ? [process.argv[2]] : ['healthy', 'otp-success', 'signed-out', 'revoked', 'transient'];
for (const mode of modes) {
  await scenario(mode);
  console.log('PASS auth after diary reload:', mode);
}
