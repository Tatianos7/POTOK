import test from 'node:test';
import assert from 'node:assert/strict';
import { bindPrivateDeviceAccount, canAccessPrivateDeviceCache, hasPossiblyUnsyncedDeviceWork } from '../privateDeviceCache';
import { exerciseService } from '../exerciseService';

const A = 'a4a00000-0000-4000-8000-000000000001';
const B = 'a4a00000-0000-4000-8000-000000000002';
const mock = () => {
  const values = new Map<string, string>();
  const result = {
    get length() { return values.size; },
    key: (i: number) => [...values.keys()][i] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
    clear: () => { values.clear(); },
  };
  return result;
};
test('shared browser: switch isolates prior user, removes mirrored records, keeps uncertain offline drafts', () => {
  const local = mock(), tab = mock();
  bindPrivateDeviceAccount(A, undefined, [local, tab]);
  local.setItem('profile_cache_v1_'+A, '{"name":"private"}');
  local.setItem('potok_measurement_history_'+A, '["private"]');
  local.setItem('potok_user_avatar_'+A, 'private');
  local.setItem('potok_progress_dashboard_summary_'+A+'_2026-01-01_2026-01-02', 'private');
  local.setItem('potok_daily_meals_'+A, '{"day":"possibly unsynced"}');
  local.setItem('profile_pending_v1_'+A, '{"patch":"unsynced"}');
  local.setItem('potok_photo_legacy_cleanup_'+A, '[{"day":"2026-01-01"}]');
  local.setItem('profile_cache_v1_'+B, '{"name":"next"}');
  local.setItem('potok_theme', 'dark');
  local.setItem('pin_lock_v2_'+A, 'retained PIN enrollment');
  local.setItem('potok_products_russia_v1', 'catalog');
  local.setItem('exercises_category', JSON.stringify([{id:'public',is_custom:false}, {id:'private',is_custom:true,created_by_user_id:A}]));
  tab.setItem('potok:workout-add:v1:'+A+':2026-01-01', '{"draft":"pending"}');
  assert.equal(hasPossiblyUnsyncedDeviceWork(A,[local,tab]),true);
  bindPrivateDeviceAccount(B, undefined, [local, tab]);
  assert.equal(canAccessPrivateDeviceCache(A),false);
  assert.equal(canAccessPrivateDeviceCache(B),true);
  for (const key of ['profile_cache_v1_', 'potok_measurement_history_', 'potok_user_avatar_']) assert.equal(local.getItem(key+A),null);
  assert.equal(local.getItem('potok_progress_dashboard_summary_'+A+'_2026-01-01_2026-01-02'),null);
  assert.notEqual(local.getItem('potok_daily_meals_'+A),null);
  assert.notEqual(local.getItem('profile_pending_v1_'+A),null);
  assert.notEqual(tab.getItem('potok:workout-add:v1:'+A+':2026-01-01'),null);
  assert.notEqual(local.getItem('potok_photo_legacy_cleanup_'+A),null);
  assert.notEqual(local.getItem('profile_cache_v1_'+B),null);
  assert.equal(local.getItem('potok_theme'),'dark');
  assert.equal(local.getItem('pin_lock_v2_'+A),'retained PIN enrollment');
  assert.equal(local.getItem('potok_products_russia_v1'),'catalog');
  assert.deepEqual(JSON.parse(local.getItem('exercises_category')!), [{id:'public',is_custom:false}]);
  // Explicit discard after returning to A never clears another user's pending data.
  local.setItem('profile_pending_v1_'+B, 'keep');
  bindPrivateDeviceAccount(A, undefined, [local,tab]);
  bindPrivateDeviceAccount(null,A,[local,tab]);
  assert.equal(local.getItem('potok_daily_meals_'+A),null);
  assert.equal(local.getItem('profile_pending_v1_'+A),null);
  assert.equal(tab.getItem('potok:workout-add:v1:'+A+':2026-01-01'),null);
  assert.equal(local.getItem('profile_pending_v1_'+B),'keep');
  assert.notEqual(local.getItem('potok_photo_legacy_cleanup_'+A),null);
  assert.equal(canAccessPrivateDeviceCache(A),false);
});
test('legacy shared exercise cache never returns a custom exercise owned by someone else, even under guessed ID', () => {
  const local = mock();
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:local});
  bindPrivateDeviceAccount(B,undefined,[local]);
  const svc = exerciseService as unknown as {
    getExercisesByCategoryFromLocalStorage(id:string): {id:string}[];
    getCustomExercisesFromLocalStorage(id:string): {id:string}[];
    saveCustomExercisesToLocalStorage(id:string, exercises:unknown[]):void;
  };
  local.setItem('exercises_category', JSON.stringify([
    {id:'public',name:'test',is_custom:false,category_id:'category'},
    {id:'private-a',name:'test',is_custom:true,created_by_user_id:A,category_id:'category'}
  ]));
  local.setItem('custom_exercises_'+A,JSON.stringify([{id:'private-a',is_custom:true,created_by_user_id:A}]));
  local.setItem('custom_exercises_'+B,JSON.stringify([
    {id:'private-b',name:'my exercise',is_custom:true,created_by_user_id:B,category_id:'category'},
    {id:'private-a',name:'foreign exercise',is_custom:true,created_by_user_id:A,category_id:'category'}
  ]));
  assert.deepEqual(svc.getCustomExercisesFromLocalStorage(A),[]);
  assert.deepEqual(svc.getExercisesByCategoryFromLocalStorage('category').map(x=>x.id).sort(),['private-b','public']);
  bindPrivateDeviceAccount(null,B,[local]);
  svc.saveCustomExercisesToLocalStorage(B,[{id:'late',is_custom:true,created_by_user_id:B}]);
  assert.equal(local.getItem('custom_exercises_'+B),null);
  Reflect.deleteProperty(globalThis,'localStorage');
});
