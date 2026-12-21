import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(resolve(currentDir, '../ProductSearch.tsx'), 'utf8');
const service = readFileSync(resolve(currentDir, '../../services/foodService.ts'), 'utf8');

test('ProductSearch never sends selected product or query to analytics', () => {
  assert.doesNotMatch(source, /logSelection|recordOutcome|searchAnalyticsService\./);
  assert.match(source, /const handleSelect = \(food: Food\) => onSelect\(food\)/);
  assert.match(source, /const handleAddToBasket = \(food: Food\) => onAddToBasket\?\.\(food\)/);
});

test('completed searches count only the text/barcode result boolean', () => {
  assert.match(source, /foodService\.searchWithAvailability\(term, \{ userId, searchContext \}, abort\.signal\)/);
  assert.match(service, /if \(reportAvailability && ready && !incomplete && !cancel\?\.aborted && q\.length >= 2\)/);
  assert.match(service, /recordOutcome\('text', finalResults\.length > 0\)/);
  assert.match(service, /recordOutcome\('barcode', product !== null\)/);
  assert.doesNotMatch(service, /logSearchResult|logSelection/);
});
