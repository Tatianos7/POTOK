import test from 'node:test';
import assert from 'node:assert/strict';

function installLocalStorageMock() {
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value);
      },
      removeItem: (key: string) => {
        storage.delete(key);
      },
      clear: () => {
        storage.clear();
      },
    },
    configurable: true,
  });
}

installLocalStorageMock();

const [{ foodService }, { analyzeRecipeTextReal: analyzeReal }, { calcTotals }, { parseRecipeText }] = await Promise.all([
  import('../foodService'),
  import('../recipeAnalyzerReal'),
  import('../../utils/nutritionCalculator'),
  import('../../utils/recipeParser'),
]);

const { resolveExactFoodCandidates } = await import('../canonicalFoodResolver');
const analyzeRecipeTextReal = (text: string) => analyzeReal(text, {
  resolve: async (query, userId) => resolveExactFoodCandidates(query, await foodService.search(query), userId),
});

const FOOD_CORE = [
  {
    id: '55555555-5555-4555-8555-555555555555',
    canonical_food_id: '55555555-5555-4555-8555-555555555555',
    stable_food_id: 'lentil_sprouts',
    name: 'Чечевица (ростки)',
    normalized_name: 'чечевица ростки',
    aliases: ['чечевица'],
    source: 'core',
    calories: 106,
    protein: 9,
    fat: 0.6,
    carbs: 22.1,
  },
  {
    id: '11111111-1111-4111-8111-111111111111',
    canonical_food_id: '11111111-1111-4111-8111-111111111111',
    stable_food_id: 'lentils_raw',
    name: 'Чечевица',
    normalized_name: 'чечевица',
    aliases: ['чечевица'],
    source: 'core',
    calories: 352,
    protein: 24.6,
    fat: 1.1,
    carbs: 52.7,
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    canonical_food_id: '22222222-2222-4222-8222-222222222222',
    stable_food_id: 'water',
    name: 'Вода',
    normalized_name: 'вода',
    aliases: ['вода'],
    source: 'core',
    calories: 0,
    protein: 0,
    fat: 0,
    carbs: 0,
  },
  {
    id: '33333333-3333-4333-8333-333333333333',
    canonical_food_id: '33333333-3333-4333-8333-333333333333',
    stable_food_id: 'onion',
    name: 'Лук репчатый',
    normalized_name: 'лук репчатый',
    aliases: ['лук'],
    source: 'core',
    calories: 47,
    protein: 1.4,
    fat: 0,
    carbs: 10.4,
  },
  {
    id: '44444444-4444-4444-8444-444444444444',
    canonical_food_id: '44444444-4444-4444-8444-444444444444',
    stable_food_id: 'beef',
    name: 'Говядина',
    normalized_name: 'говядина',
    aliases: ['говядина'],
    source: 'core',
    calories: 187,
    protein: 18.9,
    fat: 12.4,
    carbs: 0,
  },
  {
    id: '66666666-6666-4666-8666-666666666666',
    canonical_food_id: '66666666-6666-4666-8666-666666666666',
    stable_food_id: 'olive_oil',
    name: 'Масло оливковое',
    normalized_name: 'масло оливковое',
    aliases: ['масло оливковое', 'оливковое масло'],
    source: 'core',
    calories: 884,
    protein: 0,
    fat: 100,
    carbs: 0,
  },
  {
    id: '77777777-7777-4777-8777-777777777777',
    canonical_food_id: '77777777-7777-4777-8777-777777777777',
    stable_food_id: 'carrot',
    name: 'Морковь',
    normalized_name: 'морковь',
    aliases: ['морковь', 'морковка'],
    source: 'core',
    calories: 35,
    protein: 1,
    fat: 0.1,
    carbs: 8,
  },
];

