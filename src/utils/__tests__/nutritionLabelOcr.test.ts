import test from 'node:test';
import assert from 'node:assert/strict';
import { agreeOnNutritionLabel, isClearlyInconsistentLabelFat, parseIsolatedNutritionRow, parseNutritionLabel } from '../nutritionLabelOcr';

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

test('reads wrapped milk nutrition on 100 g without a preposition, ignoring lactose and kJ', () => {
  const text = 'Состав: молоко нормализованное\nПищевая ценность 100 г продукта: жир - 1,8 г; белок - 3,0 г;\n' +
    'углеводы - 4,7 г, из которых лактозы - 0,01 г. Энергетическая\nценность (калорийность) - 197 кДж / 47 ккал.';
  assert.deepEqual(parseNutritionLabel(text), {
    basis: 'grams',
    fields: { protein: '3.0', fat: '1.8', carbs: '4.7', calories: '47' },
  });
});

test('accepts explicit 100 ml nutrition without treating package volume as the basis', () => {
  assert.deepEqual(parseNutritionLabel('Объём 500 мл. Пищевая ценность 100 мл продукта: белок 2 г; жир 1 г; углеводы 7 г. Энергетическая ценность (калорийность): 188 кДж / 45 ккал.'), {
    basis: 'PER_100_ML',
    fields: { protein: '2', fat: '1', carbs: '7', calories: '45' },
  });
  assert.deepEqual(parseNutritionLabel('Масса нетто: 100 г; жир 2 г; белок 3 г.'), { basis: null, fields: {} });
  assert.deepEqual(parseNutritionLabel('Пищевая ценность 100 г и на 100 мл: жир 2 г; белок 3 г.'), { basis: null, fields: {} });
});

test('reads units before numbers and the kcal in a labeled kJ (kcal) table', () => {
  const text = 'Пищевая ценность (на 100 мл продукта)\nЭнергетическая ценность, кДж (ккал) 300 (70)\n' +
    'Белки, г _____ 1\nЖиры, г      3,2\nУглеводы, г      9,5\nСоль, г      0,1\nКальций, мг      120';
  assert.deepEqual(parseNutritionLabel(text), {
    basis: 'PER_100_ML', fields: { calories: '70', protein: '1', fat: '3.2', carbs: '9.5' },
  });
});

test('rejects uncertain units, extra numerical columns and conflicting table renderings', () => {
  assert.deepEqual(parseNutritionLabel('Пищевая ценность (на 100 мл)\nБелки, г     1   3\nЖиры, г     2 / 4\nЭнергетическая ценность, кДж (ккал) 300 (70) 600 (140)'), {
    basis: 'PER_100_ML', fields: {},
  });
  assert.deepEqual(agreeOnNutritionLabel(
    { basis: 'PER_100_ML', fields: { calories: '70', protein: '1.0', fat: '3.2', carbs: '9.5' } },
    { basis: 'PER_100_ML', fields: { calories: '70', protein: '1', fat: '32' } },
  ), { basis: 'PER_100_ML', fields: { calories: '70', protein: '1.0' } });
  assert.deepEqual(agreeOnNutritionLabel({ basis: 'PER_100_ML', fields: { calories: '70' } },
    { basis: 'grams', fields: { calories: '70' } }), { basis: null, fields: {} });
});

test('reads an anchored table row even when OCR emits one space after the unit', () => {
  const header = 'Пищевая ценность (на 100 мл продукта)\n';
  assert.deepEqual(parseNutritionLabel(header + 'Жиры, г 3,2').fields, { fat: '3.2' });
  assert.deepEqual(parseNutritionLabel(header + 'Жиры, г 3,2 4,2').fields, {});
  assert.deepEqual(parseNutritionLabel(header + 'Жиры, г 3,2–4,2').fields, {});
});

test('retry corroborates a missed fat row but never outvotes a contradictory reading or basis', () => {
  const basis = 'PER_100_ML' as const;
  const a = { basis, fields: { calories: '70', protein: '1', fat: '3.2', carbs: '9.5' } };
  const b = { basis, fields: { calories: '70', protein: '1', carbs: '9.5' } };
  const retry = { basis, fields: { fat: '3.20' } };
  assert.deepEqual(agreeOnNutritionLabel(a, b, retry), a);
  assert.deepEqual(agreeOnNutritionLabel(a, b, { basis, fields: { fat: '8.2' } }), b);
  assert.deepEqual(agreeOnNutritionLabel(a, { ...b, fields: { ...b.fields, fat: '8.2' } }, retry), b);
  assert.deepEqual(agreeOnNutritionLabel(a, b, { basis: 'grams', fields: { fat: '3.2' } }), { basis: null, fields: {} });
  assert.deepEqual(agreeOnNutritionLabel(b, b, retry), b);
});

test('an isolated row requires a named nutrient, grams, and exactly one value', () => {
  assert.deepEqual(parseIsolatedNutritionRow('Жиры, г.     3,2\n'), { field: 'fat', value: '3.2' });
  assert.deepEqual(parseIsolatedNutritionRow('Жиры. г    ‚3,2'), { field: 'fat', value: '3.2' });
  for (const text of ['3,2', 'Жиры, г 3,2 32', 'Жиры, г 3,2–4,5', 'Жиры, г ‚32', 'Жиры, % 3,2', 'Жиры, г -3,2', 'Жиры, г 3,2 мг', 'Соль, г 3,2']) {
    assert.equal(parseIsolatedNutritionRow(text), null, text);
  }
  assert.equal(isClearlyInconsistentLabelFat('32', '70'), true);
  assert.equal(isClearlyInconsistentLabelFat('3.2', '70'), false);
  assert.equal(isClearlyInconsistentLabelFat('100', '884'), false);
});

test('nutrition basis ignores net weight, even on a separate line', () => {
  const values = '\nБелки 1 г\nЖиры 3,2 г\nУглеводы 9,5 г\n70 ккал';
  const fields = { calories: '70', protein: '1', fat: '3.2', carbs: '9.5' };
  const noBasis = { basis: null, fields: {} };
  assert.deepEqual(parseNutritionLabel('Масса нетто:\n100 г\nПищевая ценность' + values), noBasis);
  assert.deepEqual(parseNutritionLabel('Масса нетто:\n100 г\nПищевая ценность на 100 мл' + values), { basis: 'PER_100_ML', fields });
  assert.deepEqual(parseNutritionLabel('Масса нетто:\nна 100 г\nПищевая ценность' + values), noBasis);
  assert.deepEqual(parseNutritionLabel('Масса нетто 100 г. Пищевая ценность на 100 мл' + values), { basis: 'PER_100_ML', fields });
  assert.deepEqual(parseNutritionLabel('Пищевая ценность\n100 г' + values), { basis: 'grams', fields });
  assert.deepEqual(parseNutritionLabel('Пищевая ценность на 100 г и на 100 мл' + values), noBasis);
});

test('does not trust a unitless decimal that could include a misread grams glyph', () => {
  const basis = 'PER_100_ML' as const;
  const fields = { calories: '70', protein: '1', carbs: '9.5' };
  const misread = parseNutritionLabel('Пищевая ценность на 100 мл\nБелки 1 г\nЖиры 3,29\nУглеводы 9,5 г\n70 ккал');
  assert.deepEqual(misread, { basis, fields });
  assert.deepEqual(agreeOnNutritionLabel(misread, misread), { basis, fields });
});
