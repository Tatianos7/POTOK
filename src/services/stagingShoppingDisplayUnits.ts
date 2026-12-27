import type { ShoppingLineV6 } from './stagingPersonalShoppingV6';

/**
 * Presentation-only reference conversions. Never feed these values back into
 * recipes, nutrient math, shopping aggregation, cooking yields or diary writes.
 *
 * USDA SR28 ABBREV (May 2016, NDB key + measure): 01123 1 large 50 g,
 * 01124 1 large white 33 g, 01174 1 cup 246 g, 04053 1 tablespoon 13.5 g,
 * 04506 1 tbsp 13.6 g, 02048/02068 1 tbsp 14.9 g, 16123 1 tbsp 16 g,
 * 09152 1 cup 244 g. FDA household labeling: cup 240 mL, tbsp 15 mL.
 * 01129 USDA SR Legacy FDC 173424 foodPortions: 1 large hard-boiled 50 g.
 * Water: approx. 1 g/mL (SR28 14411, 237 g per 8 US fl oz).
 * Exact stage identities derive from verified V6 facts; no name matching.
 * See https://www.ars.usda.gov/northeast-area/beltsville-md-bhnrc/beltsville-human-nutrition-research-center/methods-and-application-of-food-composition-laboratory/mafcl-site-pages/sr11-sr28/
 * https://fdc.nal.usda.gov/food-details/173424/nutrients
 * https://www.fda.gov/regulatory-information/search-fda-guidance-documents/guidance-industry-guidelines-determining-metric-equivalents-household-measures
 */
type DisplayLine = { primary: string; detail?: string };
type Measure = {state: string; grams: number; ml: number};
const RAW_EGG = 'canonical:77e37526-dc52-5699-af3e-9c2e50ad6538';
const COOKED_EGG = 'reference:01129';
const EGG_WHITE = 'reference:01124';
const WATER = 'water:35ff5028-1446-4066-a3e1-80363b627a70';
const volumes: Readonly<Record<string,Measure>> = Object.freeze({
  'reference:01174': {state:'as-sold',grams:246,ml:240},
  'canonical:0c76c008-21ea-468f-bc90-ca24af50609f': {state:'as-sold',grams:13.5,ml:15},
  'reference:04506': {state:'as-sold',grams:13.6,ml:15},
  'reference:02048': {state:'as-sold',grams:14.9,ml:15},
  'reference:02068': {state:'as-sold',grams:14.9,ml:15},
  'reference:16123': {state:'as-sold',grams:16,ml:15},
  'reference:09152': {state:'raw',grams:244,ml:240},
});
const fmt=(n:number,digits=3)=>n>0&&n<10**(-digits)?'< '+(10**(-digits)).toLocaleString('ru-RU'):n.toLocaleString('ru-RU',{maximumFractionDigits:digits});
const gramsText=(n:number)=>fmt(n)+' г';
const liquidText=(n:number)=>n>=1000?fmt(n/1000,3)+' л':fmt(n,1)+' мл';
const pieceWord = (n:number)=>n%100>=11&&n%100<=14?'яиц':n%10===1?'яйца':n%10>=2&&n%10<=4?'яиц':'яиц';
export function shoppingDisplayUnits(line:ShoppingLineV6): DisplayLine {
  const n=line.amount12/12000;
  if(line.unit==='piece')return {primary:fmt(n)+' шт.'};
  if(line.unit==='ml')return {primary:liquidText(n),...(n>=1000?{detail:fmt(n)+' мл по рецептам'}:{})};
  if(line.unit!=='g')return {primary:fmt(n)+' '+line.unit};
  if(line.kind==='food'&&((line.identity===RAW_EGG&&line.state==='raw')||(line.identity===COOKED_EGG&&line.state==='cooked'))){
    // For food shopping, round up once on the summed line, not per portion.
    // 50 g of edible egg is a reference measure, not a measured shell egg.
    const count=Math.ceil(line.amount12/(50*12000));
    return {primary:'≈ '+count.toLocaleString('ru-RU')+' шт.',
      detail:gramsText(n)+(line.state==='cooked'?' готовых яиц':' без скорлупы')+' по рецептам; ориентир 50 г/шт.'+(line.amount12%(50*12000)!==0?' Количество округлено вверх.':'')};
  }
  if(line.kind==='food'&&line.identity===EGG_WHITE&&line.state==='raw'){
    const count=Math.ceil(line.amount12/(33*12000));
    return {primary:gramsText(n),detail:'Примерно белок из '+count.toLocaleString('ru-RU')+' '+pieceWord(count)+'; можно купить отдельно.'};
  }
  if(line.kind==='water'&&line.identity===WATER&&line.state==='as-sold'){
    return {primary:'≈ '+liquidText(n),detail:gramsText(n)+' по рецептам'};
  }
  const vol=Object.prototype.hasOwnProperty.call(volumes,line.identity)?volumes[line.identity]:undefined;
  if(line.kind==='food'&&vol&&line.state===vol.state){
    return {primary:'≈ '+liquidText(n*vol.ml/vol.grams),detail:gramsText(n)+' по рецептам; справочный объём'};
  }
  return n>=1000?{primary:fmt(n/1000,3)+' кг',detail:gramsText(n)+' по рецептам'}:{primary:gramsText(n)};
}