test('recipe analyzer resolves Food Core rollout soup example and preserves display units', async () => {
  const originalSearch = foodService.search;

  (foodService as any).search = async (query: string) => {
    const q = query.toLowerCase().trim();
    return FOOD_CORE.filter((food) => (
      food.name.toLowerCase() === q ||
      food.normalized_name === q ||
      food.name.toLowerCase().startsWith(`${q} `) ||
      food.normalized_name.startsWith(`${q} `) ||
      food.aliases.some((alias) => alias === q)
    ));
  };

  try {
    const input = '250 грамм чечевицы, вода 500 мл., лук репчатый 1 шт., говядина 300 грамм';
    const parsed = parseRecipeText(input);

    assert.deepEqual(
      parsed.map((item) => ({
        name: item.name,
        amountText: item.amountText,
        amountGrams: item.amountGrams,
        gramsEquivalent: item.gramsEquivalent,
        originalAmount: item.originalAmount,
        originalUnit: item.originalUnit,
        quantity: item.quantity,
        quantity_g: item.quantity_g,
        display: `${item.displayAmount} ${item.displayUnit}`,
      })),
      [
        {
          name: 'чечевица',
          amountText: '250 г',
          amountGrams: 250,
          gramsEquivalent: 250,
          originalAmount: 250,
          originalUnit: 'г',
          quantity: 250,
          quantity_g: 250,
          display: '250 г',
        },
        {
          name: 'вода',
          amountText: '500 мл',
          amountGrams: 500,
          gramsEquivalent: 500,
          originalAmount: 500,
          originalUnit: 'мл',
          quantity: 500,
          quantity_g: 500,
          display: '500 мл',
        },
        {
          name: 'лук репчатый',
          amountText: '1 шт',
          amountGrams: 110,
          gramsEquivalent: 110,
          originalAmount: 1,
          originalUnit: 'шт',
          quantity: 1,
          quantity_g: 110,
          display: '1 шт',
        },
        {
          name: 'говядина',
          amountText: '300 г',
          amountGrams: 300,
          gramsEquivalent: 300,
          originalAmount: 300,
          originalUnit: 'г',
          quantity: 300,
          quantity_g: 300,
          display: '300 г',
        },
      ]
    );

    const analyzed = await analyzeRecipeTextReal(input);

    assert.equal(analyzed.length, 4);
    assert.equal(analyzed.every((item) => item.resolution_status === 'resolved'), true);
    assert.equal(analyzed.every((item) => item.canonical_food_id), true);

    const lentils = analyzed.find((item) => item.name === 'чечевица');
    assert.ok(lentils);
    assert.equal(lentils.resolved_food_name, 'Чечевица');
    assert.equal(lentils.proteins > 0, true);
    assert.equal(lentils.carbs > 0, true);

    const water = analyzed.find((item) => item.name === 'вода');
    assert.equal(water?.amountText, '500 мл');
    assert.equal(water?.gramsEquivalent, 500);
    assert.equal(water?.originalAmount, 500);
    assert.equal(water?.originalUnit, 'мл');
    assert.equal(water?.quantity_g, 500);

    const onion = analyzed.find((item) => item.name === 'лук репчатый');
    assert.equal(onion?.amountText, '1 шт');
    assert.equal(onion?.gramsEquivalent, 110);
    assert.equal(onion?.originalAmount, 1);
    assert.equal(onion?.originalUnit, 'шт');
    assert.equal(onion?.quantity, 1);
    assert.equal(onion?.quantity_g, 110);

    const totals = calcTotals(analyzed);
    assert.equal(totals.total.calories > 0, true);
    assert.equal(totals.total.proteins > 0, true);
    assert.equal(totals.total.carbs > 0, true);
  } finally {
    (foodService as any).search = originalSearch;
  }
});

test('recipe analyzer does not silently resolve base lentils to sprouts', async () => {
  const originalSearch = foodService.search;

  (foodService as any).search = async (query: string) => {
    const q = query.toLowerCase().trim();
    if (q === 'чечевица') {
      return [FOOD_CORE[0]];
    }
    return [];
  };

  try {
    const analyzed = await analyzeRecipeTextReal('250 грамм чечевицы');
    assert.equal(analyzed.length, 1);
    assert.equal(analyzed[0].resolution_status, 'unresolved');
    assert.equal(analyzed[0].resolution_reason, 'catalog_unmatched');
    assert.equal(analyzed[0].amountText, '250 г');
    assert.deepEqual(analyzed[0].candidate_food_names, ['Чечевица (ростки)']);
  } finally {
    (foodService as any).search = originalSearch;
  }
});

test('recipe analyzer flags unresolved pieces instead of silently using one gram or zero macros', async () => {
  const originalSearch = foodService.search;
  (foodService as any).search = async () => [];

  try {
    const analyzed = await analyzeRecipeTextReal('ягода 1 шт.');
    assert.equal(analyzed.length, 1);
    assert.equal(analyzed[0].resolution_status, 'unresolved');
    assert.equal(analyzed[0].resolution_reason, 'unit_conversion_missing');
    assert.equal(analyzed[0].amountText, '1 шт');
    assert.equal(analyzed[0].amountGrams, 0);
    assert.match(analyzed[0].warning ?? '', /нет правила/i);
  } finally {
    (foodService as any).search = originalSearch;
  }
});

