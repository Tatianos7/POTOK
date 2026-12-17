import { PSM, type Worker } from 'tesseract.js';
import { isClearlyInconsistentLabelFat, type LabelBasis, type LabelField, type ParsedNutritionLabel } from '../utils/nutritionLabelOcr';

import type { LabelDiagnosticCode, LabelTrace } from './nutritionLabelDiagnostics';

export type LabelWord = { text: string; confidence: number; bbox: { x0: number; x1: number; y0: number; y1: number } };
type Macro = Exclude<LabelField, 'calories'>;
type Box = LabelWord['bbox'];
const x = ({ bbox }: LabelWord) => (bbox.x0 + bbox.x1) / 2;
const y = ({ bbox }: LabelWord) => (bbox.y0 + bbox.y1) / 2;
const height = ({ bbox }: LabelWord) => bbox.y1 - bbox.y0;
const token = (text: string) => text.normalize('NFKC').toLowerCase().replace(/^[„«"|(]+|[»:;.,|)]+$/g, '').trim();
const macro = (text: string): Macro | undefined => {
  switch (token(text)) {
    case 'белки': case 'белок': return 'protein';
    case 'жиры': case 'жир': return 'fat';
    case 'углеводы': return 'carbs';
  }
};

export function labelWords(data: Awaited<ReturnType<Worker['recognize']>>['data']): LabelWord[] {
  return data.blocks?.flatMap(block => block.paragraphs.flatMap(p => p.lines.flatMap(line => line.words))) ?? [];
}

function unitMarkers(words: LabelWord[]): { basis: LabelBasis; bottom: number; center: number }[] {
  return words.flatMap(n => {
    const m = /^(100)(г|мл|g|ml)?$/.exec(token(n.text));
    if (!m || n.confidence < 65) return [];
    const h = height(n);
    const preposition = words.some(p => /^(?:в|на|per)$/.test(token(p.text)) &&
      ((Math.abs(y(p) - y(n)) < h * 0.6 && n.bbox.x0 >= p.bbox.x1 - h * 0.2 && n.bbox.x0 - p.bbox.x1 <= h * 2) ||
       (y(n) - y(p) > h * 0.5 && y(n) - y(p) < h * 1.85 && Math.abs(p.bbox.x0 - n.bbox.x0) < h * 0.8)));
    if (!preposition) return [];
    const u = m[2] ? n : words.find(w => /^(?:г|мл|g|ml)$/.test(token(w.text)) &&
      Math.abs(y(w) - y(n)) < h * 0.72 && w.bbox.x0 - n.bbox.x1 > -h * 0.45 && w.bbox.x0 - n.bbox.x1 <= h * 1.6);
    if (!u) return [];
    return [{ basis: /^(?:г|g)$/.test(m[2] ?? token(u.text)) ? 'grams' : 'PER_100_ML',
      bottom: Math.max(n.bbox.y1, u.bbox.y1), center: y(n) }];
  });
}

function kcalMarkers(words: LabelWord[]) {
  return words.flatMap(mark => {
    if (!/^ккал\/?$/.test(token(mark.text)) || mark.confidence < 65) return [];
    const h = height(mark);
    const numbers = words.flatMap(value => {
      const m = /^(\d{1,4}(?:[.,]\d{1,2})?)\/?$/.exec(token(value.text));
      if (!m || value.confidence < 65 || Math.abs(y(value) - y(mark)) > h * 0.6 || Number(m[1].replace(',', '.')) > 1000) return [];
      const before = mark.bbox.x0 - value.bbox.x1;
      const after = value.bbox.x0 - mark.bbox.x1;
      const attached = before >= -h * 0.15 && before < h * 1.2;
      const hasEnergyName = words.some(w => w.bbox.x1 <= mark.bbox.x0 + h * 0.4 &&
        Math.abs(y(w) - y(mark)) < h * 0.55 && mark.bbox.x0 - w.bbox.x1 <= h * 1.5 &&
        (/^калорийность$/.test(token(w.text)) || (/^ценность$/.test(token(w.text)) &&
          words.some(e => /^энергетическая$/.test(token(e.text)) &&
            Math.abs(y(e) - y(w)) < h * 0.55 && w.bbox.x0 - e.bbox.x1 >= -h * 0.25 &&
            w.bbox.x0 - e.bbox.x1 < h * 1.4))));
      const separate = hasEnergyName && after >= 0 && after <= h * 8 &&
        // A detached right-hand value belongs to the kcal line, not the kJ line.
        !words.some(w => /^кдж$/.test(token(w.text)) && Math.abs(y(w) - y(value)) < h * 0.62);
      return attached || separate ? [{ value, mark, number: m[1].replace(',', '.'), separate }] : [];
    });
    return numbers.length === 1 ? numbers : [];
  });
}

function crop(canvas: HTMLCanvasElement, box: Box, scale: number, threshold?: number) {
  const x0 = Math.max(0, Math.round(box.x0)), y0 = Math.max(0, Math.round(box.y0));
  const w = Math.min(canvas.width, Math.round(box.x1)) - x0, h = Math.min(canvas.height, Math.round(box.y1)) - y0;
  if (w < 10 || h < 8) return null;
  const pad = 12;
  const result = document.createElement('canvas');
  result.width = Math.ceil(w * scale) + 2 * pad;
  result.height = Math.ceil(h * scale) + 2 * pad;
  const ctx = result.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, result.width, result.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, x0, y0, w, h, pad, pad, Math.ceil(w * scale), Math.ceil(h * scale));
  if (threshold !== undefined) {
    const pixels = ctx.getImageData(0, 0, result.width, result.height);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const grey = 0.299 * pixels.data[i] + 0.587 * pixels.data[i + 1] + 0.114 * pixels.data[i + 2];
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = grey < threshold ? 0 : 255;
    }
    ctx.putImageData(pixels, 0, 0);
  }
  return { canvas: result, projectY: (v: number) => y0 + (v - pad) * h / Math.ceil(h * scale) };
}

