import test from 'node:test';
import assert from 'node:assert/strict';
import { makeFavoriteRowId } from '../../utils/favoriteRowId';

test('favorite writes use a stable, case-insensitive UUID scoped to owner and canonical food', async () => {
  const owner = '0bdf0804-0bdf-4080-a0bf-08040bdf0804';
  const food = '22222222-abcd-4222-8222-222222222222';
  const id = await makeFavoriteRowId(owner, food);
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(await makeFavoriteRowId(owner.toUpperCase(), food.toUpperCase()), id);
  assert.notEqual(await makeFavoriteRowId(food, food), id);
  assert.notEqual(await makeFavoriteRowId(owner, owner), id);
});
