import { test } from 'node:test';
import assert from 'node:assert/strict';
import { labelDiagnosticEnabled, labelDiagnosticSummary } from '../nutritionLabelDiagnostics';

test('label diagnostics require all three staging opt-in conditions', () => {
  assert.equal(labelDiagnosticEnabled('staging-preview', 'true', '?ocrDiag=1'), true);
  assert.equal(labelDiagnosticEnabled('production', 'true', '?ocrDiag=1'), false);
  assert.equal(labelDiagnosticEnabled('mobile', 'true', '?ocrDiag=1'), false);
  assert.equal(labelDiagnosticEnabled('staging-preview', 'false', '?ocrDiag=1'), false);
  assert.equal(labelDiagnosticEnabled('staging-preview', 'true', '?check=columns'), false);
});

test('diagnostic summary distinguishes missing unit, no fields and incomplete fields without recording values', () => {
  assert.equal(labelDiagnosticSummary({ basis: null, fields: {} }).outcome, 'NO_BASIS');
  assert.equal(labelDiagnosticSummary({ basis: 'grams', fields: {} }).outcome, 'NO_FIELDS');
  assert.deepEqual(labelDiagnosticSummary({ basis: 'PER_100_ML', fields: { calories: '70', protein: '1', carbs: '9.5' } }),
    { outcome: 'PARTIAL', missing: ['Жиры'] });
  assert.deepEqual(labelDiagnosticSummary({ basis: 'grams', fields: { calories: '80', protein: '2.5', fat: '0', carbs: '15.4' } }),
    { outcome: 'COMPLETE', missing: [] });
});
