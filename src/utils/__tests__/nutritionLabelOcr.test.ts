import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNutritionLabel } from '../nutritionLabelOcr';

test('recognizes all four decimal values on a standard 100 g label', () => {
  assert.deepEqual(parseNutritionLabel('Состав\nПищевая ценность на 100 г\nБелки: 8,25 г\nЖиры - 4,0 г\nУглеводы 11.5 г\nЭнергетическая ценность: 485 кДж / 116 ккал'), {
    basis: 'grams', fields: { calories: '116', protein: '8.25', fat: '4.0', carbs: '11.5' },
  });
});
test('does not turn a beverage or a portion into grams', () => {
  assert.deepEqual(parseNutritionLabel('На 100 мл\nБелки 3 г\n52 ккал'), { basis: 'PER_100_ML', fields: { protein: '3', calories: '52' } });
  assert.deepEqual(parseNutritionLabel('На 1 порцию\nБелки 20 г\n180 ккал'), { basis: 'PER_PORTION', fields: { protein: '20', calories: '180' } });
});
test('does not guess between columns or treat the package weight as the basis', () => {
  for (const raw of ['На 100 г и на порцию\nБелки 3 г', 'Масса 100 г\nБелки 3 г', 'Углеводы 100 г\nБелки 3 г']) {
    assert.deepEqual(parseNutritionLabel(raw), { basis: null, fields: {} });
  }
});
test('rejects unclear, negative, conflicting, or multiple numbers and never uses kJ as kcal', () => {
  assert.deepEqual(parseNutritionLabel('На 100 г\nБелки О,5 г\nЖиры -2 г\nУглеводы 7 г / 14 г\nБелки 3 г\nБелки 8 г\n200 кДж'), { basis: 'grams', fields: {} });
});
