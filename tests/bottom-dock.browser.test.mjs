import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { chromium } from 'playwright';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const chromePath = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const paths = {
  diary: '/nutrition',
  search: '/nutrition/search',
  custom: '/nutrition/create-custom-product',
  brand: '/nutrition/create-brand-product',
};

test('real nutrition pages share one measured dock across routes and viewport conditions', async () => {
  const server = await createServer({
    root,
    configFile: false,
    envDir: path.join(root, 'tests'),
    plugins: [react()],
    resolve: { alias: [{ find: /^(?:\.\.\/)+context\/AuthContext$/, replacement: path.join(root, 'tests/bottom-dock-auth.ts') }] },
    server: { host: '127.0.0.1', port: 0 },
  });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ executablePath: chromePath, headless: true, args: ['--no-sandbox'] });
    const address = server.resolvedUrls.local[0];
    const origin = new URL(address).origin;

    for (const width of [320, 390, 768]) {
      for (const safeArea of [0, 34]) {
        const normalDockHeights = new Map();
        for (const enlargedText of [false, true]) {
          const page = await browser.newPage({ viewport: { width, height: 640 } });
          const externalRequests = [];
          await page.route('**/*', (route) => {
            if (new URL(route.request().url()).origin === origin) return route.continue();
            externalRequests.push(route.request().url());
            return route.abort();
          });
          await page.addInitScript(() => {
            const recent = Array.from({ length: 18 }, (_, index) => ({
              foodId: '', foodName: `Тестовый продукт ${index + 1}`, weight: 100, lastUsedAt: '2025-01-01T00:00:00.000Z',
            }));
            localStorage.setItem('recent_food_searches_bottom-dock-synthetic-user', JSON.stringify(recent));
          });
          await page.goto(new URL('tests/bottom-dock.html', address).href);
          await page.locator('[data-app-bottom-dock] nav').waitFor();
          await page.addStyleTag({ content: `:root { --app-bottom-safe-area: ${safeArea}px; }` });
          if (enlargedText) {
            await page.addStyleTag({ content: '[data-app-bottom-dock] button, [data-app-bottom-dock] a, [data-app-bottom-dock] span { font-size: 20px !important; line-height: 1.25 !important; }' });
          }

          for (const [screen, pathname] of Object.entries(paths)) {
            await page.locator('[data-test-route-links]').getByRole('link', { name: screen }).click();
            await page.waitForFunction((expected) => {
              const dock = document.querySelector('[data-app-bottom-dock]');
              const shell = document.querySelector('#root > div:first-child');
              return document.querySelector('[data-path]')?.textContent === expected &&
                dock?.firstElementChild?.childElementCount === 1 &&
                Math.abs(parseFloat(getComputedStyle(shell).paddingBottom) - dock.getBoundingClientRect().height) < 1;
            }, pathname);

            const geometry = await page.evaluate((currentScreen) => {
              const dock = document.querySelector('[data-app-bottom-dock]');
              const nav = dock.querySelector('nav');
              const actions = dock.firstElementChild;
              const shell = document.querySelector('#root > div:first-child');
              const d = dock.getBoundingClientRect();
              const n = nav.getBoundingClientRect();
              const a = actions.getBoundingClientRect();
              const content = currentScreen === 'diary'
                ? document.querySelector('#root > div:first-child > div.min-h-screen.w-full > div')
                : document.querySelector('main');
              return {
                dockTop: d.top, dockHeight: d.height, navTop: n.top, navBottom: n.bottom,
                actionsBottom: a.bottom, actionsHeight: a.height,
                reserve: parseFloat(getComputedStyle(shell).paddingBottom),
                contentBottomPadding: content ? parseFloat(getComputedStyle(content).paddingBottom) : null,
                navBottomPadding: parseFloat(getComputedStyle(nav).paddingBottom),
                navLabelsVisible: [...nav.querySelectorAll('span')].every((label) =>
                  label.scrollHeight <= label.clientHeight + 1 && label.scrollWidth <= label.clientWidth + 1),
                viewport: innerHeight, horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
              };
            }, screen);
            assert.ok(geometry.actionsHeight > 0, `${width}/${safeArea}/${screen}: real page actions rendered`);
            assert.ok(Math.abs(geometry.actionsBottom - geometry.navTop) < 1, `${width}/${safeArea}/${screen}: actions meet navigation`);
            assert.ok(Math.abs(geometry.navBottom - geometry.viewport) < 1, `${width}/${safeArea}/${screen}: dock follows viewport`);
            assert.ok(Math.abs(geometry.reserve - geometry.dockHeight) < 1, `${width}/${safeArea}/${screen}: one measured shell reserve`);
            assert.ok(Math.abs(geometry.navBottomPadding - (8 + safeArea)) < 1, `${width}/${safeArea}/${screen}: one safe area inset`);
            assert.equal(geometry.navLabelsVisible, true, `${width}/${safeArea}/${screen}: navigation labels remain visible`);
            assert.equal(geometry.horizontalOverflow, false, `${width}/${safeArea}/${screen}: no horizontal overflow`);
            assert.ok(geometry.contentBottomPadding !== null && geometry.contentBottomPadding <= 24,
              `${width}/${safeArea}/${screen}: no second footer reserve`);
            if (enlargedText) {
              assert.ok(geometry.dockHeight > normalDockHeights.get(screen),
                `${width}/${safeArea}/${screen}: dock grows with enlarged text`);
            } else {
              normalDockHeights.set(screen, geometry.dockHeight);
            }

            const lastContent = screen === 'diary'
              ? page.locator('button.rounded-b-full').last()
              : screen === 'search'
                ? page.getByText('Тестовый продукт 18', { exact: true })
                : page.locator('main input[type="radio"][value="snack"]');
            await lastContent.waitFor();
            await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
            const box = await lastContent.boundingBox();
            assert.ok(box && box.y >= -1 && box.y + box.height <= geometry.dockTop + 1,
              `${width}/${safeArea}/${screen}: last content scrolls fully above dock`);
            const hit = await lastContent.evaluate((element) => {
              const rect = element.getBoundingClientRect();
              const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
              return top === element || element.contains(top);
            });
            assert.equal(hit, true, `${width}/${safeArea}/${screen}: last content receives pointer`);
            await page.evaluate(() => scrollTo(0, 0));

            if (screen === 'diary') {
              await page.getByRole('button', { name: 'ДОБАВИТЬ ПРОДУКТ', exact: true }).click();
              for (const label of ['Найти продукт', 'Мои продукты', 'Ввод продукта', 'Анализатор рецепта']) {
                assert.equal(await page.getByRole('button', { name: label, exact: true }).count(), 1);
              }
              await page.getByRole('button', { name: 'Найти продукт', exact: true }).click();
              await page.waitForFunction(() => document.querySelector('[data-path]')?.textContent === '/nutrition/search');
              await page.locator('[data-test-route-links]').getByRole('link', { name: 'diary' }).click();
            } else if (screen === 'custom' || screen === 'brand') {
              await page.getByRole('checkbox', { name: 'Добавить в избранное' }).check();
              assert.equal(await page.getByRole('checkbox', { name: 'Добавить в избранное' }).isChecked(), true);
              assert.equal(await page.getByRole('button', { name: 'СОХРАНИТЬ' }).isDisabled(), true);
            }
          }

          await page.getByRole('button', { name: 'Ещё' }).click();
          await page.getByRole('link', { name: 'Профиль' }).click();
          await page.waitForFunction(() => document.querySelector('[data-path]')?.textContent === '/profile');
          await page.getByRole('link', { name: 'Профиль' }).waitFor({ state: 'detached' });
          await page.locator('[data-test-route-links]').getByRole('link', { name: 'search' }).click();
          await page.getByRole('textbox', { name: /Поиск еды/ }).focus();
          await page.setViewportSize({ width, height: 480 });
          const dockBottom = await page.locator('[data-app-bottom-dock]').evaluate((element) => element.getBoundingClientRect().bottom);
          assert.ok(Math.abs(dockBottom - 480) < 1, `${width}/${safeArea}: dock follows viewport resize with input focused`);
          assert.deepEqual(externalRequests, [], `${width}/${safeArea}: no external service requests`);
          await page.close();
        }
      }
    }
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('both food scanner entry points offer a private product after a miss', async () => {
  const server = await createServer({
    root, configFile: false, envDir: path.join(root, 'tests'), plugins: [react()],
    resolve: { alias: [{ find: /^(?:\.\.\/)+context\/AuthContext$/, replacement: path.join(root, 'tests/bottom-dock-auth.ts') }] },
    server: { host: '127.0.0.1', port: 0 },
  });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ executablePath: chromePath, headless: true, args: ['--no-sandbox'] });
    const address = server.resolvedUrls.local[0];
    const page = await browser.newPage({ viewport: { width: 390, height: 760 } });
    await page.route('**/*', route => new URL(route.request().url()).origin === new URL(address).origin
      ? route.continue() : route.abort());
    const button = name => page.getByRole('button', { name, exact: true });
    const ownProduct = button('Добавить свой продукт');
    for (const screen of ['diary', 'search']) {
      for (const source of ['manual', 'camera']) {
        await page.goto(new URL('tests/bottom-dock.html?barcode-fixture', address).href);
        await page.locator('[data-test-route-links]').getByRole('link', { name: screen }).click();
        await button('Сканировать штрих-код').click();
        const code = page.getByPlaceholder('Введите штрих-код');
        if (source === 'manual') {
          await code.fill('0000000000000');
          await button('Найти').click();
          await page.getByText('Ошибка при поиске продукта', { exact: true }).waitFor();
          assert.equal(await ownProduct.count(), 0);
          await code.fill('049000042566');
          await button('Найти').click();
        } else {
          await button('Сканировать через камеру').click();
        }
        await page.getByText('Продукт не найден', { exact: true }).waitFor();
        await ownProduct.click();
        await page.getByText('Штрихкод: 049000042566').waitFor();
        assert.equal(await page.locator('[data-path]').textContent(), '/nutrition/create-custom-product');
        assert.equal(await page.getByPlaceholder('Введите название продукта').inputValue(), '');
      }
    }
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('POTOK reads a label locally, previews it, saves only on confirmation and reuses the barcode', async () => {
  await import('../scripts/prepare-label-ocr.mjs');
  const server = await createServer({
    root, configFile: false, mode: 'staging-preview', envDir: path.join(root, 'tests'), plugins: [react()],
    resolve: { alias: [{ find: /^(?:\.\.\/)+context\/AuthContext$/, replacement: path.join(root, 'tests/bottom-dock-auth.ts') }] },
    server: { host: '127.0.0.1', port: 0 },
  });
  let browser, page;
  try {
    await server.listen();
    browser = await chromium.launch({ executablePath: chromePath, headless: true, args: ['--no-sandbox'] });
    const address = server.resolvedUrls.local[0];
    page = await browser.newPage({ viewport: { width: 390, height: 760 } });
    const requestsOutsideOrigin = [];
    const writes = [];
    page.on('request', req => {
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method())) writes.push(req.method());
    });
    if (process.env.POTOK_TEST_DEBUG) {
      page.on('console', msg => console.log(msg.type(), msg.text().slice(0, 500)));
      page.on('pageerror', err => console.log(err.message.slice(0, 500)));
      page.on('requestfailed', req => console.log(req.url(), req.failure()));
    }
    await page.route('**/*', route => {
      if (new URL(route.request().url()).origin === new URL(address).origin) return route.continue();
      requestsOutsideOrigin.push(route.request().url());
      return route.abort();
    });
    const button = name => page.getByRole('button', { name, exact: true });
    const sample = async (basis, rows) => Buffer.from(await page.evaluate(({ basis, rows }) => {
      const canvas = document.createElement('canvas');
      canvas.width = 1000;
      canvas.height = 520;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#000';
      ctx.font = '48px sans-serif';
      [basis, ...rows].forEach((line, i) => ctx.fillText(line, 65, 78 + i * 82));
      return canvas.toDataURL('image/png').split(',')[1];
    }, { basis, rows }), 'base64');
    const choose = async (choice = 'Выбрать из галереи') => {
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button(choice).click()]);
      assert.equal(await chooser.element().getAttribute('capture'), choice === 'Выбрать из галереи' ? null : 'environment');
      assert.equal(chooser.isMultiple(), false);
      return chooser;
    };
    const attach = async (buffer, option) => (await choose(option)).setFiles({ name: 'label.png', mimeType: 'image/png', buffer });
    const diagEnabled = process.env.VITE_POTOK_STAGING_PREVIEW === 'true';
    await page.goto(new URL(`tests/bottom-dock.html?barcode-fixture${diagEnabled ? '&ocrDiag=1' : ''}`, address).href);
    await button('Сканировать штрих-код').click();
    await button('Сканировать через камеру').click();
    await page.getByText('Продукт не найден', { exact: true }).waitFor();
    await button('Сфотографировать этикетку').click();
    await page.getByText('Штрихкод: 049000042566').waitFor();
    const diagnostics = page.getByLabel('Диагностика этикетки');
    assert.equal(await diagnostics.count(), diagEnabled ? 1 : 0);
    if (diagEnabled) {
      await attach(await sample('Пример без единицы', ['Белки: 8,25 г', '113 ккал']));
      await page.getByText('Не подтверждена единица', { exact: true }).waitFor({ timeout: 35000 });
      const report = await diagnostics.innerText();
      assert.match(report, /OCR-D1/);
      assert.match(report, /ORIGINAL .*NO_BASIS/);
      assert.doesNotMatch(report, /Пример|8[,]25|113|label[.]png/);
      assert.equal(await page.locator('#manual-calories').inputValue(), '');
      assert.deepEqual(writes, []);
      assert.deepEqual(requestsOutsideOrigin, []);
    }
    await attach(await sample('На 100 мл', ['Белки: 3,2 г', '52 ккал']), 'Сфотографировать этикетку');
    await page.getByText('Черновик с фото: на 100 мл', { exact: true }).waitFor({ timeout: 35000 });
    if (diagEnabled) {
      const report = await diagnostics.innerText();
      assert.match(report, /PARTIAL/);
      assert.match(report, /Не прочитано: Жиры, Углеводы/);
      assert.doesNotMatch(report, /NO_BASIS|52|3[.]2/);
      assert.deepEqual(writes, []);
    }
    const nativeStagingFixture = process.env.VITE_NATIVE_MANUAL_DIARY_STAGING === 'true';
    assert.equal(await button('Подставить в форму').count(), nativeStagingFixture ? 1 : 0);
    assert.equal(await page.locator('#manual-protein').inputValue(), '');

    const drinkLabel = process.env.POTOK_TEST_DRINK_TABLE;
    if (drinkLabel) {
      await (await choose()).setFiles(drinkLabel);
      await page.getByText('Черновик с фото: на 100 мл', { exact: true }).waitFor({ timeout: 35000 });
      const draftText = await page.getByRole('region', { name: 'КБЖУ с этикетки' }).innerText();
      assert.match(draftText, /Ккал\s+70\b/);
      assert.match(draftText, /Белки\s+1\b/);
      assert.match(draftText, /Жиры\s+3\.2\b/);
      assert.match(draftText, /Углеводы\s+9\.5\b/);
      assert.equal(await page.locator('#manual-calories').inputValue(), '');
      if (nativeStagingFixture) {
        await button('Подставить в форму').click();
        await page.getByLabel('Объём для дневника (мл)', { exact: true }).waitFor();
        assert.equal(await page.locator('[name=manual-food-basis][value=PER_100_ML]').isChecked(), true);
        for (const [field, value] of Object.entries({ calories: '70', protein: '1', fat: '3.2', carbs: '9.5' })) {
          assert.equal(await page.locator('#manual-' + field).inputValue(), value);
        }
        await attach(await sample('На 100 мл', ['Белки: 2 г', 'Углеводы: 8 г', '40 ккал']));
        await page.getByText('Черновик с фото: на 100 мл', { exact: true }).waitFor({ timeout: 35000 });
        assert.match(await page.getByRole('region', { name: 'КБЖУ с этикетки' }).innerText(), /Жиры\s+Не прочитано/);
        assert.equal(await page.locator('#manual-fat').inputValue(), '3.2');
        await button('Подставить в форму').click();
        assert.equal(await page.locator('#manual-fat').inputValue(), '');
        assert.equal(await page.locator('#manual-protein').inputValue(), '2');
        await page.getByText('На 100 г', { exact: true }).click();
      }
    }

    const lowContrastDrink = process.env.POTOK_TEST_DRINK_TABLE_LOW_CONTRAST;
    if (lowContrastDrink) {
      await (await choose()).setFiles(lowContrastDrink);
      await page.getByText('Черновик с фото: на 100 мл', { exact: true }).waitFor({ timeout: 35000 });
      const draftText = await page.getByRole('region', { name: 'КБЖУ с этикетки' }).innerText();
      assert.match(draftText, /Ккал\s+70\b/);
      assert.match(draftText, /Белки\s+1\b/);
      assert.match(draftText, /Жиры\s+3\.2\b/);
      assert.match(draftText, /Углеводы\s+9\.5\b/);
      assert.equal(await page.locator('#manual-fat').inputValue(), '');
    }

    for (const [file, expected] of [
      [process.env.POTOK_TEST_COLUMN_FLAKES, ['325', '12.4', '4.2', '58.6']],
      [process.env.POTOK_TEST_COLUMN_DIXY, ['80', '2.5', '1', '15.4']],
    ]) {
      if (!file) continue;
      await (await choose()).setFiles(file);
      await page.getByText('Черновик с фото: на 100 г', { exact: true }).waitFor({ timeout: 35000 });
      const draft = page.getByRole('region', { name: 'КБЖУ с этикетки' });
      for (const [i, label] of ['Ккал', 'Белки', 'Жиры', 'Углеводы'].entries()) {
        assert.equal(await draft.locator('dl > div').filter({ hasText: label }).locator('dd').innerText(), expected[i]);
      }
      assert.equal(await page.locator('#manual-calories').inputValue(), '');
    }

    if (diagEnabled && process.env.POTOK_TEST_COLUMN_DIXY) {
      for (const passCount of [1, 2]) {
        // Model the Android symptom without changing the saved image or subsequent real OCR passes.
        await page.evaluate((passes) => {
          const proto = Worker.prototype;
          const descriptor = Object.getOwnPropertyDescriptor(proto, 'onmessage');
          if (!descriptor?.set) throw new Error('Missing Worker onmessage setter');
          let masked = 0;
          Object.defineProperty(proto, 'onmessage', {
            ...descriptor,
            set(callback) {
              descriptor.set.call(this, function (event) {
                const reply = event.data;
                if (masked < passes && reply?.action === 'recognize' && reply.status === 'resolve' && reply.data?.blocks) {
                  masked++;
                  for (const block of reply.data.blocks)
                    for (const paragraph of block.paragraphs)
                      for (const line of paragraph.lines)
                        line.words = line.words.filter(word => !/^100(?:г|g)?$/i.test(word.text.trim()));
                }
                callback.call(this, event);
              });
            },
          });
          window.restoreLabelWorkerHandler = () => Object.defineProperty(proto, 'onmessage', descriptor);
        }, passCount);
        try {
          await (await choose()).setFiles(process.env.POTOK_TEST_COLUMN_DIXY);
          await page.getByText('Черновик с фото: на 100 г', { exact: true }).waitFor({ timeout: 35000 });
          assert.match(await diagnostics.innerText(), passCount === 1 ? /COLUMN_UNIT_RECHECK.*COMPLETE/ : /COLUMN_UNIT_SEARCH.*COMPLETE/);
          const draft = page.getByRole('region', { name: 'КБЖУ с этикетки' });
          for (const [label, expected] of [['Ккал', '80'], ['Белки', '2.5'], ['Жиры', '1'], ['Углеводы', '15.4']]) {
            assert.equal(await draft.locator('dl > div').filter({ hasText: label }).locator('dd').innerText(), expected);
          }
        } finally {
          await page.evaluate(() => window.restoreLabelWorkerHandler());
        }
      }
    }

    const realLabel = process.env.POTOK_TEST_ORIGINAL_LABEL;
    if (realLabel) {
      await (await choose()).setFiles(realLabel);
      await page.getByText('Черновик с фото: на 100 г', { exact: true }).waitFor({ timeout: 35000 });
      const draftText = await page.getByRole('region', { name: 'КБЖУ с этикетки' }).innerText();
      assert.match(draftText, /Ккал\s+400/);
      assert.match(draftText, /Углеводы\s+100/);
      assert.match(draftText, /Белки\s+Не прочитано/);
      assert.match(draftText, /Жиры\s+Не прочитано/);
      assert.equal(await page.locator('#manual-calories').inputValue(), '');
    }

    const milkLabel = process.env.POTOK_TEST_MILK_LABEL;
    if (milkLabel) {
      await (await choose()).setFiles(milkLabel);
      await page.getByText('Черновик с фото: на 100 г', { exact: true }).waitFor({ timeout: 35000 });
      assert.equal(await page.locator('#manual-calories').inputValue(), '');
      await button('Подставить в форму').click();
      await page.getByLabel('Порция для дневника (г)', { exact: true }).waitFor();
      assert.equal(await page.locator('#manual-calories').inputValue(), '47');
      assert.equal(await page.locator('#manual-protein').inputValue(), '3.0');
      assert.equal(await page.locator('#manual-fat').inputValue(), '1.8');
      assert.equal(await page.locator('#manual-carbs').inputValue(), '4.7');
    }

    await attach(await sample('На 100 г', ['Белки: 8,25 г', 'Жиры: 4 г', 'Углеводы: 11,5 г', '116 ккал']));
    await page.getByText('Черновик с фото: на 100 г', { exact: true }).waitFor({ timeout: 35000 });
    assert.equal(await page.locator('#manual-protein').inputValue(), milkLabel ? '3.0' : '');
    await button('Подставить в форму').click();
    assert.equal(await page.locator('#manual-protein').inputValue(), '8.25');
    assert.equal(await page.locator('#manual-fat').inputValue(), '4');
    assert.equal(await page.locator('#manual-carbs').inputValue(), '11.5');
    assert.equal(await page.locator('#manual-calories').inputValue(), '116');
    await page.getByPlaceholder('Введите название продукта').fill('Синтетическая этикетка');
    await button('СОХРАНИТЬ').click();
    await page.getByRole('heading', { name: 'Дневник питания' }).waitFor();
    await button('Сканировать штрих-код').click();
    await page.getByPlaceholder('Введите штрих-код').fill('049000042566');
    await button('Найти').click();
    await page.getByText('Синтетическая этикетка', { exact: true }).waitFor();
    assert.deepEqual(requestsOutsideOrigin, []);
  } catch (error) {
    if (process.env.POTOK_TEST_DEBUG && page) console.log(await page.locator('body').innerText());
    throw error;
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('switching test accounts clears private UI and photo encoding never returns the raw source', async () => {
  const server = await createServer({
    root, configFile: false, envDir: path.join(root, 'tests'), plugins: [react()],
    resolve: { alias: [{ find: /^(?:\.{1,2}\/)+context\/AuthContext$/, replacement: path.join(root, 'tests/bottom-dock-auth.ts') }] },
    server: { host: '127.0.0.1', port: 0 },
  });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ executablePath: chromePath, headless: true, args: ['--no-sandbox'] });
    const address = server.resolvedUrls.local[0];
    const page = await browser.newPage({ viewport: { width: 390, height: 760 } });
    if (process.env.POTOK_TEST_DEBUG) {
      page.on('pageerror', error => console.log(error.message));
      page.on('console', message => console.log(message.type(), message.text().slice(0, 400)));
    }
    const writes = [];
    await page.route('**/*', route => {
      if (new URL(route.request().url()).origin === new URL(address).origin && route.request().method() === 'GET') return route.continue();
      writes.push(route.request().method());
      return route.abort();
    });
    await page.goto(new URL('tests/bottom-dock.html?account-switch-fixture', address).href);
    const input = page.getByPlaceholder('Введите название продукта');
    try {
      await input.fill('Черновик первого тестового аккаунта', { timeout: 12000 });
    } catch (error) {
      if (process.env.POTOK_TEST_DEBUG) console.log(page.url(), await page.locator('body').innerText());
      throw error;
    }
    const before = await page.locator('[data-app-bottom-dock]').elementHandle();
    assert.ok(before);
    await page.evaluate(() => window.dispatchEvent(new Event('switch-fixture-account')));
    await page.waitForFunction(oldDock => !oldDock.isConnected, before);
    await input.waitFor();
    assert.equal(await input.inputValue(), '');
    assert.equal(new URL(page.url()).pathname, '/nutrition/create-custom-product');
    const photoProcessing = await page.evaluate(async () => {
      const { measurementsService } = await import('/src/services/measurementsService.ts');
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 160;
      const ctx = canvas.getContext('2d');
      for (let x = 0; x < 160; x += 8) for (let y = 0; y < 160; y += 8) {
        ctx.fillStyle = 'hsl(' + (x * 3 + y) + ' 90% 50%)';
        ctx.fillRect(x, y, 8, 8);
      }
      const source = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      const slot = { slot: 'main_1', stage: 'main' };
      const processed = await measurementsService.compressImageBlob(source, 1280, 0.8, slot);
      const originalToBlob = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = callback => callback(null);
      let encodeFailure;
      try { await measurementsService.compressImageBlob(source, 1280, 0.8, slot); }
      catch (error) { encodeFailure = error.message; }
      finally { HTMLCanvasElement.prototype.toBlob = originalToBlob; }
      return { type: processed.type, raw: processed === source, encodeFailure };
    });
    assert.deepEqual(photoProcessing, { type: 'image/jpeg', raw: false, encodeFailure: 'photo_processing_failed:encode_unavailable' });
    assert.deepEqual(writes, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('saved private products offer a one-step optional submission before opening the diary', async () => {
  const values = {
    VITE_POTOK_CATALOG_PROPOSAL: 'true',
    VITE_SUPABASE_URL: 'https://potok-offer-fixture.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'synthetic-public-browser-test-key',
  };
  const names = Object.keys(values);
  const old = Object.fromEntries(names.map(name => [name, process.env[name]]));
  Object.assign(process.env, values);
  let browser, server;
  try {
    server = await createServer({
      root, configFile: false, envDir: path.join(root, 'tests'), plugins: [react()],
      resolve: { alias: [{ find: /^(?:\.\.\/)+context\/AuthContext$/, replacement: path.join(root, 'tests/bottom-dock-auth.ts') }] },
      server: { host: '127.0.0.1', port: 0 },
    });
    await server.listen();
    browser = await chromium.launch({ executablePath: chromePath, headless: true, args: ['--no-sandbox'] });
    const address = server.resolvedUrls.local[0];
    const page = await browser.newPage({ viewport: { width: 390, height: 760 } });
    const submissions = [], otherWrites = [];
    await page.addInitScript(() => {
      const setTimeoutNative = window.setTimeout.bind(window);
      window.setTimeout = (handler, ms, ...args) =>
        setTimeoutNative(handler, ms === 12_000 ? 900 : ms, ...args);
      const fixture = { id: 'bottom-dock-synthetic-user', email: 'fixture@example.invalid', aud: 'authenticated', role: 'authenticated' };
      localStorage.setItem('sb-potok-offer-fixture-auth-token', JSON.stringify({
        access_token: 'fixture-not-a-real-token', refresh_token: 'fixture-refresh', token_type: 'bearer',
        expires_at: Math.floor(Date.now() / 1000) + 3600, user: fixture,
      }));
    });
    await page.route('**/*', route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin === new URL(address).origin && req.method() === 'GET') return route.continue();
      if (url.hostname !== 'potok-offer-fixture.supabase.co') return route.abort();
      if (url.pathname === '/rest/v1/rpc/submit_catalog_product_offer_v1' && req.method() === 'POST') {
        const request = req.postDataJSON();
        submissions.push(request);
        if (request.p_product.name === 'Неудачная отправка') return route.fulfill({ status: 503, json: { message: 'Unavailable' } });
        return route.fulfill({ status: 204 });
      }
      if (!['GET','HEAD','OPTIONS'].includes(req.method())) otherWrites.push(url.pathname);
      return route.fulfill({ status: 200, json: [] });
    });
    await page.goto(new URL('tests/bottom-dock.html?catalog-offer-fixture', address).href);
    const save = async name => {
      await page.locator('[data-test-route-links]').getByRole('link',{name:'custom'}).click();
      await page.getByPlaceholder('Введите название продукта').fill(name);
      for (const [k,v] of [['protein','1'],['fat','2'],['carbs','3'],['calories','34']]) await page.locator('#manual-'+k).fill(v);
      await page.getByRole('button',{name:'СОХРАНИТЬ',exact:true}).click();
      const dialog = page.getByRole('dialog',{name:'Продукт сохранён'});
      await dialog.waitFor();
      assert.equal(await page.locator('[data-path]').textContent(),paths.custom);
      assert.equal(await dialog.getByRole('button').count(),2);
      return dialog;
    };
    let dialog = await save('Не отправлять');
    assert.deepEqual(submissions, []);
    await dialog.getByRole('button',{name:'Потом',exact:true}).click();
    await page.waitForFunction(path => document.querySelector('[data-path]')?.textContent === path, paths.diary);
    assert.deepEqual(submissions, []);
    dialog = await save('Закрыть окно');
    await page.keyboard.press('Escape');
    await page.waitForFunction(path => document.querySelector('[data-path]')?.textContent === path, paths.diary);
    assert.deepEqual(submissions, []);
    dialog = await save('Тестовое предложение');
    assert.deepEqual(submissions, []);
    await dialog.getByRole('button',{name:'Передать в базу',exact:true}).click();
    await page.getByText('Продукт отправлен на проверку.',{exact:true}).waitFor();
    assert.equal(await page.locator('[data-path]').textContent(),paths.diary);
    assert.deepEqual(submissions, [{p_product:{name:'Тестовое предложение',brand:null,barcode:null,basis:'grams',calories:34,protein:1,fat:2,carbs:3}}]);
    dialog = await save('Неудачная отправка');
    await dialog.getByRole('button',{name:'Передать в базу',exact:true}).click();
    await dialog.getByRole('alert').getByText(/Отправка не подтверждена/).waitFor();
    assert.equal(await page.locator('[data-path]').textContent(),paths.custom);
    await dialog.getByRole('button',{name:'Потом',exact:true}).click();
    await page.waitForFunction(path => document.querySelector('[data-path]')?.textContent === path, paths.diary);
    assert.equal(submissions.length,2);
    dialog = await save('Зависшая проверка входа');
    await page.evaluate(() => window.dispatchEvent(new Event('hold-catalog-session')));
    await dialog.getByRole('button',{name:'Передать в базу',exact:true}).click();
    await dialog.getByRole('alert').getByText(/Отправка не подтверждена/).waitFor({timeout:3000});
    assert.equal(submissions.length,2);
    await page.evaluate(() => window.dispatchEvent(new Event('resume-catalog-session')));
    await dialog.getByRole('button',{name:'Потом',exact:true}).click();
    await page.waitForFunction(path => document.querySelector('[data-path]')?.textContent === path, paths.diary);
    dialog = await save('Выход при ожидании');
    await page.evaluate(() => window.dispatchEvent(new Event('hold-catalog-session')));
    await dialog.getByRole('button',{name:'Передать в базу',exact:true}).click();
    await dialog.getByRole('button',{name:'В дневник',exact:true}).click();
    await page.waitForFunction(path => document.querySelector('[data-path]')?.textContent === path, paths.diary);
    await page.evaluate(() => window.dispatchEvent(new Event('resume-catalog-session')));
    await save('Проверка после выхода');
    assert.equal(submissions.length,2);
    await page.getByRole('button',{name:'Потом',exact:true}).click();
    assert.deepEqual(otherWrites, []);
  } finally {
    await browser?.close();
    await server?.close();
    for (const name of names) if (old[name] === undefined) delete process.env[name]; else process.env[name] = old[name];
  }
});

