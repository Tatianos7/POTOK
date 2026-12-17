import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(resolve(currentDir, '../ProductSearch.tsx'), 'utf8');

test('selecting or adding products does not wait for or send selection telemetry', () => {
  assert.match(source, /const handleSelect = \(food: Food\) => onSelect\(food\)/);
  assert.match(source, /const handleAddToBasket = \(food: Food\) => onAddToBasket\?\.\(food\)/);
  assert.doesNotMatch(source, /logSelection|recordOutcome|food_search_events/);
});

test('ProductSearch preserves the existing search and its context', () => {
  assert.match(source, /foodService\.searchWithAvailability\(term, \{ userId, searchContext \}, abort.signal\)/);
  assert.match(source, /\[key, query, userId, searchContext\]/);
});
