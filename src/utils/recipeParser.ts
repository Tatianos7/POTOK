import { pieceWeights, productSpecificUnitConversions } from '../data/unitConversions';

export type NormalizedUnit =
  | 'g'
  | 'kg'
  | 'ml'
  | 'l'
  | 'pcs'
  | 'tsp'
  | 'tbsp'
  | 'spoon'
  | 'pinch'
  | 'clove'
  | 'slice'
  | 'cup'
  | null;

export interface ParsedRecipeIngredient {
  original: string;
  name: string;
  amount: number | null;
  unit: NormalizedUnit;
  amountText: string;
  amountGrams: number;
  gramsEquivalent: number;
  originalAmount: number | null;
  originalUnit: string | null;
  quantity: number | null;
  quantity_g: number;
  displayAmount: string | null;
  displayUnit: string | null;
  unitConversionWarning?: string | null;
  weightIsEstimate?: boolean;
}

const DECIMAL = String.raw`\d+(?:[.,]\d+)?`;
const FRACTIONS: Record<string, number> = { '½': 1/2, '¼': 1/4, '¾': 3/4, '⅓': 1/3, '⅔': 2/3 };
const QUANTITY_RE = new RegExp(
  `(?:${DECIMAL}\\s*[-–—]\\s*${DECIMAL}|(?:\\d+\\s+)?\\d+\\s*/\\s*\\d+|(?:\\d+\\s*)?[½¼¾⅓⅔]|${DECIMAL})`, 'gu',
);
type Quantity = { value: number; originalText: string; index: number; range: boolean };
const WORD_BOUNDARY_LEFT = String.raw`(?:^|[^\p{L}\p{N}_])`;
const WORD_BOUNDARY_RIGHT = String.raw`(?![\p{L}\p{N}_])`;

interface UnitDefinition {
  norm: Exclude<NormalizedUnit, null>;
  display: string;
  variants: string[];
  calculation: 'mass' | 'volume' | 'product-rule';
  baseFactor: number;
}

interface UnitMatch {
  unit: UnitDefinition;
  raw: string;
  start: number;
  end: number;
  preserveInName?: boolean;
}

interface UnknownUnitMatch {
  raw: string;
  start: number;
  end: number;
}

const UNIT_DEFINITIONS: UnitDefinition[] = [
  {
    norm: 'tbsp',
    display: 'столовая ложка',
    variants: ['ст.л.', 'ст.л', 'ст. л.', 'ст. л', 'ст л', 'столовая ложка', 'столовую ложку', 'столовые ложки', 'столовых ложек', 'ст ложка'],
    calculation: 'product-rule',
    baseFactor: 1,
  },
  {
    norm: 'tsp',
    display: 'чайная ложка',
    variants: ['ч.л.', 'ч.л', 'ч. л.', 'ч. л', 'ч л', 'чайная ложка', 'чайную ложку', 'чайные ложки', 'чайных ложек', 'чайн. ложка'],
    calculation: 'product-rule',
    baseFactor: 1,
  },
  {
    norm: 'kg',
    display: 'кг',
    variants: ['кг', 'килограмм', 'килограмма', 'килограммов'],
    calculation: 'mass',
    baseFactor: 1000,
  },
  {
    norm: 'g',
    display: 'г',
    variants: ['г', 'г.', 'гр', 'гр.', 'грамм', 'грамма', 'граммов'],
    calculation: 'mass',
    baseFactor: 1,
  },
  {
    norm: 'ml',
    display: 'мл',
    variants: ['мл', 'мл.', 'миллилитр', 'миллилитра', 'миллилитров'],
    calculation: 'volume',
    baseFactor: 1,
  },
  {
    norm: 'l',
    display: 'л',
    variants: ['л', 'л.', 'литр', 'литра', 'литров'],
    calculation: 'volume',
    baseFactor: 1000,
  },
  {
    norm: 'pcs',
    display: 'шт',
    variants: ['шт', 'шт.', 'штука', 'штуки', 'штук'],
    calculation: 'product-rule',
    baseFactor: 1,
  },
  {
    norm: 'spoon',
    display: 'ложка',
    variants: ['ложка', 'ложки', 'ложек'],
    calculation: 'product-rule',
    baseFactor: 1,
  },
  {
    norm: 'pinch',
    display: 'щепотка',
    variants: ['щепотка', 'щепотки', 'щепоток'],
    calculation: 'product-rule',
    baseFactor: 1,
  },
  {
    norm: 'clove',
    display: 'зубчик',
    variants: ['зубчик', 'зубчика', 'зубчиков', 'долька', 'дольки', 'долек', 'долей'],
    calculation: 'product-rule',
    baseFactor: 1,
  },
  {
    norm: 'slice',
    display: 'ломтик',
    variants: ['ломтик', 'ломтика', 'ломтиков', 'кусок', 'куска', 'кусков', 'кусочек', 'кусочка'],
    calculation: 'product-rule',
    baseFactor: 1,
  },
  {
    norm: 'cup',
    display: 'стакан',
    variants: ['стакан', 'стакана', 'стаканов'],
    calculation: 'product-rule',
    baseFactor: 1,
  },
];

