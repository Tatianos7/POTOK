/** Run against a localhost mobile-mode build, using the existing Android manual-food contract. */
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { installGoalWeightFixture } from '../android/goal-weight-fixture.mjs';
import { installManualFoodFixture, verifyManualFood } from '../android/manual-food-scenario.mjs';

const origin = new URL(process.env.POTOK_TEST_ORIGIN ?? 'http://127.0.0.1:4625');
if (origin.hostname !== '127.0.0.1') throw Error('This fixture must use localhost');
const { default: runtime } = await import(pathToFileURL(process.env.POTOK_CHROMIUM_MODULE).href);
const browser = await chromium.launch({ executablePath: await runtime.executablePath(), args: runtime.args });
const host = 'ozidryfvhkcbtpnulakq.supabase.co';
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 }, timezoneId: 'Europe/Moscow' });
  await page.route(/https?:\/\/[^/]+\.supabase\.co\//, route => route.abort());
  await page.addInitScript({ content: `
    (${installGoalWeightFixture})(${JSON.stringify(host)});
    (${installManualFoodFixture})(${JSON.stringify(host)});
    const regular = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = new URL(new Request(input, init).url);
      if (url.hostname === ${JSON.stringify(host)} &&
          url.pathname === '/rest/v1/rpc/read_native_manual_food_diary_day_v1') {
        return Promise.resolve(new Response('[]', { headers: { 'content-type': 'application/json' } }));
      }
      return regular(input, init);
    };
  ` });
  const evaluate = expression => page.evaluate(expression);
  const waitFor = async (label, check) => {
    const until = Date.now() + 12000;
    let last;
    do {
      try { if (await check()) return; } catch (issue) { last = issue; }
      await new Promise(resolve => setTimeout(resolve, 100));
    } while (Date.now() < until);
    throw new Error('Manual diary browser: ' + label + ' did not pass', { cause: last });
  };
  const go = (path, usr) => page.evaluate(({path,usr}) => {
    const state = {...history.state, usr, key: Math.random().toString(36), idx: (history.state?.idx??0)+1};
    history.pushState(state,'',path);
    dispatchEvent(new PopStateEvent('popstate',{state}));
  }, {path,usr});
  await page.goto(origin.origin + '/goals');
  await page.getByText('80 кг', { exact: true }).waitFor({ timeout: 15_000 });
  try {
    await verifyManualFood({
      evaluate, waitFor, go, reload: () => page.reload(),
      clickRecentProduct: async name => {
        const product = page.getByText(name, { exact: true });
        await page.getByRole('button').filter({ has: product }).click({ timeout: 12_000 });
      },
    });
  } catch (issue) {
    console.error(await evaluate(`JSON.stringify({path:location.pathname,body: document.body.innerText, foods:window.__potokAndroidManualFoodFixture.foods(),diary:window.__potokAndroidManualFoodFixture.diary()})`));
    throw issue;
  }
} finally {
  await browser.close();
}
