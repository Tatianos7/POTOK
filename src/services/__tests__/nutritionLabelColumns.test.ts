import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseColumnMacroNumber } from '../nutritionLabelColumns';

test('column cell requires exactly one clear number and only tolerates grams', () => {
  assert.deepEqual(parseColumnMacroNumber('| 12,4г'), { digits: '12.4', grams: true });
  assert.deepEqual(parseColumnMacroNumber(' 2,5 '), { digits: '2.5', grams: false });
  assert.deepEqual(parseColumnMacroNumber(' 1 '), { digits: '1', grams: false });
  for (const text of ['340', '124г', '2,5 1', '58,6 / 15,4', '‚25', '2,5%', '1 мг', '80 ккал', '1–2', '-1', '100 г; 25 г']) {
    assert.equal(parseColumnMacroNumber(text), null, text);
  }
});
