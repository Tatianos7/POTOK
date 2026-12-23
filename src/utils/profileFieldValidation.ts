import { parseProfileBirthDate } from './profileBirthDate';

export const PROFILE_MAX_AGE = 130;

export function isProfilePhoneValid(value: string): boolean {
  const clean = value.trim();
  if (!/^\+?[0-9() .\-]+$/.test(clean)) return false;
  const count = clean.replace(/\D/g, '').length;
  return count >= 7 && count <= 15;
}

export function validateProfileFieldPatch(
  values: { age?: number | null; birthDate?: string | null; phone?: string | null; exerciseVisualSex?: unknown },
  today = new Date(),
): void {
  if (values.exerciseVisualSex != null && values.exerciseVisualSex !== 'female' && values.exerciseVisualSex !== 'male') {
    throw new Error('Выберите вариант иллюстраций из списка.');
  }
  if (values.birthDate != null) {
    const dob = parseProfileBirthDate(values.birthDate, today);
    if (!dob || dob.age > PROFILE_MAX_AGE) {
      throw new Error('Проверьте дату рождения: она не может быть в будущем или давать возраст старше 130 лет.');
    }
    if (values.age !== undefined && values.age !== dob.age) {
      throw new Error('Возраст должен совпадать с датой рождения.');
    }
  }
  if (values.age != null && (!Number.isInteger(values.age) || values.age < 0 || values.age > PROFILE_MAX_AGE)) {
    throw new Error('Введите возраст целым числом от 0 до 130 лет.');
  }
  if (values.phone != null && !isProfilePhoneValid(values.phone)) {
    throw new Error('Введите номер телефона: от 7 до 15 цифр. Можно использовать +, пробелы, скобки и дефисы.');
  }
}
