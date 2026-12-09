import test from 'node:test';
import assert from 'node:assert/strict';
import { clearGoalEditDraft, readGoalEditDraft, storeGoalEditDraft } from '../goalEditDraft';

test('a submitted draft survives reopening, is account-scoped and does not replace the goal cache', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage = new Map([['goal_owner-a', '{"calories":"2000"}']]);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  } });
  try {
    const values = { calories: '1920', proteins: '120', fats: '60', carbs: '225' };
    const attempt = storeGoalEditDraft('owner-a', values)!;
    assert.ok(attempt);
    assert.deepEqual(readGoalEditDraft('owner-a')?.values, values);
    assert.equal(readGoalEditDraft('owner-b'), null);
    assert.equal(storage.get('goal_owner-a'), '{"calories":"2000"}');

    const replacement = storeGoalEditDraft('owner-a', { ...values, calories: '1921' })!;
    clearGoalEditDraft('owner-a', attempt);
    assert.equal(readGoalEditDraft('owner-a')?.attempt, replacement);
    clearGoalEditDraft('owner-a', replacement);
    assert.equal(readGoalEditDraft('owner-a'), null);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});
