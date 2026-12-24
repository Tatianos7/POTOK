import test from 'node:test';
import assert from 'node:assert/strict';
import { findManualBarcodePending, clearManualFoodPending, readManualFoodPending, writeManualFoodPending, type PendingManualFood } from '../manualFoodPending';

const owner = '61000000-6100-4000-8000-610000000001';
const scope = { owner, variant: 'custom' as const, date: '2026-12-05', initialMeal: 'lunch' };
const requestId = '61000000-6100-4000-8000-610000000002';
const epoch = 1828000000000;
const gram: PendingManualFood = { kind: 'grams', favorite: false, input: {
  requestId, userId: owner, grams: 42.24, date: scope.date, mealType: 'snack',
  foodData: { name: 'Пробный продукт', brand: '', unit: 'g', barcode: null, photo: null, fiber: null,
    calories: 400, protein: 10, fat: 16, carbs: 26 },
} };
const native: PendingManualFood = { kind: 'native', owner, input: {
  foodId: requestId, entryId: '61000000-6100-4000-8000-610000000003', date: scope.date, mealType: 'lunch',
  name: 'Пробная порция', brand: null, basis: 'PER_PORTION',
  quantity: { unit: 'portion', amount: '0,5' }, perBasis: { calories: '80', protein: '2', fat: '3', carbs: '4', fiber: null },
} };
const backend = () => {
  const values = new Map<string,string>();
  const storage = {
    getItem: (key:string) => values.get(key) ?? null,
    setItem: (key:string, value:string) => values.set(key, value),
    removeItem: (key:string) => values.delete(key),
  };
  return { values, storage };
};

test('a submitted gram payload resumes its exact request, amount, and changed destination', () => {
  const { storage } = backend();
  assert.equal(readManualFoodPending(storage, scope, epoch), null);
  writeManualFoodPending(storage, scope, gram, epoch);
  assert.deepEqual(readManualFoodPending(storage, scope, epoch + 10), gram);
  assert.equal(readManualFoodPending(storage, { ...scope, owner: requestId }, epoch + 10), null);
  assert.equal(readManualFoodPending(storage, { ...scope, date: '2026-12-06' }, epoch + 10), null);
  assert.equal(readManualFoodPending(storage, { ...scope, initialMeal: 'dinner' }, epoch + 10), null);
  assert.equal(readManualFoodPending(storage, { ...scope, variant: 'brand' }, epoch + 10), null);
  clearManualFoodPending(storage, scope, owner);
  assert.deepEqual(readManualFoodPending(storage, scope, epoch + 10), gram);
  clearManualFoodPending(storage, scope, requestId);
  assert.equal(readManualFoodPending(storage, scope, epoch + 10), null);
});

test('native label and unit survive reload; corrupt intent and expired replay do not restore', () => {
  const { storage, values } = backend();
  writeManualFoodPending(storage, scope, native, epoch);
  const aDay = 86400000;
  assert.deepEqual(readManualFoodPending(storage, scope, epoch + 500), native);
  writeManualFoodPending(storage, scope, native, epoch + aDay - 100);
  assert.equal(readManualFoodPending(storage, scope, epoch + aDay + 1), null);
  const key = [...values.keys()][0];
  const bad = JSON.parse(values.get(key)!);
  bad.pending.input.quantity.unit = 'ml';
  values.set(key, JSON.stringify(bad));
  assert.equal(readManualFoodPending(storage, scope, epoch + 500), null);
  values.set(key, '{');
  assert.equal(readManualFoodPending(storage, scope, epoch + 500), null);
});

test('EAN-13 is preserved exactly across a retry, isolated by barcode and owner', () => {
  const { storage } = backend();
  const barcode='4006381333931';
  const barcodeScope={...scope,barcode};
  const item: PendingManualFood={...gram,input:{...(gram as Extract<PendingManualFood,{kind:'grams'}>).input,
    foodData:{...(gram as Extract<PendingManualFood,{kind:'grams'}>).input.foodData,barcode}}};
  writeManualFoodPending(storage,barcodeScope,item,epoch);
  assert.deepEqual(readManualFoodPending(storage,barcodeScope,epoch+1),item);
  assert.equal(readManualFoodPending(storage,scope,epoch+1),null);
  assert.equal(readManualFoodPending(storage,{...barcodeScope,barcode:'0123456789012'},epoch+1),null);
  assert.equal(readManualFoodPending(storage,{...barcodeScope,owner:requestId},epoch+1),null);
});

