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

test('reads wrapped nutrition prose while ignoring kJ, standard, storage and expiry numbers', () => {
  const text = 'Сахар прессованный быстрорастворимый. Содержание в 100 г продукта: углеводы -\n' +
    '100 г. Энергетическая ценность 400 ккал (1700 кДж). Прессован и упакован согласно\n' +
    'ТУ 9111-001-18202230-13. ГОСТ 33222-2015. Хранить при 40 °C и влажности 75%. Срок годности 4 года.';
  assert.deepEqual(parseNutritionLabel(text), { basis: 'grams', fields: { carbs: '100', calories: '400' } });
});

test('parses several marked nutrients in one paragraph but not saturated fat or storage figures', () => {
  const text = 'Пищевая ценность на 100 мл: белки 3,2 г; жиры 2,5 г, в том числе насыщенные жиры 1,5 г; углеводы 4 г. Калорийность 52 ккал. Хранить до 6 градусов.';
  assert.deepEqual(parseNutritionLabel(text), { basis: 'PER_100_ML', fields: { protein: '3.2', fat: '2.5', carbs: '4', calories: '52' } });
});

test('does not pull multiple, negative or contradictory numbers from prose', () => {
  const text = 'На 100 г продукта: белки 10 г / 15 г; жиры -2 г; углеводы 3 г; углеводы 5 г. Хранить: калорийность 900 ккал.';
  assert.deepEqual(parseNutritionLabel(text), { basis: 'grams', fields: {} });
});

test('ignores a stray border mark at a wrapped value without dropping letters or guessing a digit', () => {
  assert.deepEqual(parseNutritionLabel('Содержание в 100 г продукта: углеводы - \\\n100 г. Энергетическая ценность 400 ккал (1700 кДж).'), {
    basis: 'grams', fields: { carbs: '100', calories: '400' },
  });
  assert.deepEqual(parseNutritionLabel('Содержание в 100 г продукта: углеводы - с\n100 г.'), { basis: 'grams', fields: {} });
});
