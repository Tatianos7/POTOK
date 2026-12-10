import test from 'node:test';
import assert from 'node:assert/strict';
import {
  acknowledgeCoachWrite, bindCoachPreferencesAccount, getActiveCoachSettings, getActiveVoiceSettings,
  getCoachWriteRevision, parseCoachSettings, readConfirmedCoachSettings,
} from '../accountCoachPreferences';
import { currentProfileDate, parseProfileBirthDate } from '../../utils/profileBirthDate';

test('coach runtime ignores legacy global or optimistically written cache on a shared device', () => {
  const values = new Map([
    ['potok_coach_settings', JSON.stringify({ coach_enabled: true, coach_mode: 'support' })],
    ['potok_coach_settings_account-b', JSON.stringify({ coach_enabled: true, coach_mode: 'risk_only' })],
    ['potok_voice_settings', JSON.stringify({ enabled: true, mode: 'always', style: 'calm', intensity: 'soft' })],
  ]);
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    },
  });
  try {
    bindCoachPreferencesAccount('account-a');
    acknowledgeCoachWrite('account-a', { coach_enabled: true, coach_mode: 'on_request' });
    assert.equal(getActiveCoachSettings().coach_mode, 'on_request');
    assert.equal(getCoachWriteRevision('account-a'), 1);
    bindCoachPreferencesAccount('account-b');
    assert.deepEqual(getActiveCoachSettings(), { coach_enabled: false, coach_mode: 'off' });
    assert.equal(getActiveVoiceSettings().enabled, false);
    assert.equal(readConfirmedCoachSettings('account-b'), null);
    assert.equal(getCoachWriteRevision('account-b'), 0);
    bindCoachPreferencesAccount('account-a');
    assert.equal(getActiveCoachSettings().coach_mode, 'on_request');
    bindCoachPreferencesAccount(null);
    assert.equal(getActiveCoachSettings().coach_enabled, false);
  } finally { bindCoachPreferencesAccount(null); Reflect.deleteProperty(globalThis, 'localStorage'); }
});

test('coach settings validate shape and do not re-enable an off mode', () => {
  assert.deepEqual(parseCoachSettings({ coach_enabled: true, coach_mode: 'off' }), { coach_enabled: false, coach_mode: 'off' });
  assert.equal(parseCoachSettings({ coach_enabled: true, coach_mode: 'bad' }), null);
  assert.equal(parseCoachSettings({ coach_enabled: 'false', coach_mode: 'support' }), null);
});

test('profile birthdays use calendar dates, reject future and impossible values', () => {
  const today = new Date(2026, 11, 10, 23, 45);
  assert.equal(currentProfileDate(today), '2026-12-10');
  assert.deepEqual(parseProfileBirthDate('2000-12-10', today), { age: 26 });
  assert.deepEqual(parseProfileBirthDate('2000-12-11', today), { age: 25 });
  assert.equal(parseProfileBirthDate('2099-01-01', today), null);
  assert.equal(parseProfileBirthDate('1900-02-29', today), null);
  assert.equal(parseProfileBirthDate('2026-02-31', today), null);
  assert.equal(parseProfileBirthDate('0000-01-01', today), null);
});
