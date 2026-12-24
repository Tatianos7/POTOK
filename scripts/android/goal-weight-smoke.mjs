import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { installGoalWeightFixture } from './goal-weight-fixture.mjs';

import { installDiaryBasketFixture } from './diary-basket-fixture.mjs';
import { verifyDiaryBasket } from './diary-basket-scenario.mjs';
import { installDiaryCopyFixture } from './diary-copy-fixture.mjs';
import { verifyDiaryCopy } from './diary-copy-scenario.mjs';
import { installDiaryFavoritesFixture, verifyDiaryFavorites } from './diary-favorites-scenario.mjs';
import { installNativeDiaryReadFixture, verifyNativeDiaryReader, verifyNativeDiaryWriter } from './native-diary-read-scenario.mjs';
import { installManualFoodFixture, verifyManualFood } from './manual-food-scenario.mjs';

const preview = process.env.POTOK_ANDROID_ML_PREVIEW === '1';
const pkg = preview ? 'com.potok.fitness.mlpreview' : 'com.potok.fitness.staging';
const writer = process.env.POTOK_ANDROID_WRITER_SMOKE === '1';
const defaultReader = process.env.POTOK_ANDROID_DEFAULT_READER_SMOKE === '1';
const stagingHost = (writer && !preview) || defaultReader ? 'dtsdnhbcwpbfrhcazqkb.supabase.co' : 'ozidryfvhkcbtpnulakq.supabase.co';
const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8', timeout: 60_000 }).trim();

async function waitFor(label, check, ms = 40_000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    await delay(350);
  }
  throw new Error('Timed out: ' + label, { cause: last });
}

const apk = process.argv[2];
const reader = process.env.POTOK_ANDROID_READER_SMOKE === '1';
assert.ok(apk, 'Pass the debug APK path');
adb('install', '-r', apk);
adb('shell', 'am', 'start', '-W', '-n', pkg + '/com.potok.fitness.MainActivity');
const pid = await waitFor('POTOK Android process', () => adb('shell', 'pidof', pkg));
assert.match(pid, /^\d+$/, 'Expected exactly one app process');
const port = adb('forward', 'tcp:0', 'localabstract:webview_devtools_remote_' + pid);

