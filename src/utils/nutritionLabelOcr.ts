export type LabelBasis = 'grams' | 'PER_100_ML' | 'PER_PORTION';
export type LabelField = 'calories' | 'protein' | 'fat' | 'carbs';
export type ParsedNutritionLabel = { basis: LabelBasis | null; fields: Partial<Record<LabelField, string>> };

const normalizeLabel = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\u00a0/g, ' ').replace(/[–—]/g, '-');

function nutritionBasisMatches(clean: string) {
  const patterns: [LabelBasis, RegExp][] = [
    ['grams', /(?:(?:^|[\s({])(?:на|в|per)\s+|(?:^|[\s.;:])(?:пищевая|энергетическая)\s+ценность\s*[:\-]?\s+)100\s*(?:гр\.?|г(?:рамм(?:ов|а)?)?|g)(?=\s|[,:.)]|$)/im],
    ['PER_100_ML', /(?:(?:^|[\s({])(?:на|в|per)\s+|(?:^|[\s.;:])(?:пищевая|энергетическая)\s+ценность\s*[:\-]?\s+)100\s*(?:мл|ml)(?=\s|[,:.)]|$)/im],
    ['PER_PORTION', /(?:на\s+(?:(?:1|одну)\s+)?порцию|в\s+одной\s+порции|per\s+(?:1\s+)?serving)/i],
  ];
  return patterns.flatMap(([basis, re]) => {
    // A package declaration can also wrap or contain "на/в". Ignore it only
    // up to a new sentence/section, not an actual nutrition header after it.
    const valid = [...clean.matchAll(new RegExp(re.source, re.flags + 'g'))].find(match => {
      const prefix = clean.slice(Math.max(0, match.index - 120), match.index);
      const clause = prefix.split(/[.!?;]|\r?\n[ \t]*\r?\n/).slice(-1)[0] ?? '';
      const source = clause + match[0];
      const pack = [...source.matchAll(/(?:масса\s+(?:нетто|упаковки)|вес\s+упаковки|об[ъь][её]м\s+(?:нетто|упаковки|бутылки))/g)].slice(-1)[0];
      if (!pack) return true;
      const afterPack = source.slice(pack.index + pack[0].length);
      return /(?:пищевая|энергетическая)\s+ценность|калорийность|содержание/i.test(afterPack) ||
        // Net weight is on an earlier completed line, not the heading line.
        /\d\s*(?:г(?:р)?|мл|кг|g|ml|л)(?=[ \t]*\r?\n)/iu.test(afterPack);
    });
    return valid ? [{ basis, match: valid }] : [];
  });
}

export function hasConflictingNutritionBases(value: string) {
  return nutritionBasisMatches(normalizeLabel(value)).length > 1;
}

// Recognize both rows and one nutrition paragraph. Never convert kJ, infer a portion,
// use a package's net weight as the basis, or guess between columns.
export function parseNutritionLabel(value: string): ParsedNutritionLabel {
  const clean = normalizeLabel(value);
  const matched = nutritionBasisMatches(clean);
  if (matched.length !== 1) return { basis: null, fields: {} };
  const [{ basis, match }] = matched;
  const fields: ParsedNutritionLabel['fields'] = {};
  const labels: [Exclude<LabelField, 'calories'>, string][] = [
    ['protein', '(?:белок|белки|белков|protein(?:s)?)'],
    ['fat', '(?:жир|жиры|жиров|fat(?:s)?)'],
    ['carbs', '(?:углеводы|углеводов|carbohydrates?|carbs)'],
  ];
  const number = '(\\d{1,4}(?:[.,]\\d{1,2})?)';
  const sep = '\\s*(?:[:=]\\s*|-\\s+)?';
  const energy = '(?:энергетическая\\s+ценность(?:\\s*\\(\\s*калорийность\\s*\\))?|калорийность|энергия|energy|calories)';
  const kjBefore = '(?:\\d{1,5}(?:[.,]\\d{1,2})?\\s*(?:кдж|kj)\\s*[/;()]?\\s*)?';
  // Packaging data is not a continuation of the nutrition paragraph.
  const sectionsEnd = /(?:^|[\s.,;:])(?:состав\s*[:.]|срок\s+годности|условия\s+хранения|хранить|изготовител[ьия]|производител[ьия]|масса\s+нетто|упакован|прессован\s+и|гост\s*\d|ту\s*\d)/i;
  const section = clean.slice(match.index + match[0].length, match.index + match[0].length + 600).split(sectionsEnd, 1)[0];
  const lines = section.split(/\r?\n/).map(x => x.trim());
  // OCR can place a stray border mark after a hyphen at the end of a wrapped line.
  // Remove only border punctuation, never a letter, digit or comparison sign.
  const unwrapped = section.replace(/([-:]\s*)[|\\@©]+[ \t]*\r?\n(?=[ \t]*\d)/g, '$1 ');
  const prose = unwrapped.replace(/\s+/g, ' ').trim().replace(/^(?:готового\s+)?продукта\s*:?\s*/i, '').replace(/^[:.]\s*/, '');
  // Require a marked field and a unit in prose. Do not accept ranges, extra columns,
  // percentages, or per-unit conversions attached to the same value.
  const prefix = '(?:^|[;:.]\\s*|,\\s+(?=[а-яёa-z]))';
  const end = '(?![а-яёa-z\\d]|\\s*[/+%\\-–—]|\\s+\\d|[.,]\\d)';
  const kjAfter = '(?:\\s*\\(\\s*\\d{1,5}(?:[.,]\\d{1,2})?\\s*(?:кдж|kj)\\s*\\))?';
  // Some packaging tables print the units on the left of the numerical column.
  const tableGap = '(?:[ \\t]+|[ \\t]*[_.-]{2,}[ \\t]*|[ \\t]*[:=][ \\t]*)';
  const collect = (field: LabelField, rows: RegExp[], inline: RegExp, max: number) => {
    const candidates = [
      ...lines.flatMap(line => rows.flatMap(re => { const m = re.exec(line); return m ? [m[1]] : []; })),
      ...[...prose.matchAll(inline)].map(m => m[1]),
    ];
    const values = [...new Set(candidates.map(x => Number(x.replace(',', '.'))))];
    if (values.length === 1 && values[0] <= max) {
      // Preserve label precision where possible, including trailing zeroes.
      fields[field] = candidates[0].replace(',', '.');
    }
  };
  for (const [field, label] of labels) {
    collect(field,
      [new RegExp(`^${label}${sep}${number}\\s*(?:г|g)?\\s*$`),
       new RegExp(`^${label}\\s*,\\s*(?:г|g)${tableGap}${number}\\s*$`)],
      new RegExp(`${prefix}${label}${sep}${number}\\s*(?:г|g)${end}`, 'g'),
      basis === 'PER_PORTION' ? 1000 : 100);
  }
  collect('calories',
    [new RegExp(`^(?:${energy}${sep})?${kjBefore}${number}\\s*(?:ккал|kcal)\\s*\\)?$`),
     new RegExp(`^${energy}\\s*,\\s*(?:кдж|kj)\\s*\\(\\s*(?:ккал|kcal)\\s*\\)\\s*[:=]?\\s*\\d{1,5}(?:[.,]\\d{1,2})?\\s*\\(\\s*${number}\\s*\\)\\s*$`)],
    new RegExp(`${prefix}${energy}${sep}${kjBefore}${number}\\s*(?:ккал|kcal)${kjAfter}${end}`, 'g'),
    basis === 'PER_PORTION' ? 9999 : 1000);
  return { basis, fields };
}

// Require two agreeing readings of the same basis. A third pass can fill an
// omission, but cannot break a tie or override any contradictory number.
export function agreeOnNutritionLabel(a: ParsedNutritionLabel, b: ParsedNutritionLabel, retry?: ParsedNutritionLabel): ParsedNutritionLabel {
  if (!a.basis || a.basis !== b.basis || (retry?.basis && retry.basis !== a.basis)) return { basis: null, fields: {} };
  const fields: ParsedNutritionLabel['fields'] = {};
  for (const field of ['calories', 'protein', 'fat', 'carbs'] as const) {
    const values = [a.fields[field], b.fields[field], retry?.basis === a.basis ? retry.fields[field] : undefined]
      .filter((value): value is string => value !== undefined);
    if (values.length >= 2 && values.every(value => Number(value) === Number(values[0]))) fields[field] = values[0];
  }
  return { basis: a.basis, fields };
}

type Macronutrient = Exclude<LabelField, 'calories'>;
const rowNames: Record<string, Macronutrient> = { белки: 'protein', белок: 'protein', жиры: 'fat', жир: 'fat', углеводы: 'carbs' };

export function parseIsolatedNutritionRow(text: string): { field: Macronutrient; value: string } | null {
  const match = /^(белки|белок|жиры|жир|углеводы)[,.]\s*(?:г|g)\.?[ \t]+([‚]?[ \t]*\d{1,3}(?:[.,]\d{1,2})?)$/i
    .exec(text.normalize('NFKC').trim().toLowerCase());
  if (!match) return null;
  const raw = match[2].trim();
  // A stray OCR opening quote is only accepted before a visible decimal, never
  // as a substitute for one or as evidence that "32" means "3.2".
  const numeric = raw.replace(/^‚[ \t]*/, '').replace(',', '.');
  if (raw.startsWith('‚') && !numeric.includes('.')) return null;
  if (Number(numeric) > 100) return null;
  return { field: rowNames[match[1]], value: numeric };
}

export function isClearlyInconsistentLabelFat(value: string, calories: string): boolean {
  const energy = Number(calories);
  // Very conservative OCR sanity check, not a way to calculate missing macros.
  // Eight kcal/g plus tolerance accommodates rounding and lower-energy oils.
  return Number(value) * 8 > energy + Math.max(12, energy * 0.25);
}
