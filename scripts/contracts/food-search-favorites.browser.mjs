/** Mobile diary UI contract. All catalog, auth and favorite requests are isolated fixtures. */
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { installGoalWeightFixture } from '../android/goal-weight-fixture.mjs';

const host = 'food-search-fixture.supabase.co';
const owner = '0bdf0804-0bdf-4080-a0bf-08040bdf0804';
const id = n => `50000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const food = { id: id(1), canonical_food_id: id(1), source: 'core', name: 'Яблоко QA',
  calories: 75.5, protein: 2, fat: 3, carbs: 4, normalized_name: 'яблоко qa', is_searchable: true };
const own = { ...food, id: id(2), canonical_food_id: id(2), source: 'user', name: 'Йогурт QA', created_by_user_id: owner };
const other = { ...own, id: id(3), canonical_food_id: id(3), name: 'Йогурт чужой QA', created_by_user_id: id(9) };
const saved = { id: id(4), user_id: owner, canonical_food_id: own.id, product_name: own.name, usage_count: 7, created_at: '2026-01-02T03:04:05Z' };
const foreign = { ...saved, id: id(5), user_id: id(9), product_name: other.name, canonical_food_id: other.id };
process.env.VITE_SUPABASE_URL = 'https://' + host;
process.env.VITE_SUPABASE_ANON_KEY = 'test-fixture-only';
const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  const { default: runtime } = await import(pathToFileURL(process.env.POTOK_CHROMIUM_MODULE).href);
  browser = await chromium.launch({ executablePath: await runtime.executablePath(), args: runtime.args });
  const page = await browser.newPage({ viewport: { width: 360, height: 800 }, timezoneId: 'UTC' });
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.addInitScript({ content: `
    (${installGoalWeightFixture.toString()})(${JSON.stringify(host)});
    const regular = window.fetch.bind(window);
    const food = ${JSON.stringify(food)}, own = ${JSON.stringify(own)}, other = ${JSON.stringify(other)};
    const owner = ${JSON.stringify(owner)};
    const saved = ${JSON.stringify(saved)}, foreign = ${JSON.stringify(foreign)};
    localStorage.setItem('recent_food_searches_'+owner, JSON.stringify([
      {foodId:own.id,foodName:own.name,weight:140,lastUsedAt:'2026-01-02'},
      {foodId:food.id,foodName:'Не избранный недавний QA',weight:90,lastUsedAt:'2026-01-02'}]));
    const test = window.foodFixture = {
      search:'down', read:'down', remove:'denied', add:'denied',
      rows:[saved,foreign], writes:[], readOwnerViolations:0
    };
    const body = (data,status=200) => new Response(JSON.stringify(data), {status,headers:{'content-type':'application/json'}});
    window.fetch = async (input, init) => {
      const req = new Request(input, init), url = new URL(req.url);
      if (url.hostname !== ${JSON.stringify(host)}) return regular(input, init);
      const eq = k => url.searchParams.get(k)?.replace(/^eq\\./, '');
      if (url.pathname === '/rest/v1/food_aliases') return body([]);
      if (url.pathname === '/rest/v1/foods') {
        if (test.search === 'down') return body({ message:'Catalog unavailable' },503);
        const exact = eq('id');
        if (exact) {
          const result = [food,own].filter(x => x.id===exact);
          return body(req.headers.get('accept')?.includes('object') ? result[0] ?? null : result);
        }
        if (eq('source') === 'user') return body([own,other]);
        if (test.search === 'partial') return body({ message:'Catalog unavailable' },503);
        if (test.search === 'timeout') return await new Promise((_, reject) => {
          if (req.signal.aborted) reject(req.signal.reason);
          else req.signal.addEventListener('abort', () => reject(req.signal.reason), {once:true});
        });
        const term = url.searchParams.get('search_vector')?.toLowerCase() || '';
        return body(!term || term.includes('яблоко') ? [food] : []);
      }
      if (url.pathname !== '/rest/v1/favorite_products') return regular(input, init);
      const scope = eq('user_id');
      const match = row => row.user_id===scope && ['id','canonical_food_id'].every(k => !eq(k) || eq(k) === row[k]);
      if (req.method === 'GET') {
        if (scope !== owner) test.readOwnerViolations++;
        if (test.read === 'down') return body({ message:'Favorites unavailable' },503);
        return body(test.rows.filter(match));
      }
      if (req.method === 'DELETE') {
        test.writes.push({method:'DELETE', owner:scope,id:eq('id')});
        if (test.remove === 'denied') return body({message:'Denied'},403);
        if (test.remove === 'filtered') return body([]);
        const gone = test.rows.filter(match);
        test.rows = test.rows.filter(row => !match(row));
        if (test.remove === 'lost') throw new TypeError('Lost reply');
        return body(gone.map(row=>({id:row.id})));
      }
      if (req.method === 'POST') {
        const payload = await req.json();
        test.writes.push({method:'POST', owner:payload.user_id,id:payload.id, conflict:url.searchParams.get('on_conflict')});
        if (test.add === 'denied') return body({message:'Denied'},403);
        if (!test.rows.some(x => x.id===payload.id)) test.rows.push({...payload,created_at:'2026-03-04',usage_count:0});
        if (test.add === 'lost') throw new TypeError('Lost reply');
        return new Response(null,{status:201});
      }
      throw new Error('Unexpected fixture request');
    };
  `});
  await page.goto(origin + '/nutrition/search', {waitUntil:'domcontentloaded'});
  const search = page.getByPlaceholder('Поиск еды', {exact:true});
  const btn = name => page.getByRole('button', {name,exact:true});
  const msg = text => page.getByText(text,{exact:true});
  const mode = (key,value) => page.evaluate(([k,v]) => {window.foodFixture[k]=v;},[key,value]);

  await search.fill('Другой продукт');
  await page.getByRole('alert').filter({hasText:'Не удалось загрузить результаты поиска.'}).waitFor();
  assert.equal(await msg('Продукты не найдены').count(),0);
  await mode('search','timeout');
  await btn('Повторить поиск').click();
  await msg('Ищем продукты...').waitFor();
  await page.getByRole('alert').filter({hasText:'Не удалось загрузить результаты поиска.'}).waitFor({timeout:8000});
  await mode('search','ok');
  await btn('Повторить поиск').click();
  await msg('Продукты не найдены').waitFor();
  await mode('search','partial');
  await search.fill('Йогурт');
  await page.getByRole('alert').filter({hasText:'Показаны не все результаты.'}).waitFor();
  await msg('Йогурт QA').waitFor();
  assert.equal(await msg('Йогурт чужой QA').count(),0);

  await btn('Избранное').click();
  await page.getByRole('alert').filter({hasText:'Не удалось загрузить избранное.'}).waitFor();
  assert.equal(await page.getByText('Нет избранных продуктов.', {exact:false}).count(),0);
  await mode('read','ok');
  await btn('Повторить').click();
  await btn('Убрать из избранного: Йогурт QA').waitFor();
  assert.equal(await msg('Не избранный недавний QA').count(),0);
  await msg('140 г').waitFor();
  await btn('В корзину: Йогурт QA').click();
  await btn('В корзине: Йогурт QA').waitFor();
  const remove = btn('Убрать из избранного: Йогурт QA');
  await remove.click();
  const deleteError = msg('Не удалось подтвердить удаление из избранного. Попробуй ещё раз.');
  await deleteError.waitFor();
  assert.equal(await remove.isVisible(),true);
  await mode('remove','filtered');
  await remove.click();
  await deleteError.waitFor();
  assert.equal(await remove.isVisible(),true);
  await mode('remove','lost');
  await remove.click();
  await msg('Убрано из избранного: Йогурт QA').waitFor();
  await remove.waitFor({state:'hidden'});

  await btn('Вернуться к поиску').click();
  await mode('search','ok');
  await search.fill('Яблоко');
  const star = btn('В избранное: Яблоко QA');
  await star.click();
  await msg('Не удалось подтвердить добавление в избранное. Попробуй ещё раз.').waitFor();
  assert.equal(await star.getAttribute('aria-pressed'),'false');
  await mode('add','lost');
  await star.click();
  await btn('Убрать из избранного: Яблоко QA').waitFor();
  await btn('Избранное').click();
  await btn('В корзину: Яблоко QA').click();
  await btn('В корзине: Яблоко QA').waitFor();
  const state = await page.evaluate(() => window.foodFixture);
  assert.deepEqual(state.rows.map(row => row.canonical_food_id).sort(),[food.id,other.id].sort());
  assert.equal(state.readOwnerViolations,0);
  assert.equal(state.writes.filter(w => w.method==='DELETE').length,3);
  assert.ok(state.writes.every(w => w.owner===owner));
  const posts = state.writes.filter(w => w.method==='POST');
  assert.equal(posts.length,2);
  assert.equal(posts[0].id,posts[1].id);
  assert.ok(posts.every(w => w.conflict==='id'));
  assert.deepEqual(errors,[]);
  console.log('PASS mobile search/favorites: empty vs outage/timeout/partial, owner scope, confirms writes, preserves basket');
} finally {
  await browser?.close();
  await server.close();
}
