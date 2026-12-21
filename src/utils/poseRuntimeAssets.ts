// MediaPipe pose runtime assets are shipped with POTOK instead of loaded from
// an external CDN. Keep the filenames intact: Emscripten uses sibling files.
export const POSE_RUNTIME_VERSION = '0.5.1675469404';
export const POSE_RUNTIME_DIRECTORY = `assets/pose-runtime-${POSE_RUNTIME_VERSION}/`;
export const POSE_RUNTIME_FILES = [
  'pose_solution_packed_assets_loader.js',
  'pose_solution_packed_assets.data',
  'pose_solution_simd_wasm_bin.js',
  'pose_solution_simd_wasm_bin.wasm',
  'pose_solution_simd_wasm_bin.data',
  'pose_solution_wasm_bin.js',
  'pose_solution_wasm_bin.wasm',
  'pose_web.binarypb',
  'pose_landmark_lite.tflite',
  'pose_landmark_full.tflite',
] as const;

export function resolvePoseRuntimeAsset(file: string, appBase: string): string {
  // Unknown names, paths, alternate origins and unsupported models fail closed.
  if (!(POSE_RUNTIME_FILES as readonly string[]).includes(file)) throw new Error('pose_runtime_asset_not_allowed');
  if (appBase !== '/' && appBase !== '/POTOK/') throw new Error('pose_runtime_base_not_allowed');
  return `${appBase}${POSE_RUNTIME_DIRECTORY}${file}`;
}
