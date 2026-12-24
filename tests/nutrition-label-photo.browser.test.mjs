import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixture = path.join(root, 'tests/bottom-dock-auth.ts');

const makeLabel = (lines) => {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 85 + 71 * lines.length;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#111';
  ctx.font = '44px Arial, sans-serif';
  lines.forEach((line, i) => ctx.fillText(line, 57, 75 + i * 71));
  return canvas.toDataURL('image/png').split(',')[1];
};

const runFixture = async (browser, mode, shouldOfferPhoto, action, release = false, android = false) => {
  const server = await createServer({
    root, mode, configFile: false, envDir: path.join(root, 'tests'), plugins: [react()],
    resolve: { alias: [{ find: /^(?:\.\.\/)+context\/AuthContext$/, replacement: fixture }] },
    define: {
      'import.meta.env.VITE_POTOK_STAGING_PREVIEW': JSON.stringify('true'),
      'import.meta.env.VITE_POTOK_ANDROID_FREE_PARITY': JSON.stringify(android ? 'staging' : ''),
      'import.meta.env.VITE_POTOK_LABEL_OCR': JSON.stringify('true'),
      'import.meta.env.VITE_NATIVE_MANUAL_DIARY_STAGING': JSON.stringify('true'),
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(release ? 'https://dtsdnhbcwpbfrhcazqkb.supabase.co' : 'https://ozidryfvhkcbtpnulakq.supabase.co'),
      'import.meta.env.VITE_POTOK_LABEL_OCR_WEB': JSON.stringify(release ? 'true' : 'false'),
    },
    server: { host: '127.0.0.1', port: 0 },
  });
  const page = await browser.newPage({ viewport: { width: 390, height: 780 } });
  try {
    await server.listen();
    const origin = new URL(server.resolvedUrls.local[0]).origin;
    await page.route('**/*', route => new URL(route.request().url()).origin === origin
      ? route.continue() : route.abort());
    if (android) await page.addInitScript(() => {
      window.androidBridge = {};
      window.labelCaptureCalls = [];
      window.Capacitor = {
        PluginHeaders: [{ name: 'NutritionLabelCamera', methods: [{ name: 'capture', rtype: 'promise' }] }],
        nativePromise: (plugin, method, options) => {
          window.labelCaptureCalls.push({ plugin, method, options });
          if (window.labelCaptureDenied) return Promise.reject({ code: 'CAMERA_DENIED' });
          return Promise.resolve(window.labelCaptureResult ?? { status: 'cancelled' });
        },
      };
    });
    await page.goto(origin + '/tests/bottom-dock.html?ocrDiag=1' + (release ? '&catalog-offer-fixture=1' : ''));
    await page.locator('[data-test-route-links]').getByRole('link', { name: 'custom' }).click();
    await page.locator('#manual-calories').waitFor();
    if (shouldOfferPhoto) {
      await page.getByRole('button', { name: 'Выбрать из галереи' }).waitFor();
      assert.equal(await page.locator('input[capture="environment"]').count(), android ? 0 : 1);
    } else {
      assert.equal(await page.getByRole('button', { name: 'Выбрать из галереи' }).count(), 0);
    }
    await action?.(page, origin);
  } finally {
    await page.close();
    await server.close();
  }
};

const launch = () => chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--no-sandbox', '--single-process', '--disable-gpu'],
});

test('ordinary web mode does not offer label OCR even with preview flags enabled', async () => {
  const browser = await launch();
  try { await runFixture(browser, 'production', false); }
  finally { await browser.close(); }
});

