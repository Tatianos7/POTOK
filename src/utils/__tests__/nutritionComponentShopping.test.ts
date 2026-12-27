import assert from 'node:assert/strict';
import test from 'node:test';
import { deriveComponentWeekShoppingPreview as derive, type ShoppingPreparationBatch, type ShoppingPlanPlate, type ShoppingRecipeComposition } from '../nutritionShopping';
const food = (i: number) => `11111111-1111-4111-8111-${String(i).padStart(12,'0')}`;
const comp = (recipeId: string, n: number, grams: number, state: 'raw'|'dry'|'cooked' = 'raw'): ShoppingRecipeComposition => ({recipeId,baseServings:1,ingredients:[{canonicalFoodId:food(n),name:recipeId,state,grams}]});
const scope={userId:'A',planId:'plan',planVersion:'v1',goalVersion:'g1'};
const independent=(componentId:string,recipeId:string)=>({componentId,recipeId,servings:1,allocation:null});
const common={currentUserId:'A',scope,expectedPlanVersion:'v1',timeZone:'Europe/Moscow',today:'2026-12-21',fromDate:'2026-12-21',dayCount:7 as const};
const selected=(grams:number,serveAt:string)=>({componentId:'protein',recipeId:'gravy',servings:1,allocation:{batchId:'prep-a',cookedGrams:grams,serveAt}});
const batch:ShoppingPreparationBatch={batchId:'prep-a',recipeId:'gravy',planVersion:'v1',status:'planned',prepDate:'2026-12-21',preparedAt:'2026-12-21T09:00:00Z',reuseUntil:'2026-12-22T18:00:00Z',storageEvidenceRef:'synthetic-fixture-only',availableCookedGrams:600,purchaseComposition:comp('gravy',1,710)};
const plates:ShoppingPlanPlate[]=[{date:'2026-12-21',slotId:'lunch',components:[selected(180,'2026-12-21T12:00:00Z'),independent('side','buckwheat')]},{date:'2026-12-21',slotId:'dinner',components:[selected(160,'2026-12-21T18:00:00Z'),independent('side','rice')]},{date:'2026-12-22',slotId:'lunch',components:[selected(160,'2026-12-22T12:00:00Z'),independent('side','barley')]}];
const compositions=[comp('buckwheat',2,60,'dry'),comp('rice',3,65,'dry'),comp('barley',4,70,'dry'),comp('potato',5,180)];
const normalize=(r:ReturnType<typeof derive>)=>Object.fromEntries(r.products.map(p=>[p.canonicalFoodId,p.grams]));
test('two independent 150g servings are both purchased, even for the same recipe',()=>{
 const p=[{date:'2026-12-21',slotId:'lunch',components:[independent('one','meat')]},{date:'2026-12-21',slotId:'dinner',components:[independent('one','meat')]}];
 const r=derive({...common,plates:p,compositions:[comp('meat',1,150)],batches:[]});assert.equal(r.status,'preview');assert.equal(r.products[0].grams,300);assert.equal(r.selectedMealCount,2);
});
test('one 600g batch supplies three different meals and purchases explicit raw 710g exactly once',()=>{
 const r=derive({...common,plates,compositions,batches:[batch]});assert.equal(r.status,'preview');assert.deepEqual(normalize(r),{[food(1)]:710,[food(2)]:60,[food(3)]:65,[food(4)]:70});assert.deepEqual(r.batches,[{batchId:'prep-a',allocatedCookedGrams:500,remainingCookedGrams:100,existingInventory:false}]);assert.equal(r.createsCookEvent,false);assert.equal(r.createsDiaryFact,false);assert.equal(r.canApply,false);
});
test('side-only change leaves other plates and batch unchanged; rebuilt saved revision gives matching shopping',()=>{
 const prior=structuredClone(plates);const changed=structuredClone(plates);changed[2].components[1]=independent('side','potato');
 const scope2={...scope,planVersion:'v2'},batch2={...batch,planVersion:'v2'};
 const input={...common,scope:scope2,expectedPlanVersion:'v2',plates:changed,compositions,batches:[batch2]};const result=derive(input);assert.deepEqual(plates,prior);assert.deepEqual(changed.slice(0,2),prior.slice(0,2));assert.deepEqual(changed[2].components[0],prior[2].components[0]);assert.deepEqual(normalize(result),{[food(1)]:710,[food(2)]:60,[food(3)]:65,[food(5)]:180});assert.deepEqual(derive(JSON.parse(JSON.stringify(input))),result);assert.throws(()=>derive({...input,expectedPlanVersion:'v1'}),/stale/);
});
test('unknown purchase composition or only cooked weight never appears as complete shopping',()=>{
 for(const b of [{...batch,purchaseComposition:null},{...batch,purchaseComposition:comp('gravy',1,600,'cooked')}]){const r=derive({...common,plates,compositions,batches:[b]});assert.equal(r.status,'review-required');assert.deepEqual(r.products,[]);}
 const r=derive({...common,plates:[{date:'2026-12-21',slotId:'lunch',components:[independent('one','cooked-meat')]}],compositions:[comp('cooked-meat',1,150,'cooked')],batches:[]});assert.equal(r.status,'review-required');assert.deepEqual(r.products,[]);
});
test('negative 30-hour rice storage fixture and unknown expiry are rejected, no demo substitute',()=>{
 const r=derive({...common,plates:[{date:'2026-12-22',slotId:'dinner',components:[{...selected(160,'2026-12-22T18:00:00Z'),recipeId:'rice'}]}],compositions,batches:[{...batch,recipeId:'rice',preparedAt:'2026-12-21T12:00:00Z',reuseUntil:'2026-12-22T12:00:00Z',purchaseComposition:comp('rice',3,180,'dry')}]});assert.equal(r.status,'review-required');assert.deepEqual(r.products,[]);
 for(const b of [{...batch,reuseUntil:''},{...batch,storageEvidenceRef:''}])assert.equal(derive({...common,plates,compositions,batches:[b]}).status,'review-required');
});
test('overallocated batches, stale revisions and missing ingredients are fail-closed',()=>{
 for(const b of [{...batch,availableCookedGrams:499},{...batch,purchaseComposition:{...comp('gravy',1,710),ingredients:[{...comp('gravy',1,710).ingredients[0],canonicalFoodId:null}]}}]){const r=derive({...common,plates,compositions,batches:[b]});assert.equal(r.status,'review-required');assert.deepEqual(r.products,[]);}
 assert.throws(()=>derive({...common,plates,compositions,batches:[{...batch,planVersion:'old'}]}),/stale/);
 assert.throws(()=>derive({...common,plates,compositions,batches:[batch,batch]}),/duplicate/);
});
test('confirmed existing batch is not purchased again; hypothetical out-of-period prep is not assumed to exist',()=>{
 const narrow={...common,fromDate:'2026-12-22',dayCount:1 as const,plates,compositions};
 assert.equal(derive({...narrow,batches:[batch]}).status,'review-required');
 const r=derive({...narrow,batches:[{...batch,status:'prepared',purchaseComposition:null}]});assert.equal(r.status,'preview');assert.deepEqual(normalize(r),{[food(4)]:70});assert.equal(r.batches[0].existingInventory,true);
});

test('civil slot date and prep date must agree with trusted plan timezone; meal IDs remain real recipe IDs',()=>{
 const r=derive({...common,plates,compositions,batches:[batch]});assert.deepEqual(r.products.find(p=>p.canonicalFoodId===food(1))?.recipeIds,['gravy']);
 const changed=structuredClone(plates);changed[2].components[0].allocation!.serveAt='2026-12-21T12:00:00Z';assert.equal(derive({...common,plates:changed,compositions,batches:[batch]}).status,'review-required');
 assert.equal(derive({...common,plates,compositions,batches:[{...batch,prepDate:'2026-12-22'}]}).status,'review-required');
});
