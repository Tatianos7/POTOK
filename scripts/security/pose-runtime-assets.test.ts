import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { POSE_RUNTIME_DIRECTORY, POSE_RUNTIME_FILES, POSE_RUNTIME_VERSION, resolvePoseRuntimeAsset } from '../../src/utils/poseRuntimeAssets';

test('Free pose runtime is same-origin in GitHub Pages, staging and Android builds', () => {
  for (const file of POSE_RUNTIME_FILES) {
    assert.equal(resolvePoseRuntimeAsset(file, '/'), '/' + POSE_RUNTIME_DIRECTORY + file);
    assert.equal(resolvePoseRuntimeAsset(file, '/POTOK/'), '/POTOK/' + POSE_RUNTIME_DIRECTORY + file);
  }
  for (const file of ['../pose.js', '//cdn.jsdelivr.net/pose.js', 'https://other.invalid/file', 'pose_landmark_heavy.tflite', 'pose_web.binarypb?x=1']) {
    assert.throws(() => resolvePoseRuntimeAsset(file, '/'), /not_allowed/);
  }
  for (const base of ['//example.invalid/', 'https://example.invalid/', '/unknown/']) {
    assert.throws(() => resolvePoseRuntimeAsset('pose_web.binarypb', base), /not_allowed/);
  }
  const page = readFileSync('src/pages/PoseCoach.tsx','utf8');
  assert.match(page, /locateFile: \(file\) => resolvePoseRuntimeAsset\(file, import.meta.env.BASE_URL\)/);
  assert.doesNotMatch(page, /cdn\.jsdelivr\.net/);
});

test('pose files exactly match pinned package, no dependency upgrade or external fallback', () => {
  const require = createRequire(import.meta.url);
  const pkg = dirname(require.resolve('@mediapipe/pose/package.json'));
  assert.equal(JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8')).version, POSE_RUNTIME_VERSION);
  for (const file of POSE_RUNTIME_FILES) {
    const source = readFileSync(join(pkg, file));
    const built = readFileSync(join('dist', POSE_RUNTIME_DIRECTORY, file));
    assert.deepEqual(built, source, file);
  }
  assert.ok(readFileSync(join('dist', POSE_RUNTIME_DIRECTORY, 'pose_solution_wasm_bin.wasm')).length > 1000);
  assert.ok(readFileSync(join('dist', POSE_RUNTIME_DIRECTORY, 'pose_landmark_lite.tflite')).length > 1000);
});
