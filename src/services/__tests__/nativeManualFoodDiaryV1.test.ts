import assert from 'node:assert/strict';
import test from 'node:test';
import type { DailyMeals, MealEntry } from '../../types';
import {
  createNativeManualFoodDiaryV1,
  summarizeDiaryWithNativeRowsV1,
  type NativeManualDiaryTransportV1,
  type SaveNativeManualDiaryV1,
} from '../nativeManualFoodDiaryV1';

const owner = '22222222-2222-4222-8222-222222222222';
const foodId = '33333333-3333-4333-8333-333333333333';
const entryId = '44444444-4444-4444-8444-444444444444';
const date = '2026-12-01';
const p = { calories: '137.5', protein: '6.5', fat: '3', carbs: '10.25', fiber: null };
const input: SaveNativeManualDiaryV1 = {
  foodId, entryId, date, name: ' Напиток ', brand: ' ', mealType: 'lunch', basis: 'PER_100_ML',
  perBasis: p, quantity: { unit: 'ml', amount: '200,0' },
};
const wire = {
  id: entryId, food_id: foodId, day: date, meal_type: 'lunch', name: 'Напиток', brand: null,
  created_at: '2026-12-01T10:01:00Z', basis: 'PER_100_ML', unit: 'ml', amount: '200.000',
  per_basis: { calories: '137.500', protein: '6.500', fat: '3.000', carbs: '10.250', fiber: null },
  totals: { calories: '275.000', protein: '13.000', fat: '6.000', carbs: '20.500', fiber: null },
  normalized_grams: null, status: 'ESTIMATE', version: 1,
};

test('save and reopen keep native quantity and send no owner, computed macros or gram payload', async () => {
  const calls: unknown[] = [];
  const rpc: NativeManualDiaryTransportV1['rpc'] = async (name, args) => {
    calls.push([name, args]);
    return { data: name.startsWith('save') ? wire : [wire], error: null };
  };
  const writer = createNativeManualFoodDiaryV1({ rpc }, owner);
  const added = await writer.save(input);
  const reopened = await createNativeManualFoodDiaryV1({ rpc }, owner).readDay(date);
  assert.deepEqual(reopened, [added]);
  assert.equal(added.snapshot.normalizedGrams, null);
  assert.equal(added.snapshot.totals.fiber, null);
  assert.deepEqual(calls, [
    ['save_native_manual_food_diary_v1', {
      p_food_id: foodId, p_entry_id: entryId, p_day: date, p_meal_type: 'lunch', p_name: 'Напиток',
      p_brand: null, p_basis: 'PER_100_ML', p_unit: 'ml', p_amount: '200.000', p_per_basis: p, p_time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    }],
    ['read_native_manual_food_diary_day_v1', { p_day: date }],
  ]);
});

test('half portions reopen and legacy daily calories and known weight are not modified', async () => {
  const half = {
    ...wire, basis: 'PER_PORTION', unit: 'portion', amount: '0.500', meal_type: 'snack',
    id: '55555555-5555-4555-8555-555555555555',
    totals: { calories: '68.750', protein: '3.250', fat: '1.500', carbs: '5.125', fiber: null },
  };
  const rpc = async () => ({ data: [wire, half], error: null });
  const reader = createNativeManualFoodDiaryV1({ rpc }, owner);
  const day = await reader.readDay(date);
  const entry = {
    id: 'old', weight: 150, calories: 146.26, protein: 4.12, fat: 6.35, carbs: 10.77,
  } as MealEntry;
  const legacy: DailyMeals = { date, breakfast: [entry], lunch: [], dinner: [], snack: [], water: 0 };
  const original = JSON.stringify(legacy);
  assert.equal(summarizeDiaryWithNativeRowsV1(legacy, []).total.calories, 146.26);
  assert.equal(summarizeDiaryWithNativeRowsV1(legacy, []).total.unknownWeightCount, 0);
  const summary = summarizeDiaryWithNativeRowsV1(legacy, day);
  assert.deepEqual(summary.total, {
    calories: 490.01, protein: 20.37, fat: 13.85, carbs: 36.395, knownWeightGrams: 150, unknownWeightCount: 2,
  });
  assert.equal(summary.meals.breakfast.calories, 146.26);
  assert.equal(summary.meals.snack.carbs, 5.125);
  assert.equal(summary.meals.lunch.unknownWeightCount, 1);
  assert.equal(JSON.stringify(legacy), original);
});

