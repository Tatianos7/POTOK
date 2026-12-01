import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

const root=resolve(fileURLToPath(new URL('../..',import.meta.url)));
await build({
  entryPoints:[resolve(root,'supabase/functions/adaptive-nutrition-generate-v2/worker-runtime-entry.ts')],
  outfile:resolve(root,'supabase/functions/adaptive-nutrition-generate-v2/worker-runtime.bundle.mjs'),
  bundle:true, platform:'node', format:'esm', target:'node22', sourcemap:false,
  external:['pg','@peculiar/x509','reflect-metadata'], legalComments:'none',
});
