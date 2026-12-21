import { PSM, type Worker } from 'tesseract.js';
import { hasConflictingNutritionBases, isClearlyInconsistentLabelFat, parseNutritionLabel, type LabelBasis, type LabelField, type ParsedNutritionLabel } from '../utils/nutritionLabelOcr';

import type { LabelDiagnosticCode, LabelTrace } from './nutritionLabelDiagnostics';

export type LabelWord = { text: string; confidence: number; symbols?: { confidence: number }[]; bbox: { x0: number; x1: number; y0: number; y1: number } };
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

function unitMarkers(words: LabelWord[], cropOverlap = false): { basis: LabelBasis; bbox: Box; bottom: number; center: number }[] {
  return words.flatMap(n => {
    const m = /^(100)(г|мл|g|ml)?$/.exec(token(n.text));
    if (!m || n.confidence < 65) return [];
    const h = height(n);
    // The comma-shaped OCR ornament is tolerated only on the preposition,
    // never on numbers where it may mean a missing leading zero.
    const preposition = words.find(p => /^(?:в|на|per)$/.test(token(p.text).replace(/^‚/, '')) &&
      ((Math.abs(y(p) - y(n)) < h * 0.6 && n.bbox.x0 >= p.bbox.x1 - h * 0.2 && n.bbox.x0 - p.bbox.x1 <= h * 2) ||
       (y(n) - y(p) > h * 0.5 && y(n) - y(p) < h * 1.85 && Math.abs(p.bbox.x0 - n.bbox.x0) < h * 0.8)));
    if (!preposition) return [];
    const u = m[2] ? n : words.find(w => /^(?:г|мл|g|ml)$/.test(token(w.text)) &&
      Math.abs(y(w) - y(n)) < h * 0.72 && w.bbox.x0 - n.bbox.x1 <= h * 1.6 &&
      (w.bbox.x0 - n.bbox.x1 > -h * 0.45 || (cropOverlap && w.bbox.x0 > x(n) && w.bbox.x0 - n.bbox.x1 > -h)));
    if (!u) return [];
    const bbox = {
      x0: Math.min(preposition.bbox.x0, n.bbox.x0),
      x1: Math.max(preposition.bbox.x1, n.bbox.x1, u.bbox.x1),
      y0: Math.min(preposition.bbox.y0, n.bbox.y0, u.bbox.y0),
      y1: Math.max(preposition.bbox.y1, n.bbox.y1, u.bbox.y1),
    };
    const nearbyHeader = words.filter(w => w.bbox.x1 >= bbox.x0 - h * 8 && w.bbox.x0 <= bbox.x1 + h &&
      y(w) >= bbox.y0 - h * 1.6 && y(w) <= bbox.y1 + h * 0.3);
    if (nearbyHeader.some(w => /^(?:нетто|упаковки|бутылки)$/.test(token(w.text))) &&
      !nearbyHeader.some(w => /^(?:пищев[а-яё]*|ценность|калорийность)$/.test(token(w.text)))) return [];
    return [{ basis: /^(?:г|g)$/.test(m[2] ?? token(u.text)) ? 'grams' : 'PER_100_ML',
      bbox, bottom: Math.max(n.bbox.y1, u.bbox.y1), center: y(n) }];
  });
}

function confidentSymbols(word: LabelWord): boolean {
  return word.symbols?.length === [...word.text].length &&
    word.symbols.every(symbol => symbol.confidence >= 90);
}

