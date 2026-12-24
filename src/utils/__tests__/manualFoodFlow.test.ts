import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDiaryReturnNavigationState, parseManualPortionGrams, saveManualFoodDiaryPortion, saveManualFoodPersonalProduct } from '../manualFoodFlow';
import { restoreSavedDiaryPortion } from '../foodMeasurementPresets';
import type { Food } from '../../types';

test('manual food create flow builds diary navigation state with selectedDate', () => {
  assert.deepEqual(buildDiaryReturnNavigationState('2026-03-24'), { selectedDate: '2026-03-24' });
});

test('manual portion preserves decimal grams and rejects invalid weights rather than substituting 100', () => {
  assert.equal(parseManualPortionGrams(' 12,5 '), 12.5);
  assert.equal(parseManualPortionGrams('42.25'), 42.25);
  for (const raw of ['', '0', '-10', '1e3', '1.234', '15 мл', 'Infinity', '1000000']) {
    assert.equal(parseManualPortionGrams(raw), null, raw);
  }
});

test('manual submission reuses the same food creation ID and diary key on a partial failure', async () => {
  const operation = { requestId: 'request-1', userId: 'owner', date: '2026-03-24',
    mealType: 'snack' as const, grams: 12.5,
    foodData: { name: 'Мой батончик', unit: 'g', calories: 400, protein: 10, fat: 16, carbs: 26 },
  };
  const food: Food = { ...operation.foodData, id: 'request-1', source: 'user',
    canonical_food_id: 'request-1', createdAt: '', updatedAt: '',
  };
  let adds = 0;
  let creates = 0;
  const deps: Parameters<typeof saveManualFoodDiaryPortion>[1] = {
    create: async (owner, data, requestId) => {
      creates++;
      assert.equal(owner, 'owner');
      assert.deepEqual(data, operation.foodData);
      assert.equal(requestId, 'request-1');
      return food;
    },
    add: async (owner, date, mealType, entry) => {
      assert.deepEqual([owner, date, mealType], ['owner', '2026-03-24', 'snack']);
      assert.deepEqual([entry.foodId, entry.weight, entry.displayUnit, entry.displayAmount, entry.calories, entry.protein, entry.fat, entry.carbs],
        ['request-1', 12.5, 'г', 12.5, 50, 1.25, 2, 3.25]);
      if (++adds === 1) throw new Error('offline');
    },
  };
  await assert.rejects(saveManualFoodDiaryPortion(operation, deps), /offline/);
  assert.equal(await saveManualFoodDiaryPortion(operation, deps), food);
  assert.equal(creates, 2);
  assert.equal(adds, 2);
});

test('when a historical display unit is unavailable the editor restores saved grams, not its raw amount', () => {
  assert.deepEqual(restoreSavedDiaryPortion(250, 1, 'порция', ['г']), { amount: 250, unit: 'г' });
  assert.deepEqual(restoreSavedDiaryPortion(42.25, 42.25, 'г', ['г']), { amount: 42.25, unit: 'г' });
  assert.deepEqual(restoreSavedDiaryPortion(250, 250, 'мл', ['г', 'мл']), { amount: 250, unit: 'мл' });
  assert.deepEqual(restoreSavedDiaryPortion(250, undefined, 'мл', ['г', 'мл']), { amount: 250, unit: 'г' });
});

test('personal-only gram save has no portion or diary mutation and reuses the same create request', async () => {
  const operation = { requestId: 'request-1', userId: 'owner', date: '2026-03-24', mealType: 'snack' as const,
    foodData: { name: 'Мой батончик', barcode: '0123456789012', unit: 'g', calories: 400, protein: 10, fat: 16, carbs: 26 },
  };
  const food: Food = { ...operation.foodData, id: 'request-1', source: 'user',
    canonical_food_id: 'request-1', createdAt: '', updatedAt: '',
  };
  let creates = 0, adds = 0;
  const deps = { create: async (owner: string, data: Parameters<Parameters<typeof saveManualFoodPersonalProduct>[1]['create']>[1], requestId: string) => {
    assert.equal(owner, 'owner'); assert.deepEqual(data, operation.foodData); assert.equal(requestId, 'request-1');
    if (++creates === 1) throw Error('lost receipt');
    return food;
  }, add: () => { adds++; } };
  await assert.rejects(saveManualFoodPersonalProduct(operation, deps), /lost receipt/);
  assert.equal(await saveManualFoodPersonalProduct(operation, deps), food);
  assert.equal(creates, 2); assert.equal(adds, 0);
});
