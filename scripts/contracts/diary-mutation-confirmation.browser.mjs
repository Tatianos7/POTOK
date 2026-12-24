/** Real mobile diary UI with in-memory PostgREST replies and synthetic camera frames. */
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { installGoalWeightFixture } from '../android/goal-weight-fixture.mjs';

const host = 'diary-confirmation-fixture.supabase.co';
const barcode = '9900000000004';
const unknownBarcode = '4601234567893';
const owner = '0bdf0804-0bdf-4080-a0bf-08040bdf0804';
const day = new Date().toISOString().slice(0, 10);
const id = n => `50000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const food = { id: id(1), canonical_food_id: id(1), source: 'core', barcode, name: 'Яблоко QA',
  calories: 75.5, protein: 2, fat: 3, carbs: 4, fiber: null };
const seed = (n, name, meal_type = 'lunch', date = day, user_id = owner) => ({
  id: id(n), canonical_food_id: food.id, date, user_id, meal_type, product_name: name,
  calories: 75.5, protein: 2, fat: 3, carbs: 4, weight: 100, base_unit: 'г', display_unit: 'г',
  display_amount: 100, idempotency_key: `test:${n}`,
});
process.env.VITE_SUPABASE_URL = 'https://' + host;
process.env.VITE_SUPABASE_ANON_KEY = 'test-fixture-only';
process.env.VITE_POTOK_CATALOG_PROPOSAL = 'true';
const server = await createServer({
  server: { host: '127.0.0.1', port: 0 },
});
let browser;
try {
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  const { default: runtime } = await import(pathToFileURL(process.env.POTOK_CHROMIUM_MODULE).href);
  browser = await chromium.launch({ executablePath: await runtime.executablePath(), args: runtime.args });
  const page = await browser.newPage({ viewport: { width: 360, height: 800 }, timezoneId: 'UTC' });
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const alerts = [];
  const pageErrors = [];
  page.on('dialog', async dialog => { alerts.push(dialog.message()); await dialog.accept(); });
  page.on('pageerror', error => pageErrors.push(String(error)));

  await page.addInitScript({ content: `
    (${installGoalWeightFixture.toString()})(${JSON.stringify(host)});
    const regular = window.fetch.bind(window);
    const food = ${JSON.stringify(food)};
    localStorage.setItem('potok_products_version', 'cache-1.0');
    localStorage.setItem('potok_products_russia_v1', JSON.stringify([food]));
    const test = window.diaryFixture = {
      rows: ${JSON.stringify([seed(2, 'Груша QA'), seed(3, 'Морковь QA'), seed(4, 'Другой приём QA', 'dinner'),
        seed(5, 'Другой день QA', 'lunch', '2020-06-01'), seed(6, 'Другой владелец QA', 'lunch', id(7))])},
      deletes: [], inserts: [], personalFoods: [], deleteMode: 'reject', insertMode: 'lost', pending: null,
    };
    const body = (data,status=200) => new Response(JSON.stringify(data), {status,headers:{'content-type':'application/json'}});
    const wait = () => new Promise(resolve => { test.pending = resolve; });
    window.fetch = async (input, init) => {
      const req = new Request(input, init), url = new URL(req.url);
      if (url.hostname !== ${JSON.stringify(host)}) return regular(input, init);
      if (url.pathname === '/rest/v1/foods') {
        if(req.method === 'POST') {
          const row = await req.json();
          if(row.source !== 'user' || row.created_by_user_id !== ${JSON.stringify(owner)}) return body({message:'Not an owner write'},403);
          test.personalFoods.push(row);
          return body(row,201);
        }
        let rows = [food, ...test.personalFoods];
        const code = url.searchParams.get('barcode');
        const foodId = url.searchParams.get('id');
        const author = url.searchParams.get('created_by_user_id');
        const source = url.searchParams.get('source');
        if (code) rows = rows.filter(row => code === 'eq.' + row.barcode);
        if (foodId?.startsWith('eq.')) rows = rows.filter(row => foodId === 'eq.' + row.id);
        if (author === 'is.null') rows = rows.filter(row=>!row.created_by_user_id);
        else if (author?.startsWith('eq.')) rows = rows.filter(row=>author === 'eq.'+row.created_by_user_id);
        if (source === 'eq.user') rows = rows.filter(row=>row.source === 'user');
        if (source?.startsWith('in.')) rows = rows.filter(row=>source.includes(row.source));
        return body(req.headers.get('accept')?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows);
      }
      if (url.pathname !== '/rest/v1/food_diary_entries') return regular(input, init);
      const eq = key => url.searchParams.get(key)?.replace(/^eq\\./, '');
      const ids = url.searchParams.get('id')?.match(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/g);
      const match = row => (!ids || ids.includes(row.id))
        && ['user_id','date','meal_type','idempotency_key'].every(k => !eq(k) || eq(k) === row[k]);
      if (req.method === 'GET') return body(test.rows.filter(match));
      if (req.method === 'DELETE') {
        test.deletes.push({ ids, owner: eq('user_id'), day: eq('date'), meal: eq('meal_type') });
        if (test.deleteMode === 'reject') { await wait(); return body({ message:'Denied in fixture' },403); }
        if (test.deleteMode === 'filtered') return body([]);
        const removed = test.rows.filter(match);
        test.rows = test.rows.filter(row => !match(row));
        if (test.deleteMode === 'lost') throw new TypeError('Fixture lost the reply');
        return body(removed.map(row => ({ id: row.id })));
      }
      if (req.method === 'POST') {
        const payload = await req.json();
        test.inserts.push(payload);
        const row = { ...payload, id: test.inserts.length === 1 ? ${JSON.stringify(id(10))} : ${JSON.stringify(id(11))} };
        test.rows.push(row);
        if (test.insertMode === 'lost') { await wait(); throw new TypeError('Fixture lost the reply'); }
        return body(row,201);
      }
      throw new Error('Unexpected fixture write');
    };
  `});
  // Feed a generated EAN-13 test pattern as a camera stream. The actual
  // bundled scanner, video lifecycle and checksum validation are exercised.
  await page.addInitScript(() => {
    window.fixtureBarcode = '9900000000004';
    const L = ['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
    const parity = ['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];
    const inv = bits => bits.replace(/[01]/g, b => b === '1' ? '0' : '1');
    const barcodeCanvas = (code = window.fixtureBarcode) => {
      const canvas = document.createElement('canvas');
      canvas.width = 640; canvas.height = 480;
      const ctx = canvas.getContext('2d');
      let bars = '';
      if (code) {
        bars = '101';
        for (let i=1;i<=6;i++) {
          const bits = L[Number(code[i])];
          bars += parity[Number(code[0])][i-1] === 'L' ? bits : inv(bits).split('').reverse().join('');
        }
        bars += '01010';
        for (let i=7;i<=12;i++) bars += inv(L[Number(code[i])]);
        bars += '101';
      }
      const draw = () => {
        ctx.fillStyle = '#fff'; ctx.fillRect(0,0,640,480);
        ctx.fillStyle = '#000';
        for (let i=0;i<bars.length;i++) if (bars[i] === '1') ctx.fillRect(130+i*4,145,4,190);
      };
      draw();
      return { canvas, draw };
    };
    window.fixtureBarcodeImage = () => {
      // A realistic still photo: the barcode is a small off-centre part of a
      // large package label, and JPEG compression is present.
      const source = barcodeCanvas().canvas;
      const image = document.createElement('canvas');
      image.width = 4000; image.height = 3000;
      const context = image.getContext('2d');
      context.fillStyle = '#bf9c75'; context.fillRect(0,0,4000,3000);
      context.fillStyle = '#f6f1e7'; context.fillRect(320,240,3360,2520);
      context.font = '48px sans-serif'; context.fillStyle='#333';
      for (let i=0;i<8;i++) context.fillText('Состав и пищевая ценность продукта',450,500+i*220);
      context.drawImage(source,100,115,440,250,3050,330,330,190);
      return image.toDataURL('image/jpeg',.84).split(',')[1];
    };
    window.fixtureCamera = { requests: [], focusRequests: [], tracks: [], overlap: false, hold: false, release: null, deny:false, codes:{}, devices:[
      {kind:'videoinput',deviceId:'front',label:'Front Camera'},
      {kind:'videoinput',deviceId:'rear-a',label:'camera2 0 facing back'},
      {kind:'videoinput',deviceId:'rear-b',label:'camera2 2 facing back'},
    ] };
    Object.defineProperty(navigator.mediaDevices, 'enumerateDevices', { value: async () => window.fixtureCamera.devices });
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: async constraints => {
      const fixture=window.fixtureCamera;
      fixture.overlap ||= fixture.tracks.some(track => track.readyState === 'live');
      let requested=structuredClone(constraints.video);
      fixture.requests.push(requested);
      if (fixture.deny) {
        fixture.deny=false;
        throw new DOMException('Denied','NotAllowedError');
      }
      if (fixture.hold) {
        fixture.hold=false;
        await new Promise(resolve=>{fixture.release=resolve;});
      }
      const selected=requested.deviceId?.exact ?? 'rear-a';
      let focusMode='manual';
      const { canvas, draw } = barcodeCanvas(Object.hasOwn(fixture.codes,selected)?fixture.codes[selected]:window.fixtureBarcode);
      const stream = canvas.captureStream(12);
      const track = stream.getVideoTracks()[0];
      fixture.tracks.push(track);
      const nativeSettings=track.getSettings.bind(track);
      Object.defineProperties(track,{
        getSettings:{value:()=>({...nativeSettings(),deviceId:selected,focusMode,facingMode:selected==='front'?'user':'environment'})},
        getCapabilities:{value:()=>({focusMode:['manual','continuous']})},
        getConstraints:{value:()=>requested},
        applyConstraints:{value:async next=>{
          fixture.focusRequests.push(structuredClone(next));
          requested=next;
          focusMode=next.focusMode?.exact??focusMode;
        }},
      });
      const timer = setInterval(() => {
        if (track.readyState === 'ended') { clearInterval(timer); return; }
        draw();
      }, 83);
      return stream;
    }});
  });
  await page.goto(origin + '/nutrition');
  const menu = page.getByRole('button', { name: 'Меню приёма пищи: обед', exact: true });
  const openClear = async () => {
    await menu.click();
    await page.getByRole('button', { name: 'Удалить', exact: true }).click();
    await page.getByText('Удалить приём пищи?', { exact: true }).waitFor();
  };
  const button = name => page.getByRole('button', { name, exact: true });
  await page.getByRole('button', { name: 'Развернуть', exact: true }).first().click();
  const pear = page.getByText('Груша QA', { exact: true }).first();
  const carrot = page.getByText('Морковь QA', { exact: true });
  await pear.click();
  await button('УДАЛИТЬ').click();
  await page.waitForFunction(() => !!window.diaryFixture.pending);
  assert.equal(await pear.isVisible(), true);
  await page.evaluate(() => { window.diaryFixture.pending(); window.diaryFixture.pending = null; });
  await button('УДАЛИТЬ').waitFor();
  assert.equal(await pear.isVisible(), true);
  assert.match(alerts.at(-1), /Не удалось удалить продукт/);
  await page.evaluate(() => { window.diaryFixture.deleteMode = 'filtered'; });
  await button('УДАЛИТЬ').click();
  await page.waitForFunction(() => window.diaryFixture.deletes.length === 2);
  await button('УДАЛИТЬ').waitFor();
  assert.equal(await pear.isVisible(), true);
  assert.equal(alerts.length, 2);
  await page.evaluate(() => { window.diaryFixture.deleteMode = 'ok'; });
  await button('УДАЛИТЬ').click();
  await pear.waitFor({ state: 'hidden' });
  assert.equal(await carrot.isVisible(), true);

  await openClear();
  await page.evaluate((late) => {
    window.diaryFixture.rows.push(late);
    window.diaryFixture.deleteMode = 'lost';
  }, seed(8, 'Добавлено в другом окне QA'));
  await button('Удалить').click();
  await page.getByRole('alert').filter({ hasText: 'Не удалось подтвердить удаление' }).waitFor();
  assert.equal(await carrot.isVisible(), true);
  await page.evaluate(() => { window.diaryFixture.deleteMode = 'ok'; });
  await button('Удалить').click();
  await carrot.waitFor({ state: 'hidden' });
  const cleared = await page.evaluate(() => ({ rows: window.diaryFixture.rows, deletes: window.diaryFixture.deletes }));
  assert.deepEqual(cleared.rows.map(row => row.id), [4,5,6,8].map(id));
  assert.deepEqual(cleared.deletes.slice(-2), Array(2).fill({ ids: [id(3)], owner, day, meal: 'lunch' }));

  await button('Сканировать штрих-код').click({timeout:5000});
  // Multi-lens mobile camera: default rear lens yields empty frames; the
  // second lens reads real EAN-13. No manual switch, and no front preview.
  await page.evaluate(code=>{window.fixtureCamera.codes={'rear-a':null,'rear-b':code};},barcode);
  await button('Сканировать через камеру').click({timeout:5000});
  assert.equal(await button('Сменить камеру').count(),0);
  await page.getByText('Добавить продукт',{exact:true}).waitFor({timeout:20000});
  assert.equal(await page.getByRole('textbox',{name:'Штрих-код'}).inputValue(),barcode);
  const lensCheck=await page.evaluate(()=>({
    requests:window.fixtureCamera.requests,focus:window.fixtureCamera.focusRequests,
    tracks:window.fixtureCamera.tracks.map(track=>track.readyState),overlap:window.fixtureCamera.overlap,
  }));
  const ideal={width:{ideal:1280},height:{ideal:1280},aspectRatio:{ideal:1}};
  assert.deepEqual(lensCheck.requests,[{...ideal,facingMode:{exact:'environment'}},{...ideal,deviceId:{exact:'rear-b'}}]);
  assert.deepEqual(lensCheck.focus,lensCheck.requests.map(request=>({...request,focusMode:{exact:'continuous'}})));
  assert.deepEqual(lensCheck.tracks,['ended','ended']);
  assert.equal(lensCheck.overlap,false);
  assert.equal(await page.locator('[id^="barcode-reader-"]').count(),0);
  const reopenScanner=async()=>{
    await page.getByRole('button',{name:'Закрыть сканер'}).click();
    await button('Сканировать штрих-код').click();
  };
  // Once a lens has read a valid GTIN, the next scan starts immediately with
  // that same rear lens in this JS session; it does not repeat the search.
  await reopenScanner();
  await button('Сканировать через камеру').click();
  await page.getByText('Добавить продукт',{exact:true}).waitFor({timeout:10000});
  assert.equal(await page.getByRole('textbox',{name:'Штрих-код'}).inputValue(),barcode);
  assert.deepEqual(await page.evaluate(()=>window.fixtureCamera.requests.slice(2)),[{...ideal,deviceId:{exact:'rear-b'}}]);
  await reopenScanner();

  // A single rear camera and a known front camera: stay on the rear lens,
  // keep manual fallback visible, and do not start a pointless cycle.
  await page.evaluate(()=>{
    const fixture=window.fixtureCamera;
    fixture.devices=fixture.devices.filter(device=>device.deviceId!=='rear-a');
    fixture.codes={'rear-b':null};
  });
  await button('Сканировать через камеру').click();
  await page.getByText('Наведите камеру на штрих-код',{exact:true}).waitFor();
  await page.waitForTimeout(5000);
  assert.equal(await page.evaluate(()=>window.fixtureCamera.requests.length),4);
  assert.equal(await button('Сменить камеру').count(),0);
  assert.equal(await button('Ввести код вручную').isVisible(),true);
  await page.getByRole('button',{name:'Закрыть камеру'}).click();
  await page.waitForFunction(()=>window.fixtureCamera.tracks.every(track=>track.readyState==='ended'));

  // A real permission denial may not trigger a retry or camera probe.
  await page.evaluate(()=>{window.fixtureCamera.deny=true;});
  await button('Сканировать через камеру').click();
  await page.getByText('Не удалось открыть камеру. Проверьте разрешения или введите код вручную.',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.fixtureCamera.requests.length),5);
  await page.getByRole('button',{name:'Закрыть камеру'}).click();

  // Cancel while permission is still pending, then immediately reopen.
  // The pending acquisition may resolve after unmount; it must stop without
  // any unhandled play() rejection or second simultaneous live track.
  await page.evaluate(()=>{window.fixtureCamera.hold=true;});
  await button('Сканировать через камеру').click();
  await page.waitForFunction(()=>!!window.fixtureCamera.release);
  await page.getByRole('button',{name:'Закрыть камеру'}).click();
  await button('Сканировать через камеру').click();
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(()=>window.fixtureCamera.requests.length),6);
  await page.evaluate(()=>{window.fixtureCamera.release();window.fixtureCamera.release=null;});
  await page.waitForFunction(()=>window.fixtureCamera.requests.length===7 && window.fixtureCamera.tracks.length===6);
  await page.getByText('Наведите камеру на штрих-код',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Закрыть камеру'}).click();
  await page.waitForFunction(()=>window.fixtureCamera.tracks.every(track=>track.readyState==='ended'));
  assert.equal(await page.evaluate(()=>window.fixtureCamera.overlap),false);
  assert.equal(await page.evaluate(()=>window.fixtureCamera.requests.some(request=>request.deviceId?.exact==='front')),false);
  await page.evaluate(code=>{window.fixtureBarcode=code;window.fixtureCamera.codes={};},barcode);
  await button('Сфотографировать штрих-код').waitFor();
  const fileInput=page.locator('input[capture="environment"]');
  const blank=await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;return canvas.toDataURL('image/png').split(',')[1];});
  await fileInput.setInputFiles({name:'blank.png',mimeType:'image/png',buffer:Buffer.from(blank,'base64')});
  await page.getByText('Не удалось прочитать штрихкод с фото. Снимите его целиком или введите цифры вручную.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('textbox',{name:'Штрих-код'}).inputValue(),'');
  assert.equal(await page.locator('[id^="barcode-photo-reader-"]').count(),0);
  const barcodeImage=await page.evaluate(()=>window.fixtureBarcodeImage());
  await fileInput.setInputFiles({name:'barcode.jpg',mimeType:'image/jpeg',buffer:Buffer.from(barcodeImage,'base64')});
  await page.getByText('Добавить продукт',{exact:true}).waitFor({timeout:20000});
  assert.equal(await page.getByRole('textbox', { name: 'Штрих-код' }).inputValue(), barcode);
  assert.equal(await page.locator('[id^="barcode-photo-reader-"]').count(),0);
  await page.getByText('Добавить продукт', {exact: true}).click();
  await page.getByText('Продукт найден', { exact: true }).waitFor();
  await button('Завтрак').click();
  await page.locator('input[type=number]').last().fill('150');
  await button('Подтвердить').click();
  await page.waitForFunction(() => !!window.diaryFixture.pending);
  assert.equal(await button('Сохраняем…').isDisabled(), true);
  assert.equal(await page.getByText('Добавлено в дневник', { exact: true }).isVisible(), false);
  await page.evaluate(() => { window.diaryFixture.pending(); window.diaryFixture.pending = null; });
  await page.getByRole('alert').filter({ hasText: 'Не удалось подтвердить сохранение' }).waitFor();
  assert.equal(await page.locator('input[type=number]').last().inputValue(), '150');
  await button('Подтвердить').click();
  await page.getByText('Добавлено в дневник', { exact: true }).waitFor();
  assert.equal(await page.getByText('Продукт найден', { exact: true }).isVisible(), false);
  const added = await page.evaluate(() => ({ rows: window.diaryFixture.rows, inserts: window.diaryFixture.inserts }));
  assert.equal(added.inserts.length, 1);
  assert.equal(added.rows.filter(row => row.id === id(10)).length, 1);
  assert.equal(added.inserts[0].calories, 113.25);
  const authCheck = await page.evaluate(async ({ otherOwner, day, target }) => {
    const { mealService } = await import('/src/services/mealService.ts');
    try {
      await mealService.removeMealEntry(otherOwner, day, 'dinner', target);
      return 'unexpected success';
    } catch (issue) {
      return issue.message;
    }
  }, { otherOwner: id(7), day, target: id(4) });
  assert.equal(authCheck, 'auth_mismatch');
  assert.equal(await page.evaluate(() => window.diaryFixture.deletes.length), cleared.deletes.length);
  assert.equal(await page.locator('[id^="barcode-reader-"]').count(), 0, 'Camera overlay must be removed after saving');
  await page.evaluate(code => { window.fixtureBarcode = code; }, unknownBarcode);
  await button('Сканировать штрих-код').click({timeout:5000});
  await button('Сканировать через камеру').click({timeout:5000});
  await button('Добавить свой продукт').waitFor();
  assert.equal(await page.getByRole('textbox', { name: 'Штрих-код' }).inputValue(), unknownBarcode);
  await button('Добавить свой продукт').click();
  await page.locator('#manual-calories').waitFor();
  assert.equal(await page.getByText(unknownBarcode, { exact: true }).isVisible(), true);
  assert.equal(await page.evaluate(() => window.diaryFixture.inserts.length), 1);
  await page.evaluate(() => { window.diaryFixture.insertMode = 'ok'; });
  const fullName='Новый продукт QA '+ 'ДлинноеНазвание'.repeat(7);
  const fullBrand='Сырки QA '+ 'ДлиннаяМарка'.repeat(7);
  for (const [field,value] of Object.entries({name:fullName,brand:fullBrand,protein:'5.25',fat:'0',carbs:'10.01',calories:'61.04',portion:'100'})) {
    await page.locator('#manual-'+field).fill(value);
  }
  await page.getByText('Сохранить в мои продукты',{exact:true}).click();
  assert.equal(await page.locator('#manual-portion').count(),0);
  await button('СОХРАНИТЬ').click();
  await button('Потом').waitFor({timeout:8000}).catch(async e=>{throw new Error(await page.locator('body').innerText(),{cause:e})});
  await button('Потом').click();
  const saved = await page.evaluate(()=>window.diaryFixture.personalFoods);
  assert.equal(await page.evaluate(()=>window.diaryFixture.inserts.length),1,'Personal-only save must not create a diary entry');
  await page.getByText('Продукт сохранён в «Мои продукты», в дневник не добавлен.',{exact:true}).waitFor();
  assert.equal(saved.length,1);
  assert.equal(saved[0].barcode,unknownBarcode);
  assert.equal(saved[0].name,fullName);assert.equal(saved[0].brand,fullBrand);assert.equal(saved[0].fat,0);
  assert.equal(saved[0].source,'user');
  assert.equal(saved[0].created_by_user_id,owner);
  await button('Сканировать штрих-код').click();
  await button('Сканировать через камеру').click();
  await page.getByText(fullName,{exact:true}).last().waitFor();
  const assertFullCard=async()=>{
    const label=page.locator('[data-product-identity]').filter({hasText:fullName}).last();
    for(const width of [320,390]){
      await page.setViewportSize({width,height:844});
      await label.waitFor();
      assert.equal(await label.locator('[data-product-name]').innerText(),fullName);
      assert.equal(await label.locator('[data-product-brand]').innerText(),'Марка: '+fullBrand);
      assert.equal(await label.locator('[data-product-barcode]').innerText(),'Штрихкод: '+unknownBarcode);
      const geometry=await label.evaluate(el=>[...el.querySelectorAll('[data-product-name],[data-product-brand],[data-product-barcode]')].map(node=>({
        text:node.textContent,visible:node.scrollWidth<=node.clientWidth+1&&node.scrollHeight<=node.clientHeight+1,
        lineClamp:getComputedStyle(node).webkitLineClamp,
      })));
      assert.ok(geometry.every(x=>x.visible&&x.lineClamp==='none'),JSON.stringify(geometry));
      const nutrition=label.locator('..').locator('[data-product-nutrition]');
      assert.ok(await nutrition.getByText('КБЖУ на 100 г',{exact:true}).isVisible());
      assert.ok(await nutrition.getByText('61,04 ккал',{exact:true}).isVisible());
      assert.ok(await nutrition.getByText('Ж: 0 г',{exact:true}).isVisible());
    }
  };
  await assertFullCard();
  assert.equal(await page.getByRole('textbox',{name:'Штрих-код'}).inputValue(),unknownBarcode);
  assert.equal(await button('Добавить свой продукт').count(),0);
  assert.equal(await page.evaluate(()=>window.diaryFixture.personalFoods.length),1);
  assert.equal(await page.evaluate(()=>window.diaryFixture.inserts.length),1,'A repeat scan must not save a meal by itself');
  await page.getByText('Добавить продукт',{exact:true}).click();
  await page.getByText('Продукт найден',{exact:true}).waitFor();
  await assertFullCard();
  await button('Отклонить').click();
  assert.equal(await page.evaluate(()=>window.diaryFixture.inserts.length),1,'Preview and cancel are not diary writes');
  assert.deepEqual(pageErrors, []);
  console.log('Mobile diary: denied single delete stays visible, lost clear reply retries safely, real bundled EAN-13 decoder, scan retry saves one correct portion, unknown scan saves private product with exact barcode without creating diary row; repeated scan finds it with full name, brand, barcode, exact KБЖУ on 320/390px and confirm sheet.');
} finally {
  await browser?.close();
  await server.close();
}
