import type { LabelField, ParsedNutritionLabel } from '../utils/nutritionLabelOcr';

// A closed vocabulary only. Never include OCR text, values, names or errors.
export const labelDiagnosticCodes = {
  LOAD: 'Загрузка модуля',
  FILE: 'Проверка формата',
  DECODE: 'Декодирование фото',
  CANVAS: 'Подготовка изображения',
  ENGINE: 'Загрузка распознавания',
  ORIGINAL: 'Первое чтение',
  ORIGINAL_BASIS_CONFLICT: 'Первое чтение: конфликт единиц в блоке КБЖУ',
  SERVING_TABLE_PER_100G: 'Таблица: подтверждена колонка на 100 г',
  ORIGINAL_NO_BASIS: 'Первое чтение: единица не подтверждена',
  ORIGINAL_NO_FIELDS: 'Первое чтение: значения КБЖУ не подтверждены',
  LOW_CONFIDENCE: 'Низкая уверенность первого чтения',
  NO_KCAL_MARKER: 'На первом чтении не видно пометки «ккал»',
  COLUMN: 'Чтение отдельных колонок',
  COLUMN_HEADER_UNIT: 'Колонки: не подтверждён заголовок единицы',
  COLUMN_HEADER_ENERGY: 'Колонки: не подтверждена строка калорийности',
  COLUMN_UNIT_SEARCH: 'Колонки: поиск пропущенного заголовка над строками КБЖУ',
  COLUMN_UNIT_RECHECK: 'Колонки: отдельное чтение заголовка единицы',
  COLUMN_ENERGY_RECHECK: 'Колонки: отдельное чтение строки калорийности',
  COLUMN_ENERGY_RECHECK_FAILED: 'Колонки: повторное чтение не подтвердило калорийность',
  COLUMN_UNIT_RECHECK_FAILED: 'Колонки: повторное чтение не подтвердило единицу',
  COLUMN_RECHECK: 'Колонки: повторное чтение заголовка',
  COLUMN_MISMATCH: 'Колонки: два чтения заголовка не совпали',
  COLUMN_LAYOUT: 'Колонки: не подтверждено расположение строк',
  COLUMN_NAMES: 'Колонки: повторное чтение названий',
  COLUMN_NAME_MISMATCH: 'Колонки: названия строк не совпали',
  COLUMN_CELLS: 'Колонки: чтение ячеек',
  COLUMN_CONFLICT: 'Колонки: единица не совпала с первым чтением',
  TABLE: 'Поиск линий таблицы',
  TABLE_NO_RULES: 'Линии таблицы не найдены',
  TABLE_FIRST: 'Первое чтение таблицы',
  TABLE_SECOND: 'Второе чтение таблицы',
  TABLE_UNIT_MISSING: 'Таблица: хотя бы в одном чтении не подтверждена единица',
  TABLE_UNIT_MISMATCH: 'Таблица: два чтения дали разные единицы',
  TABLE_RETRY: 'Дополнительное чтение таблицы',
  ROWS: 'Повторное чтение отдельных строк',
  ROWS_NOT_FOUND: 'Отдельные строки не найдены',
  ROWS_NO_MATCH: 'Повторное чтение строк не подтвердило пропуски',
  ROWS_LIMIT: 'Истекло время повторного чтения строк',
  TIMEOUT: 'Истекло время обработки',
  INVALID_FILE: 'Неподдерживаемое фото',
  ERROR: 'Этап завершился ошибкой',
  COMPLETE: 'Черновик заполнен',
  PARTIAL: 'Черновик заполнен частично',
  NO_BASIS: 'Не подтверждена единица',
  NO_FIELDS: 'Не подтверждены поля КБЖУ',
} as const;

export type LabelDiagnosticCode = keyof typeof labelDiagnosticCodes;
export type LabelTrace = (code: LabelDiagnosticCode) => void;

const fieldNames: Record<LabelField, string> = { calories: 'Ккал', protein: 'Белки', fat: 'Жиры', carbs: 'Углеводы' };

export function labelDiagnosticSummary(result: ParsedNutritionLabel): { outcome: LabelDiagnosticCode; missing: string[] } {
  const keys = Object.keys(fieldNames) as LabelField[];
  const missing = keys.filter(key => result.fields[key] === undefined).map(key => fieldNames[key]);
  return {
    outcome: !result.basis ? 'NO_BASIS' : missing.length === keys.length ? 'NO_FIELDS' : missing.length ? 'PARTIAL' : 'COMPLETE',
    missing,
  };
}

export function labelDiagnosticEnabled(mode: string, preview: string | undefined, search: string) {
  return mode === 'staging-preview' && preview === 'true' && new URLSearchParams(search).get('ocrDiag') === '1';
}
