import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDiaryFavoriteCandidates, resolveFavoriteFoodForAdd, safeFavoriteWeight } from '../favoritesFoodSelection';
import type { Food } from '../../types';

const id = (n: number) => `10000000-1000-4000-8000-10000000000${n}`;
const buildFood = (overrides: Partial<Food> = {}): Food => ({
  id: id(1), canonical_food_id: id(1), name: 'Куриная грудка',
  calories: 165, protein: 31, fat: 3.6, carbs: 0, fiber: null, source: 'core',
  createdAt: '2026-03-21', updatedAt: '2026-03-21', ...overrides,
});
const row = { foodId: id(1), foodName: 'Куриная грудка', weight: 120, lastUsedAt: '2026-03-21' };
const missing = async () => ({ status: 'unresolved', food: null });

test('favorites use the real saved list, even without local catalog or history', () => {
  const favorites = [
    { productId: id(1), productName: 'Избранное A', canonicalFoodId: id(1), addedAt: '2026-03-12', usage: 3 },
    { productId: id(2), productName: 'Избранное B', canonicalFoodId: id(2), addedAt: '2026-03-13', usage: 2 },
    { productId: id(2), productName: 'Duplicate', canonicalFoodId: id(2), addedAt: '2026-03-13', usage: 1 },
  ];
  const recent = [{ ...row, foodName: 'Old name', weight: 125.5 }, { ...row, foodId: id(3), foodName: 'Только история' }];
  const candidates = makeDiaryFavoriteCandidates(favorites, recent, () => null);
  assert.deepEqual(candidates.map(({ foodName, weight }) => [foodName, weight]), [['Избранное A', 125.5], ['Избранное B', 100]]);
  assert.equal(safeFavoriteWeight(NaN), 100);
  assert.equal(safeFavoriteWeight(0), 100);
});

test('a saved ID hydrates directly without relying on search order or cached catalog', async () => {
  const result = await resolveFavoriteFoodForAdd(row, 'owner', {
    getFoodByIdFresh: async (target) => { assert.equal(target, id(1)); return buildFood(); },
    resolveExact: async () => { throw new Error('must not search by name'); }, isSuspiciousFood: () => false,
  });
  assert.equal(result.kind, 'resolved');
  if (result.kind === 'resolved') assert.equal(result.food.calories, 165);
});

test('a deleted saved ID never resolves using an identically named substitute', async () => {
  const result = await resolveFavoriteFoodForAdd(row, 'owner', {
    getFoodByIdFresh: async () => null,
    resolveExact: async () => { throw new Error('must not search by name'); }, isSuspiciousFood: () => false,
  });
  assert.equal(result.kind, 'not_found');
});

test('legacy favorites require an unambiguous exact result', async () => {
  const legacy = { ...row, foodId: '' };
  for (const status of ['ambiguous', 'unresolved', 'resolved']) {
    const result = await resolveFavoriteFoodForAdd(legacy, 'owner', {
      getFoodByIdFresh: async () => null,
      resolveExact: async () => ({ status, food: status === 'resolved' ? buildFood() : null }),
      isSuspiciousFood: () => false,
    });
    assert.equal(result.kind, status === 'resolved' ? 'resolved' : 'not_found');
  }
});

test('user foods are scoped to their owner; damaged catalog rows are blocked', async () => {
  const userFood = buildFood({ source: 'user', created_by_user_id: 'owner' });
  assert.equal((await resolveFavoriteFoodForAdd(row, 'other', {
    getFoodByIdFresh: async () => userFood, resolveExact: missing, isSuspiciousFood: () => false,
  })).kind, 'not_found');
  assert.equal((await resolveFavoriteFoodForAdd(row, 'owner', {
    getFoodByIdFresh: async () => userFood, resolveExact: missing, isSuspiciousFood: () => false,
  })).kind, 'resolved');
  assert.equal((await resolveFavoriteFoodForAdd(row, 'owner', {
    getFoodByIdFresh: async () => buildFood({ calories: 0, protein: 0, fat: 0 }),
    resolveExact: missing, isSuspiciousFood: (food) => food.calories === 0,
  })).kind, 'blocked_suspicious_zero');
});
