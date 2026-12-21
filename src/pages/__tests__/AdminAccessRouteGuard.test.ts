import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = dirname(fileURLToPath(import.meta.url));
const adminPanelSource = readFileSync(resolve(currentDir, '../AdminPanel.tsx'), 'utf8');
const searchReviewSource = readFileSync(resolve(currentDir, '../SearchAnalyticsAdminReview.tsx'), 'utf8');
const missingFoodReviewSource = readFileSync(resolve(currentDir, '../MissingFoodReviewQueue.tsx'), 'utf8');
const hookSource = readFileSync(resolve(currentDir, '../../hooks/useAdminAccess.ts'), 'utf8');

test('admin pages use shared admin access guard', () => {
  assert.match(adminPanelSource, /useAdminAccess\(\{ authStatus, user, profile \}\)/);
  assert.match(searchReviewSource, /useAdminAccess\(\{ authStatus, user, profile \}\)/);
  assert.match(missingFoodReviewSource, /useAdminAccess\(\{ authStatus, user, profile \}\)/);
});

test('admin pages wait during admin access verification instead of redirecting', () => {
  assert.match(adminPanelSource, /access === 'checking'/);
  assert.match(searchReviewSource, /adminAccessStatus === 'checking'/);
  assert.match(missingFoodReviewSource, /adminAccessStatus === 'checking'/);
  assert.match(adminPanelSource, /access !== 'allowed'/);
  assert.match(searchReviewSource, /adminAccessStatus === 'denied'/);
  assert.match(missingFoodReviewSource, /adminAccessStatus === 'denied'/);
});

test('admin access hook requires verified server access and ignores local legacy flags', () => {
  assert.match(hookSource, /const ownerId = user\.id/);
  assert.match(hookSource, /adminAccessService\.verifyCurrentUserIsAdmin\(ownerId\)/);
  assert.match(hookSource, /setVerified\(\{ ownerId, status: isAdmin \? 'allowed' : 'denied' \}\)/);
  assert.match(hookSource, /verified\?\.ownerId !== user\.id\) return 'checking'/);
  assert.doesNotMatch(hookSource, /user\?\.isAdmin \|\| profile\?\.is_admin/);
});
