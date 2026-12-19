import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Worker } from 'tesseract.js';
import type { LabelDiagnosticCode } from '../nutritionLabelDiagnostics';
import { parseColumnMacroNumber, readNutritionColumns, type LabelWord } from '../nutritionLabelColumns';

test('column cell requires exactly one clear number and only tolerates grams', () => {
  assert.deepEqual(parseColumnMacroNumber('| 12,4г'), { digits: '12.4', grams: true });
  assert.deepEqual(parseColumnMacroNumber(' 2,5 '), { digits: '2.5', grams: false });
  assert.deepEqual(parseColumnMacroNumber(' 1 '), { digits: '1', grams: false });
  for (const text of ['340', '124г', '2,5 1', '58,6 / 15,4', '‚25', '2,5%', '1 мг', '80 ккал', '1–2', '-1', '100 г; 25 г']) {
    assert.equal(parseColumnMacroNumber(text), null, text);
  }
});

test('missing heading in first reading triggers an independent crop and rejects conflicting or packaging units', async () => {
  const word = (text: string, x0: number, y0: number, width: number, h = 14): LabelWord => ({
    text, confidence: 96, bbox: { x0, y0, x1: x0 + width, y1: y0 + h },
  });
  const units = (unit = 'г', row = 10) => [
    word('на', 40, row, 19), word('100', 64, row, 26), word(unit, 94, row, 10),
  ];
  const energy = [word('80', 210, 160, 35, 16), word('ккал', 250, 160, 40, 16)];
  const names = [word('белки', 40, 50, 37), word('жиры', 40, 85, 35), word('углеводы', 40, 120, 45)];
  const croppedNames = [word('белки', 20, 51, 40), word('жиры', 20, 121, 40), word('углеводы', 20, 191, 55)];
  const croppedEnergy = [word('80', 30, 43, 35, 16), word('ккал', 70, 43, 40, 16)];
  const cellValues = ['2,5г', '2,5г', '1г', '1г', '15,4г', '15,4г'];
  const frame = (words: LabelWord[] = [], text = '') => ({ data: {
    text, confidence: 96, blocks: [{ paragraphs: [{ lines: [{ words }] }] }],
  } });
  const canvas = { width: 350, height: 185 } as HTMLCanvasElement;
  const draw = { fillRect() {}, drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(0) }), putImageData() {} };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    createElement: () => ({ getContext: () => draw, width: 0, height: 0 }),
  } });
  const run = async (original: LabelWord[], readings: ReturnType<typeof frame>[]) => {
    const stages: LabelDiagnosticCode[] = [];
    let pass = 0;
    const worker = {
      setParameters: async () => {},
      recognize: async () => {
        assert.ok(pass < readings.length, 'unexpected OCR pass');
        return readings[pass++];
      },
    } as unknown as Worker;
    const result = await readNutritionColumns(canvas, worker, original, new AbortController().signal, stage => stages.push(stage));
    assert.equal(pass, readings.length);
    return { result, stages };
  };
  try {
    const expected = { basis: 'grams', fields: { calories: '80', protein: '2.5', fat: '1', carbs: '15.4' } };
    const sparse = frame([...units(), ...names, ...energy]);
    const cells = cellValues.map(text => frame([], text));
    const recovered = await run(energy, [sparse, frame(croppedNames), frame(units('г', 27)), ...cells]);
    assert.deepEqual(recovered.result, expected);
    assert.ok(recovered.stages.includes('COLUMN_UNIT_RECHECK'));

    const recoveredBoth = await run([], [sparse, frame(croppedNames), frame(units('г', 27)), frame(croppedEnergy), ...cells]);
    assert.deepEqual(recoveredBoth.result, expected);
    assert.ok(recoveredBoth.stages.includes('COLUMN_ENERGY_RECHECK'));

    const mismatch = await run(energy, [sparse, frame(croppedNames), frame(units('мл', 27))]);
    assert.equal(mismatch.result, null);
    assert.ok(mismatch.stages.includes('COLUMN_UNIT_RECHECK_FAILED'));

    const noHeading = frame([...names, ...energy]);
    const headingGrams = frame(units('г', 32));
    const headingMillilitres = frame(units('мл', 32));
    const bothMissed = await run(energy, [noHeading, headingGrams, headingGrams, frame(croppedNames), ...cells]);
    assert.deepEqual(bothMissed.result, expected);
    assert.ok(bothMissed.stages.includes('COLUMN_UNIT_SEARCH'));

    const cropsDisagree = await run(energy, [noHeading, headingGrams, headingMillilitres]);
    assert.equal(cropsDisagree.result, null);
    assert.ok(cropsDisagree.stages.includes('COLUMN_UNIT_RECHECK_FAILED'));

    const packageOnly = await run(energy, [frame([
      word('нетто', 1, 10, 33), ...units(), ...names, ...energy,
    ])]);
    assert.equal(packageOnly.result, null);

    const fullReadConflict = await run([...units('мл'), ...energy], [sparse]);
    assert.equal(fullReadConflict.result, null);
    assert.ok(fullReadConflict.stages.includes('COLUMN_MISMATCH'));
  } finally {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});