export function parseColumnMacroNumber(text: string) {
  const candidate = text.normalize('NFKC').toLowerCase().trim().replace(/^[|]+\s*|\s*\|+$/g, '');
  const m = /^(\d{1,3}(?:[.,]\d{1,2})?)\s*(г|g)?$/.exec(candidate);
  if (!m || Number(m[1].replace(',', '.')) > 100) return null;
  return { digits: m[1].replace(',', '.'), grams: Boolean(m[2]) };
}

export async function readNutritionColumns(canvas: HTMLCanvasElement, worker: Worker, original: LabelWord[], signal: AbortSignal, trace?: LabelTrace): Promise<ParsedNutritionLabel | null> {
  const stop = (code: LabelDiagnosticCode) => { trace?.(code); return null; };
  const aUnits = unitMarkers(original), aEnergy = kcalMarkers(original);
  if (aUnits.length !== 1) return stop('COLUMN_HEADER_UNIT');
  if (aEnergy.length !== 1) return stop('COLUMN_HEADER_ENERGY');
  const deadline = performance.now() + 10_000;
  const read = async (input: HTMLCanvasElement, mode: PSM) => {
    signal.throwIfAborted();
    if (performance.now() > deadline) return null;
    await worker.setParameters({ tessedit_pageseg_mode: mode, preserve_interword_spaces: '1' });
    const { data } = await worker.recognize(input, {}, { blocks: true });
    signal.throwIfAborted();
    return { text: data.text, confidence: data.confidence, words: labelWords(data) };
  };
  trace?.('COLUMN_RECHECK');
  const sparse = await read(canvas, PSM.SPARSE_TEXT_OSD);
  if (!sparse) return null;
  const units = unitMarkers(sparse.words), energy = kcalMarkers(sparse.words);
  if (units.length !== 1 || energy.length !== 1 || units[0].basis !== aUnits[0].basis ||
    Number(energy[0].number) !== Number(aEnergy[0].number) || energy[0].separate !== aEnergy[0].separate) return stop('COLUMN_MISMATCH');
  const k = energy[0], axis = height(k.value), base = units[0];
  if (Math.abs(y(k.value) - y(aEnergy[0].value)) > axis * 0.6 ||
    Math.abs(x(k.value) - x(aEnergy[0].value)) > axis || Math.abs(base.center - aUnits[0].center) > axis ||
    base.bottom >= k.value.bbox.y0 || axis < 10 ||
    sparse.words.some(w => /порци|serving/i.test(w.text) &&
      y(w) > base.center - axis * 2 && y(w) < y(k.value))) return stop('COLUMN_LAYOUT');

  // Anchor the crop using explicit nutrient names, not an assumed row order.
  const markers = sparse.words.filter(w => macro(w.text) && w.confidence >= 60 && w.bbox.y0 > base.bottom &&
    w.bbox.y1 < k.value.bbox.y0 && w.bbox.x1 < k.value.bbox.x0 - axis * 0.6);
  if (markers.length < 2 || new Set(markers.map(w => macro(w.text))).size !== markers.length) return stop('COLUMN_LAYOUT');
  const leftEdge = Math.min(...markers.map(w => w.bbox.x0));
  if (markers.some(w => w.bbox.x0 > leftEdge + axis * 0.7)) return stop('COLUMN_LAYOUT');
  const names = crop(canvas, {
    x0: leftEdge - axis * 0.32,
    x1: Math.min(k.value.bbox.x0 - axis * 0.6, Math.max(...markers.map(w => w.bbox.x1)) + axis * 1.8),
    y0: base.bottom + axis * 0.65,
    y1: k.value.bbox.y0 - axis * 0.55,
  }, 2);
  if (!names) return stop('COLUMN_LAYOUT');
  trace?.('COLUMN_NAMES');
  const readNames = await read(names.canvas, PSM.SINGLE_BLOCK);
  const rows = readNames?.words.flatMap(w => {
    const field = macro(w.text);
    return field && w.confidence >= 70 ? [{ field, row: names.projectY(y(w)) }] : [];
  }).sort((u, v) => u.row - v.row);
  if (!rows || rows.length !== 3 || new Set(rows.map(r => r.field)).size !== 3 ||
    markers.some(m => !rows.some(r => r.field === macro(m.text) && Math.abs(r.row - y(m)) <= axis * 0.6))) return stop('COLUMN_NAME_MISMATCH');
  const pitch = Math.min(rows[1].row - rows[0].row, rows[2].row - rows[1].row);
  if (pitch < axis || Math.max(rows[1].row - rows[0].row, rows[2].row - rows[1].row) > pitch * 1.45) return stop('COLUMN_LAYOUT');
  const shift = k.separate ? y(k.value) - y(k.mark) : 0;
  const fields: ParsedNutritionLabel['fields'] = { calories: k.number };
  trace?.('COLUMN_CELLS');
  for (const { field, row } of rows) {
    const middle = row + shift;
    const box = {
      x0: k.value.bbox.x0 - axis * 0.23,
      x1: k.value.bbox.x1 + axis * 1.5,
      y0: middle - pitch * 0.36,
      y1: middle + pitch * (k.separate ? 0.36 : 0.44),
    };
    const nearby = sparse.words.filter(w => /^\d/.test(w.text) && w.confidence >= 55 && w.bbox.x0 >= box.x0 &&
      w.bbox.x0 <= box.x1 + axis * 3 && Math.abs(y(w) - middle) < pitch * 0.4);
    if (nearby.length > 1 || nearby.some(w => w.bbox.x0 >= box.x1)) continue;
    const evidence = nearby.length === 1 ? parseColumnMacroNumber(nearby[0].text) : null;
    const readings = [];
    // Right cells containing only a number need a deeper threshold than cells
    // ending in a printed grams glyph. Low-confidence readings do not vote.
    for (const threshold of k.separate ? [152, 160] : [145, 150]) {
      const sample = crop(canvas, box, 2, threshold);
      if (!sample) break;
      const reading = await read(sample.canvas, PSM.SINGLE_LINE);
      const candidate = reading && reading.confidence >= 55 && parseColumnMacroNumber(reading.text);
      if (candidate) readings.push(candidate);
    }
    const votes = evidence ? [...readings, evidence] : readings;
    if (!readings.length || votes.length < 2 || !votes.every(v => Number(v.digits) === Number(votes[0].digits)) ||
      (!k.separate && !votes.some(v => v.grams)) ||
      (field === 'fat' && isClearlyInconsistentLabelFat(votes[0].digits, k.number))) continue;
    fields[field] = votes[0].digits;
  }
  return { basis: base.basis, fields };
}
