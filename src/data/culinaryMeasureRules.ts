/** Reference serving/measure weights, not the measured contents of a user's spoon. */
export type CulinaryReference = {
  source: string;
  gramsPerMl?: number;
  gramsPerCup?: number;
  gramsPerTbsp?: number;
  gramsPerServing?: number;
  gramsPerSlice?: number;
  gramsPerSprig?: number;
  gramsPerLeaf?: number;
  gramsPerMediumPiece?: number;
  gramsPerHandful?: number;
  gramsPerBunch?: number;
  gramsPerPinch?: number;
  gramsPerCan?: number;
  canAssumption?: string;
};

const salt: CulinaryReference = {
  source:'https://www.ars.usda.gov/ARSUserFiles/80400535/Data/SR/SR28/reports/sr28fg02.pdf#page=24',
  gramsPerTbsp:18,
  // POTOK's measured pinch convention: 1/16 of a level teaspoon, not a weighed pinch.
  gramsPerPinch:6/16,
};
const mayonnaise: CulinaryReference = {
  source:'https://www.ars.usda.gov/ARSUserFiles/80400530/pdf/portion.pdf#page=237',
  gramsPerTbsp:14,
  gramsPerServing:15, // FDA https://www.fda.gov/media/111144/download#page=27
};
const baking = 'https://www.kingarthurbaking.com/learn/ingredient-weight-chart';
const flour: CulinaryReference = {source:baking,gramsPerCup:120};
const sugar: CulinaryReference = {source:baking,gramsPerCup:198};
const honey: CulinaryReference = {source:baking,gramsPerTbsp:21};
const soySauce: CulinaryReference = {
  source:'https://www.foodstandards.gov.au/business/labelling/nutrition-panel-calculator/specific-gravities',
  gramsPerMl:1.05,
};
const mediumCarrot: CulinaryReference = {
  source:'https://www.ars.usda.gov/ARSUserFiles/80400530/pdf/portion.pdf#page=231',
  gramsPerMediumPiece:61,
};
const freshBasil: CulinaryReference = {
  source:'https://aliments-nutrition.canada.ca/cnf-fce/serving-portion?id=212',
  gramsPerLeaf:2.5/5,
};

const nuts: CulinaryReference = {
  source:'https://www.cuh.nhs.uk/patient-information/high-protein-diet/',
  gramsPerHandful:30,gramsPerServing:30,
};
const parsley:CulinaryReference = {
  source:'https://www.ars.usda.gov/ARSUserFiles/80400530/pdf/6566/hfcs65_hhold_cdbk.pdf#page=92',
  gramsPerBunch:453.59237*0.125,gramsPerSprig:453.59237*0.007/5,
};
// Reference packaging only; do not apply to a specified sauce, brand or net mass.
const plainCannedBeans: CulinaryReference = {
  source:'https://www.don-product.ru/Heinz_FoodService_Catalogue_2016_small.pdf#page=21',
  gramsPerCan:240,
  canAssumption:'справочная банка: 240 г фасоли без заливки',
};
const references = new Map<string,CulinaryReference>([
  ...['соль','соль поваренная'].map(n=>[n,salt] as const),
  ...['майонез','майонез домашний (готовый)','майонез лёгкий','майонез диетический','майонез японский']
    .map(n=>[n,mayonnaise] as const),
  ...['мука','мука пшеничная'].map(n=>[n,flour] as const),
  ...['сахар','сахар песок','сахар-песок'].map(n=>[n,sugar] as const),
  ['мёд',honey],
  ['соус соевый',soySauce],
  ['морковь',mediumCarrot],
  ['базилик свежий',freshBasil],
  ...['миндаль','грецкий орех','грецкие орехи','кешью','фундук'].map(n=>[n,nuts] as const),
  ['петрушка',parsley],
  ['фасоль белая консервированная',plainCannedBeans],
  ...['молоко','молоко коровье','молоко коровье свежее',...['0.1','0.7','1','1.5','2.5','3.2','3.6','4.5']
    .flatMap(fat=>[`молоко ${fat}%`,`молоко ${fat.replace('.',',')}%`])]
    .map(n=>[n,{source:'https://www.fao.org/fileadmin/templates/food_composition/documents/density_DB_v2_0_01.pdf#page=13',gramsPerMl:1.03}] as const),
  ...['хлеб','хлеб пшеничный'].map(n=>[n,{source:'https://www.ars.usda.gov/is/np/NutritiveValueofFoods/NutritiveValueofFoods.pdf#page=44',gramsPerSlice:25}] as const),
  ['хлеб цельнозерновой',{source:'https://www.ars.usda.gov/is/np/NutritiveValueofFoods/NutritiveValueofFoods.pdf#page=44',gramsPerSlice:28}],
  ['укроп',{source:'https://www.ars.usda.gov/ARSUserFiles/80400525/Data/SR/SR28/reports/sr28fg02.pdf#page=8',gramsPerSprig:1/5}],
]);

export const culinaryReferenceFor = (name: string) => references.get(name.toLowerCase().trim());

/** Only unqualified inputs may use these exact, visible POTOK catalog defaults. */
const catalogDefaults = new Map([
  ['говядина','Говядина средней жирности'],
  ['майонез','Майонез Домашний (готовый)'],
  ['масло растительное','Масло растительное рафинированное'],
  ['мука','Мука пшеничная'],
  ['соль','Соль поваренная'],
  ['сахар','Сахар-песок'],
  ['хлеб','Хлеб Пшеничный'],
]);

export const culinaryCatalogDefaultFor = (name: string) => catalogDefaults.get(name.toLowerCase().trim());
