import test from 'node:test';
import assert from 'node:assert/strict';
import { isNativeManualDiaryCompatWriter, isNativeManualDiaryCompatReader, isNativeManualDiaryDefaultAndroidReader, isNativeManualDiaryReadRpc, isNativeManualFoodStaging } from '../nativeManualFoodStaging';

test('release reader requires an explicit selected environment and exact backend', () => {
  const stage = 'https://ozidryfvhkcbtpnulakq.supabase.co';
  const production = 'https://dtsdnhbcwpbfrhcazqkb.supabase.co';
  assert.equal(isNativeManualDiaryCompatReader('staging', stage), true);
  assert.equal(isNativeManualDiaryCompatReader('production', production), true);
  for (const [mode, origin] of [[undefined, stage], [true, stage], ['production', stage], ['staging', production],
    ['staging', stage+'/'], ['production', production + '.invalid']]) {
    assert.equal(isNativeManualDiaryCompatReader(mode, origin), false);
  }
  assert.equal(isNativeManualFoodStaging('true', production), false);
});
test('ordinary production Android defaults to read-only without enabling web, Staging, or explicit-off builds', () => {
  const stage = 'https://ozidryfvhkcbtpnulakq.supabase.co';
  const production = 'https://dtsdnhbcwpbfrhcazqkb.supabase.co';
  assert.equal(isNativeManualDiaryDefaultAndroidReader(undefined, production, 'android'), true);
  assert.equal(isNativeManualDiaryCompatWriter('true', undefined, production, true), false);
  for (const [mode, origin, platform] of [
    ['', production, 'android'], ['off', production, 'android'], ['staging', production, 'android'],
    [undefined, stage, 'android'], [undefined, production + '/', 'android'],
    [undefined, production, 'web'], [undefined, production, 'ios'], [undefined, production, undefined],
  ]) assert.equal(isNativeManualDiaryDefaultAndroidReader(mode, origin, platform), false);
});

test('release reader allows only day and progress RPCs, never save, edit or copy', () => {
  for (const method of ['read_native_manual_food_diary_day_v1','read_native_manual_diary_progress_v1']) {
    assert.equal(isNativeManualDiaryReadRpc(method), true);
  }
  for (const method of ['save_native_manual_food_diary_v1','mutate_native_manual_food_diary_v1',
    'copy_native_manual_food_diary_v1','copy_mixed_food_diary_v1','other']) {
    assert.equal(isNativeManualDiaryReadRpc(method), false);
  }
});


test('Android writes require the exact production reader, writer opt-in and native runtime', () => {
  const stage = 'https://ozidryfvhkcbtpnulakq.supabase.co';
  const production = 'https://dtsdnhbcwpbfrhcazqkb.supabase.co';
  assert.equal(isNativeManualDiaryCompatWriter('true', 'production', production, true), true);
  assert.equal(isNativeManualDiaryCompatWriter(undefined, 'production', production, true), false);
  assert.equal(isNativeManualDiaryCompatWriter('true', 'staging', stage, true), false);
  assert.equal(isNativeManualDiaryCompatWriter('true', 'production', stage, true), false);
  assert.equal(isNativeManualDiaryCompatWriter('true', 'production', production, false), false);
});