function kcalMarkers(words: LabelWord[], allowVerifiedSymbols = false) {
  const trusted = (word: LabelWord) => word.confidence >= 65 ||
    (allowVerifiedSymbols && (word.confidence >= 55 || confidentSymbols(word)));
  return words.flatMap(mark => {
    if (!/^ккал\/?$/.test(token(mark.text)) || !trusted(mark)) return [];
    // OCR may box only the lowercase glyphs in «ккал», missing the
    // line's ascenders. A printed separating slash can corroborate that
    // a slightly higher value still belongs to this line, not to kJ.
    const slash = words.find(w => w.text.trim() === '/' && trusted(w) &&
      w.bbox.x0 >= mark.bbox.x1 - height(mark) &&
      w.bbox.x0 <= mark.bbox.x1 + height(mark) &&
      Math.abs(y(w) - y(mark)) < height(mark) * 0.6);
    const lineTop = Math.min(mark.bbox.y0, slash?.bbox.y0 ?? mark.bbox.y0);
    const lineBottom = Math.max(mark.bbox.y1, slash?.bbox.y1 ?? mark.bbox.y1);
    const lineCenter = (lineTop + lineBottom) / 2;
    const h = lineBottom - lineTop;
    const numbers = words.flatMap(value => {
      const m = /^(\d{1,4}(?:[.,]\d{1,2})?)\/?$/.exec(token(value.text));
      if (!m || (allowVerifiedSymbols ? value.confidence < 30 && !confidentSymbols(value) : !trusted(value)) || Math.abs(y(value) - lineCenter) > h * 0.6 || Number(m[1].replace(',', '.')) > 1000) return [];
      const before = mark.bbox.x0 - value.bbox.x1;
      const after = value.bbox.x0 - mark.bbox.x1;
      const attached = before >= -h * 0.15 && before < h * 1.2;
      const hasEnergyName = words.some(w => w.bbox.x1 <= mark.bbox.x0 + h * 0.4 &&
        Math.abs(y(w) - lineCenter) < h * 0.55 && mark.bbox.x0 - w.bbox.x1 <= h * 1.5 &&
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
  return { canvas: result, projectX: (v: number) => x0 + (v - pad) * w / Math.ceil(w * scale), projectY: (v: number) => y0 + (v - pad) * h / Math.ceil(h * scale) };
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
  if (aUnits.length > 1) return stop('COLUMN_HEADER_UNIT');
  if (aEnergy.length > 1) return stop('COLUMN_HEADER_ENERGY');
  // The number of passes is bounded by the fixed header checks and the
  // three verified rows. Use the caller's abort budget for the whole photo:
  // a second wall-clock cutoff here silently skipped later rows on slow devices.
  const read = async (input: HTMLCanvasElement, mode: PSM) => {
    signal.throwIfAborted();
    await worker.setParameters({ tessedit_pageseg_mode: mode, preserve_interword_spaces: '1' });
    signal.throwIfAborted();
    const { data } = await worker.recognize(input, {}, { blocks: true });
    signal.throwIfAborted();
    return { text: data.text, confidence: data.confidence, words: labelWords(data) };
  };
  trace?.('COLUMN_RECHECK');
  const sparse = await read(canvas, PSM.SPARSE_TEXT_OSD);
  if (!sparse) return null;
  let units = unitMarkers(sparse.words);
  const energy = kcalMarkers(sparse.words);
  if (units.length > 1 || (aUnits.length > 0 && units.length === 0) || energy.length !== 1 ||
    (sparse.confidence >= 55 && hasConflictingNutritionBases(sparse.text)) ||
    (aUnits[0] && units[0].basis !== aUnits[0].basis) ||
    (aEnergy[0] && (Number(energy[0].number) !== Number(aEnergy[0].number) || energy[0].separate !== aEnergy[0].separate))) return stop('COLUMN_MISMATCH');
  const k = energy[0], axis = height(k.value);
  if (!units.length && axis >= 10) {
    // When both full-image passes missed the heading, look only above a
    // coherent set of named rows, in the same value column as exact kcal.
    const above = sparse.words.filter(w => macro(w.text) && w.confidence >= 60 &&
      w.bbox.y1 < k.value.bbox.y0 && w.bbox.x1 < k.value.bbox.x0 - axis * 0.6 &&
      w.bbox.y0 > k.value.bbox.y0 - axis * 14).sort((a, b) => y(a) - y(b));
    const first = above[0];
    if (above.length < 2 || new Set(above.map(w => macro(w.text))).size !== above.length ||
      above.some(w => Math.abs(w.bbox.x0 - first.bbox.x0) > axis * 0.7)) return stop('COLUMN_LAYOUT');
    const bounds = {
      x0: k.value.bbox.x0 - axis * 0.65,
      x1: k.value.bbox.x1 + axis * 1.35,
      y0: first.bbox.y0 - axis * 7.5,
      y1: first.bbox.y0 - axis * 0.22,
    };
    trace?.('COLUMN_UNIT_SEARCH');
    if (sparse.words.some(w => /^(?:нетто|упаковки|бутылки)$/.test(token(w.text)) &&
      w.bbox.y0 < bounds.y1 && w.bbox.y1 > bounds.y0 && w.bbox.x0 < bounds.x1 &&
      w.bbox.x1 > Math.min(bounds.x0 - axis * 10, first.bbox.x0 - axis))) return stop('COLUMN_UNIT_RECHECK_FAILED');
    const headings = [];
    for (const [mode, threshold] of [[PSM.SPARSE_TEXT, undefined], [PSM.SPARSE_TEXT, 150]] as const) {
      const area = crop(canvas, bounds, 2, threshold);
      if (!area) return stop('COLUMN_UNIT_RECHECK_FAILED');
      const result = await read(area.canvas, mode);
      if (!result || hasConflictingNutritionBases(result.text)) return stop('COLUMN_UNIT_RECHECK_FAILED');
      const candidates = unitMarkers(result.words, true);
      if (candidates.length !== 1) return stop('COLUMN_UNIT_RECHECK_FAILED');
      const heading = candidates[0], box = heading.bbox;
      headings.push({
        ...heading, bottom: area.projectY(heading.bottom), center: area.projectY(heading.center),
        bbox: { x0: area.projectX(box.x0), x1: area.projectX(box.x1), y0: area.projectY(box.y0), y1: area.projectY(box.y1) },
      });
    }
    const [left, right] = headings;
    if (left.basis !== right.basis || Math.abs(left.center - right.center) > axis * 0.55 ||
      Math.abs(left.bbox.x0 - right.bbox.x0) > axis * 0.8 ||
      Math.abs(left.bbox.x1 - right.bbox.x1) > axis * 0.8) return stop('COLUMN_UNIT_RECHECK_FAILED');
    units = [left];
  }
  if (!units.length) return stop('COLUMN_MISMATCH');
  const base = units[0];
  if ((aEnergy[0] && (Math.abs(y(k.value) - y(aEnergy[0].value)) > axis * 0.6 ||
    Math.abs(x(k.value) - x(aEnergy[0].value)) > axis)) || (aUnits[0] && Math.abs(base.center - aUnits[0].center) > axis) ||
    base.bottom >= k.value.bbox.y0 || axis < 10 ||
    sparse.words.some(w => /порци|serving/i.test(w.text) &&
      y(w) > base.center - axis * 2 && y(w) < y(k.value))) return stop('COLUMN_LAYOUT');

  // Anchor the crop using explicit nutrient names, not an assumed row order.
  const markers = sparse.words.filter(w => macro(w.text) && w.confidence >= 60 && w.bbox.y0 > base.bottom &&
    w.bbox.y1 < k.value.bbox.y0 && w.bbox.x1 < k.value.bbox.x0 - axis * 0.6);
  const verifiedValueColumn = k.separate && aEnergy[0]?.separate && aUnits[0]?.basis === base.basis &&
    k.value.bbox.x0 >= base.bbox.x0 - axis && k.value.bbox.x1 <= base.bbox.x1 + axis;
  // A separate names crop still has to read all three named rows. Lowering
  // the initial anchor count is safe only when both passes tied kcal and
  // the unit to the same detached data column.
  if (markers.length < (verifiedValueColumn ? 1 : 2) ||
      new Set(markers.map(w => macro(w.text))).size !== markers.length) return stop('COLUMN_LAYOUT');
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
  // Only retry a missing (not contradictory) heading. Keep it tied to the
  // column located between the independently matched kcal and named rows.
  if (!aUnits.length && unitMarkers(sparse.words).length > 0) {
    trace?.('COLUMN_UNIT_RECHECK');
    const box = base.bbox;
    const bounds = {
      x0: box.x0 - axis * 0.6,
      x1: box.x1 + axis * 0.6,
      y0: box.y0 - axis * 0.25,
      y1: Math.min(box.y1 + axis * 0.25, base.bottom + axis * 0.45),
    };
    let confirmed = false;
    for (const [mode, threshold] of [[PSM.SINGLE_BLOCK, undefined], [PSM.SPARSE_TEXT, 150]] as const) {
      const heading = crop(canvas, bounds, 2, threshold);
      if (!heading) break;
      const reread = await read(heading.canvas, mode);
      if (!reread) break;
      const candidates = unitMarkers(reread.words);
      if (candidates.length > 1 || hasConflictingNutritionBases(reread.text) ||
          candidates.some(candidate => candidate.basis !== base.basis)) break;
      if (candidates.length === 1 && Math.abs(heading.projectY(candidates[0].center) - base.center) <= axis * 0.6) {
        confirmed = true;
        break;
      }
    }
    if (!confirmed) return stop('COLUMN_UNIT_RECHECK_FAILED');
  }
  if (!aEnergy.length) {
    trace?.('COLUMN_ENERGY_RECHECK');
    const mark = k.mark.bbox, value = k.value.bbox;
    const line = crop(canvas, {
      x0: Math.min(mark.x0, value.x0) - axis * (k.separate ? 8 : 0.55),
      x1: Math.max(mark.x1, value.x1) + axis * 0.55,
      y0: Math.min(mark.y0, value.y0) - axis * 0.3,
      y1: Math.max(mark.y1, value.y1) + axis * 0.3,
    }, 3);
    if (!line) return stop('COLUMN_ENERGY_RECHECK_FAILED');
    const reread = await read(line.canvas, PSM.SINGLE_BLOCK);
    const confirmed = reread ? kcalMarkers(reread.words) : [];
    if (confirmed.length !== 1 || Number(confirmed[0].number) !== Number(k.number) ||
        confirmed[0].separate !== k.separate || Math.abs(line.projectY(y(confirmed[0].value)) - y(k.value)) > axis * 0.6) {
      return stop('COLUMN_ENERGY_RECHECK_FAILED');
    }
  }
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
    const checkedGlyphs: NonNullable<ReturnType<typeof parseColumnMacroNumber>>[] = [];
    // A word can score low because a decimal and its unit look like an
    // unknown word. Keep exact, high-confidence glyphs only as corroboration.
    const rememberGlyphs = (reading: Awaited<ReturnType<typeof read>>) => {
      if (!reading || !reading.words.length || !reading.words.every(confidentSymbols)) return;
      const text = reading.text.trim().replace(/\s+/g, ' ');
      if (reading.words.map(w => w.text).join(' ') !== text) return;
      const candidate = parseColumnMacroNumber(text);
      if (candidate?.grams) checkedGlyphs.push(candidate);
    };
    // Right cells containing only a number need a deeper threshold than cells
    // ending in a printed grams glyph. Low-confidence readings do not vote.
    for (const threshold of k.separate ? [152, 160] : [145, 150]) {
      const sample = crop(canvas, box, 2, threshold);
      if (!sample) break;
      const reading = await read(sample.canvas, PSM.SINGLE_LINE);
      const candidate = reading && reading.confidence >= 55 ? parseColumnMacroNumber(reading.text) : null;
      if (candidate) readings.push(candidate);
      else if (!k.separate) rememberGlyphs(reading);
    }
    // A verified row may still lose a digit to glare in one rendering.
    // Retry once with a larger grayscale crop from the same column, only
    // when there's exactly one gram reading and no contradictory candidate.
    // Stay within this row and leave the field blank unless both agree.
    if (!k.separate && readings.length + Number(Boolean(evidence)) === 1 &&
        (evidence ?? readings[0]).grams) {
      const sample = crop(canvas, {
        ...box, y0: middle - pitch * 0.44, y1: middle + pitch * 0.46,
      }, 3);
      if (sample) {
        const reading = await read(sample.canvas, PSM.SINGLE_LINE);
        const candidate = reading && reading.confidence >= 55 ? parseColumnMacroNumber(reading.text) : null;
        if (candidate?.grams) readings.push(candidate);
        else rememberGlyphs(reading);
      }
    }
    const votes = evidence ? [...readings, evidence] : readings;
    if (!k.separate && votes.length < 2 && checkedGlyphs.length) {
      const expected = Number(checkedGlyphs[0].digits);
      if (![...votes, ...checkedGlyphs].every(v => Number(v.digits) === expected)) continue;
      // Try a different rendering of the same bounded cell. A glyph-only
      // reading never sets the result without a matching whole-cell read.
      const sample = crop(canvas, box, 3, 175);
      const retry = sample ? await read(sample.canvas, PSM.SINGLE_LINE) : null;
      const candidate = retry && retry.confidence >= 55 ? parseColumnMacroNumber(retry.text) : null;
      if (candidate?.grams && Number(candidate.digits) === expected &&
          !(field === 'fat' && isClearlyInconsistentLabelFat(candidate.digits, k.number))) {
        fields[field] = candidate.digits;
      }
      continue;
    }
    if (!readings.length || votes.length < 2 || !votes.every(v => Number(v.digits) === Number(votes[0].digits)) ||
      (!k.separate && !votes.some(v => v.grams)) ||
      (field === 'fat' && isClearlyInconsistentLabelFat(votes[0].digits, k.number))) continue;
    fields[field] = votes[0].digits;
  }
  return { basis: base.basis, fields };
}

// Resolve only a confirmed "100 g / serving" table. Use positioned OCR on the
// source and independently read cells, never reparse combined row text.
export async function readPer100gFromServingTable(
  canvas: HTMLCanvasElement, worker: Worker, words: LabelWord[], signal: AbortSignal,
): Promise<ParsedNutritionLabel | null> {
  const bases = unitMarkers(words);
  const energy = kcalMarkers(words, true).sort((a, b) => x(a.value) - x(b.value));
  if (bases.length !== 1 || bases[0].basis !== 'grams' || energy.length !== 2 ||
      energy.some(e => e.separate)) return null;
  const [left, right] = energy;
  const axis = Math.min(height(left.value), height(right.value));
  const energySplit = (left.mark.bbox.x1 + right.value.bbox.x0) / 2;
  if (axis < 9 || right.value.bbox.x0 - left.mark.bbox.x1 < axis ||
      Math.abs(y(left.value) - y(right.value)) > axis * 0.75) return null;
  const base = bases[0];
  const portion = words.filter(w => /^(?:порцию|порции|serving)$/.test(token(w.text)) &&
    w.confidence >= 65 && Math.abs(y(w) - base.center) < axis * 0.95);
  if (portion.length !== 1) return null;
  const isLeft = base.bbox.x1 < energySplit;
  if (!(isLeft ? portion[0].bbox.x0 > energySplit : base.bbox.x0 > energySplit &&
    portion[0].bbox.x0 < energySplit)) return null;
  const leftEdge = Math.max(left.mark.bbox.x1, isLeft ? base.bbox.x1 : portion[0].bbox.x1);
  const rightEdge = Math.min(right.value.bbox.x0, isLeft ? portion[0].bbox.x0 : base.bbox.x0);
  if (rightEdge - leftEdge < axis * 0.4) return null;
  const split = (leftEdge + rightEdge) / 2;
  const target = isLeft ? left : right;
  // Check that each heading really belongs to its own data band.
  if (base.bbox.x1 < target.value.bbox.x0 - axis ||
      base.bbox.x0 > target.mark.bbox.x1 + axis ||
      portion[0].bbox.x0 > (isLeft ? right : left).mark.bbox.x1 + axis * 2) return null;
  const markers = words.filter(w => macro(w.text) && w.confidence >= 65 &&
    y(w) > base.bottom + axis * 0.75 && y(w) < y(target.value) - axis * 0.75 &&
    w.bbox.x1 < left.value.bbox.x0 - axis * 0.55).sort((a, b) => y(a) - y(b));
  if (markers.length !== 3 || new Set(markers.map(w => macro(w.text))).size !== 3 ||
      markers.some(w => Math.abs(w.bbox.x0 - markers[0].bbox.x0) > axis)) return null;
  const centers = [...markers.map(y), y(target.value)];
  const pitch = Math.min(...centers.slice(1).map((cy, i) => cy - centers[i]));
  if (pitch < axis * 1.35 || centers.some((cy, i) => i > 0 && cy - centers[i - 1] > pitch * 1.7)) return null;

  const start = isLeft ? Math.max(...markers.map(w => w.bbox.x1)) + axis * 0.2 : split;
  const end = isLeft ? split : Math.min(canvas.width, Math.max(base.bbox.x1, target.mark.bbox.x1) + axis * 2);
  if (target.value.bbox.x0 <= start || target.mark.bbox.x1 >= end) return null;
  // Tesseract can penalize an isolated decimal+unit as an unknown word
  // even when each printed symbol is clear. Use this only with a
  // separately verified crop and exact syntax for an individual cell.
  const cellWords = (cy: number, x0: number, x1: number) => {
    const row = words.filter(w => w.text.trim() !== '|' && Math.abs(y(w) - cy) < pitch * 0.34 &&
      w.bbox.x1 > x0 && w.bbox.x0 < x1);
    // Reject words crossing the band, including a potentially clipped value.
    if (!row.length || row.some(w => w.bbox.x0 < x0 || w.bbox.x1 > x1 ||
      (w.confidence < 55 && !confidentSymbols(w)))) return null;
    return {
      text: row.sort((a, b) => a.bbox.x0 - b.bbox.x0).map(w => w.text).join(' '),
      hasWeakWord: row.some(w => w.confidence < 55),
      bounds: {
        x0: Math.min(...row.map(w => w.bbox.x0)), x1: Math.max(...row.map(w => w.bbox.x1)),
        y0: Math.min(...row.map(w => w.bbox.y0)), y1: Math.max(...row.map(w => w.bbox.y1)),
      },
    };
  };
  const reread = async (box: Box, threshold?: number, allowVerifiedSymbols = false) => {
    signal.throwIfAborted();
    const part = crop(canvas, box, 1.5, threshold);
    if (!part) return null;
    const { data } = await worker.recognize(part.canvas, {}, { blocks: allowVerifiedSymbols });
    signal.throwIfAborted();
    const text = data.text.trim();
    if (data.confidence >= 60) return text;
    if (!allowVerifiedSymbols) return null;
    const glyphs = labelWords(data);
    return glyphs.length && glyphs.every(confidentSymbols) &&
      glyphs.map(w => w.text).join(' ') === text.replace(/\s+/g, ' ') ? text : null;
  };
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE, preserve_interword_spaces: '1' });
  const hpad = axis * 0.4;
  const heading = async (b: Box) => reread({ x0: b.x0 - hpad, x1: b.x1 + hpad, y0: b.y0 - hpad, y1: b.y1 + hpad });
  const heading1 = await heading(base.bbox);
  if (!heading1 || parseNutritionLabel(heading1).basis !== 'grams') return null;
  // The competing heading identifies which band to ignore. It never votes on
  // a result. Require its whole phrase in the positioned reading, not only
  // the word "portion", which can also appear in packaging text elsewhere.
  const neighborHeading = words.filter(w => w.bbox.x1 <= portion[0].bbox.x0 &&
    portion[0].bbox.x0 - w.bbox.x1 < axis * 5 && Math.abs(y(w) - y(portion[0])) < axis * 0.6)
    .sort((a, b) => a.bbox.x0 - b.bbox.x0).slice(-2);
  const servingHeading = [...neighborHeading, portion[0]]
    .map(w => w.confidence >= 75 ? token(w.text) : '?').join(' ');
  if (portion[0].confidence < 80 ||
    !/(?:^| )(?:на (?:(?:1|одну) )?порцию|в одной порции|per (?:1 )?serving)$/.test(servingHeading)) return null;
  const readCell = (cy: number, x0: number, x1: number) =>
    reread({ x0, x1, y0: cy - pitch * 0.38, y1: cy + pitch * 0.38 }, 150);
  const cy = y(target.value);
  const energyPattern = /^(\d{1,4}(?:[.,]\d{1,2})?)\s+ккал$/i;
  const originalKcal = energyPattern.exec(cellWords(cy, target.value.bbox.x0 - hpad, end)?.text ?? '');
  const checkedKcal = energyPattern.exec(await readCell(cy, Math.max(start, target.value.bbox.x0 - hpad), end) ?? '');
  const value = (s?: string) => Number(s?.replace(',', '.') ?? NaN);
  if (!originalKcal || !checkedKcal || value(originalKcal[1]) !== value(checkedKcal[1]) ||
      value(checkedKcal[1]) !== Number(target.number)) return null;
  const fields: ParsedNutritionLabel['fields'] = { calories: target.number };
  for (const w of markers) {
    const field = macro(w.text)!;
    const x0 = Math.max(start, target.value.bbox.x0 - hpad);
    const cell = cellWords(y(w), x0, end);
    const original = parseColumnMacroNumber(cell?.text ?? '');
    if (!cell) continue;
    const b = cell.bounds;
    const box = {
      x0: Math.max(x0, b.x0 - hpad), x1: Math.min(end, b.x1 + hpad),
      y0: b.y0 - axis * 0.18, y1: b.y1 + axis * 0.18,
    };
    const exact = (reading: string | null) => {
      const match = parseColumnMacroNumber(reading ?? '');
      return match?.grams ? match.digits : null;
    };
    let confirmed: string | null = null;
    if (original?.grams) {
      const checked = exact(await reread(box, 150, true));
      if (checked && Number(original.digits) === Number(checked)) confirmed = original.digits;
    } else if (field === 'fat') {
      // A low-confidence merged glyph in the full-table pass can be bare "2"
      // instead of "4,2 г". Require a complete cell in two different crops,
      // and never override an explicitly read competing value or two values.
      if (!cell.hasWeakWord || !/^\d{1,2}$/.test(cell.text.trim())) continue;
      const tight = exact(await reread(box, 150));
      const whole = exact(await reread({
        x0, x1: end, y0: y(w) - pitch * 0.39, y1: y(w) + pitch * 0.39,
      }));
      if (tight && whole && Number(tight) === Number(whole) && tight.includes('.') &&
          tight.split('.')[1] === original?.digits) confirmed = tight;
    }
    if (confirmed && !(field === 'fat' && isClearlyInconsistentLabelFat(confirmed, target.number))) {
      fields[field] = confirmed;
    }
  }
  return { basis: 'grams', fields };
}
