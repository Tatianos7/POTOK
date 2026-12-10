import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isProfilePhoneValid, validateProfileFieldPatch } from '../profileFieldValidation';

test('validates changed profile fields without rewriting unchanged values', () => {
  const today = new Date(2026, 11, 10, 12);
  for (const phone of ['+7 (999) 123-45-67', '8 999 1234567', '+31 6 1234 5678', '1234567']) assert.equal(isProfilePhoneValid(phone), true);
  for (const phone of ['это текст', '1234', '++79991234567', '+1234567890123456']) assert.equal(isProfilePhoneValid(phone), false);
  assert.throws(() => validateProfileFieldPatch({ age: 300 }, today), /возраст/);
  assert.throws(() => validateProfileFieldPatch({ age: 20.5 }, today), /возраст/);
  assert.throws(() => validateProfileFieldPatch({ birthDate: '2000-12-10', age: 23 }, today), /совпадать/);
  assert.throws(() => validateProfileFieldPatch({ birthDate: '2099-12-10' }, today), /дату рождения/);
  assert.throws(() => validateProfileFieldPatch({ birthDate: '1800-12-10' }, today), /дату рождения/);
  assert.throws(() => validateProfileFieldPatch({ phone: 'не номер' }, today), /номер телефона/);
  assert.doesNotThrow(() => validateProfileFieldPatch({ birthDate:'2000-12-10', age:26 }, today));
  assert.doesNotThrow(() => validateProfileFieldPatch({ birthDate:null, age:null, phone:null }, today));
  assert.doesNotThrow(() => validateProfileFieldPatch({}, today));
});