test('mobile viewport: gallery reads label drafts locally; only explicit apply populates the actual product form', async () => {
  const browser = await launch();
  try {
    await runFixture(browser, 'staging-preview', true, async (page, origin) => {
      const connectedRequests = [];
      const outgoingWrites = [];
      page.on('request', request => {
        if (!request.url().startsWith(origin + '/') && !request.url().startsWith('blob:')) connectedRequests.push(request.url());
        if (request.method() !== 'GET' && request.method() !== 'HEAD') outgoingWrites.push(request.url());
      });
      const inputs = ['calories', 'protein', 'fat', 'carbs'].map(id => page.locator('#manual-' + id));
      for (const [heading, rows, basis, values] of [
        ['Пищевая ценность на 100 г', ['Белки 3,0 г', 'Жиры 1,8 г', 'Углеводы 4,7 г', '47 ккал'], 'grams', ['47','3.0','1.8','4.7']],
        ['Пищевая ценность на 100 мл', ['Белки 1 г', 'Жиры 3,2 / 4,2 г', 'Углеводы 9,5 г', '70 ккал'], 'PER_100_ML', ['70','1','','9.5']],
        ['Пищевая ценность на 1 порцию', ['Белки 4 г', 'Жиры 3 г', 'Углеводы 12 г', '90 ккал'], 'PER_PORTION', ['90','4','3','12']],
      ]) {
        const previous = await Promise.all(inputs.map(field => field.inputValue()));
        const buffer = Buffer.from(await page.evaluate(makeLabel, [heading, ...rows]), 'base64');
        await page.locator('section[aria-label="КБЖУ с этикетки"] input[type=file]:not([capture])')
          .setInputFiles({ name: 'synthetic-label.png', mimeType: 'image/png', buffer });
        const apply = page.getByRole('button', { name: 'Подставить в форму' });
        await apply.waitFor({ timeout: 43_000 }).catch(async error => {
          throw new Error(await page.locator('section[aria-label="КБЖУ с этикетки"]').innerText(), { cause: error });
        });
        assert.deepEqual(await Promise.all(inputs.map(field => field.inputValue())), previous);
        if (!values[2]) assert.equal(await page.getByText('Не прочитано', { exact: true }).count(), 1);
        await apply.click();
        assert.deepEqual(await Promise.all(inputs.map(field => field.inputValue())), values);
        assert.equal(await page.locator('input[name=manual-food-basis]:checked').inputValue(), basis);
        assert.equal(await page.locator('[data-path]').textContent(), '/nutrition/create-custom-product');
      }
      assert.deepEqual(connectedRequests, []);
      assert.deepEqual(outgoingWrites, []);
    });
  } finally {
    await browser.close();
  }
});

const makeServingTable = ({ reverse = false, ambiguous = false, secondBasis = 'на 1 порцию', slope = 0.013 }) => {
  const canvas = document.createElement('canvas');
  canvas.width = 1470;
  canvas.height = 850;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#e8e3d6';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(9, 0);
  ctx.rotate(slope);
  ctx.fillStyle = '#fdf9ea';
  ctx.fillRect(60, 60, 1340, 710);
  ctx.strokeStyle = '#344d48';
  ctx.strokeRect(60, 60, 1340, 710);
  ctx.font = '53px Arial, sans-serif';
  ctx.fillStyle = '#121d1b';
  const column = reverse ? [1000, 645] : [645, 1000];
  ctx.fillText('на 100 г', column[0], 176);
  ctx.fillText(secondBasis, column[1], 176);
  [
    ['Белки', '12,4 г', '6,2 г'],
    ['Жиры', ambiguous ? '4,2 / 7,3 г' : '4,2 г', '2,1 г'],
    ['Углеводы', '58,6 г', '29,3 г'],
    ['Калорийность', '325 ккал', '162,5 ккал'],
  ].forEach(([name, per100, serving], i) => {
    const y = 282 + i * 108;
    ctx.strokeStyle = '#aeb8a9';
    ctx.beginPath(); ctx.moveTo(100, y - 64); ctx.lineTo(1374, y - 64); ctx.stroke();
    ctx.fillText(name, 113, y);
    ctx.fillText(per100, column[0], y);
    ctx.fillText(serving, column[1], y);
  });
  return canvas.toDataURL('image/jpeg', 0.86).split(',')[1];
};

test('serving table: gallery prefers verified values per 100 g without a prompt or upload', async () => {
  const browser = await launch();
  try {
    await runFixture(browser, 'staging-preview', true, async (page, origin) => {
      const connectedRequests = [], outgoingWrites = [];
      page.on('request', request => {
        if (!request.url().startsWith(origin + '/') && !request.url().startsWith('blob:')) connectedRequests.push(request.url());
        if (!['GET', 'HEAD'].includes(request.method())) outgoingWrites.push(request.url());
      });
      const section = page.getByRole('region', { name: 'КБЖУ с этикетки' });
      const fields = ['calories', 'protein', 'fat', 'carbs'].map(id => page.locator('#manual-' + id));
      for (const [options, expected] of [
        [{}, ['325', '12.4', '4.2', '58.6']],
        [{ reverse: true, slope: -0.011 }, ['325', '12.4', '4.2', '58.6']],
        [{ ambiguous: true, reverse: true }, ['325', '12.4', '', '']],
        [{ secondBasis: 'на 100 мл' }, null],
      ]) {
        const previous = await Promise.all(fields.map(field => field.inputValue()));
        const buffer = Buffer.from(await page.evaluate(makeServingTable, options), 'base64');
        await section.locator('input[type=file]:not([capture])')
          .setInputFiles({ name: 'synthetic-serving-table.jpg', mimeType: 'image/jpeg', buffer });
        await section.getByRole('button', { name: 'Выбрать из галереи' })
          .and(section.locator(':enabled')).waitFor({ timeout: 43_000 });
        const apply = section.getByRole('button', { name: 'Подставить в форму' });
        assert.equal(await apply.isVisible(), Boolean(expected), await section.innerText());
        assert.deepEqual(await Promise.all(fields.map(field => field.inputValue())), previous);
        if (!expected) continue;
        assert.match(await section.innerText(), /Черновик с фото: на 100 г/);
        assert.match(await section.innerText(), /SERVING_TABLE_PER_100G/);
        await apply.click();
        assert.deepEqual(await Promise.all(fields.map(field => field.inputValue())), expected);
        assert.equal(await page.locator('input[name=manual-food-basis]:checked').inputValue(), 'grams');
      }
      assert.deepEqual(connectedRequests, []);
      assert.deepEqual(outgoingWrites, []);
    });
  } finally { await browser.close(); }
});


