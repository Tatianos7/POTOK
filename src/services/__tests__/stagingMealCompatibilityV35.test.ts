import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import fixture from './fixtures/stagingMultiGoalReferenceV4.json';
import {
  type MealCompatibilityRecipeV35,
  canPairBreakfastSaladV35,
  canPairLunchSoupV35,
  canPairLunchSoupSideV35,
  canPairSnackSaladV35,
  canPairSnackSmoothieV35, canPairSnackVegetableV45, isVegetableStickV45, canPairSnackFruitV44, isFreshFruitV44, fruitCurdSmoothieCompanionIdsV44,
  isCompleteLunchSoupV35,
  isLunchSoupV35,
  isLunchSoupSideV35,
  isOptionalSoupV35,
  isOptionalSmoothieV35,
  isSmoothieV35,
  isSaladCompanionV35,
  savoryBreakfastIdsV35,
  savorySnackIdsV35,
  fruitSmoothieCompanionIdsV35,
  savorySmoothieCompanionIdsV35,
} from '../stagingMealCompatibilityV35';

// Use the unmodified V34 source catalog identities. Synthetic test-side
// recipes below exercise compatibility only; they are not admitted foods.
const additions = [
  '20261229_staging_snack_catalog_v28.sql',
  '20261229_staging_snack_catalog_v30.sql',
  '20261229_staging_breakfast_catalog_v33.sql',
].flatMap(file => {
  const sql = readFileSync(new URL('../../../docs/premium/drafts/'+file, import.meta.url), 'utf8');
  return JSON.parse(sql.split('$data$')[1]) as MealCompatibilityRecipeV35[];
});
const catalog: MealCompatibilityRecipeV35[] = [...fixture, ...additions];
const byId = new Map(catalog.map(recipe => [recipe.id,recipe]));
const existing = (id: string) => {
  const recipe = byId.get(id);
  assert.ok(recipe, id);
  return recipe;
};

const salad: MealCompatibilityRecipeV35 = {
  id: 'TEST_ONLY_SALAD', allowedMealTypes: ['breakfast','lunch','snack'],
  role: 'SALAD', anchor: 'NONE', proteinSource: false, produceSource: true,
  porridge: false, snackEligible: false,
};
const soup: MealCompatibilityRecipeV35 = {
  id: 'TEST_ONLY_SOUP', allowedMealTypes: ['lunch'], role: 'MAIN_COMPONENT',
  anchor: 'COMPLETE', proteinSource: true, produceSource: true,
  porridge: false, snackEligible: false, dishKind: 'SOUP',
};
const carb: MealCompatibilityRecipeV35 = {
  id: 'TEST_ONLY_CARB', allowedMealTypes: ['lunch'],
  role: 'CARB_SIDE', anchor: 'NONE', proteinSource: false,
  produceSource: false, porridge: false, snackEligible: false,
};

test('V34 identities are complete and every breakfast companion in the narrow list is genuinely savory', () => {
  assert.equal(catalog.length,116);
  assert.equal(byId.size,116);
  const actual = catalog.filter(recipe => canPairBreakfastSaladV35(recipe,salad)).map(recipe=>recipe.id).sort();
  assert.deepEqual(actual,[...savoryBreakfastIdsV35].sort());
  assert.equal(canPairBreakfastSaladV35(existing('B14'),salad),true);
  assert.equal(existing('B14').produceSource,false);
});

test('salads never accompany porridge or sweet non-porridge breakfasts', () => {
  for (const id of ['D29','D30','OLD013','H1','H2','H4','H5','H6',
    'fdf5dbb5-c67c-5d9d-b1ee-136acd16c7ca','832ed7a7-a3d7-56a1-82e3-0c6c08dadbee']) {
    assert.equal(canPairBreakfastSaladV35(existing(id),salad),false,id);
  }
  // An explicit new savory classification is still insufficient for porridge.
  assert.equal(canPairBreakfastSaladV35({...existing('OLD013'),id:'TEST_PORRIDGE',savoryBreakfast:true},salad),false);
  const newSavory={...existing('OLD022'),id:'TEST_NEW_SAVORY'};
  assert.equal(canPairBreakfastSaladV35(newSavory,salad),false);
  assert.equal(canPairBreakfastSaladV35({...newSavory,savoryBreakfast:true},salad),true);
});

