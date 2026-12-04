import { gramLedgerFixture } from './native-manual-food-diary-v1.fixture.mjs';
/** Disposable integrated PostgreSQL acceptance. Never accepts a database URL. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { collectNativeProgressDays } from '../../src/services/nativeManualDiaryProgressV1';
import { aggregateNutritionProgress } from '../../src/services/progressNutritionService';
import type { DailyMeals, MealEntry } from '../../src/types/index';
import {
  createNativeManualFoodDiaryV1, summarizeDiaryWithNativeRowsV1,
  type SaveNativeManualDiaryV1, type NativeManualDiaryTransportV1,
} from '../../src/services/nativeManualFoodDiaryV1';

const modulePath = process.env.POTOK_PGLITE_MODULE;
if (!modulePath) throw new Error('Provide the local @electric-sql/pglite module in POTOK_PGLITE_MODULE');
const { PGlite } = await import(pathToFileURL(modulePath).href);
const db = await PGlite.create(); // in-memory PostgreSQL only

const owner = '22222222-2222-4222-8222-222222222222';
const second = '66666666-6666-4666-8666-666666666666';
const v = '33333333-3333-4333-8333-333333333333';
const s = '77777777-7777-4777-8777-777777777777';
const day = '2025-01-15';
const args: SaveNativeManualDiaryV1 = {
  entryId: '44444444-4444-4444-8444-444444444444', foodId: v,
  name: 'Напиток', date: day, mealType: 'lunch', basis: 'PER_100_ML',
  perBasis: { calories: '137.5', protein: '6.5', fat: '3', carbs: '10.25', fiber: null },
  quantity: { unit: 'ml', amount: '200,0' },
};
const half: SaveNativeManualDiaryV1 = {
  ...args, entryId: '55555555-5555-4555-8555-555555555555', foodId: s,
  name: 'Полпорции', mealType: 'snack', basis: 'PER_PORTION',
  quantity: { unit: 'portion', amount: '0,5' },
};
const legacy: DailyMeals = {
  date: day, lunch: [], dinner: [], snack: [], water: 0,
  breakfast: [{ id: 'existing', weight: 150, calories: 146.26, protein: 4.12, fat: 6.35, carbs: 10.77 } as MealEntry],
};

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key);

    create function auth.uid() returns uuid language sql stable
      as $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
    insert into auth.users values ('${owner}'), ('${second}');
  `);
  const root = new URL('../../supabase/migration_drafts/20261203_native_manual_food_diary_v1.sql', import.meta.url);
  await db.exec(gramLedgerFixture);
  await db.exec(await readFile(root, 'utf8'));
  await db.exec(await readFile(new URL('20261204_native_manual_diary_progress_v1.sql', root), 'utf8'));
  await db.exec(await readFile(new URL('20261204_native_manual_food_diary_copy_v1.sql', root), 'utf8'));
  await db.exec(await readFile(new URL('20261204_mixed_food_diary_copy_v1.sql', root), 'utf8'));
  const progress = (from = day, to = day) => collectNativeProgressDays(from, to, async (pFrom,pTo) =>
    (await db.query('select public.read_native_manual_diary_progress_v1($1::date,$2::date) as data',[pFrom,pTo])).rows[0].data);
  await db.exec('set role anon');
  await assert.rejects(progress(), { code:'42501' });
  await db.exec('reset role');
  const rpc: NativeManualDiaryTransportV1['rpc'] = async (name, p) => {
    try {
      if (name === 'save_native_manual_food_diary_v1') {
        const { rows } = await db.query(
          'select public.save_native_manual_food_diary_v1($1::uuid, $2::uuid, $3::date, $4::text, $5::text, $6::text, $7::text, $8::text, $9::jsonb, $10::text, $11::text) as data',
          [p.p_food_id, p.p_entry_id, p.p_day, p.p_meal_type, p.p_name, p.p_basis, p.p_unit,
            p.p_amount, JSON.stringify(p.p_per_basis), p.p_brand, p.p_time_zone],
        );
        return { data: rows[0].data, error: null };
      }
      if (name === 'mutate_native_manual_food_diary_v1') {
        const { rows } = await db.query(
          'select public.mutate_native_manual_food_diary_v1($1::date, $2::uuid, $3::text, $4::text) as data',
          [p.p_day, p.p_entry_id, p.p_expected_amount, p.p_amount],
        );
        return { data: rows[0].data, error: null };
      }
      if (name !== 'read_native_manual_food_diary_day_v1') throw Error('Unexpected RPC');
      const { rows } = await db.query('select public.read_native_manual_food_diary_day_v1($1::date) as data', [p.p_day]);
      return { data: rows[0].data, error: null };
    } catch (error) {
      return { data: null, error: error as { code?: string } };
    }
  };

  const authenticate = async (user: string) => {
    await db.exec('set role authenticated');
    await db.query("select set_config('request.jwt.claim.sub', $1::text, false)", [user]);
    return createNativeManualFoodDiaryV1({ rpc }, user);
  };
  const writer = await authenticate(owner);
  const added = await writer.save(args);
  assert.equal(added.snapshot.normalizedGrams, null);
  const replay = await writer.save({ ...args, quantity: { unit: 'ml', amount: '200.000' } });
  assert.deepEqual(replay, added);
  const halfServing = await writer.save(half);
  assert.equal(halfServing.snapshot.amount, '0.500');
  const nativeDays = await progress('2025-01-09', day);
  assert.deepEqual(nativeDays,[{date:day,entryCount:2,calories:343.75,protein:16.25,fat:7.5,carbs:25.625}]);
  const legacyRows = [{
    id:'existing',user_id:owner,date:day,canonical_food_id:'old-food',product_name:'Старая запись',
    weight:150,calories:146.26,protein:4.12,fat:6.35,carbs:10.77,idempotency_key:'existing-key',
  }];
  const nutrition = aggregateNutritionProgress(legacyRows,new Map(),day,'week',null,nativeDays);
  assert.equal(nutrition.total.calories,490);
  assert.equal(nutrition.coverage?.included_native_count,2);
  assert.equal(nutrition.topFoods?.[0]?.total_weight_g,150);
  const before = JSON.stringify(legacy);
  const reopened = await (await authenticate(owner)).readDay(day);
  assert.equal(reopened.length, 2);
  assert.deepEqual(reopened.find((r) => r.id === added.id), added);
  assert.deepEqual(reopened.find((r) => r.id === halfServing.id), halfServing);
  assert.deepEqual(summarizeDiaryWithNativeRowsV1(legacy, reopened).total, {
    calories: 490.01, protein: 20.37, fat: 13.85, carbs: 36.395, knownWeightGrams: 150, unknownWeightCount: 2,
  });
  assert.equal(JSON.stringify(legacy), before);
  await assert.rejects(writer.save({ ...args, quantity: { unit: 'ml', amount: '210' } }), { code: '23505' });
  assert.equal((await writer.readDay(day)).length, 2);
  const edited = await writer.changeAmount(added, '150');
  assert.equal(edited.snapshot.totals.calories, '206.250');
  assert.deepEqual(await writer.changeAmount(added, '150'), edited);
  await assert.rejects(writer.changeAmount(added, '100'), { code: '40001' });
  assert.equal(summarizeDiaryWithNativeRowsV1(legacy, await writer.readDay(day)).total.calories, 421.26);
  await writer.remove(edited);
  await writer.remove(edited);
  assert.deepEqual(await writer.readDay(day), [halfServing]);
  assert.equal((await progress())[0].calories,68.75);
  await assert.rejects(writer.save(args), { code: '23505' });
  const another = await authenticate(second);
  assert.deepEqual(await another.readDay(day), []);
  assert.deepEqual(await progress(), []);
  await assert.rejects(another.changeAmount({...halfServing, snapshot: {...halfServing.snapshot, ownerId: second}}, '1'), { code: 'P0002' });
  // SQL assertions run under their own temporary accounts and transaction.
  await db.exec('reset role');
  await db.exec(await readFile(new URL('20261203_native_manual_food_diary_v1.acceptance.sql', root), 'utf8'));
  await db.exec(await readFile(new URL('20261204_native_manual_food_diary_copy_v1.acceptance.sql', root), 'utf8'));
  await db.exec(await readFile(new URL('20261204_mixed_food_diary_copy_v1.acceptance.sql', root), 'utf8'));
  console.log('PASS: native diary save, exact replay, readback, mixed totals, edit, delete and account isolation in disposable PostgreSQL');
} finally {
  await db.close();
}
