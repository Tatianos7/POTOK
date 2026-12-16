export type LabelBasis = 'grams' | 'PER_100_ML' | 'PER_PORTION';
export type LabelField = 'calories' | 'protein' | 'fat' | 'carbs';
export type ParsedNutritionLabel = { basis: LabelBasis | null; fields: Partial<Record<LabelField, string>> };

// Conservative single-column parser. Never convert kJ, infer a portion, or guess between columns.
export function parseNutritionLabel(value: string): ParsedNutritionLabel {
  const clean = value.normalize('NFKC').toLowerCase().replace(/\u00a0/g, ' ').replace(/[–—]/g, '-');
  const patterns: [LabelBasis, RegExp][] = [
    ['grams', /(?:^\s*|(?:^|\s)(?:на|в|per)\s+)100\s*(?:г(?:рамм(?:ов|а)?)?|g|гр\.?)(?=\s|[,:.)]|$)/im],
    ['PER_100_ML', /(?:^\s*|(?:^|\s)(?:на|в|per)\s+)100\s*(?:мл|ml)(?=\s|[,:.)]|$)/im],
    ['PER_PORTION', /(?:на\s+(?:(?:1|одну)\s+)?порцию|в\s+одной\s+порции|per\s+(?:1\s+)?serving)/i],
  ];
  const bases = patterns.filter(([,re]) => re.test(clean));
  if (bases.length !== 1) return { basis: null, fields: {} };
  const basis = bases[0][0];
  const fields: ParsedNutritionLabel['fields'] = {};
  const labels: [Exclude<LabelField,'calories'>, string][] = [
    ['protein', '(?:белки|белков|protein(?:s)?)'],
    ['fat', '(?:жиры|жиров|fat(?:s)?)'],
    ['carbs', '(?:углеводы|углеводов|carbohydrates?|carbs)'],
  ];
  const number = '(\\d{1,4}(?:[.,]\\d{1,2})?)';
  const lines = clean.split(/\r?\n/).map(x => x.trim());
  const collect = (field: LabelField, pattern: RegExp, max: number) => {
    const matches = lines.flatMap(line => {
      const match = pattern.exec(line);
      return match ? [match[1].replace(',', '.')] : [];
    });
    const unique = [...new Set(matches)];
    if (unique.length === 1 && Number(unique[0]) <= max) fields[field] = unique[0];
  };
  for (const [field, label] of labels) {
    // Reject extra values on a macro row (e.g. 4 g / 8 g or % daily values).
    collect(field, new RegExp(`^${label}\\s*(?:[:=]\\s*|-\\s+)?${number}\\s*(?:г|g)?\\s*$`), basis === 'PER_PORTION' ? 1000 : 100);
  }
  collect('calories', new RegExp(`^(?:(?:энергетическая\\s+ценность|калорийность|энергия|energy|calories)\\s*(?:[:=]\\s*|-\\s+)?)?(?:\\d{1,5}(?:[.,]\\d{1,2})?\\s*(?:кдж|kj)\\s*[/;()]?\\s*)?${number}\\s*(?:ккал|kcal)\\s*\\)?$`), basis === 'PER_PORTION' ? 9999 : 1000);
  return { basis, fields };
}
