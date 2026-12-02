import test from 'node:test';
import assert from 'node:assert/strict';
import { getGoalSaveStatus, goalService, resolveStoredGoalEndDate } from '../goalService';

test('a different account cannot read or save a cached goal', async () => {
  const service = goalService as unknown as {
    getLocalSessionUserId(userId: string): Promise<string | null>;
  };
  const original = service.getLocalSessionUserId;
  service.getLocalSessionUserId = async () => null;
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let storageAccessed = false;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: () => { storageAccessed = true; return null; },
      setItem: () => { storageAccessed = true; },
    },
  });
  try {
    assert.equal(await goalService.getUserGoal('another-account'), null);
    const saved = await goalService.saveUserGoal('another-account', {
      calories: 1690, protein: 146, fat: 69, carbs: 121,
    });
    assert.equal(saved.status, 'failed');
    assert.equal(storageAccessed, false);
  } finally {
    service.getLocalSessionUserId = original;
    if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});

test('goal service rejects contradictory calories and macros before any write', async () => {
  const result = await goalService.saveUserGoal('account-a', {
    calories: 1690, protein: 146, fat: 69, carbs: 136,
  });
  assert.equal(result.status, 'failed');
});

test('goal save status returns remote success when Supabase save succeeds', () => {
  assert.equal(getGoalSaveStatus(true, true), 'success_remote');
  assert.equal(getGoalSaveStatus(true, false), 'success_remote');
});

test('goal save status returns local-only when Supabase fails and local fallback succeeds', () => {
  assert.equal(getGoalSaveStatus(false, true), 'success_local_only');
});

test('goal save status returns failed when neither Supabase nor local fallback saves', () => {
  assert.equal(getGoalSaveStatus(false, false), 'failed');
});

test('goal local fallback clears previous end date when next end date is null', () => {
  assert.equal(resolveStoredGoalEndDate(null, '2026-12-31'), undefined);
});

test('goal local fallback preserves previous end date when next end date is undefined', () => {
  assert.equal(resolveStoredGoalEndDate(undefined, '2026-12-31'), '2026-12-31');
});

test('goal local fallback stores next end date when provided', () => {
  assert.equal(resolveStoredGoalEndDate('2027-01-15', '2026-12-31'), '2027-01-15');
});