test('recipe analyzer uses centralized RU unit normalization for production units', async () => {
  const originalSearch = foodService.search;

  (foodService as any).search = async (query: string) => {
    const q = query.toLowerCase().trim();
    return FOOD_CORE.filter((food) => (
      food.name.toLowerCase() === q ||
      food.normalized_name === q ||
      food.aliases.some((alias) => alias === q)
    ));
  };

  try {
    const parsed = parseRecipeText(
      'вода 500 мл, лук репчатый 1 шт, масло оливковое 1 столовая ложка, мука 1 мерка'
    );

    assert.deepEqual(
      parsed.map((item) => ({
        name: item.name,
        amountText: item.amountText,
        gramsEquivalent: item.gramsEquivalent,
        originalAmount: item.originalAmount,
        originalUnit: item.originalUnit,
        quantity_g: item.quantity_g,
        warning: item.unitConversionWarning ?? null,
      })),
      [
        {
          name: 'вода',
          amountText: '500 мл',
          gramsEquivalent: 500,
          originalAmount: 500,
          originalUnit: 'мл',
          quantity_g: 500,
          warning: null,
        },
        {
          name: 'лук репчатый',
          amountText: '1 шт',
          gramsEquivalent: 110,
          originalAmount: 1,
          originalUnit: 'шт',
          quantity_g: 110,
          warning: null,
        },
        {
          name: 'масло оливковое',
          amountText: '1 столовая ложка',
          gramsEquivalent: 13.5,
          originalAmount: 1,
          originalUnit: 'столовая ложка',
          quantity_g: 13.5,
          warning: null,
        },
        {
          name: 'мука',
          amountText: '1 мерка',
          gramsEquivalent: 0,
          originalAmount: 1,
          originalUnit: 'мерка',
          quantity_g: 0,
          warning: 'Не распознана единица измерения. Укажите г, мл, шт или известную меру.',
        },
      ]
    );

    const analyzed = await analyzeRecipeTextReal('масло оливковое 1 столовая ложка');
    assert.equal(analyzed.length, 1);
    assert.equal(analyzed[0].resolution_status, 'resolved');
    assert.equal(analyzed[0].amountText, '1 столовая ложка');
    assert.equal(analyzed[0].gramsEquivalent, 13.5);
    assert.equal(analyzed[0].quantity_g, 13.5);
    assert.equal(Math.round(analyzed[0].calories * 10) / 10, 119.3);
  } finally {
    (foodService as any).search = originalSearch;
  }
});

test('recipe parser keeps example piece-style ingredients analyzable', async () => {
  const originalSearch = foodService.search;

  (foodService as any).search = async (query: string) => {
    const q = query.toLowerCase().trim();
    return FOOD_CORE.filter((food) => (
      food.name.toLowerCase() === q ||
      food.normalized_name === q ||
      food.aliases.some((alias) => alias === q)
    ));
  };

  try {
    const parsed = parseRecipeText('1–2 морковки, 1 луковица');

    assert.deepEqual(
      parsed.map((item) => ({
        name: item.name,
        amountText: item.amountText,
        gramsEquivalent: item.gramsEquivalent,
        originalAmount: item.originalAmount,
        originalUnit: item.originalUnit,
        quantity_g: item.quantity_g,
        warning: item.unitConversionWarning ?? null,
      })),
      [
        {
          name: 'морковь',
          amountText: '1–2 шт',
          gramsEquivalent: 90,
          originalAmount: 1.5,
          originalUnit: 'шт',
          quantity_g: 90,
          warning: null,
        },
        {
          name: 'лук',
          amountText: '1 шт',
          gramsEquivalent: 110,
          originalAmount: 1,
          originalUnit: 'шт',
          quantity_g: 110,
          warning: null,
        },
      ]
    );

    const analyzed = await analyzeRecipeTextReal('1–2 морковки, 1 луковица');
    assert.equal(analyzed.length, 2);
    assert.equal(analyzed.every((item) => item.resolution_status === 'resolved'), true);
    assert.equal(analyzed.every((item) => item.resolution_reason === 'catalog_match'), true);
    assert.equal(calcTotals(analyzed).total.calories > 0, true);
  } finally {
    (foodService as any).search = originalSearch;
  }
});

