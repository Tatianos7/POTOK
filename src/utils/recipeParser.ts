import { pieceWeights, productSpecificUnitConversions } from '../data/unitConversions';
import { culinaryReferenceFor } from '../data/culinaryMeasureRules';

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
  | 'head'
  | 'clove'
  | 'slice'
  | 'cup'
  | 'glass'
  | 'dessertspoon'
  | 'mg'
  | 'dl'
  | 'oz'
  | 'fl_oz'
  | 'lb'
  | 'portion'
  | 'handful'
  | 'sprig'
  | 'leaf'
  | 'bunch'
  | 'package'
  | 'can'
  | 'jar'
  | 'bottle'
  | 'drop'
  | 'scoop'
  | 'shot'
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
  assumedMeasure?: string;
  measuredMass?: boolean;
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
  { norm:'mg', display:'мг', variants:['мг','миллиграмм','миллиграмма','миллиграммов'], calculation:'mass', baseFactor:0.001 },
  { norm:'oz', display:'унция', variants:['унция','унции','унций','oz'], calculation:'mass', baseFactor:28.349523125 },
  { norm:'lb', display:'фунт', variants:['фунт','фунта','фунтов','lb','lbs'], calculation:'mass', baseFactor:453.59237 },
  { norm:'dl', display:'дл', variants:['дл','децилитр','децилитра','децилитров'], calculation:'volume', baseFactor:100 },
  { norm:'fl_oz', display:'жидкая унция США', variants:['жидкая унция','жидкие унции','жидких унций','fl oz','fl. oz.'], calculation:'volume', baseFactor:29.5735295625 },
  { norm:'dessertspoon', display:'десертная ложка', variants:['десертная ложка','десертные ложки','десертных ложек','дес. л.','дес.л.'], calculation:'product-rule', baseFactor:1 },
  { norm:'glass', display:'стакан', variants:['стакан','стакана','стаканов'], calculation:'product-rule', baseFactor:1 },
  { norm:'portion', display:'порция', variants:['порция','порции','порций','порц.','порц'], calculation:'product-rule', baseFactor:1 },
  { norm:'handful', display:'горсть', variants:['горсть','горсти','горстей'], calculation:'product-rule', baseFactor:1 },
  { norm:'leaf', display:'лист', variants:['лист','листа','листьев','листья','листик','листика','листиков','листочка','листочек','листочков'], calculation:'product-rule', baseFactor:1 },
  { norm:'sprig', display:'веточка', variants:['веточка','веточки','веточек','ветка','ветки','веток'], calculation:'product-rule', baseFactor:1 },
  { norm:'bunch', display:'пучок', variants:['пучок','пучка','пучков','пучки'], calculation:'product-rule', baseFactor:1 },
  { norm:'package', display:'упаковка', variants:['упаковка','упаковки','упаковок','пачка','пачки','пачек','пакет','пакета','пакетов','пакетик','пакетика','пакетиков','саше','брикет','брикета','брикетов'], calculation:'product-rule', baseFactor:1 },
  { norm:'head', display:'головка', variants:['головка','головки','головок','головку'], calculation:'product-rule', baseFactor:1 },
  { norm:'can', display:'банка', variants:['банка','банки','банок','баночка','баночки','баночек'], calculation:'product-rule', baseFactor:1 },
  { norm:'jar', display:'бутыль', variants:['бутыль','бутыли','бутылей'], calculation:'product-rule', baseFactor:1 },
  { norm:'bottle', display:'бутылка', variants:['бутылка','бутылки','бутылок'], calculation:'product-rule', baseFactor:1 },
  { norm:'drop', display:'капля', variants:['капля','капли','капель'], calculation:'product-rule', baseFactor:1 },
  { norm:'scoop', display:'мерная ложка', variants:['мерная ложка','мерные ложки','мерных ложек','скуп','скупа','скупов'], calculation:'product-rule', baseFactor:1 },
  { norm:'shot', display:'рюмка', variants:['рюмка','рюмки','рюмок','стопка','стопки','стопок'], calculation:'product-rule', baseFactor:1 },

  {
    norm: 'tbsp',
    display: 'столовая ложка',
    variants: ['tbsp', 'ст.л.', 'ст.л', 'ст. л.', 'ст. л', 'ст л', 'столовая ложка', 'столовую ложку', 'столовые ложки', 'столовых ложек', 'ст ложка'],
    calculation: 'product-rule',
    baseFactor: 1,
  },
  {
    norm: 'tsp',
    display: 'чайная ложка',
    variants: ['tsp', 'ч.л.', 'ч.л', 'ч. л.', 'ч. л', 'ч л', 'чайная ложка', 'чайную ложку', 'чайные ложки', 'чайных ложек', 'чайн. ложка'],
    calculation: 'product-rule',
    baseFactor: 1,
  },
  {
    norm: 'kg',
    display: 'кг',
    variants: ['kg', 'кг', 'килограмм', 'килограмма', 'килограммов'],
    calculation: 'mass',
    baseFactor: 1000,
  },
  {
    norm: 'g',
    display: 'г',
    variants: ['g', 'г', 'г.', 'гр', 'гр.', 'грамм', 'грамма', 'граммов'],
    calculation: 'mass',
    baseFactor: 1,
  },
  {
    norm: 'ml',
    display: 'мл',
    variants: ['ml', 'мл', 'мл.', 'миллилитр', 'миллилитра', 'миллилитров'],
    calculation: 'volume',
    baseFactor: 1,
  },
  {
    norm: 'l',
    display: 'л',
    variants: ['l', 'л', 'л.', 'литр', 'литра', 'литров'],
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
    variants: ['щепотка', 'щепотки', 'щепоток', 'щепоть', 'щепоти'],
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
    display: 'чашка',
    variants: ['чашка', 'чашки', 'чашек', 'cup', 'cups'],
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

const WORD_AMOUNTS: Readonly<Record<string, number>> = {
  один:1, одна:1, одно:1, одну:1, два:2, две:2, три:3, четыре:4, пять:5,
  шесть:6, семь:7, восемь:8, девять:9, десять:10,
  полтора:1.5, полторы:1.5, пол:0.5, половина:0.5, половину:0.5, четверть:0.25,
};
const WORD_AMOUNT_KEYS = Object.keys(WORD_AMOUNTS).sort((a,b) => b.length-a.length).join('|');
const WORD_AMOUNT_RE = new RegExp(
  WORD_BOUNDARY_LEFT + '((' + WORD_AMOUNT_KEYS + ')(\\s+с\\s+половиной)?)' + WORD_BOUNDARY_RIGHT, 'giu',
);

function readQuantities(text: string): Quantity[] {
  const decimal = (n: string) => Number(n.replace(',', '.'));
  const digits: Quantity[] = Array.from(text.matchAll(QUANTITY_RE)).flatMap(match => {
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
  const words = Array.from(text.matchAll(WORD_AMOUNT_RE)).flatMap(match => {
    const originalText = match[1];
    const index = (match.index ?? 0) + match[0].indexOf(originalText);
    const end = index + originalText.length;
    const prefix = text.slice(0,index);
    // Word quantities are accepted only in culinary quantity positions.
    // Avoid stealing words from the middle of a product or brand name.
    const unit = findUnitNearNumber(text,index,end);
    const leading = /^\s*[-−]?\s*$/u.test(prefix);
    if (!(unit && unit.start >= end) && !(leading && findImplicitPieceAfterNumber(text,end))) return [];
    const amount = WORD_AMOUNTS[match[2].toLowerCase()];
    const value = /(?:^|\s)[-−]$/u.test(prefix) || (match[3] && !Number.isInteger(amount))
      ? NaN : amount + (match[3] ? 0.5 : 0);
    return [{ value, originalText, index, range: false }];
  });
  return [...digits,...words].sort((a,b) => a.index-b.index);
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
  let normalized = compact(name.replace(/\s+без горки(?=\s|$)/giu, ' ').replace(/^[\s.,;:–—-]+|[\s.,;:–—-]+$/gu, ''));

  const replacements: Array<[RegExp, string]> = [
    [/чеснока$/iu, 'чеснок'],
    [/^(?:яйц[аое]|яиц|курин(?:ых|ые|ое) яйц[аое]|куриных яиц|яйц[аое] курин(?:ых|ые|ое)|яиц куриных)$/iu, 'яйцо куриное'],
    [/^говядины(?=\s|$)/iu, 'говядина'],
    [/^майонеза(?=\s|$)/iu, 'майонез'],
    [/^воды$/iu, 'вода'],
    [/^творога(?=\s|$)/iu, 'творог'],
    [/^(?:пшеничн(?:ой|ая|ую) мук(?:а|и|у)|мук(?:а|и|у) пшеничн(?:ой|ая|ую))$/iu, 'мука пшеничная'],
    [/^м[её]д(?:а|у)?$/iu, 'мёд'],
    [/^(?:м[её]да\s+(акациев|вересков|гречишн|дягилев|искусственн|липов|майск|падев|подсолнечн|рапсов|цветочн)ого|(акациев|вересков|гречишн|дягилев|искусственн|липов|майск|падев|подсолнечн|рапсов|цветочн)ого\s+м[её]да)$/iu, 'мёд $1$2ый'],
    [/^(?:соев(?:ого|ый) соус(?:а)?|соус(?:а)? соев(?:ого|ый))$/iu, 'соус соевый'],
    [/^(?:свежего базилика|базилика свежего|свежий базилик|базилик свежий)$/iu, 'базилик свежий'],
    [/^(?:суш[её]ного базилика|базилика суш[её]ного|суш[её]ный базилик|базилик суш[её]ный)$/iu, 'базилик сушеный'],
    [/^(?:средн(?:их|яя|юю|ей|ие) (?:морковки|моркови|морковь)|(?:морковки|моркови|морковь) средн(?:их|яя|юю|ей|ие))$/iu, 'морковь'],
    [/^муки$/iu, 'мука'],
    [/^сахара$/iu, 'сахар'],
    [/^соли поваренной$/iu, 'соль поваренная'],
    [/^соли$/iu, 'соль'],
    [/^укропа$/iu, 'укроп'],
    [/^петрушки$/iu, 'петрушка'],
    [/^миндаля$/iu, 'миндаль'],
    [/^хлеба(?=\s|$)/iu, 'хлеб'],
    [/^хлеб пшеничного$/iu, 'хлеб пшеничный'],
    [/^хлеб цельнозернового$/iu, 'хлеб цельнозерновой'],
    [/^молока(?=\s|$)/iu, 'молоко'],
    [/^фундука$/iu, 'фундук'],
    [/^грецких орехов$/iu, 'грецкие орехи'],
    [/^майонез лёгкого$/iu, 'майонез лёгкий'],
    [/^майонез диетического$/iu, 'майонез диетический'],
    [/^(?:масла подсолнечного|подсолнечного масла)$/iu, 'масло подсолнечное'],
    [/^растительного масла(?=\s|$)/iu, 'масло растительное'],
    [/^(?:морковки|моркови)$/iu, 'морковь'],
    [/чечевицы$/iu, 'чечевица'],
    [/^луковиц[аыу]$/iu, 'лук'],
    [/^(?:оливков(?:ого|ое) масл(?:а|о)|масл(?:а|о) оливков(?:ого|ое))$/iu, 'масло оливковое'],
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
  const lowerName = productName.toLowerCase();
  if (unit === 'pcs' || unit === 'clove') {
    const direct = productSpecificUnitConversions.find(rule =>
      rule.unit === unit && rule.productKeys.includes(lowerName));
    return direct?.grams ?? getPieceWeight(productName,unit);
  }
  const ref = culinaryReferenceFor(productName);
  if (unit === 'head') return ['лук','лук репчатый'].includes(lowerName) ? getProductSpecificWeight(productName,'pcs') : null;
  if (unit === 'can') return ref?.gramsPerCan ?? null;
  if (unit === 'portion') return ref?.gramsPerServing ??
    (lowerName === 'яйцо куриное' ? getPieceWeight(productName,'pcs') : null);
  if (unit === 'pinch') return ref?.gramsPerPinch ?? null;
  if (unit === 'leaf') return ref?.gramsPerLeaf ?? null;
  if (unit === 'sprig') return ref?.gramsPerSprig ?? null;
  if (unit === 'slice') return ref?.gramsPerSlice ?? null;
  if (unit === 'handful') return ref?.gramsPerHandful ?? null;
  if (unit === 'bunch') return ref?.gramsPerBunch ?? null;
  return null;
}

const volumePerMeasure: Partial<Record<Exclude<NormalizedUnit,null>,number>> = {
  spoon:15,tbsp:15,tsp:5,dessertspoon:10,cup:240,glass:250,shot:50,
};
const measureDefaultLabel: Partial<Record<Exclude<NormalizedUnit,null>,string>> = {
  spoon:'столовая ложка без горки',cup:'чашка 240 мл',glass:'стакан 250 мл',shot:'рюмка 50 мл',
};
function gramsPerMl(productName: string): number | null {
  const lowerName=productName.toLowerCase();
  if (lowerName==='вода') return 1;
  const ref=culinaryReferenceFor(productName) ??
    (/^мёд (?:акациевый|вересковый|гречишный|дягилевый|липовый|майский|падевый|подсолнечный|рапсовый|цветочный)$/iu.test(productName)
      ? culinaryReferenceFor('мёд') : undefined);
  if (ref?.gramsPerMl) return ref.gramsPerMl;
  if (ref?.gramsPerTbsp) return ref.gramsPerTbsp/15;
  if (ref?.gramsPerCup) return ref.gramsPerCup/240;
  const rule=productSpecificUnitConversions.find(rule=>rule.unit==='tbsp' && rule.productKeys.includes(lowerName));
  return rule ? rule.grams/15 : null;
}

function convertToGrams(
  amount: number, unit: UnitDefinition | null, productName: string, measureOverride?: number,
): { amountGrams: number; warning: string | null; assumedMeasure?: string } {
  if (!Number.isFinite(amount) || amount <= 0) {
    return { amountGrams: 0, warning: 'Укажите положительное количество ингредиента.' };
  }
  if (measureOverride !== undefined) {
    return {amountGrams:measureOverride, warning:null};
  }
  if (!unit) {
    return {amountGrams:0,warning:'Не распознана единица измерения. Укажите г, мл, шт или известную меру.'};
  }
  if (unit.calculation === 'mass') return {amountGrams:amount*unit.baseFactor,warning:null};
  const fixedVolume = unit.calculation === 'volume' ? unit.baseFactor : volumePerMeasure[unit.norm];
  if (fixedVolume !== undefined) {
    const density=gramsPerMl(productName);
    if (density !== null) {
      return {amountGrams:amount*fixedVolume*density,warning:null,assumedMeasure:measureDefaultLabel[unit.norm]};
    }
  } else {
    const grams=getProductSpecificWeight(productName,unit.norm);
    if (grams !== null) return {amountGrams:amount*grams,warning:null,
      assumedMeasure: unit.norm === 'can' ? culinaryReferenceFor(productName)?.canAssumption : undefined};
  }
  return {
    amountGrams:0,
    warning:`Для единицы "${unit.display}" нет правила пересчёта для «${productName}». Можно добавить вес, например «(по 150 г)».`,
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
  const sourceLine=rawLine.trim();
  if (!sourceLine) return null;
  // A heaped spoon has no standard volume. Keep it visible to the user
  // and only allow it when a positive measured mass is provided.
  const spoonQualifiers = /(?:^|\s)с горкой(?=\s|$|[),.;])/iu;
  const toTaste = /(?:^|\s)по вкусу(?=\s|$|[),.;])/iu;
  const heaped = spoonQualifiers.test(sourceLine);
  const optionalQuantity = toTaste.test(sourceLine);
  let original=sourceLine.replace(spoonQualifiers,' ').replace(toTaste,' ').replace(/^пол(?=стакана|чашки|ложки|пакета|банки|порции)/iu,'½ ');
  const firstUnit = findUnitNearNumber(original,0,0);
  if (!readQuantities(original).length && firstUnit && firstUnit.unit.calculation === 'product-rule') original='1 '+original;

  const explicit = original.match(/\(\s*(?:(по)\s+)?(\d+(?:[.,]\d+)?)\s*(кг|г|гр|мл|л)\.?\s*\)\s*$/iu);
  const namedWeight = /\s+(по)\s+(\d+(?:[.,]\d+)?)\s*(кг|г|гр|мл|л)\.?\s*$/iu.exec(original);
  const measure = explicit ?? namedWeight;
  const measuredText = measure?.index !== undefined ? original.slice(0,measure.index).trimEnd() : original;
  const quantities = readQuantities(measuredText);
  const numberInfo = quantities[0];
  if (!numberInfo) {
    const name = normalizeProductName(stripKnownUnits(original));
    return {
      original: sourceLine,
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
      unitConversionWarning: optionalQuantity ? '«По вкусу» не задаёт количество. Для расчёта укажите вес или меру (например, щепотку соли).' : 'Не указано количество ингредиента.',
    };
  }

  const numberStart = numberInfo.index;
  const numberEnd = numberStart + numberInfo.originalText.length;
  const unitInfo = findUnitNearNumber(measuredText, numberStart, numberEnd) ?? findImplicitPieceAfterNumber(measuredText, numberEnd);
  const unknownUnitInfo = unitInfo ? null : findUnknownUnitAfterNumber(measuredText, numberEnd);
  const name = buildName(measuredText, numberInfo, unitInfo, unknownUnitInfo);
  let productName = name || original;
  if (unitInfo?.unit.norm === 'head' && /^(?:лука|лук|репчатого лука|лука репчатого|лук репчатый)$/iu.test(name)) {
    productName = 'лук репчатый';
  }
  if (unitInfo?.unit.norm === 'leaf' && /^базилик(?:а)?$/iu.test(name)) productName = 'базилик свежий';
  const mediumCarrot = productName === 'морковь' && /(?:^|\s)средн(?:их|яя|юю|ей|ие)(?=\s|$)/iu.test(measuredText)
    ? culinaryReferenceFor(productName)?.gramsPerMediumPiece : undefined;
  if (unitInfo?.unit.norm === 'can' &&
      /^(?:фасол[ьи]|(?:белой\s+)?консервированной фасоли|белой фасоли(?: консервированной)?|фасоль белая консервированная|белая консервированная фасоль)(?:\s+без\s+(?:жидкости|заливки|рассола))?$/iu.test(name)) {
    // A generic can must use a canned food card, never the default for dry beans.
    productName = 'фасоль белая консервированная';
  }
  const amount = numberInfo.value;
  const baseDisplayUnit = unitInfo
    ? (unitInfo.unit.calculation === 'product-rule' && unitInfo.unit.norm !== 'pcs' ? compact(unitInfo.raw) : unitInfo.unit.display)
    : unknownUnitInfo?.raw ?? null;
  const spoonMeasure = Boolean(unitInfo && ['tsp','tbsp','spoon','dessertspoon','scoop'].includes(unitInfo.unit.norm));
  const displayUnit = heaped && spoonMeasure ? `${baseDisplayUnit} с горкой` : baseDisplayUnit;
  const sign = /(?:^|\s)([-−])$/u.exec(original.slice(0, numberStart))?.[1] ?? '';
  const displayAmount = sign + numberInfo.originalText;
  const explicitUnit=measure?.[3]?.toLowerCase();
  const explicitVolume=explicitUnit==='мл'||explicitUnit==='л';
  const explicitFactor=explicitVolume ? (gramsPerMl(productName) ?? Number.NaN) : 1;
  const explicitBase=measure ? Number(measure[2].replace(',','.')) * (explicitUnit==='кг'||explicitUnit==='л'?1000:1)
    * (measure[1]?amount:1) : undefined;
  const primaryDimension = unitInfo?.unit.calculation;
  const explicitGrams=explicitBase === undefined ? undefined : explicitBase * explicitFactor;
  const validExplicit = explicitBase !== undefined && Number.isFinite(explicitBase) && explicitBase>0 &&
    ((primaryDimension === 'mass' && explicitVolume) || (Number.isFinite(explicitGrams) && explicitGrams!>0));
  const primaryBase = amount * (unitInfo?.unit.baseFactor ?? 1);
  const primaryPhysical = primaryDimension === 'mass' || primaryDimension === 'volume';
  const unequal = explicitBase !== undefined && Number.isFinite(primaryBase) && Math.abs(primaryBase-explicitBase)>0.005;
  const sameDimension = primaryDimension === (explicitVolume ? 'volume' : 'mass');
  // Compare absolute quantities in their own dimension. An actual weight
  // on a scale may override a density estimate; water uses 1 g/ml exactly.
  const quantityConflict = primaryPhysical && unequal && (sameDimension || productName.toLowerCase() === 'вода');
  const perUnitConflict = primaryPhysical && Boolean(measure?.[1]);
  const warningForInput = !name ? 'Укажите название продукта.' :
    quantities.length > 1 ? 'Укажите каждый ингредиент отдельно.' :
    perUnitConflict ? 'Для веса или объёма укажите одно количество без «по».' :
    quantityConflict ? primaryDimension === 'volume' && explicitVolume
      ? 'Указаны разные объёмы. Оставьте одно значение.' :
      'Проверьте количество в скобках: оно должно быть положительным и не противоречить основному весу или объёму.' :
    explicitGrams !== undefined && !validExplicit ? explicitVolume && primaryDimension !== 'mass' && !Number.isFinite(explicitFactor)
      ? 'На упаковке указан объём. Для этого продукта нужен вес в граммах.' :
      'Проверьте количество в скобках: оно должно быть положительным.' : null;
  const conversion: ReturnType<typeof convertToGrams> = warningForInput
    ? { amountGrams: 0, warning: warningForInput }
    : heaped && spoonMeasure && (!validExplicit || explicitVolume)
      ? { amountGrams: 0, warning:'У ложки с горкой нет стандартного веса. Укажите вес в граммах, если он известен.' }
      : !validExplicit && unitInfo?.unit.norm === 'pcs' && mediumCarrot !== undefined && Number.isFinite(amount) && amount > 0
        ? { amountGrams: amount * mediumCarrot, warning: null, assumedMeasure: 'средняя морковь: 61 г за штуку по справочнику' }
        : convertToGrams(amount, unitInfo?.unit ?? null, productName,
          primaryDimension === 'mass' && explicitVolume ? undefined : explicitGrams);
  const gramsEquivalent = Math.round(conversion.amountGrams * 100) / 100;
  const usableWeight = Number.isFinite(gramsEquivalent) && gramsEquivalent > 0 && gramsEquivalent <= 999999.99;
  const warning = conversion.warning ?? (usableWeight ? null : 'Вес вне диапазона расчёта в граммах.');
  const amountText = [displayAmount,displayUnit].filter(Boolean).join(' ');

  return {
    original: sourceLine,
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
    unitConversionWarning: warning,
    measuredMass: validExplicit && !explicitVolume && !warning,
    assumedMeasure: conversion.assumedMeasure,
    weightIsEstimate: !warning && (
      (validExplicit && explicitVolume && primaryDimension !== 'mass' && productName.toLowerCase() !== 'вода') ||
      (numberInfo.range && (!validExplicit || explicitVolume)) ||
      (!validExplicit && primaryDimension !== 'mass' &&
        (productName.toLowerCase() !== 'вода' || primaryDimension === 'product-rule'))
    ),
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
