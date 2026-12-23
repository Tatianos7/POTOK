import assert from 'node:assert/strict';
import test from 'node:test';
import { isRecipeAnalyzerCaptureEnabled } from '../recipeAnalyzerCaptureV1';

test('recipe capture web release opts in only to its matching backend and never Android without explicit parity', () => {
  const production = 'https://dtsdnhbcwpbfrhcazqkb.supabase.co';
  const staging = 'https://ozidryfvhkcbtpnulakq.supabase.co';
  const config = { web: 'true', staging: 'false', backend: production, native: false };
  assert.equal(isRecipeAnalyzerCaptureEnabled(config), true);
  assert.equal(isRecipeAnalyzerCaptureEnabled({ ...config, native: true }), false);
  assert.equal(isRecipeAnalyzerCaptureEnabled({ ...config, native: true, androidParity: true }), true);
  assert.equal(isRecipeAnalyzerCaptureEnabled({ ...config, web: 'false' }), false);
  assert.equal(isRecipeAnalyzerCaptureEnabled({ ...config, backend: staging }), false);
  assert.equal(isRecipeAnalyzerCaptureEnabled({ ...config, staging: 'true', web: 'false', backend: staging }), true);
  assert.equal(isRecipeAnalyzerCaptureEnabled({ ...config, staging: 'true', web: 'false' }), false);
  assert.equal(isRecipeAnalyzerCaptureEnabled({ ...config, backend: production+'.example' }), false);
});