test('native portion pending retains exact barcode and rejects missing or foreign scope', () => {
  const {storage,values}=backend();
  const barcode='0123456789012';
  const barcodeScope={...scope,barcode};
  const item: PendingManualFood={...native,input:{...(native as Extract<PendingManualFood,{kind:'native'}>).input,barcode}};
  writeManualFoodPending(storage,barcodeScope,item,epoch);
  assert.deepEqual(readManualFoodPending(storage,barcodeScope,epoch+1),item);
  assert.equal(readManualFoodPending(storage,scope,epoch+1),null);
  assert.equal(readManualFoodPending(storage,{...barcodeScope,owner:requestId},epoch+1),null);
  assert.equal(readManualFoodPending(storage,{...barcodeScope,date:'2026-12-06'},epoch+1),null);
  const key=[...values.keys()][0];
  const tampered=JSON.parse(values.get(key)!);
  delete tampered.pending.input.barcode;
  values.set(key,JSON.stringify(tampered));
  assert.equal(readManualFoodPending(storage,barcodeScope,epoch+1),null);
});

test('barcode lookup resumes original pending create scope before a second add',()=>{
 const {storage}=backend();
 const barcode='0123456789012';
 const item: PendingManualFood={...native,input:{...(native as Extract<PendingManualFood,{kind:'native'}>).input,barcode}};
 const original={...scope,barcode,initialMeal:'dinner'};
 writeManualFoodPending(storage,original,item,epoch);
 assert.deepEqual(findManualBarcodePending(storage,owner,scope.date,barcode,epoch+1),original);
 assert.equal(findManualBarcodePending(storage,requestId,scope.date,barcode,epoch+1),null);
 writeManualFoodPending(storage,{...original,initialMeal:'snack'},item,epoch);
 assert.throws(()=>findManualBarcodePending(storage,owner,scope.date,barcode,epoch+1),/pending_ambiguous/);
});

test('personal gram pending resumes only the product, never gains a diary amount', () => {
  const { storage, values } = backend();
  const { grams, ...input } = gram.input;
  const item: PendingManualFood = { kind: 'grams_personal', input, favorite: false };
  writeManualFoodPending(storage, scope, item, epoch);
  assert.deepEqual(readManualFoodPending(storage, scope, epoch+1), item);
  const k=[...values.keys()][0]; const raw=JSON.parse(values.get(k)!);
  raw.pending.input.grams=100;
  values.set(k,JSON.stringify(raw));
  assert.equal(readManualFoodPending(storage, scope, epoch+1), null);
  clearManualFoodPending(storage, scope, requestId);
  assert.equal(values.size,0);
});

test('native label-only pending has no entry or quantity and preserves owner, basis and barcode', () => {
  const {storage,values}=backend();
  const {entryId,quantity,...input}=native.input;
  const barcode='0123456789012', barcodeScope={...scope,barcode};
  const item: PendingManualFood = { kind:'native_personal',owner,input:{...input,barcode} };
  writeManualFoodPending(storage,barcodeScope,item,epoch);
  assert.deepEqual(readManualFoodPending(storage,barcodeScope,epoch+1),item);
  assert.deepEqual(findManualBarcodePending(storage,owner,scope.date,barcode,epoch+1),barcodeScope);
  assert.equal(readManualFoodPending(storage,{...barcodeScope,owner:requestId},epoch+1),null);
  const k=[...values.keys()][0], raw=JSON.parse(values.get(k)!);
  raw.pending.input.entryId=entryId;
  values.set(k,JSON.stringify(raw));
  assert.equal(readManualFoodPending(storage,barcodeScope,epoch+1),null);
  clearManualFoodPending(storage,barcodeScope,requestId);
  assert.equal(values.size,0);
});
