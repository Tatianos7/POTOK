import assert from 'node:assert/strict';
import test from 'node:test';
import {completeGenerationPortionsV59,admittedPortionsV47,generateReferenceWeekV4,verifyReferenceWeekV4,swapReferenceSideV4,referenceGoalsV4,type WeekV4,type RefRecipeV4,type ReferenceGoalV4} from '../stagingMultiGoalVarietyV4';
import fixture from './fixtures/stagingMultiGoalReferenceV4.json';
const catalog=fixture as RefRecipeV4[];
const base=catalog.filter(r=>r.id!=='REFERENCE_SINGLE_WALNUT_30G');
const results=new Map<ReferenceGoalV4,WeekV4>();
for(const goal of referenceGoalsV4)test('reference generator V4 '+goal,()=>{
 const req={goal};const r=generateReferenceWeekV4(base,req);assert.equal(r.status,'WITNESS');if(r.status!=='WITNESS')throw Error('missing');assert.equal(r.week.length,7);assert.equal(r.week.flat().length,28);
 assert.equal(r.mayActivate,false);assert.equal(r.createsCookEvent,false);assert.equal(r.createsDiaryFact,false);assert.equal(r.claimsPreparedBatch,false);
 assert.deepEqual(verifyReferenceWeekV4(base,req,r.week).totals,r.totals);
 let swaps=0;
 for(let day=0;day<7;day++)for(let meal=1;meal<=2;meal++)for(const choice of base.filter(x=>x.role==='CARB_SIDE')){
  try{const x=swapReferenceSideV4(base,req,r.week,day,meal,choice.id);const copy:WeekV4=structuredClone(r.week);const ix=copy[day][meal].findIndex(x=>base.find(y=>y.id===x.id)?.role==='CARB_SIDE');copy[day][meal][ix].id=choice.id;assert.deepEqual(x.week,copy);swaps++;}catch(e){if(e instanceof assert.AssertionError)throw e;}
 }
 assert.ok(swaps>0);results.set(goal,r.week);
});
test('cut without avocado uses one source-covered standalone walnut candidate',()=>{
 const unavailable=['D34','2625d36f-2671-5f16-b50e-333f87a6b4fb'];const req={goal:'cut' as const,unavailable,maxSamples:4_000_000};
 const r=generateReferenceWeekV4(catalog,req);assert.equal(r.status,'WITNESS');if(r.status!=='WITNESS')throw Error('missing');
 assert.ok(r.week.flat(2).some(p=>p.id==='REFERENCE_SINGLE_WALNUT_30G'));assert.ok(r.week.flat(2).every(p=>!unavailable.includes(p.id)));
 assert.ok(r.week.flat(2).every(p=>catalog.find(x=>x.id===p.id)?.cutEligible));assert.deepEqual(verifyReferenceWeekV4(catalog,req,r.week).totals,r.totals);
});
test('bounded search does not fake a complete week',()=>{
 const r=generateReferenceWeekV4(base,{goal:'gain',maxSamples:1});assert.notEqual(r.status,'WITNESS');assert.equal(r.mayActivate,false);
});
test('unavailable IDs and invalid goals refuse instead of changing target',()=>{
 assert.throws(()=>generateReferenceWeekV4(base,{goal:'loss',unavailable:['unknown']}),/V4_UNAVAILABLE_UNKNOWN/);
 assert.throws(()=>generateReferenceWeekV4(base,{goal:'unknown' as ReferenceGoalV4}),/V4_SCOPE/);
});
test('invalid portions, unknown recipe, fish snack and duplicate dinner are rejected',()=>{
 const original=results.get('loss')!;assert.ok(original);const req={goal:'loss' as const};
 let w=structuredClone(original);w[0][0][0].twelfths=999;assert.throws(()=>verifyReferenceWeekV4(base,req,w),/V4_UNADMITTED_PORTION/);
 w=structuredClone(original);w[0][0][0].id='missing';assert.throws(()=>verifyReferenceWeekV4(base,req,w),/V4_UNADMITTED_PORTION/);
 w=structuredClone(original);w[0][3]=[{id:'59718a40-3152-5196-919c-aabeabae2fa7',twelfths:12}];assert.throws(()=>verifyReferenceWeekV4(base,req,w),/V4_SNACK/);
 w=structuredClone(original);w[0][2]=structuredClone(w[0][1]);assert.throws(()=>verifyReferenceWeekV4(base,req,w),/V4_SAME_MAIN|V4_IDENTICAL_PLATE/);
});
test('unavailable whole week fails closed and rejected swap returns no partial state',()=>{
 const w=results.get('cut')!;const id=w[0][0][0].id;
 assert.throws(()=>verifyReferenceWeekV4(base,{goal:'cut',unavailable:[id]},w),/V4_UNADMITTED_PORTION/);
 const copy=structuredClone(w);assert.throws(()=>swapReferenceSideV4(base,{goal:'cut'},w,0,0,'D01'),/V4_SWAP_SLOT/);assert.deepEqual(w,copy);
});
test('trusted catalog validation rejects duplicate ids and invalid role/portion metadata',()=>{
 assert.throws(()=>generateReferenceWeekV4([...base,base[0]],{goal:'loss'}),/V4_CATALOG/);
 const bad=structuredClone(base);bad[0].reusable=true;assert.throws(()=>generateReferenceWeekV4(bad,{goal:'loss'}),/V4_CATALOG_ROLE/);
});

test('known new complete V59 salad portions scale during generation, legacy sizes remain unchanged',()=>{
 const candidate={id:'V59_TUNA_CABBAGE',role:'MAIN_COMPONENT',portionKind:'fixed'} as const;
 assert.deepEqual(completeGenerationPortionsV59(candidate,228),admittedPortionsV47(candidate,228));
 assert.ok(completeGenerationPortionsV59(candidate,228).includes(18));
 assert.deepEqual(completeGenerationPortionsV59({...candidate,id:'OLD043'},228),[12]);
 assert.deepEqual(completeGenerationPortionsV59(candidate,206),[12]);
});

test('V62 retains exact V59 flexible portions and admits new complete breakfast portions only in V62',()=>{
 const candidate={id:'V62_SHAKSHUKA',role:'MAIN_COMPONENT',portionKind:'fixed'} as const;
 assert.deepEqual(completeGenerationPortionsV59(candidate,236),admittedPortionsV47(candidate,236));
 assert.deepEqual(completeGenerationPortionsV59({...candidate,id:'V59_TUNA_CABBAGE'},236),admittedPortionsV47(candidate,236));
 assert.deepEqual(completeGenerationPortionsV59(candidate,228),[12]);
 assert.deepEqual(completeGenerationPortionsV59({...candidate,id:'OLD043'},236),[12]);
});