const UNIT_VARIANTS = UNIT_DEFINITIONS.flatMap((unit) =>
  unit.variants.map((variant) => ({ unit, variant }))
).sort((a, b) => b.variant.length - a.variant.length);

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const makeUnitRegex = (variant: string, atStart: boolean, atEnd: boolean) => {
  const escaped = escapeRegExp(variant).replace(/\s+/g, String.raw`\s+`);
  const left = atStart ? String.raw`^\s*(?:-\s*)?` : WORD_BOUNDARY_LEFT;
  const right = atEnd ? String.raw`\s*$` : WORD_BOUNDARY_RIGHT;
  return new RegExp(`${left}(${escaped})${right}`, 'iu');
};

const compact = (value: string) => value.replace(/\s+/g, ' ').trim();

function readQuantities(text: string): Quantity[] {
  const decimal = (n: string) => Number(n.replace(',', '.'));
  return Array.from(text.matchAll(QUANTITY_RE)).flatMap(match => {
    const originalText = match[0];
    const index = match.index ?? 0;
    // Fat percentage or another label qualifier is not an ingredient amount.
    if (/^\s*%/u.test(text.slice(index + originalText.length))) return [];
    const range = originalText.split(/\s*[-–—]\s*/u);
    const asciiFraction = originalText.match(/^(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)$/u);
    const unicodeFraction = originalText.match(/^(\d+)?\s*([½¼¾⅓⅔])$/u);
    const negative = /(?:^|\s)[-−]$/u.test(text.slice(0, index));
    const value = negative ? NaN : range.length === 2 ? (decimal(range[0]) + decimal(range[1])) / 2 :
      asciiFraction ? Number(asciiFraction[1] ?? 0) + Number(asciiFraction[2]) / Number(asciiFraction[3]) :
      unicodeFraction ? Number(unicodeFraction[1] ?? 0) + FRACTIONS[unicodeFraction[2]] : decimal(originalText);
    return [{ value, originalText, index, range: range.length === 2 }];
  });
}
function findUnitNearNumber(text: string, numberStart: number, numberEnd: number): UnitMatch | null {
  const after = text.slice(numberEnd);
  for (const { unit, variant } of UNIT_VARIANTS) {
    const match = after.match(makeUnitRegex(variant, true, false));
    if (match && match.index !== undefined) {
      const raw = match[1];
      const start = numberEnd + match[0].indexOf(raw);
      return { unit, raw, start, end: start + raw.length };
    }
  }

  const before = text.slice(0, numberStart);
  for (const { unit, variant } of UNIT_VARIANTS) {
    const match = before.match(makeUnitRegex(variant, false, true));
    if (match && match.index !== undefined) {
      const raw = match[1];
      const start = before.lastIndexOf(raw);
      return { unit, raw, start, end: start + raw.length };
    }
  }

  return null;
}

function findUnknownUnitAfterNumber(text: string, numberEnd: number): UnknownUnitMatch | null {
  const after = text.slice(numberEnd);
  const match = after.match(/^\s*((?:мерк[а-яё]*|порци[а-яё]*|упаковк[а-яё]*|пачк[а-яё]*|банк[а-яё]*|горст[а-яё]*))(?!\p{L})/iu);
  if (!match || match.index === undefined) return null;

  const raw = compact(match[1]);
  if (!raw) return null;

  const start = numberEnd + match[0].indexOf(match[1]);
  return { raw, start, end: start + match[1].length };
}