test('released web: partial OCR keeps manual input and cannot save unfilled macros', async () => {
  const browser = await launch();
  try {
    await runFixture(browser, 'production', true, async (page, origin) => {
      const external = [], writes = [];
      page.on('request', request => {
        if (!request.url().startsWith(origin + '/') && !request.url().startsWith('blob:')) external.push(request.url());
        if (!['GET', 'HEAD'].includes(request.method())) writes.push(request.url());
      });
      await page.evaluate(() => {
        window.ocrTestEvents = [];
        for (const type of ['fixture-food-created', 'fixture-diary-added']) {
          window.addEventListener(type, event => window.ocrTestEvents.push({ type, ...event.detail }));
        }
      });
      const block = page.locator('section[aria-label="КБЖУ с этикетки"]');
      const carbs = page.locator('#manual-carbs');
      const apply = page.getByRole('button', { name: 'Подставить в форму' });
      const buffer = Buffer.from(await page.evaluate(makeLabel, [
        'Пищевая ценность на 100 г', 'Белки 12,4 г', 'Жиры 4,2 г', '325 ккал',
      ]), 'base64');
      const read = async () => {
        await block.locator('input[type=file]:not([capture])').setInputFiles({ name: 'partial-label.png', mimeType:'image/png', buffer });
        await apply.waitFor({ timeout: 43_000 });
        assert.equal(await block.getByText('Не прочитано', { exact: true }).count(), 1);
        await apply.click();
      };
      await page.locator('#manual-name').fill('Тестовый продукт OCR');
      await page.locator('#manual-portion').fill('150');
      await read();
      assert.equal(await carbs.inputValue(), '');
      await page.getByRole('button', { name: /^Сохранить$/i }).click();
      assert.equal(await page.locator('[data-path]').textContent(), '/nutrition/create-custom-product');
      assert.deepEqual(await page.evaluate(() => window.ocrTestEvents), []);
      await carbs.fill('58,6');
      await read(); // unresolved cell cannot erase an already typed value
      assert.equal(await carbs.inputValue(), '58,6');
      assert.deepEqual(await Promise.all(['calories','protein','fat'].map(k => page.locator('#manual-' + k).inputValue())), ['325','12.4','4.2']);
      await page.getByRole('button', { name: /^Сохранить$/i }).click();
      await page.waitForFunction(() => window.ocrTestEvents.length === 2);
      const [food, diary] = await page.evaluate(() => window.ocrTestEvents);
      assert.equal(food.type, 'fixture-food-created');
      assert.equal(food.data.carbs, 58.6);
      assert.equal(food.data.photo, null);
      assert.equal(diary.type, 'fixture-diary-added');
      assert.equal(diary.owner, food.owner);
      assert.equal(diary.entry.foodId, food.requestId);
      assert.equal(diary.entry.weight, 150);
      assert.equal(diary.entry.calories, 487.5);
      assert.ok(Math.abs(diary.entry.carbs - 87.9) < 1e-8);
      assert.deepEqual(external, []);
      assert.deepEqual(writes, []);
    }, true);
  } finally { await browser.close(); }
});

