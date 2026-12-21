import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { localPoseRuntimeAssets } from './scripts/build/poseRuntimeAssets'

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), localPoseRuntimeAssets()],
  // GitHub Pages is hosted below /POTOK/; Android serves the bundle at its origin root.
  base: mode === 'production' ? '/POTOK/' : '/',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    rollupOptions: {
      input: {
        main: './index.html',
      },
      output: {
        // The worker appends the language filename; keep it stable inside a hashed directory.
        assetFileNames: asset => asset.name === 'rus.traineddata.gz'
          ? 'assets/ocr-[hash]/rus.traineddata.gz'
          : 'assets/[name]-[hash][extname]',
      },
    },
  },
}))