test('screenshot input yields five separate rows with honest quantities and no invented conversions', () => {
  const input = '250 г. Говядины, 1 ложка майонеза, 2 шт куриных яйца, 1 морковь. 15 мл масла растительного';
  const parsed = parseRecipeText(input);
  assert.deepEqual(parsed.map(i => [i.name,i.amountText,i.quantity_g]), [
    ['говядина','250 г',250], ['майонез','1 ложка',14], ['яйцо куриное','2 шт',110],
    ['морковь','1 шт',60], ['масло растительное','15 мл',13.5],
  ]);
  assert.equal(parsed[1].assumedMeasure,'столовая ложка без горки');
  assert.deepEqual(parsed.filter(i => i.weightIsEstimate).map(i => i.name), ['майонез','яйцо куриное','морковь','масло растительное']);
});

test('decimal commas, fractions, teaspoon punctuation, name-first after full stops and qualified names', () => {
  const parsed = parseRecipeText('1,5 ч. л. масла оливкового; 200 г творога 5%; вода 0,5 л; ½ ст.л. масла подсолнечного. Морковь 100 г');
  assert.deepEqual(parsed.map(i => [i.name,i.amountText,i.quantity_g]), [
    ['масло оливковое','1,5 ч. л.',6.75], ['творог 5%','200 г',200],
    ['вода','0,5 л',500], ['масло подсолнечное','½ ст.л.',6.75], ['Морковь','100 г',100],
  ]);
  for (const bad of ['150 мл домашнего соуса','1 ч. л. неизвестного соуса','2 шт лука порея','-10 г говядины','1/0 г соли','2 г яблоко 3 г банан']) {
    assert.ok(parseRecipeText(bad)[0].unitConversionWarning, bad);
    assert.equal(parseRecipeText(bad)[0].quantity_g,0,bad);
  }
  assert.equal(parseRecipeText('250 г. говядина')[0].name, 'говядина');
  assert.equal(parseRecipeText('0,5кг яблока')[0].quantity_g, 500);
});

test('zero-macro catalog placeholders are not accepted while legitimate zero water stays valid', async () => {
  const invalidBeef={...FOOD_CORE[4],calories:0,protein:0,fat:0,carbs:0};
  const realBeef={...FOOD_CORE[4],id:'88888888-8888-4888-8888-888888888888',canonical_food_id:'88888888-8888-4888-8888-888888888888',name:'Говядина постная',normalized_name:'говядина постная',aliases:[]};
  const old=foodService.search;
  foodService.search=async () => [invalidBeef,realBeef] as any;
  try {
    const rows=await analyzeReal('250 г говядины; 100 мл воды; 40 г говядина постная', {
      resolve: async (name) => resolveExactFoodCandidates(name,[invalidBeef,realBeef,FOOD_CORE[2]] as any),
    });
    assert.equal(rows[0].resolution_reason,'invalid_nutrition');
    assert.equal(rows[0].canonical_food_id,null);
    assert.deepEqual(rows[0].candidate_food_names,['Говядина постная']);
    assert.equal(rows[1].resolution_status,'resolved');
    assert.equal(rows[1].calories,0);
    assert.equal(rows[2].calories,187*0.4);
    assert.equal(calcTotals(rows).total.weight,140);
  } finally { foodService.search=old; }
});

test('common culinary measures use the product rule and explicit package sizes override defaults', () => {
  const values = parseRecipeText('1 чашка муки; полстакана муки; щепотка соли; 3 веточки укропа; 1 пучок петрушки; 2 горсти миндаля; 2 ломтика хлеба пшеничного; 2 порции яйца; 2 банки томатов (по 400 г); 1 пачка творога (180 г); 2 бутылки молока (по 250 мл); 1 десертная ложка майонеза');
  assert.deepEqual(values.map(x => x.quantity_g),[120,62.5,0.38,0.6,56.7,60,50,110,800,180,515,9.33]);
  assert.equal(values[8].measuredMass,true);
  assert.equal(values[8].weightIsEstimate,false);
  assert.equal(values[10].weightIsEstimate,true);
  assert.equal(values.every(x=>!x.unitConversionWarning),true);
  assert.match(parseRecipeText('1 пачка творога')[0].unitConversionWarning??'',/нет правила/);
  assert.match(parseRecipeText('100 г муки (200 г)')[0].unitConversionWarning??'',/не противоречить/);
});

