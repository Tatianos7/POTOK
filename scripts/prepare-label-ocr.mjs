import { copyFileSync, mkdirSync } from 'node:fs';

const dir = new URL('../public/nutrition-label-ocr/', import.meta.url);
mkdirSync(dir, { recursive: true });
copyFileSync(
  new URL('../node_modules/@tesseract.js-data/rus/4.0.0_best_int/rus.traineddata.gz', import.meta.url),
  new URL('rus.traineddata.gz', dir),
);