function normalizeProductName(name: string): string {
  let normalized = compact(name.replace(/^[\s.,;:–—-]+|[\s.,;:–—-]+$/gu, ''));

  const replacements: Array<[RegExp, string]> = [
    [/чеснока$/iu, 'чеснок'],
    [/^(?:яйц[аое]|яиц|курин(?:ых|ые|ое) яйц[аое]|куриных яиц|яйц[аое] курин(?:ых|ые|ое)|яиц куриных)$/iu, 'яйцо куриное'],
    [/^говядины(?=\s|$)/iu, 'говядина'],
    [/^майонеза(?=\s|$)/iu, 'майонез'],
    [/^воды$/iu, 'вода'],
    [/^творога(?=\s|$)/iu, 'творог'],
    [/^(?:масла подсолнечного|подсолнечного масла)$/iu, 'масло подсолнечное'],
    [/^растительного масла(?=\s|$)/iu, 'масло растительное'],
    [/^(?:морковки|моркови)$/iu, 'морковь'],
    [/чечевицы$/iu, 'чечевица'],
    [/^луковиц[аыу]$/iu, 'лук'],
    [/масла\s+оливкового/giu, 'масло оливковое'],
    [/масла\s+растительного/giu, 'масло растительное'],
    [/^(масло растительное) нерафинированного$/iu, '$1 нерафинированное'],
    [/^(масло растительное) рафинированного$/iu, '$1 рафинированное'],
    [/масла$/iu, 'масло'],
  ];

  for (const [pattern, replacement] of replacements) {
    normalized = normalized.replace(pattern, replacement);
  }

  return compact(normalized);
}

function findImplicitPieceAfterNumber(text: string, numberEnd: number): UnitMatch | null {
  const after = text.slice(numberEnd);
  const match = after.match(/^\s*([\p{L}]+(?:\s+[\p{L}]+)?)/u);
  if (!match || match.index === undefined) return null;

  const raw = compact(match[1]);
  const normalized = normalizeProductName(raw);
  if (!normalized) return null;

  const hasPieceRule = getPieceWeight(normalized, 'pcs') !== null;
  if (!hasPieceRule) return null;

  const unit = UNIT_DEFINITIONS.find((definition) => definition.norm === 'pcs');
  if (!unit) return null;

  const start = numberEnd + match[0].indexOf(match[1]);
  return {
    unit,
    raw: unit.display,
    start,
    end: start + match[1].length,
    preserveInName: true,
  };
}

function stripKnownUnits(text: string): string {
  let cleaned = text;
  for (const { variant } of UNIT_VARIANTS) {
    cleaned = cleaned.replace(makeUnitRegex(variant, false, false), ' ');
  }
  return compact(cleaned);
}

function getPieceWeight(productName: string, unit: NormalizedUnit): number | null {
  const lowerName = productName.toLowerCase();
  if (unit === 'clove') return lowerName === 'чеснок' ? pieceWeights.чеснок : null;
  const key = lowerName === 'яйцо куриное' ? 'яйцо' : lowerName;
  return Object.prototype.hasOwnProperty.call(pieceWeights, key) ? pieceWeights[key] : null;
}

function getProductSpecificWeight(productName: string, unit: NormalizedUnit): number | null {
  if (!unit) return null;
  const lowerName = productName.toLowerCase();

  const directRule = productSpecificUnitConversions.find(
    (rule) => rule.unit === unit && rule.productKeys.includes(lowerName)
  );

  if (directRule) return directRule.grams;
  if (unit === 'tsp') {
    const tablespoon = productSpecificUnitConversions.find(rule =>
      rule.unit === 'tbsp' && rule.productKeys.includes(lowerName));
    if (tablespoon) return tablespoon.grams / 3;
  }

  if (unit === 'pcs' || unit === 'clove') {
    return getPieceWeight(productName, unit);
  }

  return null;
}

