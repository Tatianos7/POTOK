import assert from 'node:assert/strict';
import test from 'node:test';
import { acknowledgeLegacyPinAfterEmail, beginPinEmailRecovery, clearPinLock, clearPinSessionUnlocked, getPinRequirement, isPinLockEnabled, isPinSessionUnlocked, setupPinLock, unlockPinSession } from '../pinLockService';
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
    const current = () => true;
    await setupPinLock('a','2222',current);
    assert.equal(isPinSessionUnlocked('a'), true);
    assert.equal(isPinSessionUnlocked('b'), false);
    assert.equal(getPinRequirement('b'), 'none');
    const old = beginPinEmailRecovery('a')!;
    assert.equal(old('b'), false);
    assert.equal(await unlockPinSession('a','2222',current), true);
    await setupPinLock('a','3333',current);
    assert.equal(old('a'), false);
    assert.equal(await unlockPinSession('a','3333',current), true);
    const recovery = beginPinEmailRecovery('a')!;
    assert.equal(recovery('a'), true);
    assert.equal(isPinLockEnabled('a'), false);
    assert.equal(isPinSessionUnlocked('a'), false);
    assert.equal(recovery('a'), false);
    await setupPinLock('a','1234', current);
    await setupPinLock('b','4321', current);
    clearPinSessionUnlocked();
    assert.equal(await unlockPinSession('b','1234',current),false);
    assert.equal(await unlockPinSession('a','1234',() => false),false);
    clearPinLock('b');
    assert.equal(getPinRequirement('a'),'pin');
    assert.equal(getPinRequirement('b'),'none');

    const legacy = values.get('pin_lock_v2_a')!;
    values.set('pin_lock_v1', legacy);
    values.delete('pin_lock_v2_a');
    assert.equal(getPinRequirement('a'),'email');
    assert.equal(getPinRequirement('b'),'email');
    assert.equal(await unlockPinSession('a','1234',current),false);
    const migration = beginPinEmailRecovery('a')!;
    assert.equal(migration('b'),false);
    assert.equal(migration('a'),true);
    assert.equal(getPinRequirement('a'),'none');
    assert.equal(getPinRequirement('b'),'email');
    assert.equal(values.get('pin_lock_v1'),legacy);
    acknowledgeLegacyPinAfterEmail('b');
    assert.equal(getPinRequirement('b'),'none');
    values.set('pin_lock_v1', JSON.stringify({ ...JSON.parse(legacy), salt: 'new-legacy-record' }));
    assert.equal(getPinRequirement('a'),'email');
    assert.equal(getPinRequirement('b'),'email');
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

test('owner-bound legacy PIN upgrades after success; five wrong attempts persist and require waiting or email recovery', async () => {
  const values = new Map<string, string>();
  const store = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key,value); },
    removeItem: (key: string) => { values.delete(key); },
  };
  const oldLocal = Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  const oldSession = Object.getOwnPropertyDescriptor(globalThis,'sessionStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:store});
  Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:store});
  try {
    const { getPinRetryAfterSeconds } = await import('../pinLockService');
    const salt = 'legacy-salt';
    const hash = Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('1234'+salt))).toString('hex');
    values.set('pin_lock_v2_a',JSON.stringify({salt,hash,createdAt:'2026-01-01'}));
    assert.equal(await unlockPinSession('a','0000',()=>true),false);
    assert.equal(JSON.parse(values.get('pin_lock_v2_a')!).version,undefined);
    assert.equal(await unlockPinSession('a','1234',()=>true),true);
    assert.equal(JSON.parse(values.get('pin_lock_v2_a')!).version,3);
    assert.notEqual(JSON.parse(values.get('pin_lock_v2_a')!).salt,salt);
    clearPinSessionUnlocked();
    for(let i=0;i<5;i++) assert.equal(await unlockPinSession('a','0000',()=>true),false);
    const persisted = JSON.parse(values.get('pin_attempts_v3_a')!);
    assert.equal(persisted.failed,5);
    assert.ok(getPinRetryAfterSeconds('a')>0);
    clearPinSessionUnlocked(); // same persisted counter after lock/reload
    assert.equal(await unlockPinSession('a','1234',()=>true),false);
    assert.equal(JSON.parse(values.get('pin_attempts_v3_a')!).failed,5);
    assert.equal(getPinRetryAfterSeconds('a',persisted.blockedUntil),0);
    await setupPinLock('b','9999',()=>true);
    assert.equal(await unlockPinSession('b','9999',()=>true),true);
    assert.ok(getPinRetryAfterSeconds('a')>0);
    const recover = beginPinEmailRecovery('a')!;
    assert.equal(recover('b'),false);
    assert.equal(recover('a'),true);
    assert.equal(values.get('pin_attempts_v3_a'),undefined);
  } finally {
    if(oldLocal) Object.defineProperty(globalThis,'localStorage',oldLocal); else Reflect.deleteProperty(globalThis,'localStorage');
    if(oldSession) Object.defineProperty(globalThis,'sessionStorage',oldSession); else Reflect.deleteProperty(globalThis,'sessionStorage');
  }
});
