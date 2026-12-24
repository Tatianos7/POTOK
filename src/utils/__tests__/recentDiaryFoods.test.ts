import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeDiaryRecentFoods, parseRecentFoodCache, recentFoodsFromDiary, RECENT_DIARY_LIMIT } from '../recentDiaryFoods';

const owner = 'owner';
const row = { user_id: owner, canonical_food_id: 'a0b00000-0000-0000-0000-000000000001',
  product_name: 'Овсянка', weight: 150, created_at: '2026-12-24T05:23:00Z' };

test('only latest valid confirmed owner food is suggested; recipes and foreign rows are excluded', () => {
  const values = recentFoodsFromDiary([
    row, {...row, weight: 90}, {...row, user_id: 'other', canonical_food_id: 'a0b00000-0000-0000-0000-000000000002'},
    {...row, canonical_food_id: null}, {...row, canonical_food_id: 'bad'}, {...row, product_name: ''},
    {...row, canonical_food_id: 'a0b00000-0000-0000-0000-000000000003', planned: true},
    {...row, canonical_food_id: 'a0b00000-0000-0000-0000-000000000004', weight: 0},
  ], owner);
  assert.deepEqual(values, [{foodId: row.canonical_food_id, foodName: row.product_name, weight: 150, lastUsedAt: row.created_at, origin:'diary'}]);
});

test('fallback is bounded and ignores private diary fields', () => {
  const inputs = Array.from({length: 100}, (_, i) => ({...row,
    canonical_food_id: 'a0b00000-0000-0000-0000-'+String(i).padStart(12, '0'),
    private_note: 'not needed'}));
  const result = recentFoodsFromDiary(inputs, owner);
  assert.equal(result.length, RECENT_DIARY_LIMIT);
  assert.equal(Object.keys(result[0]).length, 5);
});

test('a deliberately cleared cache never causes the old list to be reseeded', () => {
  assert.deepEqual(parseRecentFoodCache('[]'), []);
  assert.equal(parseRecentFoodCache(null), undefined);
  assert.equal(parseRecentFoodCache('malformed'), undefined);
});

test('old local history remains compatible, keeping newest duplicate and source markers', () => {
  assert.equal(parseRecentFoodCache('["Овсянка"]')?.[0].foodName, 'Овсянка');
  const current = recentFoodsFromDiary([row], owner);
  const loaded = parseRecentFoodCache(JSON.stringify([...current, {...current[0], weight: 80}]));
  assert.deepEqual(loaded, current);
});

test('today’s local cache keeps its rows and weights while older diary entries are appended', () => {
  const historical = recentFoodsFromDiary([row, {...row, canonical_food_id:'a0b00000-0000-0000-0000-000000000002', product_name:'Гречка'}], owner);
  const local = [{...historical[0], weight: 70, origin: undefined}];
  assert.deepEqual(mergeDiaryRecentFoods(local, historical), [local[0], historical[1]]);
  assert.deepEqual(mergeDiaryRecentFoods([], historical), []);
  assert.deepEqual(mergeDiaryRecentFoods(undefined, historical), historical);
});
