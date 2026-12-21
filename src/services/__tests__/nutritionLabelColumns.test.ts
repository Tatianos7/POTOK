import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Worker } from 'tesseract.js';
import type { LabelDiagnosticCode } from '../nutritionLabelDiagnostics';
import { parseColumnMacroNumber, readNutritionColumns, readPer100gFromServingTable, type LabelWord } from '../nutritionLabelColumns';

test('column cell requires exactly one clear number and only tolerates grams', () => {
  assert.deepEqual(parseColumnMacroNumber('| 12,4г'), { digits: '12.4', grams: true });
  assert.deepEqual(parseColumnMacroNumber(' 2,5 '), { digits: '2.5', grams: false });
  assert.deepEqual(parseColumnMacroNumber(' 1 '), { digits: '1', grams: false });
  for (const text of ['340', '124г', '2,5 1', '58,6 / 15,4', '‚25', '2,5%', '1 мг', '80 ккал', '1–2', '-1', '100 г; 25 г']) {
    assert.equal(parseColumnMacroNumber(text), null, text);
  }
});

test('missing heading in first reading triggers an independent crop and rejects conflicting or packaging units', async (t) => {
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
  const run = async (original: LabelWord[], readings: ReturnType<typeof frame>[], afterPass?: (pass: number) => void,
    signal = new AbortController().signal) => {
    const stages: LabelDiagnosticCode[] = [];
    let pass = 0;
    const worker = {
      setParameters: async () => {},
      recognize: async () => {
        assert.ok(pass < readings.length, 'unexpected OCR pass');
        const result = readings[pass++];
        afterPass?.(pass);
        return result;
      },
    } as unknown as Worker;
    const result = await readNutritionColumns(canvas, worker, original, signal, stage => stages.push(stage));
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

    // Android trace: separate energy confirmation before the usual cell reads.
    // The first four cells can finish just as the old 10 s cap expires, while
    // the outer 40 s UI watchdog still has ample time to finish the last row.
    const recheck = [sparse, frame(croppedNames), frame(croppedEnergy), ...cells];
    let elapsed = 0;
    const mockClock = t.mock.method(performance, 'now', () => elapsed);
    try {
      const slower = await run(units(), recheck, () => { elapsed += 1_500; });
      assert.deepEqual(slower.result, expected);
      assert.ok(slower.stages.includes('COLUMN_ENERGY_RECHECK'));
      const controller = new AbortController();
      await assert.rejects(run(units(), recheck, pass => {
        if (pass === 7) controller.abort();
      }, controller.signal), { name: 'AbortError' });
    } finally {
      mockClock.mock.restore();
    }


    const glare = [sparse, frame(croppedNames), frame(units('г', 27)), frame([], '2,5г'), frame([], '')];
    assert.deepEqual((await run(energy, [...glare, frame([], '2,5г'), ...cells.slice(2)])).result, expected);
    const inconsistent = await run(energy, [...glare, frame([], '2,6г'), ...cells.slice(2)]);
    assert.equal(inconsistent.result?.fields.protein, undefined);
    const noUnit = await run(energy, [...glare, frame([], '2,5'), ...cells.slice(2)]);
    assert.equal(noUnit.result?.fields.protein, undefined);

    const positioned = frame([...units(), ...names, ...energy, word('15,4г', 211, 120, 40)]);
    const cropMissedCarbs = await run([...units(), ...energy], [
      positioned, frame(croppedNames), ...cells.slice(0, 4), frame([], ''), frame([], ''), frame([], '15,4г'),
    ]);
    assert.deepEqual(cropMissedCarbs.result, expected);

    const cellGlyphs = (text: string, good = true) => {
      const reading = frame([{
        ...word(text, 20, 20, 50), confidence: 51,
        symbols: [...text].map(() => ({ confidence: good ? 98 : 82 })),
      }], text);
      reading.data.confidence = 51;
      return reading;
    };
    const scanned = [...units(), ...energy];
    const otherCells = [sparse, frame(croppedNames), ...cells.slice(0, 4)];
    assert.deepEqual((await run(scanned, [
      ...otherCells, cellGlyphs('15,4г'), cellGlyphs('15,4г'), frame([], '15,4г'),
    ])).result, expected);
    for (const finalRead of ['15,5г', '15,4', '15,4г 11,2г']) {
      const bad = await run(scanned, [...otherCells, cellGlyphs('15,4г'), cellGlyphs('15,4г'), frame([], finalRead)]);
      assert.equal(bad.result?.fields.carbs, undefined);
    }
    const conflicts = await run(scanned, [...otherCells, cellGlyphs('15,4г'), cellGlyphs('11,2г')]);
    assert.equal(conflicts.result?.fields.carbs, undefined);
    const weakGlyphs = await run(scanned, [...otherCells, cellGlyphs('15,4г', false), cellGlyphs('15,4г', false)]);
    assert.equal(weakGlyphs.result?.fields.carbs, undefined);

    const ambiguousCells = frame([...units(), ...names, ...energy,
      word('15,4г', 211, 120, 38), word('12,0г', 263, 120, 38),
    ]);
    const ambiguousCarbs = await run([...units(), ...energy], [ambiguousCells, frame(croppedNames), ...cells.slice(0, 4)]);
    assert.equal(ambiguousCarbs.result?.fields.carbs, undefined);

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

    const detachedHeader = [word('на', 230, 10, 19), word('100', 253, 10, 27), word('г', 284, 10, 10)];
    const detachedEnergy = [
      word('Калорийность,', 114, 154, 72, 20), word('ккал', 191, 166, 25, 10), word('/', 219, 156, 9, 20),
      word('80/', 258, 153, 32, 20), word('кДж', 218, 180, 34, 15), word('340', 258, 176, 40, 20),
    ];
    const detachedCrop = [
      word('белки', 20, 54, 40), word('жиры', 20, 124, 40), word('углеводы', 20, 194, 55),
    ];
    const detached = [...detachedHeader, ...detachedEnergy];
    const onlyOneMacroName = frame([...detached, names[2]]);
    assert.deepEqual((await run(detached, [onlyOneMacroName, frame(detachedCrop), ...cells])).result, expected);

    const unrelatedHeading = detachedHeader.map(w => ({
      ...w, bbox: { ...w.bbox, x0: w.bbox.x0 - 165, x1: w.bbox.x1 - 165 },
    }));
    const wrongBand = [...unrelatedHeading, ...detachedEnergy];
    assert.equal((await run(wrongBand, [frame([...wrongBand, names[2]])])).result, null);

    const fullReadConflict = await run([...units('мл'), ...energy], [sparse]);
    assert.equal(fullReadConflict.result, null);
    assert.ok(fullReadConflict.stages.includes('COLUMN_MISMATCH'));
  } finally {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});

test('two-column fat recovery needs two matching gram reads in the confirmed cell', async () => {
  const w = (text: string, x: number, y: number, width: number, confidence = 96): LabelWord => ({
    text, confidence, symbols: [...text].map(() => ({ confidence: 99 })),
    bbox: { x0: x, y0: y, x1: x + width, y1: y + 20 },
  });
  const canvas = { width: 650, height: 360 } as HTMLCanvasElement;
  const draw = { fillRect() {}, drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(0) }), putImageData() {} };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    createElement: () => ({ getContext: () => draw, width: 0, height: 0 }),
  } });
  try {
    const words = [
      w('на', 250, 30, 20), w('100', 275, 30, 36), w('г', 320, 30, 10),
      w('на', 450, 30, 20), w('1', 475, 30, 10), w('порцию', 490, 30, 75),
      w('Белки', 30, 90, 60), w('12,4', 250, 90, 54), w('г', 310, 90, 10),
      w('Жиры', 30, 150, 60), w('2', 250, 150, 70, 38), w('2,1г', 450, 150, 65),
      w('Углеводы', 30, 210, 94), w('58,6г', 250, 210, 65),
      w('325', 250, 270, 42), w('ккал', 305, 270, 43),
      w('162,5', 450, 270, 66), w('ккал', 524, 270, 45),
    ];
    const run = async (label: LabelWord[], readings: string[]) => {
      const expected = [...readings];
      const worker = { setParameters: async () => {}, recognize: async () => {
        assert.ok(expected.length, 'unexpected OCR pass');
        return { data: { text: expected.shift(), confidence: 96 } };
      } } as unknown as Worker;
      const result = await readPer100gFromServingTable(canvas, worker, label, new AbortController().signal);
      assert.equal(expected.length, 0);
      return result;
    };
    const prefix = ['на 100 г', '325 ккал', '12,4 г'];
    const resolved = await run(words, [...prefix, '4,2 г', '4,2 г', '58,6 г']);
    assert.deepEqual(resolved, { basis: 'grams', fields: { calories: '325', protein: '12.4', fat: '4.2', carbs: '58.6' } });
    const disagree = await run(words, [...prefix, '4,2 г', '2,1 г', '58,6 г']);
    assert.equal(disagree?.fields.fat, undefined);
    const missingUnit = await run(words, [...prefix, '4,2 г', '4,2', '58,6 г']);
    assert.equal(missingUnit?.fields.fat, undefined);
    const ambiguous = await run(words.map(word => word.text === '2' && word.confidence === 38
      ? w('4,2 / 7,3 г', 250, 150, 120) : word), [...prefix, '58,6 г']);
    assert.equal(ambiguous?.fields.fat, undefined);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});