test('interprets a generic can as canned beans and a head of onion as a bulb, without guessing other packs', () => {
  const values = parseRecipeText('банка фасоли, 1 головка лука, 2 банки фасоли по 210 г, банка фасоли в томате, 2 головки неизвестного продукта');
  assert.deepEqual(values.slice(0,3).map(v=>[v.name,v.quantity_g,v.displayUnit,v.weightIsEstimate]), [
    ['фасоль белая консервированная',240,'банка',true],
    ['лук репчатый',110,'головка',true],
    ['фасоль белая консервированная',420,'банки',false],
  ]);
  assert.match(values[0].assumedMeasure ?? '', /без заливки/);
  assert.equal(values[2].assumedMeasure,undefined);
  assert.ok(values.slice(3).every(v=>v.quantity_g===0&&v.unitConversionWarning));
});

test('recognizes drained canned bean wording without guessing sauce or unrelated foods', () => {
  const values = parseRecipeText('1 банка белой фасоли без жидкости, 1 головка репчатого лука');
  assert.deepEqual(values.map(v => [v.name, v.quantity_g, v.displayUnit, v.weightIsEstimate]), [
    ['фасоль белая консервированная', 240, 'банка', true],
    ['лук репчатый', 110, 'головка', true],
  ]);
  assert.ok(values.every(v => !v.unitConversionWarning));
  assert.match(values[0].assumedMeasure ?? '', /без заливки/);
  const [explicit, plain, sauce, unrelated] = parseRecipeText(
    '2 банки белой фасоли без заливки (по 210 г), 1 банка фасоли без рассола, 1 банка фасоли в томате без жидкости, 1 банка нута без жидкости',
  );
  assert.equal(explicit.quantity_g, 420);
  assert.equal(explicit.weightIsEstimate, false);
  assert.equal(plain.quantity_g, 240);
  for (const value of [sauce, unrelated]) {
    assert.equal(value.quantity_g, 0);
    assert.ok(value.unitConversionWarning);
  }
});

test('common inflections retain the entered measure and use the exact product reference', async () => {
  const fixtures = [
    ['Масло оливковое', 898, 0, 99.8, 0],
    ['Мука пшеничная', 342, 9.2, 1.2, 74.9],
    ['Мёд цветочный', 322, 0.3, 0, 79],
    ['Морковь', 35, 1.3, 0.1, 6.9],
    ['Соус соевый', 53, 7, 0, 8],
    ['Базилик свежий', 27, 2.5, 0.6, 4.3],
  ].map(([name, calories, protein, fat, carbs], i) => {
    const id = '00000000-9000-4000-8000-10000000010' + i;
    return { id, canonical_food_id: id, name, calories, protein, fat, carbs, source:'core' };
  });
  const result = await analyzeReal([
    '20 мл оливкового масла', '20 мл масла оливкового', 'полстакана пшеничной муки',
    '1 ст. л. цветочного мёда', '2 средних моркови', '2 ст. л. соевого соуса', '5–7 листьев базилика',
  ].join('; '), { resolve: async (name) => resolveExactFoodCandidates(name, fixtures as any) });
  assert.deepEqual(result.map(x => [x.name, x.quantity_g, x.displayUnit]), [
    ['масло оливковое',18,'мл'], ['масло оливковое',18,'мл'], ['мука пшеничная',62.5,'стакана'],
    ['мёд цветочный',21,'ст. л.'], ['морковь',122,'шт'], ['соус соевый',31.5,'ст. л.'], ['базилик свежий',3,'листьев'],
  ]);
  assert.ok(result.every(x => x.resolution_status === 'resolved' && x.weightIsEstimate));
  assert.equal(result[0].calories, 898*0.18);
  assert.equal(result[3].calories, 322*0.21);
  assert.match(result[4].assumedMeasure ?? '', /61 г/);
  const [spoon, weighedOil] = await analyzeReal(
    '1 ст. л. оливкового масла; 1 ст. л. оливкового масла (15 г)',
    { resolve: async (name) => resolveExactFoodCandidates(name, fixtures as any) },
  );
  assert.equal(spoon.resolution_status, 'resolved');
  assert.equal(spoon.quantity_g, 13.5);
  assert.equal(spoon.weightIsEstimate, true);
  assert.equal(spoon.calories.toFixed(2), '121.23');
  assert.equal(weighedOil.resolution_status, 'resolved');
  assert.equal(weighedOil.quantity_g, 15);
  assert.equal(weighedOil.weightIsEstimate, false);
  assert.equal(weighedOil.calories.toFixed(2), '134.70');
});