test('salads must declare the exact meal, produce and vegetable-side semantics explicitly', () => {
  const breakfast=existing('OLD022'), snack=existing('Q2');
  for(const id of ['S02','S03','S09']) {
    assert.equal(isSaladCompanionV35(existing(id),'lunch'),true);
    assert.equal(canPairBreakfastSaladV35(breakfast,existing(id)),false);
    assert.equal(canPairSnackSaladV35(snack,existing(id)),false);
  }
  for(const invalid of [
    {...salad, produceSource:false}, {...salad, proteinSource:true},
    {...salad, snackEligible:true}, {...salad, porridge:true},
    {...salad, anchor:'COMPLETE'}, {...salad, role:'EXTRA'},
    {...salad, dishKind:'SOUP'},
  ]) {
    assert.equal(canPairBreakfastSaladV35(breakfast,invalid),false);
    assert.equal(canPairSnackSaladV35(snack,invalid),false);
  }
  assert.equal(canPairBreakfastSaladV35({...breakfast,allowedMealTypes:['lunch']},salad),false);
  assert.equal(canPairBreakfastSaladV35(breakfast,{...salad,id:breakfast.id}),false);
  assert.equal(canPairSnackSaladV35({...snack,allowedMealTypes:['lunch']},salad),false);
  assert.equal(canPairSnackSaladV35(snack,{...salad,id:snack.id}),false);
});

test('snack salad pairing permits only approved savory V34 snack bases, never sweet or full fish/meat dishes', () => {
  const actual=catalog.filter(recipe=>canPairSnackSaladV35(recipe,salad)).map(recipe=>recipe.id).sort();
  assert.deepEqual(actual,[...savorySnackIdsV35].sort());
  for(const id of ['D31','REFERENCE_SINGLE_WALNUT_30G','Q3','Q4','Q5','Q7','Q8','Q9',
    '59718a40-3152-5196-919c-aabeabae2fa7']) {
    assert.equal(canPairSnackSaladV35(existing(id),salad),false,id);
  }
  assert.equal(canPairSnackSaladV35({...existing('Q2'),id:'TEST_UNREVIEWED_SNACK'},salad),false);
  assert.equal(canPairSnackSaladV35({...existing('Q2'),snackEligible:false},salad),false);
});

test('a new complete soup remains an optional lunch, not a required meal or a dinner', () => {
  assert.equal(isCompleteLunchSoupV35(soup),true);
  assert.equal(canPairLunchSoupV35(soup,[]),true);
  assert.equal(canPairLunchSoupV35(soup,[salad]),false);
  assert.equal(isCompleteLunchSoupV35({...soup,produceSource:false}),false);
  assert.equal(isLunchSoupV35({...soup,proteinSource:false}),false);
  assert.equal(isLunchSoupV35({...soup,allowedMealTypes:['lunch','dinner']}),false);
  assert.equal(isLunchSoupV35({...soup,allowedMealTypes:['snack'],snackEligible:true}),false);
  assert.equal(isLunchSoupV35({...soup,porridge:true}),false);
  assert.equal(canPairBreakfastSaladV35({...soup,allowedMealTypes:['breakfast'],savoryBreakfast:true},salad),false);
  // No retroactive reinterpretation of V34 soup.
  assert.equal(isLunchSoupV35(existing('OLD066')),false);
});

test('a new partial soup needs explicit lunch sides, protein and produce combined', () => {
  const partial={...soup,anchor:'PARTIAL',produceSource:false};
  for(const sides of [[salad],[carb,salad],[salad,carb]]) {
    assert.equal(canPairLunchSoupV35(partial,sides),true);
  }
  for(const sides of [[],[carb],[salad,salad],[carb,carb],
    [salad,{...salad,id:'TEST_SECOND_SALAD'}],
    [carb,{...carb,id:'TEST_SECOND_CARB'}],
    [{...salad,allowedMealTypes:['breakfast']}],
    [{...salad,id:partial.id}],
    [{...salad,proteinSource:true}],
    [{...salad,role:'VEGETABLE_SIDE'}],
    [carb,salad,{...salad,id:'TEST_EXTRA'}]]) {
    assert.equal(canPairLunchSoupV35(partial,sides),false,JSON.stringify(sides));
  }
  assert.equal(canPairLunchSoupV35({...partial,produceSource:true},[carb]),true);
  assert.equal(canPairLunchSoupV35({...partial,proteinSource:false},[salad]),false);
});

