import test from 'node:test';
import assert from 'node:assert/strict';

import { getGoalTargetRange, validateGoalInput, type GoalInputLike } from '../goalValidation';

const validGoalInput: GoalInputLike = {
  age: '32',
  weight: '72',
  height: '174',
  lifestyle: 'moderate',
  goal: 'weight-loss',
  targetWeight: '68',
};

test('empty age does not pass goal validation', () => {
  const result = validateGoalInput({ ...validGoalInput, age: '' });

  assert.equal(result.isValid, false);
  assert.equal(result.errors.age, 'Укажите возраст от 18 до 100 лет.');
});

test('age below 18 does not pass goal validation', () => {
  const result = validateGoalInput({ ...validGoalInput, age: '17' });

  assert.equal(result.isValid, false);
  assert.equal(result.errors.age, 'Укажите возраст от 18 до 100 лет.');
});

test('age above 100 does not pass goal validation', () => {
  const result = validateGoalInput({ ...validGoalInput, age: '101' });

  assert.equal(result.isValid, false);
  assert.equal(result.errors.age, 'Укажите возраст от 18 до 100 лет.');
});

test('weight below 30 does not pass goal validation', () => {
  const result = validateGoalInput({ ...validGoalInput, weight: '29' });

  assert.equal(result.isValid, false);
  assert.equal(result.errors.weight, 'Укажите вес от 30 до 300 кг.');
});

test('weight above 300 does not pass goal validation', () => {
  const result = validateGoalInput({ ...validGoalInput, weight: '301' });

  assert.equal(result.isValid, false);
  assert.equal(result.errors.weight, 'Укажите вес от 30 до 300 кг.');
});

test('height below 120 does not pass goal validation', () => {
  const result = validateGoalInput({ ...validGoalInput, height: '119' });

  assert.equal(result.isValid, false);
  assert.equal(result.errors.height, 'Укажите рост от 120 до 250 см.');
});

test('height above 250 does not pass goal validation', () => {
  const result = validateGoalInput({ ...validGoalInput, height: '251' });

  assert.equal(result.isValid, false);
  assert.equal(result.errors.height, 'Укажите рост от 120 до 250 см.');
});

test('missing activity does not pass goal validation', () => {
  const result = validateGoalInput({ ...validGoalInput, lifestyle: '' });

  assert.equal(result.isValid, false);
  assert.equal(result.errors.lifestyle, 'Выберите уровень активности.');
});

test('missing goal type does not pass goal validation', () => {
  const result = validateGoalInput({ ...validGoalInput, goal: '' });

  assert.equal(result.isValid, false);
  assert.equal(result.errors.goal, 'Выберите цель.');
});

test('valid goal input passes validation', () => {
  const result = validateGoalInput(validGoalInput);

  assert.equal(result.isValid, true);
  assert.deepEqual(result.errors, {});
});

test('weight loss passes when target weight is lower than current weight', () => {
  const result = validateGoalInput({ ...validGoalInput, goal: 'weight-loss', weight: '70', targetWeight: '69' });

  assert.equal(result.isValid, true);
});

test('weight loss fails when target weight is equal to current weight', () => {
  const result = validateGoalInput({ ...validGoalInput, goal: 'weight-loss', weight: '70', targetWeight: '70' });

  assert.equal(result.isValid, false);
  assert.equal(result.errors.targetWeight, 'Для похудения целевой вес должен быть меньше текущего.');
});

test('weight loss fails when target weight is higher than current weight', () => {
  const result = validateGoalInput({ ...validGoalInput, goal: 'weight-loss', weight: '70', targetWeight: '80' });

  assert.equal(result.isValid, false);
  assert.equal(result.errors.targetWeight, 'Для похудения целевой вес должен быть меньше текущего.');
});

test('mass gain passes when target weight is higher than current weight', () => {
  const result = validateGoalInput({ ...validGoalInput, goal: 'gain', weight: '70', targetWeight: '71' });

  assert.equal(result.isValid, true);
});