test('heaped, unknown and to-taste measures do not masquerade as an exact or zero calculation', async () => {
  const [unweighed, weighed, volumeOnly, dryLeaf, unfamiliar, salt] = parseRecipeText([
    '1 ст. л. с горкой пшеничной муки', '1 ст. л. с горкой пшеничной муки (18 г)',
    '1 ст. л. с горкой пшеничной муки (20 мл)', '3 листика сушёного базилика',
    '2 листа мяты', 'соль по вкусу',
  ].join('; '));
  assert.equal(unweighed.name, 'мука пшеничная');
  assert.match(unweighed.unitConversionWarning ?? '', /с горкой нет стандартного веса/);
  assert.equal(weighed.quantity_g,18);
  assert.equal(weighed.displayUnit,'ст. л. с горкой');
  assert.equal(weighed.weightIsEstimate,false);
  assert.equal(weighed.measuredMass,true);
  assert.equal(salt.name,'соль');
  assert.match(salt.unitConversionWarning ?? '',/По вкусу/);
  assert.ok([unweighed,volumeOnly,dryLeaf,unfamiliar,salt].every(x=>x.quantity_g===0 && x.unitConversionWarning));
  const result = await analyzeReal('1 ст. л. мёда; 1 ст. л. меда', { resolve: async () => ({
    status: 'unresolved', food:null, candidates:[], reason:'no_match',
  }) });
  assert.ok(result.every(x=>x.name==='мёд' && x.quantity_g===21 && x.weightIsEstimate &&
    x.resolution_reason==='catalog_unmatched' && x.canonical_food_id===null));
});

test('generic honey uses only an exact catalogue card and does not override an explicit variety', async () => {
  // Synthetic IDs for the test only; generic composition mirrors FDC 169640.
  const cards = [
    {id:'00000000-9000-4000-8000-100000000112',name:'Мёд',calories:304,protein:0.3,fat:0,carbs:82.4,fiber:0.2},
    {id:'00000000-9000-4000-8000-100000000113',name:'Мёд цветочный',calories:322,protein:0.3,fat:0,carbs:79},
  ].map(c=>({...c,canonical_food_id:c.id,source:'core'}));
  const result = await analyzeReal('1 ст. л. мёда, 1 ст. л. меда, 1 ст. л. цветочного мёда', {
    resolve:async name=>resolveExactFoodCandidates(name,cards as any),
  });
  assert.deepEqual(result.map(x=>[x.resolution_status,x.canonical_food_id,x.quantity_g,x.calories]), [
    ['resolved',cards[0].id,21,304*0.21],
    ['resolved',cards[0].id,21,304*0.21],
    ['resolved',cards[1].id,21,322*0.21],
  ]);
});

test('recognizes written Russian quantities without treating product name words as amounts', () => {
  const values = parseRecipeText('полтора литра молока; два яйца; две с половиной столовые ложки соевого соуса; молока полтора литра; четверть стакана пшеничной муки; 150 г хлеба Два сорта');
  assert.deepEqual(values.map(x => [x.name, x.quantity_g, x.displayAmount]), [
    ['молоко', 1545, 'полтора'],
    ['яйцо куриное', 110, 'два'],
    ['соус соевый', 39.38, 'две с половиной'],
    ['молоко', 1545, 'полтора'],
    ['мука пшеничная', 31.25, 'четверть'],
    ['хлеб Два сорта', 150, '150'],
  ]);
  assert.equal(values[0].weightIsEstimate, true);
});

test('rejects contradictory quantities before catalog lookup; keeps measured and equivalent amounts', async () => {
  const conflicts = '20 мл оливкового масла (25 мл); 100 мл воды (150 г); 100 г муки (200 г); 20 мл оливкового масла (по 20 мл)';
  const invalid = await analyzeReal(conflicts, { resolve: async () => { throw Error('Must not look up contradictory ingredients'); } });
  assert.equal(invalid.length, 4);
  assert.ok(invalid.every(x => x.resolution_reason === 'unit_conversion_missing' && !x.canonical_food_id && x.quantity_g === 0));
  const values = parseRecipeText('0,02 л оливкового масла (20 мл); 20 мл оливкового масла (15 г); 1 ст. л. оливкового масла (15 г); 2 банки фасоли по 210 г; 15 г неизвестного напитка (20 мл)');
  assert.deepEqual(values.map(x => [x.quantity_g, x.measuredMass, x.weightIsEstimate, x.unitConversionWarning]), [
    [18, false, true, null], [15, true, false, null], [15, true, false, null],
    [420, true, false, null], [15, false, false, null],
  ]);
});