test('invalid input, backend error, malformed snapshots and duplicate rows fail without fallback', async () => {
  let calls = 0;
  let data: unknown = { ...wire, normalized_grams: 200 };
  let error: { code?: string } | null = null;
  const reader = createNativeManualFoodDiaryV1({ rpc: async () => { calls++; return { data, error }; } }, owner);
  await assert.rejects(reader.save({ ...input, quantity: { unit: 'portion', amount: '1' } }), /invalid_input/);
  await assert.rejects(reader.readDay('2026-02-31'), /invalid_input/);
  assert.equal(calls, 0);
  await assert.rejects(reader.save(input), /invalid_response/);
  data = [{ ...wire, totals: { ...wire.totals, calories: '137.500' } }];
  await assert.rejects(reader.readDay(date), /invalid_response/);
  data = [wire, wire];
  await assert.rejects(reader.readDay(date), /duplicate_entry/);
  data = [{ ...wire, day: '2026-11-30' }];
  await assert.rejects(reader.readDay(date), /invalid_response/);
  error = { code: '42501' };
  await assert.rejects(reader.readDay(date), /read_failed/);
  data = { ...wire, name: 'Другой продукт' };
  error = null;
  await assert.rejects(reader.save(input), /invalid_response/);
});

test('barcode save is explicit v2, preserves leading zero and native amount on identical retry', async () => {
  const barcode = '0123456789012';
  const calls: unknown[] = [];
  let data: unknown = {...wire, barcode};
  const writer = createNativeManualFoodDiaryV1({rpc: async (method,args) => {
    calls.push([method,args]); return {data,error:null};
  }}, owner);
  await writer.save({...input, barcode});
  await writer.save({...input, barcode});
  assert.deepEqual(calls[0], calls[1]);
  const [name,args] = calls[0] as [string,Record<string,unknown>];
  assert.equal(name,'save_native_manual_food_diary_barcode_v2');
  assert.equal(args.p_barcode,barcode);
  assert.equal(args.p_unit,'ml');
  assert.equal(args.p_amount,'200.000');
  data = wire;
  await assert.rejects(writer.save({...input, barcode}), /invalid_response/);
  data = {...wire, barcode:'4006381333931'};
  await assert.rejects(writer.save({...input, barcode}), /invalid_response/);
  await assert.rejects(writer.save({...input, barcode:'0123456789013'}), /invalid_input/);
  assert.equal(calls.length, 4);
});

test('native label-only save validates exact barcode and basis without an entry, date or quantity', async () => {
  const calls: unknown[]=[];
  const barcode='0123456789012', label={id:foodId,name:'Напиток',brand:null,basis:'PER_100_ML',unit:'ml',per_basis:wire.per_basis,barcode};
  const rpc: NativeManualDiaryTransportV1['rpc']=async (name,args)=>{calls.push([name,args]);return {data:label,error:null};};
  const writer=createNativeManualFoodDiaryV1({rpc},owner);
  const payload={foodId,name:' Напиток ',brand:' ',basis:'PER_100_ML' as const,barcode,perBasis:p};
  assert.equal((await writer.saveLabel(payload)).id,foodId);
  assert.deepEqual(calls,[['save_native_manual_food_label_only_v2',{
    p_food_id:foodId,p_name:'Напиток',p_brand:null,p_basis:'PER_100_ML',p_per_basis:p,p_barcode:barcode,
  }]]);
  await assert.rejects(writer.saveLabel({...payload,barcode:'0123456789013'}),/invalid_input/);
  const forged=createNativeManualFoodDiaryV1({rpc:async()=>({data:{...label,barcode:null},error:null})},owner);
  await assert.rejects(forged.saveLabel(payload),/invalid_response/);
  const reused=createNativeManualFoodDiaryV1({rpc:async()=>({data:{...label,id:entryId},error:null})},owner);
  assert.equal((await reused.saveLabel(payload)).id,entryId);
});

test('native label-only trims surrounding whitespace without truncating Latin names', async () => {
  const snapshot={id:foodId,name:'Tart',brand:'Brand',basis:'PER_PORTION',unit:'portion',per_basis:wire.per_basis,barcode:null};
  const writer=createNativeManualFoodDiaryV1({rpc:async(name,args)=>{
    assert.equal(name,'save_native_manual_food_label_only_v2');assert.equal(args.p_name,'Tart');assert.equal(args.p_brand,'Brand');
    return {data:snapshot,error:null};
  }},owner);
  assert.equal((await writer.saveLabel({foodId,name:'  Tart\t',brand:'  Brand\n',basis:'PER_PORTION',perBasis:p})).name,'Tart');
});