// Synthetic vegetable-only P05-like recipe shape. These tests exercise the
// reviewed structural contract, not the actual recipe or its nutrient data.
const soupSide: MealCompatibilityRecipeV35 = {
  id: 'TEST_ONLY_VEGETABLE_SOUP', allowedMealTypes: ['lunch'],
  role: 'VEGETABLE_SIDE', anchor: 'NONE', proteinSource: false,
  produceSource: true, porridge: false, snackEligible: false,
  dishKind: 'SOUP',
};

test('a vegetable soup side is declared lunch-only, never a standalone low-protein main', () => {
  assert.equal(isLunchSoupSideV35(soupSide),true);
  assert.equal(isLunchSoupV35(soupSide),false);
  assert.equal(isCompleteLunchSoupV35(soupSide),false);
  assert.equal(canPairLunchSoupV35(soupSide,[]),false);
  assert.equal(canPairLunchSoupSideV35(soupSide,[]),false);
  assert.equal(canPairBreakfastSaladV35(existing('OLD022'),soupSide),false);
  assert.equal(canPairSnackSaladV35(existing('Q2'),soupSide),false);
  for(const invalid of [
    {...soupSide,dishKind:undefined}, {...soupSide,role:'MAIN_COMPONENT'},
    {...soupSide,anchor:'COMPLETE'}, {...soupSide,anchor:'PARTIAL'},
    {...soupSide,produceSource:false}, {...soupSide,proteinSource:true},
    {...soupSide,porridge:true}, {...soupSide,snackEligible:true},
    {...soupSide,allowedMealTypes:[]},
    {...soupSide,allowedMealTypes:['lunch','lunch']},
    {...soupSide,allowedMealTypes:['lunch','dinner']},
    {...soupSide,allowedMealTypes:['breakfast']},
    {...soupSide,allowedMealTypes:['snack']},
  ]) assert.equal(isLunchSoupSideV35(invalid),false,JSON.stringify(invalid));
});

test('vegetable soup side requires an explicit partial-protein lunch main; zero or two soups and extra produce sides fail', () => {
  const ordinaryMain=existing('D13');
  assert.equal(canPairLunchSoupSideV35(ordinaryMain,[soupSide]),true);
  assert.equal(canPairLunchSoupSideV35(ordinaryMain,[carb,soupSide]),true);
  assert.equal(canPairLunchSoupSideV35(ordinaryMain,[soupSide,carb]),true);
  for(const sides of [
    [], [carb], [salad], [soupSide,salad],
    [soupSide,{...soupSide,id:'TEST_SECOND_SOUP'}],
    [soupSide,{...carb,dishKind:'SOUP'}], [soupSide,soupSide],
    [soupSide,{...carb,allowedMealTypes:['dinner']}],
    [soupSide,{...carb,id:soupSide.id}],
    [soupSide,{...carb,id:ordinaryMain.id}], [soupSide,carb,salad],
  ]) assert.equal(canPairLunchSoupSideV35(ordinaryMain,sides),false,JSON.stringify(sides));
  for(const invalidMain of [
    {...ordinaryMain,anchor:'COMPLETE'}, {...ordinaryMain,proteinSource:false},
    {...ordinaryMain,role:'CARB_SIDE'}, {...ordinaryMain,porridge:true},
    {...ordinaryMain,allowedMealTypes:['dinner']},
    {...ordinaryMain,allowedMealTypes:['snack']},
    {...ordinaryMain,dishKind:'SOUP'}, soupSide,
  ]) assert.equal(canPairLunchSoupSideV35(invalidMain,[soupSide]),false,JSON.stringify(invalidMain));
  // A main soup, complete or partial, cannot include a second soup.
  assert.equal(canPairLunchSoupV35(soup,[soupSide]),false);
  assert.equal(canPairLunchSoupV35({...soup,anchor:'PARTIAL'},[soupSide]),false);
});