test('Android label camera uses only the native capture bridge and still offers local gallery', async () => {
  const browser = await launch();
  try {
    await runFixture(browser, 'mobile', true, async (page, origin) => {
      const connected = [];
      page.on('request', request => {
        if (!request.url().startsWith(origin + '/') && !request.url().startsWith('blob:')) connected.push(request.url());
      });
      const photo = page.getByRole('button', { name: 'Сфотографировать этикетку' });
      const gallery = page.getByRole('button', { name: 'Выбрать из галереи' });
      let fileChoosers = 0;
      page.on('filechooser', () => fileChoosers++);
      await photo.click(); // Cancellation should leave no draft and no gallery.
      await photo.waitFor();
      assert.equal(await page.getByText('Подставить в форму').count(), 0);
      assert.equal(fileChoosers, 0);
      await page.evaluate(() => { window.labelCaptureDenied = true; });
      await photo.click();
      await page.getByText('Разрешите ПОТОКУ доступ к камере', { exact: false }).waitFor();
      const jpg = await page.evaluate(makeServingTable, {});
      await page.evaluate(jpegBase64 => {
        window.labelCaptureDenied = false;
        window.labelCaptureResult = { status: 'captured', jpegBase64 };
      }, jpg);
      const old = await page.locator('#manual-calories').inputValue();
      await photo.click();
      const apply = page.getByRole('button', { name: 'Подставить в форму' });
      await apply.waitFor({ timeout: 43_000 });
      assert.equal(await page.locator('#manual-calories').inputValue(), old);
      await apply.click();
      assert.equal(await page.locator('#manual-calories').inputValue(), '325');
      assert.equal(fileChoosers, 0);
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), gallery.click()]);
      assert.equal(await chooser.isMultiple(), false);
      assert.equal(fileChoosers, 1);
      const calls = await page.evaluate(() => window.labelCaptureCalls);
      assert.deepEqual(calls.map(({plugin, method}) => [plugin, method]), Array(3).fill(['NutritionLabelCamera', 'capture']));
      assert.deepEqual(connected, []);
    }, false, true);
  } finally { await browser.close(); }
});


// Browser regression: actual local decoding, not a mocked barcode result.
// Use generated labels only; never commit a user's photograph.
test('live barcode frames: tilted EAN-13, portrait/landscape, checksum rejection', async () => {
  const browser = await launch();
  try {
    await runFixture(browser, 'staging-preview', true, async (page) => {
      const results = await page.evaluate(async () => {
        const {decodeBarcodeFrame,barcodeFrameAttemptCount} = await import('/src/services/barcodeFrame.ts');
        const left = ['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
        const parity = ['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];
        const inverse = value => value.replace(/[01]/g, bit => bit === '0' ? '1' : '0');
        const make = (code,w,h,angle) => {
          const frame=document.createElement('canvas');frame.width=w;frame.height=h;
          const c=frame.getContext('2d');
          c.fillStyle='#b68754';c.fillRect(0,0,w,h);
          for(let i=0;i<15;i++){
            c.fillStyle=i%2?'#694634':'#6d7342';
            c.fillRect((i*97)%w,(i*133)%h,w*.2,h*.2);
          }
          if(!code){c.fillStyle='white';c.fillRect(0,0,w,h);return frame;}
          const d=[...code].map(Number);
          const bits='101'+d.slice(1,7).map((v,i)=>parity[d[0]][i]==='L'?left[v]:inverse([...left[v]].reverse().join(''))).join('')+'01010'+d.slice(7).map(v=>inverse(left[v])).join('')+'101';
          const s=w*.42/95;
          c.translate(w*.44,h*.48);c.rotate(angle);
          c.fillStyle='#ede8db';c.fillRect(-57.5*s,-h*.065,115*s,h*.13);
          c.fillStyle='#421c26';[...bits].forEach((v,i)=>{if(v==='1')c.fillRect((i-47.5)*s,-h*.055,s,h*.098)});
          return frame;
        };
        const variants = [
          ['5901234123457',1080,1440,-.15], ['5901234123457',720,960,-.15],
          ['5901234123457',1280,1280,.15], ['5901234123457',1280,720,Math.PI/2],
          ['5901234123457',640,480,0], ['5901234123458',1080,1440,-.15], ['',640,480,0],
        ];
        return variants.map(([expected,w,h,angle])=>{
          const frame=make(expected,w,h,angle);
          const scratch=document.createElement('canvas');
          let code=null;
          for(let i=0;i<barcodeFrameAttemptCount&&!code;i++)code=decodeBarcodeFrame(frame,w,h,scratch,i);
          scratch.width=0;scratch.height=0;
          return code;
        });
      });
      assert.deepEqual(results,[...Array(5).fill('5901234123457'),null,null]);
    });
  } finally { await browser.close(); }
});