test('mass gain fails when target weight is equal to current weight', () => {
  const result = validateGoalInput({ ...validGoalInput, goal: 'gain', weight: '70', targetWeight: '70' });

  assert.equal(result.isValid, false);
  assert.equal(result.errors.targetWeight, 'Для набора массы целевой вес должен быть больше текущего.');
});

test('mass gain fails when target weight is lower than current weight', () => {
  const result = validateGoalInput({ ...validGoalInput, goal: 'gain', weight: '70', targetWeight: '60' });

  assert.equal(result.isValid, false);
  assert.equal(result.errors.targetWeight, 'Для набора массы целевой вес должен быть больше текущего.');
});

test('maintain goal does not require target weight', () => {
  const { targetWeight: _targetWeight, ...input } = validGoalInput;
  const result = validateGoalInput({ ...input, goal: 'maintain' });

  assert.equal(result.isValid, true);
  assert.equal(result.errors.targetWeight, undefined);
});

test('validates the target against the same available ranges as the sliders', () => {
  for (const targetWeight of ['-5', '39', '151']) {
    assert.equal(validateGoalInput({ ...validGoalInput, weight: '170', targetWeight }).isValid, false);
  }
  for (const targetWeight of ['71', '100']) {
    assert.equal(validateGoalInput({ ...validGoalInput, goal: 'gain', weight: '70', targetWeight }).isValid, true);
  }
  assert.equal(validateGoalInput({ ...validGoalInput, goal: 'gain', weight: '70', targetWeight: '101' }).isValid, false);
});

test('explains when no permissible target exists without changing the existing ranges', () => {
  assert.match(validateGoalInput({ ...validGoalInput, weight: '40', targetWeight: '39' }).errors.targetWeight ?? '', /нет целевого веса ниже/);
  assert.match(validateGoalInput({ ...validGoalInput, goal: 'gain', weight: '150', targetWeight: '151' }).errors.targetWeight ?? '', /нет целевого веса выше/);
});

test('adult BMI floor is rounded up and new goals check the same limit as the slider', () => {
  const input = { ...validGoalInput, weight: '75', height: '175' };
  const range = getGoalTargetRange('weight-loss', 75, 175);
  assert.equal(range?.min, 56.7);
  assert.equal(range?.max, 74.9);
  for (const value of ['45', '56.6', '56.69', '56.71', '75']) {
    assert.equal(validateGoalInput({ ...input, targetWeight: value }).isValid, false, value);
  }
  for (const value of ['56.7', '57', '74.9']) {
    assert.equal(validateGoalInput({ ...input, targetWeight: value }).isValid, true, value);
  }
  assert.equal(getGoalTargetRange('weight-loss', 75, 200)?.min, 74);
  assert.equal(getGoalTargetRange('weight-loss', 75, 120)?.min, 40);
});

test('weight loss cannot be selected where no lower valid target exists', () => {
  const input = { ...validGoalInput, height: '175', targetWeight: '56.7' };
  for (const weight of ['55', '56.65', '56.7']) {
    assert.match(validateGoalInput({ ...input, weight }).errors.targetWeight ?? '', /Похудение недоступно/);
  }
  assert.equal(validateGoalInput({ ...input, weight: '56.8' }).isValid, true);
  assert.equal(validateGoalInput({ ...input, weight: '55', goal: 'maintain' }).isValid, true);
});

test('gain still respects its existing limits and may not save a new target below the BMI floor', () => {
  const input = { ...validGoalInput, goal: 'gain', weight: '48', height: '175' };
  assert.equal(getGoalTargetRange('gain', 48, 175)?.min, 56.7);
  assert.equal(validateGoalInput({ ...input, targetWeight: '54' }).isValid, false);
  assert.equal(validateGoalInput({ ...input, targetWeight: '56.7' }).isValid, true);
  assert.equal(validateGoalInput({ ...input, targetWeight: '78.1' }).isValid, false);
  assert.match(validateGoalInput({ ...input, height: '250', targetWeight: '78' }).errors.targetWeight ?? '', /выше доступного диапазона/);
});