function convertToGrams(
  amount: number,
  unit: UnitDefinition | null,
  productName: string
): { amountGrams: number; warning: string | null } {
  if (!Number.isFinite(amount) || amount <= 0) {
    return { amountGrams: 0, warning: 'Укажите положительное количество ингредиента.' };
  }
  if (!unit) {
    return {
      amountGrams: 0,
      warning: 'Не распознана единица измерения. Укажите г, мл, шт или известную меру.',
    };
  }

  if (unit.calculation === 'mass') {
    return { amountGrams: amount * unit.baseFactor, warning: null };
  }

  if (unit.norm === 'spoon') {
    return { amountGrams: 0, warning: 'Уточните: чайная или столовая ложка. Для точного расчёта можно указать вес в граммах.' };
  }

  if (unit.calculation === 'volume') {
    const milliliters = amount * unit.baseFactor;
    if (productName.toLowerCase() === 'вода') return { amountGrams: milliliters, warning: null };
    // A tablespoon is 15 ml in POTOK's recipe measures. Reuse an existing
    // product rule rather than substituting 1 g/ml or guessing a new density.
    const tablespoon = getProductSpecificWeight(productName, 'tbsp');
    if (tablespoon !== null) return { amountGrams: milliliters * (tablespoon / 15), warning: null };
    return {
      amountGrams: 0,
      warning: `Для «${productName}» нет правила пересчёта из ${unit.display}. Укажите вес в граммах.`,
    };
  }

  const gramsPerUnit = getProductSpecificWeight(productName, unit.norm);
  if (gramsPerUnit !== null) {
    return { amountGrams: amount * gramsPerUnit, warning: null };
  }

  return {
    amountGrams: 0,
    warning: `Для единицы "${unit.display}" нет правила пересчёта для «${productName}». Укажите вес в граммах.`,
  };
}

function buildName(
  original: string,
  numberInfo: { originalText: string; index: number },
  unitInfo: UnitMatch | null,
  unknownUnitInfo: UnknownUnitMatch | null
): string {
  const chars = original.split('');
  const clearSpan = (start: number, end: number) => {
    for (let i = Math.max(0, start); i < Math.min(chars.length, end); i += 1) {
      chars[i] = ' ';
    }
  };

  clearSpan(numberInfo.index, numberInfo.index + numberInfo.originalText.length);
  if (unitInfo) {
    if (!unitInfo.preserveInName) {
      clearSpan(unitInfo.start, unitInfo.end);
    }
  } else if (unknownUnitInfo) {
    clearSpan(unknownUnitInfo.start, unknownUnitInfo.end);
  }

  return normalizeProductName(chars.join(''));
}

function parseLine(rawLine: string): ParsedRecipeIngredient | null {
  const original = rawLine.trim();
  if (!original) return null;

  const quantities = readQuantities(original);
  const numberInfo = quantities[0];
  if (!numberInfo) {
    const name = normalizeProductName(stripKnownUnits(original));
    return {
      original,
      name: name || original,
      amount: null,
      unit: null,
      amountText: '',
      amountGrams: 0,
      gramsEquivalent: 0,
      originalAmount: null,
      originalUnit: null,
      quantity: null,
      quantity_g: 0,
      displayAmount: null,
      displayUnit: null,
      unitConversionWarning: 'Не указано количество ингредиента.',
    };
  }

  const numberStart = numberInfo.index;
  const numberEnd = numberStart + numberInfo.originalText.length;
  const unitInfo = findUnitNearNumber(original, numberStart, numberEnd) ?? findImplicitPieceAfterNumber(original, numberEnd);
  const unknownUnitInfo = unitInfo ? null : findUnknownUnitAfterNumber(original, numberEnd);
  const name = buildName(original, numberInfo, unitInfo, unknownUnitInfo);
  const productName = name || original;
  const amount = numberInfo.value;
  const displayUnit = unitInfo
    ? (['tsp', 'tbsp', 'spoon', 'pinch', 'clove', 'slice', 'cup'].includes(unitInfo.unit.norm)
      ? compact(unitInfo.raw) : unitInfo.unit.display)
    : unknownUnitInfo?.raw ?? null;
  const sign = /(?:^|\s)([-−])$/u.exec(original.slice(0, numberStart))?.[1] ?? '';
  const displayAmount = sign + numberInfo.originalText;
  const conversion = !name || quantities.length > 1
    ? { amountGrams: 0, warning: !name ? 'Укажите название продукта.' : 'Укажите каждый ингредиент отдельно.' }
    : convertToGrams(amount, unitInfo?.unit ?? null, productName);
  const gramsEquivalent = Math.round(conversion.amountGrams * 100) / 100;
  const amountText = displayUnit ? `${displayAmount} ${displayUnit}` : displayAmount;

  return {
    original,
    name: productName,
    amount: unitInfo ? amount * unitInfo.unit.baseFactor : null,
    unit: unitInfo?.unit.norm ?? null,
    amountText,
    amountGrams: gramsEquivalent,
    gramsEquivalent,
    originalAmount: Number.isFinite(amount) ? amount : null,
    originalUnit: displayUnit,
    quantity: Number.isFinite(amount) ? amount : null,
    quantity_g: gramsEquivalent,
    displayAmount,
    displayUnit,
    unitConversionWarning: conversion.warning,
    weightIsEstimate: !conversion.warning && (numberInfo.range ||
      (unitInfo?.unit.calculation !== 'mass' && productName.toLowerCase() !== 'вода')),
  };
}

