import { createWorker, OEM, PSM, type Worker } from 'tesseract.js';
import workerUrl from 'tesseract.js/dist/worker.min.js?url';
import coreUrl from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url';
import { agreeOnNutritionLabel, parseNutritionLabel, type ParsedNutritionLabel } from '../utils/nutritionLabelOcr';
import { prepareNutritionLabelTable } from './prepareNutritionLabelTable';

export async function recognizeNutritionLabel(file: File, signal: AbortSignal) {
  if (!/^image\/(?:jpeg|png|webp)$/i.test(file.type) || !file.size || file.size > 15 * 1024 * 1024) {
    throw new Error('label_file_invalid');
  }
  signal.throwIfAborted();
  const bitmap = await createImageBitmap(file);
  let worker: Worker | undefined;
  const stop = () => { if (worker) void worker.terminate().catch(() => undefined); };
  signal.addEventListener('abort', stop, { once: true });
  try {
    signal.throwIfAborted();
    if (bitmap.width * bitmap.height > 64_000_000) throw new Error('label_file_invalid');
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('label_canvas_unavailable');
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();

    // All runtime assets are served by POTOK; the image never leaves this browser.
    const langPath = new URL(`${import.meta.env.BASE_URL}nutrition-label-ocr/`, location.href).href;
    worker = await createWorker('rus', OEM.LSTM_ONLY, {
      langPath,
      corePath: new URL(coreUrl, location.href).href,
      workerPath: new URL(workerUrl, location.href).href,
      workerBlobURL: false,
      cacheMethod: 'none',
    });
    signal.throwIfAborted();
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: '1' });
    signal.throwIfAborted();
    const reader = worker;
    const read = async (input: HTMLCanvasElement) => {
      signal.throwIfAborted();
      const { data } = await reader.recognize(input);
      signal.throwIfAborted();
      const parsed: ParsedNutritionLabel = data.confidence >= 55
        ? parseNutritionLabel(data.text) : { basis: null, fields: {} };
      return { parsed, text: data.text };
    };
    const original = await read(canvas);
    const tableLayout = /^(?:[ \t]*)(?:белки|белок|жиры|жир|углеводы)[ \t]*,[ \t]*(?:г|g)(?![а-яёa-z])/im.test(original.text);
    // Keep the original reading for prose. Decorative borders are not table rules.
    if (!tableLayout && original.parsed.basis && Object.keys(original.parsed.fields).length) return original.parsed;
    const first = prepareNutritionLabelTable(canvas, 115);
    if (first.rulings < 2) return original.parsed;
    const second = prepareNutritionLabelTable(canvas, 120);
    if (second.rulings < 2) return { basis: null, fields: {} };
    const a = (await read(first.mask)).parsed;
    const b = (await read(second.mask)).parsed;
    const agreed = agreeOnNutritionLabel(a, b);
    if (!agreed.basis || Object.keys(agreed.fields).length === 4) return agreed;
    // On low-resolution labels a decimal or glyph may disappear in one pass.
    // Retry with a stronger threshold and no blending of the digit strokes.
    const retry = prepareNutritionLabelTable(canvas, 142, "nearest");
    if (retry.rulings < 2) return agreed;
    return agreeOnNutritionLabel(a, b, (await read(retry.mask)).parsed);
  } finally {
    signal.removeEventListener('abort', stop);
    bitmap.close();
    if (worker) await worker.terminate().catch(() => undefined);
  }
}
