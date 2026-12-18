import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogProductPayload, readCatalogProductOffer } from '../catalogProductOffer';

test('offer payload is an explicit allowlist; no normal save creates a readable offer', () => {
  const personal = {
    name: ' Тестовый продукт ', brand: ' Тест ', barcode: '4600123456789', basis: 'PER_100_ML',
    calories: '70.0', protein: 1, fat: 3.2, carbs: 9.5,
    ownerId: 'private account', grams: 150, date: 'private date', photo: 'private photo', id: 'private product id',
  };
  assert.deepEqual(catalogProductPayload(personal), {
    name: 'Тестовый продукт', brand: 'Тест', barcode: '4600123456789',
    basis: 'PER_100_ML', calories: 70, protein: 1, fat: 3.2, carbs: 9.5,
  });
  assert.equal(readCatalogProductOffer('different owner', 'any key'), undefined);
  assert.equal(catalogProductPayload({ ...personal, fat: '' }), null);
  assert.equal(catalogProductPayload({ ...personal, basis: 'unknown' }), null);
  assert.equal(catalogProductPayload({ ...personal, barcode: 'invalid' })?.barcode, null);
});
