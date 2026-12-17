import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  define: {
    __LABEL_DIAGNOSTIC_BUILD__: JSON.stringify(
      /^([0-9a-f]{40})$/.test(process.env.VERCEL_GIT_COMMIT_SHA ?? '')
        ? `OCR-D1-${process.env.VERCEL_GIT_COMMIT_SHA!.slice(0, 8)}` : 'OCR-D1',
    ),
  },
  plugins: [react()],
  // GitHub Pages is hosted below /POTOK/; Android serves the bundle at its origin root.
  base: mode === 'production' ? '/POTOK/' : '/',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    rollupOptions: {
      input: {
        main: './index.html',
      },
    },
  },
}))
