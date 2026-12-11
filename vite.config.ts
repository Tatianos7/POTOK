import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { validateRfBackendBuild } from './scripts/security/rf-backend-build.mjs';

export default defineConfig(({ mode }) => {
  const rfTier = validateRfBackendBuild(mode, loadEnv(mode, process.cwd(), ''));
  return {
    plugins: [react()],
    define: { __POTOK_RF_BACKEND_TIER__: JSON.stringify(rfTier) },
    // Legacy Pages needs /POTOK/. RF web hosting and the Android WebView use /.
    base: mode === 'production' ? '/POTOK/' : '/',
    build: {
      outDir: 'dist', assetsDir: 'assets',
      rollupOptions: { input: { main: './index.html' } },
    },
  };
});
