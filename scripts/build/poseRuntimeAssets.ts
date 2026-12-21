import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { Plugin } from 'vite';
import { POSE_RUNTIME_DIRECTORY, POSE_RUNTIME_FILES, POSE_RUNTIME_VERSION } from '../../src/utils/poseRuntimeAssets';

const require = createRequire(import.meta.url);

export function localPoseRuntimeAssets(): Plugin {
  const packageRoot = dirname(require.resolve('@mediapipe/pose/package.json'));
  const manifest = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8'));
  if (manifest.version !== POSE_RUNTIME_VERSION) {
    throw new Error('MediaPipe pose runtime changed; re-audit the bundled asset manifest.');
  }
  const assets = new Map(POSE_RUNTIME_FILES.map(file => [
    file as string, readFileSync(join(packageRoot, file)),
  ]));
  const contentType = (file: string) => file.endsWith('.js') ? 'application/javascript'
    : file.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream';
  return {
    name: 'potok-local-pose-runtime-assets',
    configureServer(server) {
      // The raw files are classic scripts/data/WASM, not Vite-transformed modules.
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0] ?? '';
        const prefix = server.config.base + POSE_RUNTIME_DIRECTORY;
        if (!path.startsWith(prefix)) return next();
        const file = path.slice(prefix.length), bytes = assets.get(file);
        if (!bytes) { res.statusCode = 404; res.end(); return; }
        if (req.method !== 'GET' && req.method !== 'HEAD') { res.statusCode = 405; res.end(); return; }
        res.setHeader('Content-Type', contentType(file));
        res.setHeader('Content-Length', bytes.length);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.end(req.method === 'HEAD' ? undefined : bytes);
      });
    },
    generateBundle() {
      for (const [file, bytes] of assets) this.emitFile({
        type: 'asset',
        fileName: POSE_RUNTIME_DIRECTORY + file,
        source: bytes,
      });
    },
  };
}
