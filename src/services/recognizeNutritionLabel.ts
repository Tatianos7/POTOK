import { createWorker, OEM, PSM, type Worker } from 'tesseract.js';
import workerUrl from 'tesseract.js/dist/worker.min.js?url';
import coreUrl from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url';
import { agreeOnNutritionLabel, isClearlyInconsistentLabelFat, parseIsolatedNutritionRow, parseNutritionLabel, type LabelField, type ParsedNutritionLabel } from '../utils/nutritionLabelOcr';
import { prepareNutritionLabelTable } from './prepareNutritionLabelTable';
import { findNutritionRows, prepareNutritionRow } from './nutritionLabelRows';
import { labelWords, readNutritionColumns } from './nutritionLabelColumns';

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
    const read = async (input: HTMLCanvasElement, blocks = false) => {
      signal.throwIfAborted();
      const { data } = await reader.recognize(input, {}, { blocks });
      signal.throwIfAborted();
      const parsed: ParsedNutritionLabel = data.confidence >= 55
        ? parseNutritionLabel(data.text) : { basis: null, fields: {} };
      return { parsed, text: data.text, words: labelWords(data) };
    };
    const reliable = (result: ParsedNutritionLabel) => {
      const fields = { ...result.fields };
      if (fields.fat && fields.calories && isClearlyInconsistentLabelFat(fields.fat, fields.calories)) delete fields.fat;
      return { ...result, fields };
    };
    const original = await read(canvas, true);
    // In a detached column, plain OCR can lose the connection between a name
    // and its value. The positioned reader requires explicit basis and kcal
    // anchors before making another pass; complete prose uses the existing path.
    if (/ккал/i.test(original.text) &&
      (Object.keys(original.parsed.fields).length < 4 || /ккал[ \t]*\//i.test(original.text))) {
      const column = await readNutritionColumns(canvas, reader, original.words, signal);
      if (column && (!original.parsed.basis || column.basis === original.parsed.basis)) return column;
      await reader.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: '1' });
    }
    const tableLayout = /^(?:[ \t]*)(?:белки|белок|жиры|жир|углеводы)[ \t]*[,.][ \t]*(?:г|g)(?![а-яёa-z])/im.test(original.text);
    // Keep the original reading for prose. Decorative borders are not table rules.
    if (!tableLayout && original.parsed.basis && Object.keys(original.parsed.fields).length) return original.parsed;
    const first = prepareNutritionLabelTable(canvas, 115);
    if (first.rulings < 2) return tableLayout ? reliable(original.parsed) : original.parsed;
    const second = prepareNutritionLabelTable(canvas, 120);
    if (second.rulings < 2) return { basis: null, fields: {} };
    const a = (await read(first.mask)).parsed;
    const b = (await read(second.mask)).parsed;
    const agreed = agreeOnNutritionLabel(a, b);
    if (!agreed.basis) return agreed;
    let result = reliable(agreed);
    if (Object.keys(result.fields).length === 4) return result;

    // First reuse a bounded whole-table pass for other missing fields.
    const retry = prepareNutritionLabelTable(canvas, 142, "nearest");
    if (retry.rulings >= 2) {
      result = reliable(agreeOnNutritionLabel(a, b, (await read(retry.mask)).parsed));
    }
    // A row reread is scoped to an otherwise unambiguous per-100 label. Do not
    // invent a unit or OCR a detached number without its explicit row label.
    if (!result.basis || result.basis === 'PER_PORTION' || !result.fields.calories) return result;
    const calories = result.fields.calories;
    const missing = new Set<LabelField>((['protein', 'fat', 'carbs'] as const).filter(key => !result.fields[key]));
    if (!missing.size) return result;
    const rows = findNutritionRows(canvas);
    if (!rows.length) return result;
    await reader.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE, preserve_interword_spaces: '1' });
    const readRow = async (input: HTMLCanvasElement | null) => {
      if (!input) return null;
      signal.throwIfAborted();
      const { data } = await reader.recognize(input);
      signal.throwIfAborted();
      return data.confidence >= 55 ? parseIsolatedNutritionRow(data.text) : null;
    };
    const confirmed = new Map<LabelField, Map<number, string>>();
    const rowDeadline = performance.now() + 8_000;
    for (const row of rows) {
      if (performance.now() > rowDeadline) return result;
      const left = await readRow(prepareNutritionRow(canvas, row, 125));
      if (!left || !missing.has(left.field)) continue;
      const right = await readRow(prepareNutritionRow(canvas, row, 150));
      if (right?.field !== left.field || Number(left.value) !== Number(right.value) ||
        (left.field === 'fat' && isClearlyInconsistentLabelFat(left.value, calories))) continue;
      const values = confirmed.get(left.field) ?? new Map<number, string>();
      values.set(Number(left.value), left.value);
      confirmed.set(left.field, values);
    }
    for (const [field, values] of confirmed) {
      if (values.size === 1) result.fields[field] = [...values.values()][0];
    }
    return result;

  } finally {
    signal.removeEventListener('abort', stop);
    bitmap.close();
    if (worker) await worker.terminate().catch(() => undefined);
  }
}
