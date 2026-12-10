import assert from 'node:assert/strict';
import test from 'node:test';
import { beginPinEmailRecovery, isPinLockEnabled, isPinSessionUnlocked, markPinOfferSkipped, setupPinLock, verifyPinLock } from '../pinLockService';
import { getGoalTypeLabel } from '../progressHubService';
import { EMAIL_OTP_COOLDOWN_KEY, readEmailOtpCooldownUntil, remainingEmailOtpSeconds } from '../../utils/emailOtpCooldown';

test('PIN recovery is one-time, requires the same confirmed account, and cannot reset a changed PIN', async () => {
  const values = new Map<string, string>();
  const entries = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
  const oldLocal = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const oldSession = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: entries });
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: entries });
  try {
    assert.equal(beginPinEmailRecovery('a'), null);
    await setupPinLock('2222');
    markPinOfferSkipped();
    const old = beginPinEmailRecovery('a')!;
    assert.equal(old('b'), false);
    assert.equal(await verifyPinLock('2222'), true);
    await setupPinLock('3333');
    assert.equal(old('a'), false);
    assert.equal(await verifyPinLock('3333'), true);
    const recovery = beginPinEmailRecovery('a')!;
    assert.equal(recovery('a'), true);
    assert.equal(isPinLockEnabled(), false);
    assert.equal(isPinSessionUnlocked(), false);
    assert.equal(recovery('a'), false);
  } finally {
    if (oldLocal) Object.defineProperty(globalThis, 'localStorage', oldLocal);
    else Reflect.deleteProperty(globalThis, 'localStorage');
    if (oldSession) Object.defineProperty(globalThis, 'sessionStorage', oldSession);
    else Reflect.deleteProperty(globalThis, 'sessionStorage');
  }
});

test('OTP cooldown reads the deadline without resetting it on mount', () => {
  const raw = new Map([[EMAIL_OTP_COOLDOWN_KEY, '1060000']]);
  const storage = { getItem: (key: string) => raw.get(key) ?? null };
  assert.equal(remainingEmailOtpSeconds(readEmailOtpCooldownUntil(storage), 1001000), 59);
  assert.equal(remainingEmailOtpSeconds(readEmailOtpCooldownUntil(storage), 1002000), 58);
  assert.equal(remainingEmailOtpSeconds(readEmailOtpCooldownUntil(storage), 1060001), 0);
});

test('Progress recognizes published and legacy goal names without fabricating a missing goal', () => {
  for (const [input, expected] of [['weight-loss', 'Похудение'], ['Похудение', 'Похудение'],
    ['maintain', 'Поддержка формы'], ['Поддержание формы', 'Поддержка формы'],
    ['gain', 'Набор массы'], [' Набор массы ', 'Набор массы']]) {
    assert.equal(getGoalTypeLabel(input), expected);
  }
  assert.equal(getGoalTypeLabel(undefined), null);
  assert.equal(getGoalTypeLabel('unknown'), null);
});