test('the mobile product editor keeps the focused label and input clear of the dock while typing', async () => {
  const server = await createServer({
    root, configFile: false, envDir: path.join(root, 'tests'), plugins: [react()],
    resolve: { alias: [{ find: /^(?:\.\.\/)+context\/AuthContext$/, replacement: path.join(root, 'tests/bottom-dock-auth.ts') }] },
    server: { host: '127.0.0.1', port: 0 },
  });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ executablePath: chromePath, headless: true, args: ['--no-sandbox'] });
    const address = server.resolvedUrls.local[0];
    for (const [width, screen] of [[360, 'custom'], [400, 'brand']]) {
      const page = await browser.newPage({ viewport: { width, height: 760 }, hasTouch: true });
      // Browser keyboard modes differ: either resize the layout or only the visible viewport.
      if (screen === 'brand') await page.addInitScript(() => {
        const viewport = window.visualViewport;
        window.setKeyboardHeight = height => {
          Object.defineProperty(viewport, 'height', { configurable: true, value: height });
          viewport.dispatchEvent(new Event('resize'));
        };
      });
      const setVisibleHeight = height => screen === 'brand'
        ? page.evaluate(height => window.setKeyboardHeight(height), height)
        : page.setViewportSize({ width, height });
      await page.route('**/*', route =>
        new URL(route.request().url()).origin === new URL(address).origin ? route.continue() : route.abort());
      await page.goto(new URL('tests/bottom-dock.html', address).href);
      await page.locator('[data-test-route-links]').getByRole('link',{ name:screen }).click();
      const dock = page.locator('[data-app-bottom-dock]');
      await dock.getByRole('button',{name:'СОХРАНИТЬ',exact:true}).waitFor();
      const labelAndFieldAreVisible = id => page.waitForFunction((id) => {
        const input = document.getElementById(id);
        const label = input?.labels?.[0];
        if (!input || !label || document.activeElement !== input) return false;
        const top = window.visualViewport?.offsetTop ?? 0;
        const height = window.visualViewport?.height ?? window.innerHeight;
        const rect = input.getBoundingClientRect();
        return label.getBoundingClientRect().top >= top &&
          rect.bottom <= top + height && document.elementFromPoint(rect.x + 5, rect.y + rect.height / 2) === input;
      }, id);
      await page.locator('#manual-protein').focus();
      await setVisibleHeight(345);
      await dock.waitFor({state:'hidden'});
      await labelAndFieldAreVisible('manual-protein');
      for (const id of ['manual-fat','manual-carbs','manual-calories','manual-portion','manual-brand','manual-name']) {
        await page.locator('#'+id).focus();
        await labelAndFieldAreVisible(id);
      }
      await setVisibleHeight(760);
      await dock.getByRole('button',{name:'СОХРАНИТЬ',exact:true}).waitFor();
      assert.equal(await page.evaluate(() => document.activeElement?.id),'manual-name');
      await page.close();
    }
  } finally {
    await browser?.close();
    await server.close();
  }
});
