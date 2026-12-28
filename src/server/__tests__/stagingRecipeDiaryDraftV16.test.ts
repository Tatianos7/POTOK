import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {prepareStagingRecipeDiaryDraftV16,prepareStagingStandaloneFoodDraftV16,type SourceHeadV16,type ReferenceRecipeInputV16} from '../stagingRecipeDiaryDraftV16';
const pin=(s:string)=>createHash('sha256').update(s).digest('hex');
const v=(calories:string,protein:string,fat:string,carbs:string,fiber:string)=>({calories,protein,fat,carbs,fiber});
const chicken:SourceHeadV16={key:'meat',state:'cooked',identity:{kind:'canonical_food',canonicalFoodId:'bd0bab03-a995-4b93-9914-31a7c3ca8d94',foodStableId:'synthetic_chicken',canonicalRevision:'39b930fd-2b18-495c-a37a-bf546e4844b4',canonicalDigest:'a'.repeat(64)},nutritionRevision:'22b8797f-e24f-4fa9-956b-0b07f8974d55',nutritionDigest:'b'.repeat(64),per100:v('151.000','28.980','3.030','0.000','0.000')};
const recipe:ReferenceRecipeInputV16={id:'fixture',name:'Тестовая грудка',method:'Взвесить готовое мясо.',baseServings:'1.000',nutrition:v('226.500','43.470','4.545','0.000','0.000'),ingredients:[{name:'Грудка',grams:'150.000',sourceKey:'meat',state:'cooked'}],portionKind:'cookedProtein'};
const raw=JSON.stringify([chicken]);
test('draft keeps canonical source, exact weighed portion and no publication/FACT authority',()=>{
 const d=prepareStagingRecipeDiaryDraftV16([recipe],raw,pin(raw)),r=d.entries[0];
 assert.equal(d.publication,false);assert.equal(d.mayActivate,false);assert.equal(d.createsDiaryFact,false);
 assert.equal(r.wholeRecipe.baseYield.totalYieldGrams,null);
 assert.deepEqual(r.options.map(o=>o.snapshot.ingredients[0].normalizedGrams),['125.000','150.000','175.000','200.000']);
 assert.deepEqual(r.options[0].snapshot.fullRecipeNutrition,v('188.750','36.225','3.788','0.000','0.000'));
 assert(r.options.every(o=>o.snapshot.recipeId===r.recipeId&&o.snapshot.ingredients[0].identity.kind==='canonical_food'));
 assert.equal(r.sourceBindings[0].nutritionRevision,chicken.nutritionRevision);
 assert.equal(r.method,recipe.method);
});
test('source pin mismatch and stale state reject before draft',()=>{
 assert.throws(()=>prepareStagingRecipeDiaryDraftV16([recipe],raw,'0'.repeat(64)),/V16_SOURCE_PIN/);
 assert.throws(()=>prepareStagingRecipeDiaryDraftV16([{...recipe,ingredients:[{...recipe.ingredients[0],state:'raw'}]}],raw,pin(raw)),/V16_SOURCE_STATE/);
});
test('unverified or unknown source and duplicated recipe identity cannot be used',()=>{
 assert.throws(()=>prepareStagingRecipeDiaryDraftV16([recipe,recipe],raw,pin(raw)),/V16_DUPLICATE_RECIPE/);
 assert.throws(()=>prepareStagingRecipeDiaryDraftV16([{...recipe,ingredients:[{...recipe.ingredients[0],sourceKey:'missing'}]}],raw,pin(raw)),/V16_SOURCE_STATE/);
 const bad=JSON.stringify([{...chicken,nutritionDigest:''}]);
 assert.throws(()=>prepareStagingRecipeDiaryDraftV16([recipe],bad,pin(bad)),/V16_SOURCE_IDENTITY/);
 const duplicate=JSON.stringify([chicken,chicken]);
 assert.throws(()=>prepareStagingRecipeDiaryDraftV16([recipe],duplicate,pin(duplicate)),/V16_SOURCE_IDENTITY/);
});
test('wrong nutrition or duplicate JSON key fails closed',()=>{
 assert.throws(()=>prepareStagingRecipeDiaryDraftV16([{...recipe,nutrition:v('1.000','43.470','4.545','0.000','0.000')}],raw,pin(raw)),/V16_REFERENCE_NUTRITION_MISMATCH/);
 const bad=raw.replace('"key":"meat"','"key":"meat","key":"meat"');
 assert.throws(()=>prepareStagingRecipeDiaryDraftV16([recipe],bad,pin(bad)));
});
test('portion revisions change when confirmed source revision changes, not merely on retry',()=>{
 const a=prepareStagingRecipeDiaryDraftV16([recipe],raw,pin(raw));
 assert.deepEqual(a,prepareStagingRecipeDiaryDraftV16([recipe],raw,pin(raw)));
 const changed=JSON.stringify([{...chicken,nutritionRevision:'c5dc8973-ae1c-4bd0-9c75-6a43367ec952'}]);
 const b=prepareStagingRecipeDiaryDraftV16([recipe],changed,pin(changed));
 assert.equal(a.entries[0].recipeId,b.entries[0].recipeId);
 assert.notEqual(a.entries[0].wholeRecipe.recipeRevisionId,b.entries[0].wholeRecipe.recipeRevisionId);
});
test('standalone food keeps canonical identity, not a synthetic recipe',()=>{
 const result=prepareStagingStandaloneFoodDraftV16('meat','100.000',chicken.per100,raw,pin(raw));
 assert.equal(result.kind,'canonical_food');assert.equal(result.createsDiaryFact,false);assert.deepEqual(result.nutrition,chicken.per100);
 assert.throws(()=>prepareStagingStandaloneFoodDraftV16('meat','100.000',recipe.nutrition,raw,pin(raw)),/V16_STANDALONE_NUTRITION_MISMATCH/);
});