const smoothie: MealCompatibilityRecipeV35 = {
  id:'TEST_ONLY_FRUIT_SMOOTHIE', allowedMealTypes:['snack'],
  role:'EXTRA', anchor:'NONE', proteinSource:false, produceSource:true,
  porridge:false,snackEligible:true,dishKind:'SMOOTHIE',smoothieKind:'fruit',
  companionRequired:true,
};
const savorySmoothie: MealCompatibilityRecipeV35 = {
  ...smoothie,id:'TEST_ONLY_SAVORY_SMOOTHIE',smoothieKind:'savory',
};
test('legacy optional soup and smoothie identities are recognized without reinterpreting their old structure',()=>{
  assert.equal(isOptionalSoupV35(existing('OLD066')),true);
  assert.equal(isOptionalSoupV35(soupSide),true);
  assert.equal(isOptionalSoupV35(soup),true);
  assert.equal(isOptionalSoupV35(carb),false);
  assert.equal(isOptionalSmoothieV35(existing('Q9')),true);
  assert.equal(isOptionalSmoothieV35(smoothie),true);
  assert.equal(isOptionalSmoothieV35(soup),false);
  assert.equal(isSmoothieV35(existing('Q9')),false);
});
test('a newly marked smoothie requires all explicit snack-only structural metadata',()=>{
  assert.equal(isSmoothieV35(smoothie),true);
  assert.equal(isSmoothieV35({...smoothie,companionRequired:false}),true);
  assert.equal(isSmoothieV35(savorySmoothie),true);
  for(const invalid of [
    {...smoothie,dishKind:undefined}, {...smoothie,dishKind:'SOUP'},
    {...smoothie,role:'MAIN_COMPONENT'}, {...smoothie,anchor:'COMPLETE'},
    {...smoothie,porridge:true}, {...smoothie,snackEligible:false},
    {...smoothie,allowedMealTypes:[]},{...smoothie,allowedMealTypes:['snack','snack']},
    {...smoothie,allowedMealTypes:['snack','breakfast']},
    {...smoothie,allowedMealTypes:['lunch']},{...smoothie,companionRequired:undefined},
    {...smoothie,smoothieKind:undefined},
  ]) assert.equal(isSmoothieV35(invalid),false,JSON.stringify(invalid));
});
test('fruit and savory smoothie companions are precise V34 allowlists, not arbitrary snacks',()=>{
  assert.deepEqual(catalog.filter(x=>canPairSnackSmoothieV35(x,smoothie)).map(x=>x.id).sort(),[...fruitSmoothieCompanionIdsV35].sort());
  assert.deepEqual(catalog.filter(x=>canPairSnackSmoothieV35(x,savorySmoothie)).map(x=>x.id).sort(),[...savorySmoothieCompanionIdsV35].sort());
  assert.equal(canPairSnackSmoothieV35(existing('Q3'),{...smoothie,companionRequired:false}),true);
  for(const invalid of [
    existing('Q9'), existing('OLD066'), {...savorySmoothie,id:'Q3'},
    {...existing('Q3'),dishKind:'SMOOTHIE'}, {...existing('Q3'),dishKind:'SOUP'},
    {...existing('Q3'),allowedMealTypes:['lunch']}, {...existing('Q3'),snackEligible:false},
    {...existing('Q3'),porridge:true}, {...existing('Q3'),role:'SALAD'},
    {...existing('Q3'),anchor:'COMPLETE'}, {...existing('Q3'),id:'TEST_UNKNOWN'},
  ]) assert.equal(canPairSnackSmoothieV35(invalid,smoothie),false,JSON.stringify(invalid));
  assert.equal(canPairSnackSmoothieV35(existing('Q3'),{...smoothie,id:'Q3'}),false);
  assert.equal(canPairSnackSmoothieV35(existing('Q3'),existing('Q9')),false);
  assert.equal(canPairSnackSmoothieV35(existing('Q3'),{...smoothie,companionRequired:undefined}),false);
});