let ws;
let sequence = 0;
const pending = new Map();
try {
  const target = await waitFor('Android WebView DevTools target', async () => {
    const res = await fetch('http://127.0.0.1:' + port + '/json/list', { signal: AbortSignal.timeout(3000) });
    return (await res.json()).find((page) => page.type === 'page' && new URL(page.url).hostname === 'localhost' && page.webSocketDebuggerUrl);
  });
  const endpoint = new URL(target.webSocketDebuggerUrl);
  endpoint.host = '127.0.0.1:' + port;
  ws = new WebSocket(endpoint);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('WebView WebSocket timed out')), 10_000);
    ws.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
    ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('WebView WebSocket failed')); }, { once: true });
  });
  ws.addEventListener('message', ({ data }) => {
    const event = JSON.parse(data);
    pending.get(event.id)?.(event);
  });

  function command(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(method + ' timed out'));
      }, 10_000);
      pending.set(id, (event) => {
        clearTimeout(timer);
        pending.delete(id);
        if (event.error) reject(new Error(method + ': ' + event.error.message));
        else resolve(event.result);
      });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const value = await command('Runtime.evaluate', { expression, returnByValue: true });
    if (value.exceptionDetails) throw new Error(value.exceptionDetails.exception?.description ?? 'WebView JS exception');
    return value.result.value;
  }
  async function go(path, usr = null) {
    await evaluate(`(() => {
      const state = { ...history.state, usr: ${JSON.stringify(usr)}, key: Math.random().toString(36), idx: (history.state?.idx ?? 0) + 1 };
      history.pushState(state, '', ${JSON.stringify(path)});
      dispatchEvent(new PopStateEvent('popstate', { state }));
    })()`);
  }
  const text = (value) => evaluate('document.body?.innerText.includes(' + JSON.stringify(value) + ')');

  await waitFor('visible Android login screen (not a white screen)', () => text('Вход в аккаунт'), 65_000);
  console.log('PASS: Installed APK renders its login screen on Android');

  await command('Page.enable');
  await command('Page.addScriptToEvaluateOnNewDocument', {
    source: `if (location.origin === 'https://localhost') {
      (${installGoalWeightFixture})(${JSON.stringify(stagingHost)});
      if (${reader || writer}) {
        (${installNativeDiaryReadFixture})(${JSON.stringify(stagingHost)}, ${writer});
      } else {
      (${installDiaryBasketFixture})(${JSON.stringify(stagingHost)});
      (${installDiaryCopyFixture})(${JSON.stringify(stagingHost)});
      (${installDiaryFavoritesFixture})(${JSON.stringify(stagingHost)});
      (${installManualFoodFixture})(${JSON.stringify(stagingHost)});
      }
    }`,
  });
  await command('Page.reload', { ignoreCache: true });
  await waitFor('offline fixture boot', () => evaluate('Boolean(window.__potokAndroidGoalFixture)'));
  // AuthContext and its redirects are asynchronous. Reattempt the first route until authenticated.
  await waitFor('goal before new weight', async () => {
    if (await text('80 кг') && await text('10.0 кг')) return true;
    if (await evaluate("location.pathname !== '/goals'")) await go('/goals');
    return false;
  });
  if (writer) {
    await verifyNativeDiaryWriter({ evaluate, waitFor, go });
    if (process.env.POTOK_ANDROID_FREE_PARITY_SMOKE === '1') {
      await go('/nutrition/create-custom-product', {selectedDate:await evaluate('window.__potokAndroidNativeDiaryReadFixture.day'),mealType:'lunch'});
      await waitFor('Android OCR component installed in APK',()=>text('Сфотографировать этикетку'));
      assert.equal(await text('Выбрать из галереи'),true);
      assert.equal(await text('Фото не отправляется с устройства.') || await text('Фото обработается на устройстве.'),true);
      await go('/support');
      await waitFor('Android personal support route',()=>text('Мои обращения'));
      assert.equal(await text('Рабочее место поддержки'),false);
      console.log('PASS: Android parity adds local label photo controls and personal support, not staff support');
      await go('/profile');
      await waitFor('Android native export bridge registered',() => evaluate("window.Capacitor.isPluginAvailable('FreeDataDocument')"));
      await waitFor('Android export button enabled',() => evaluate("Boolean([...document.querySelectorAll('button')].find(el=>el.textContent.includes('Экспорт данных Free (JSON)')&&!el.disabled))"));
      assert.equal(await evaluate("(() => {const button=[...document.querySelectorAll('button')].find(el=>el.textContent.includes('Экспорт данных Free (JSON)')&&!el.disabled); if(!button)return false;button.click();return true;})()"),true);
      await waitFor('native document picker appears',()=>{
        const activity=adb('shell','dumpsys','activity','activities');
        return /mResumedActivity:.*(?:documentsui|DocumentsActivity)/i.test(activity) ||
          /topResumedActivity=.*(?:documentsui|DocumentsActivity)/i.test(activity);
      });
      adb('shell','input','keyevent','4');
      await waitFor('cancelled picker never reports success',()=>text('Сохранение отменено. Данные не выгружены.'));
      assert.equal(await evaluate('window.__potokAndroidGoalFixture.exportReads'),1);
      console.log('PASS: Native Android document picker cancels after snapshot preparation without saving');
      // A second picker exercises an actual SAF write to the emulator's Downloads
      // folder, never a production account or device. UI vendor variations may
      // prevent choosing Downloads; if so cancel and explicitly leave save
      // unverified. Once Save is tapped, any write/readback failure is a test
      // failure (not a skipped check).
      const pickerOpen = () => {
        const activity=adb('shell','dumpsys','activity','activities');
        return /mResumedActivity:.*(?:documentsui|DocumentsActivity)/i.test(activity) ||
          /topResumedActivity=.*(?:documentsui|DocumentsActivity)/i.test(activity);
      };
      const downloads = () => adb('shell', 'if [ -d /sdcard/Download ]; then find /sdcard/Download -maxdepth 1 -type f -name "POTOK-Free*.json"; fi')
        .split('\n').filter(path=>/^\/sdcard\/Download\/POTOK-Free[^\/]*\.json$/.test(path));
      const priorFiles = new Set(downloads());
      const nodes = () => {
        const hierarchy = adb('shell','uiautomator','dump','/sdcard/potok_export_picker.xml');
        if (!/dumped/i.test(hierarchy)) throw new Error('Document picker hierarchy unavailable');
        const xml = adb('shell','cat','/sdcard/potok_export_picker.xml');
        return Array.from(xml.matchAll(/<node\b[^>]*>/g), m => {
          const attr = Object.fromEntries(Array.from(m[0].matchAll(/([\w-]+)="([^"]*)"/g), pair=>[pair[1],pair[2]]));
          return attr;
        });
      };
      const tap = (node) => {
        const xy = node?.bounds?.match(/^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/);
        if (!xy || node.enabled !== 'true') return false;
        adb('shell','input','tap',String(Math.floor((Number(xy[1])+Number(xy[3]))/2)),
          String(Math.floor((Number(xy[2])+Number(xy[4]))/2)));
        return true;
      };
      const isDocuments = node => /documentsui/i.test(node.package || '');
      const clickExport = "(() => {const button=[...document.querySelectorAll('button')].find(el=>el.textContent.includes('Экспорт данных Free (JSON)')&&!el.disabled); if(!button)return false;button.click();return true;})()";
      assert.equal(await evaluate(clickExport),true);
      await waitFor('second native picker',pickerOpen);
      let saveTapped=false;
      try {
        await waitFor('Downloads destination visible',()=>{
          const list=nodes().filter(isDocuments);
          const root=list.find(node=>node.text==='Downloads');
          if (root) return true;
          // DocumentsUI exposes the roots navigation button with one of these
          // accessibility descriptions. Never guess coordinates or tap an
          // unknown destination.
          const drawer=list.find(node=>/^(?:Show roots|Open navigation drawer|Open drawer)$/i.test(node['content-desc']||''));
          if (drawer) tap(drawer);
          return false;
        },20_000);
        // If a roots drawer is open, select Downloads by exact visible name.
        const list=nodes().filter(isDocuments);
        const rootsOpen=list.some(node=>/:id\/(?:roots_list|roots_toolbar|roots_container)$/.test(node['resource-id']||''));
        if(rootsOpen) {
          const root=list.find(node=>node.text==='Downloads');
          if(!tap(root)) throw new Error('Downloads root is not selectable');
        }
        await waitFor('explicit Save action in Downloads',()=>{
          const list=nodes().filter(isDocuments);
          if(!list.some(node=>node.text==='Downloads')) return false;
          const save=list.find(node=>/^save$/i.test(node.text||'')&&node.enabled==='true') ||
            list.find(node=>/:id\/action_menu_save$/.test(node['resource-id']||'')&&node.enabled==='true');
          if(!save || !tap(save)) return false;
          saveTapped=true;
          return true;
        },20_000);
      } catch(error) {
        if(saveTapped) throw error;
        console.warn('UNVERIFIED: Android SAF write; could not select Downloads with the expected system picker controls.');
        // Close only the test picker; an open navigation drawer may require
        // a separate back press. The snapshot was prepared in memory; no document was saved.
        for(let attempt=0;attempt<3&&pickerOpen();attempt++){
          adb('shell','input','keyevent','4');
          await delay(350);
        }
        await waitFor('unselected save attempt cancelled',()=>text('Сохранение отменено. Данные не выгружены.'));
        assert.equal(await evaluate('window.__potokAndroidGoalFixture.exportReads'),2);
      }
      if(saveTapped) {
        await waitFor('native document write confirmation',()=>text('Файл сохранён в выбранном месте.'));
        assert.equal(await evaluate('window.__potokAndroidGoalFixture.exportReads'),2);
        const file=await waitFor('new exported Downloads document',()=>{
          const newFiles=downloads().filter(path=>!priorFiles.has(path));
          return newFiles.length===1 ? newFiles[0] : false;
        });
        // Only the specifically created synthetic document is read back.
        const bytes=adb('shell','cat '+JSON.stringify(file));
        const doc=JSON.parse(bytes);
        assert.equal(doc.scope,'supported_free_server_records');
        assert.equal(doc.status,'ready');
        assert.equal(doc.sections.profile.rows[0].name,'Проверка экспорта Android ★');
        assert.equal(doc.sections.profile.rows[0].fixture,'potok_android_export_fixture_v1');
        assert.equal(Object.keys(doc.sections).length,28);
        assert.ok(!bytes.includes('0bdf0804-0bdf-4080-a0bf-08040bdf0804'));
        assert.ok(!bytes.includes('android-ci-offline'));
        console.log('PASS: actual Android SAF saved and read back the owner-scoped synthetic UTF-8 export in Downloads');
      }
    }
  } else if (reader) {
    if (defaultReader) assert.equal(await evaluate('window.Capacitor.getPlatform()'), 'android');
    await verifyNativeDiaryReader({ evaluate, waitFor, go });
  } else {
  const remaining = () => evaluate(`
    [...document.querySelectorAll('p')].find((el) => el.textContent.trim() === 'Осталось:')?.nextElementSibling?.textContent.trim()
  `);
  const previous = await remaining();
  assert.match(previous, /месяц|день|дня|дней/);

  await go('/measurements');
  const weightControl = `
    [...document.querySelectorAll('span')].find((el) => el.textContent.trim().toUpperCase() === 'ВЕС')
      ?.parentElement?.nextElementSibling?.querySelector('input')
  `;
  await waitFor('editable weight input', () => evaluate(`Boolean((${weightControl}) && [...document.querySelectorAll('button')].some((el) => el.textContent.trim() === 'СОХРАНИТЬ' && !el.disabled))`));
  assert.equal(await evaluate(`(() => {
    const input = (${weightControl});
    if (!input) return false;
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '74');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.blur();
    return true;
  })()`), true);
  assert.equal(await evaluate(`(() => {
    const save = [...document.querySelectorAll('button')].find((el) => el.textContent.trim() === 'СОХРАНИТЬ' && !el.disabled);
    if (!save) return false;
    save.click();
    return true;
  })()`), true);
  await waitFor('measurement save confirmation', () => text('Сохранено. Смотри в «Прогресс»'));
  assert.equal(await evaluate(`(() => {
    const s = window.__potokAndroidGoalFixture;
    const metric = (rows, key) => Number(rows?.find((row) => row.id === key)?.value);
    const history = s.history[0]?.measurements;
    return s.rpcWrites === 1 && s.currentWrites === 1 && s.historyWrites === 1 && s.goalWrites === 0 &&
      metric(s.current, 'weight') === 74 && metric(history, 'weight') === 74 &&
      metric(s.current, 'waist') === 81.25 && metric(history, 'waist') === 81.25;
  })()`), true, 'One atomic patch must update weight without rewriting waist or the goal');

  await go('/goals');
  await waitFor('updated weight and distance', async () => await text('74 кг') && await text('4.0 кг'));
  const next = await remaining();
  assert.match(next, /месяц|день|дня|дней/);
  assert.notEqual(next, previous, 'Goal time estimate must change');
  assert.match(await evaluate("document.body.innerText"), /калории\s+1760/i, 'Daily calories must stay unchanged');
  assert.equal(await evaluate(`(() => {
    const button = [...document.querySelectorAll('button')].find((el) => el.textContent.trim() === 'Почему так?');
    if (!button) return false;
    button.click();
    return true;
  })()`), true);
  await waitFor('explanation shows unchanged macros', () => text('120 г белка, 56 г жиров и 194 г углеводов'));
  console.log('PASS: Measurements → Goals updates weight, distance and estimate without rewriting calories or macros');
  await go('/nutrition/search');
  await verifyDiaryBasket({ evaluate, waitFor, go, reload: () => command('Page.reload', { ignoreCache: true }) });
  await verifyDiaryCopy({ evaluate, waitFor, go });
  await verifyDiaryFavorites({ evaluate, waitFor, go });
  await verifyManualFood({ evaluate, waitFor, go, reload: () => command('Page.reload', { ignoreCache: true }) });
  }
} finally {
  ws?.close();
  adb('forward', '--remove', 'tcp:' + port);
}