export function parseRecipeText(text: string): ParsedRecipeIngredient[] {
  if (!text || !text.trim()) return [];

  const chunks: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const isComma = char === ',' && !(/\d/u.test(text[i-1] ?? '') && /\d/u.test(text[i+1] ?? ''));
    // A period inside «1,5», «г.» or «ст. л.» is not a delimiter; a
    // finished ingredient followed by a new quantity may start a sentence.
    let isSentence = false;
    if (char === '.' && /\s/u.test(text[i+1] ?? '')) {
      const current = parseLine(text.slice(start,i));
      const next = text.slice(i+1).split(/[;\r\n]/u,1)[0].trim();
      const nextQuantity = readQuantities(next)[0];
      // Never split «1 ст. л.» or «250 г. говядины»: the prefix must
      // already include a quantity, recognized unit AND a product.
      isSentence = Boolean(current?.unit && current.name !== current.original && nextQuantity &&
        !/^л(?:\.|\s|$)/iu.test(next) &&
        (nextQuantity.index === 0 || !/[,.]/u.test(next.slice(0,nextQuantity.index))));
    }
    if (!isComma && !isSentence && char !== ';' && char !== '\n' && char !== '\r') continue;
    chunks.push(text.slice(start,i));
    start = i+1;
  }
  chunks.push(text.slice(start));
  return chunks.map(parseLine).filter((value): value is ParsedRecipeIngredient => value !== null);
}

export function runParserTests(): void {
  const tests: Array<{ input: string; expected: Partial<ParsedRecipeIngredient> }> = [
    { input: '250 г говядина постная', expected: { name: 'говядина постная', amount: 250, unit: 'g' } },
    { input: 'говядина постная 250 г', expected: { name: 'говядина постная', amount: 250, unit: 'g' } },
    { input: '1–2 шт. морковки', expected: { name: 'морковь', amount: 1.5, unit: 'pcs' } },
    { input: 'чеснока 3 дольки', expected: { name: 'чеснок', amount: 3, unit: 'clove' } },
    { input: 'масло оливковое 1 столовая ложка', expected: { name: 'масло оливковое', amount: 1, unit: 'tbsp' } },
    { input: 'вода 500 мл.', expected: { name: 'вода', amount: 500, unit: 'ml' } },
  ];

  console.log('Запуск автотестов парсера ингредиентов...\n');

  let passed = 0;
  let failed = 0;

  for (const sample of tests) {
    const parsed = parseRecipeText(sample.input)[0];
    const ok =
      Boolean(parsed) &&
      parsed.name === sample.expected.name &&
      parsed.amount === sample.expected.amount &&
      parsed.unit === sample.expected.unit;

    if (ok) {
      console.log(`PASS: "${sample.input}"`);
      passed++;
    } else {
      console.error(`FAIL: "${sample.input}"`);
      console.error('Expected:', sample.expected);
      console.error('Received:', parsed);
      failed++;
    }
  }

  console.log(`Результаты: ${passed} прошло, ${failed} провалено из ${tests.length}`);
}