test('V44 fruit combinations are explicitly classified and same fruit duplicates are excluded',()=>{
 const sql=readFileSync(new URL('../../../docs/premium/drafts/20261230_staging_fruit_component_catalog_v44.sql',import.meta.url),'utf8');const added=(JSON.parse(sql.split('$data$')[1]).catalog as MealCompatibilityRecipeV35[]);assert.equal(added.length,9);const fruit=added.find(x=>x.id==='V44_FR_PEAR')!;const apple=added.find(x=>x.id==='V44_FR_APPLE')!;assert.equal(isFreshFruitV44(fruit),true);assert.equal(canPairSnackFruitV44(existing('Q5'),fruit),true);assert.equal(canPairSnackFruitV44(existing('Q5'),apple),false);assert.equal(canPairSnackFruitV44(existing('Q9'),fruit),false);assert.equal(canPairSnackFruitV44(existing('Q5'),{...fruit,id:'UNVERIFIED'}),false);for(const id of fruitCurdSmoothieCompanionIdsV44){const curd=added.find(x=>x.id===id)!;assert.equal(canPairSnackSmoothieV35(curd,smoothie),true);assert.equal(canPairSnackSmoothieV35(curd,savorySmoothie),false);assert.equal(isFreshFruitV44(curd),false);}
});

test('V45 plain vegetables pair only with reviewed savory snacks without duplicate vegetables',()=>{
 const sql=readFileSync(new URL('../../../docs/premium/drafts/20261230_staging_snack_vegetable_catalog_v45.sql',import.meta.url),'utf8');
 const added=JSON.parse(sql.split('$data$')[1]).catalog as MealCompatibilityRecipeV35[];
 assert.equal(added.length,6);
 const find=(id:string)=>added.find(x=>x.id===id)!;
 const carrot=find('V45_VEG_CARROT'), cucumber=find('V45_VEG_CUCUMBER'), celery=find('V45_VEG_CELERY'), mix=find('V45_VEG_MIX');
 for(const r of [carrot,cucumber,celery,mix]) {assert.equal(isVegetableStickV45(r),true);assert.equal(canPairSnackVegetableV45(existing('D18'),r),true);}
 for(const [snack,veg,allowed] of [['Q2',carrot,false],['Q2',cucumber,true],['Q6',cucumber,false],['Q6',carrot,true],['Q10',mix,false],['Q3',celery,false],['Q9',celery,false]] as const)assert.equal(canPairSnackVegetableV45(existing(snack),veg),allowed);
 assert.equal(canPairSnackVegetableV45(find('V45_OMELET_ROLL'),mix),true);
 assert.equal(canPairSnackVegetableV45(find('V45_TOAST_GUAC'),carrot),false);
 assert.equal(canPairSnackVegetableV45(existing('D18'),{...carrot,id:'UNKNOWN'}),false);
 assert.equal(canPairSnackVegetableV45(existing('D18'),{...carrot,allowedMealTypes:['snack','lunch']}),false);
 assert.equal(canPairSnackVegetableV45(carrot,celery),false);
});
test('V46 adds exactly four source-bound snacks to the six V45 positions and blocks odd combinations',()=>{
 const sql=readFileSync(new URL('../../../docs/premium/drafts/20261230_staging_snack_catalog_v46.sql',import.meta.url),'utf8');
 const catalog=JSON.parse(sql.split('$data$')[1]).catalog as MealCompatibilityRecipeV35[];
 assert.equal(catalog.length,10);
 const find=(id:string)=>catalog.find(r=>r.id===id)!;
 const bread=find('V46_FIBER_BREAD'),bean=find('V46_BEAN_ROLL'),tuna=find('V46_TUNA_TOAST'),waffle=find('V46_CHEESE_WAFFLE');
 const fruitSql=readFileSync(new URL('../../../docs/premium/drafts/20261230_staging_fruit_component_catalog_v44.sql',import.meta.url),'utf8');
 const apple=JSON.parse(fruitSql.split('$data$')[1]).catalog.find((r:MealCompatibilityRecipeV35)=>r.id==='V44_FR_APPLE');
 assert.equal(canPairSnackFruitV44(bread,apple),true);
 assert.equal(canPairSnackFruitV44(tuna,apple),false);
 assert.equal(canPairSnackVegetableV45(bean,find('V45_VEG_CELERY')),true);
 assert.equal(canPairSnackVegetableV45(bean,find('V45_VEG_MIX')),false);
 assert.equal(canPairSnackVegetableV45(tuna,find('V45_VEG_CARROT')),false);
 assert.equal(canPairSnackVegetableV45(waffle,find('V45_VEG_CELERY')),false);
 assert.equal(waffle.produceSource,false);
});
