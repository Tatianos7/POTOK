/** Disposable integrated PostgreSQL acceptance. Never accepts a database URL. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createNativeManualFoodLabelsV1 } from '../../src/services/nativeManualFoodLabelsV1';

const modulePath = process.env.POTOK_PGLITE_MODULE;
if (!modulePath) throw new Error('Provide local PGlite with POTOK_PGLITE_MODULE');
const { PGlite } = await import(pathToFileURL(modulePath).href);
const db = await PGlite.create();
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const a = id(1), b = id(2), ml = id(5), serving = id(6), day = '2025-01-15';
const args = {labelId: ml, entryId: id(20), date: day, mealType: 'lunch', amount: '200', timeZone: 'UTC'} as const;
const actAs = (owner: string) => db.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '${owner}'`);

try {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable
    as $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
    insert into auth.users values ('${a}'), ('${b}');`);
  for (const name of ['20261203_native_manual_food_diary_v1.sql', '20261207_native_manual_food_label_reuse_v1.sql']) {
    await db.exec(await readFile(new URL('../../supabase/migration_drafts/' + name, import.meta.url), 'utf8'));
  }

  await db.exec('set role anon');
  await assert.rejects(() => db.query('select public.list_native_manual_food_labels_v1()'), {code:'42501'});
  await assert.rejects(() => db.query('select public.reuse_native_manual_food_label_v1(null,null,null,null,null,null)'), {code:'42501'});
  await actAs(a);
  await assert.rejects(() => db.query('select * from potok_native_manual_v1.label_reuse_receipts'), {code:'42501'});
  await assert.rejects(() => db.query('select public.list_native_manual_food_labels_v1(null,101)'), {code:'22023'});

  async function seed(foodId: string, entryId: string, name: string, basis: string, unit: string, calories: string) {
    await db.query('select public.save_native_manual_food_diary_v1($1,$2,$3,\'lunch\',$4,$5,$6,\'1\',$7,null,\'UTC\')',
      [foodId, entryId, day, name, basis, unit, JSON.stringify({calories, protein:'1', fat:'0', carbs:'1', fiber:null})]);
  }
  async function readDay() {
    return (await db.query('select public.read_native_manual_food_diary_day_v1($1) as data', [day])).rows[0].data;
  }
  const client = createNativeManualFoodLabelsV1({
    async rpc(name, payload) {
      try {
        const sql = name === 'list_native_manual_food_labels_v1'
          ? 'select public.list_native_manual_food_labels_v1($1,$2) as data'
          : 'select public.reuse_native_manual_food_label_v1($1,$2,$3,$4,$5,$6) as data';
        return {data: (await db.query(sql, Object.values(payload))).rows[0].data, error: null};
      } catch (issue) { return {data: null, error: issue as {code: string}}; }
    },
  });
  await seed(ml, id(10), 'Напиток А', 'PER_100_ML', 'ml', '75.5');
  await seed(serving, id(11), 'Порция А', 'PER_PORTION', 'portion', '80');
  await actAs(b);
  await seed(ml, id(10), 'Напиток Б', 'PER_100_ML', 'ml', '90');
  assert.deepEqual((await client.list()).labels.map(x => x.name), ['Напиток Б']);
  await assert.rejects(() => client.reuse({...args, labelId: serving}), {code:'P0002'});
  await client.reuse(args);
  assert.equal((await readDay()).find(x => x.id === args.entryId).totals.calories, '180.000');

  await actAs(a);
  const first = await client.list(null, 1);
  assert.equal(first.labels[0].id, ml);
  assert.equal(first.nextAfterId, ml);
  assert.deepEqual((await client.list(first.nextAfterId)).labels.map(x => [x.id,x.unit]), [[serving,'portion']]);
  assert.equal((await readDay()).some(x => x.id === args.entryId), false);
  const replies = await Promise.all([client.reuse({...args, amount:'200,000'}), client.reuse(args)]);
  assert.deepEqual(replies.map(x => x.replayed).sort(), [false,true]);
  await client.reuse({...args, entryId:id(21)});
  await client.reuse({...args, entryId:id(22), labelId:serving, amount:'0,5'});
  let rows = await readDay();
  assert.equal(rows.filter(x => x.id === args.entryId).length, 1);
  assert.deepEqual(rows.filter(x => [args.entryId,id(21),id(22)].includes(x.id)).map(x =>
    [x.id,x.unit,x.totals.calories,x.normalized_grams,x.totals.fiber]), [
      [args.entryId,'ml','151.000',null,null],[id(21),'ml','151.000',null,null],[id(22),'portion','40.000',null,null],
    ]);
  await assert.rejects(() => client.reuse({...args, amount:'201'}), {code:'23505'});
  await assert.rejects(() => client.reuse({...args, date:'2025-01-16'}), {code:'23505'});
  await assert.rejects(() => client.reuse({...args, timeZone:'Europe/London'}), {code:'23505'});
  await assert.rejects(() => client.reuse({...args, entryId:id(10), amount:'1'}), {code:'23505'});
  await assert.rejects(() => client.reuse({...args, entryId:id(23), date:'2099-01-01'}), {code:'22023'});
  await client.reuse({...args, entryId:id(23)});

  await db.query('select public.mutate_native_manual_food_diary_v1($1,$2,\'200\',\'150\')', [day,args.entryId]);
  assert.equal((await client.reuse(args)).replayed, true);
  assert.equal((await readDay()).find(x => x.id === args.entryId).amount, '150.000');
  await db.query('select public.mutate_native_manual_food_diary_v1($1,$2,\'150\',null)', [day,args.entryId]);
  assert.equal((await client.reuse(args)).replayed, true);
  rows = await readDay();
  assert.equal(rows.some(x => x.id === args.entryId), false);
  console.log('PASS native label reuse: owner-local pagination, grams remain unknown, exact calculations, replay, independent repeats, edit and delete');
} finally { await db.close(); }
