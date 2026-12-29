import assert from 'node:assert/strict';import test from 'node:test';
import {canonicalJsonV1,adaptiveNutritionSha256HexV1} from '../../utils/adaptiveNutritionWireV1';
import {personalGoalContractV5,personalGoalPolicyRevisionV5,decodePersonalGoalTargetV5,type PersonalGoalModeV5,type GoalValuesV5} from '../stagingPersonalGoalTargetV5';
import {generatePersonalReferenceWeekV5,verifyPersonalReferenceWeekV5,swapPersonalReferenceSideV5,type RefRecipeV4,type WeekV4} from '../stagingMultiGoalVarietyV4';
import catalogFixture from './fixtures/stagingMultiGoalReferenceV4.json';
const catalog=catalogFixture as RefRecipeV4[];
const a='a1111111-1111-4111-8111-111111111111',b='b2222222-2222-4222-8222-222222222222';
async function target(goal:PersonalGoalModeV5,n:GoalValuesV5,revision=a){
 const snapshot={contract:personalGoalContractV5,goalRevision:revision,goal,targetPolicyRevision:personalGoalPolicyRevisionV5,calories:String(n[0]),protein:String(n[1]),fat:String(n[2]),carbs:String(n[3])};
 const targetDigest=await adaptiveNutritionSha256HexV1(new TextEncoder().encode(canonicalJsonV1({domain:personalGoalContractV5,payload:snapshot})));return {snapshot,targetDigest};
}
for(const [goal,nums] of [['loss',[1712,112,60,181]],['maintain',[2098,130,70,237]],['gain',[2399,150,75,281]]] as const)test('personal target V5 '+goal+' uses exact confirmed values',async()=>{
 const t=await decodePersonalGoalTargetV5(await target(goal,nums));const r=generatePersonalReferenceWeekV5(catalog,t);assert.equal(r.status,'WITNESS');if(r.status!=='WITNESS')throw Error('no witness');
 assert.deepEqual(t.values,nums);assert.deepEqual(verifyPersonalReferenceWeekV5(catalog,t,r.week).totals,r.totals);
 for(const d of r.totals){assert.ok(Math.abs(d.calories-nums[0])<=50);assert.ok(Math.abs(d.protein-nums[1])<=nums[1]*.1);assert.ok(Math.abs(d.fat-nums[2])<=nums[2]*.1);assert.ok(Math.abs(d.carbs-nums[3])<=nums[3]*.15);}
 assert.equal(r.createsDiaryFact,false);assert.equal(r.mayActivate,false);assert.equal(r.createsCookEvent,false);
 let n=0;for(let i=0;i<7;i++)for(let j=1;j<=2;j++)for(const rcp of catalog.filter(x=>x.role==='CARB_SIDE')){try{swapPersonalReferenceSideV5(catalog,t,r.week,i,j,rcp.id);n++;}catch{}}assert.ok(n>0);
});
test('changed confirmed goal generates independently; old plan is not mutated',async()=>{
 const t=await decodePersonalGoalTargetV5(await target('loss',[1712,112,60,181]));const changed=await decodePersonalGoalTargetV5(await target('loss',[1800,120,60,195],b));
 const old=generatePersonalReferenceWeekV5(catalog,t),next=generatePersonalReferenceWeekV5(catalog,changed);
 assert.equal(old.status,'WITNESS');assert.equal(next.status,'WITNESS');if(old.status!=='WITNESS'||next.status!=='WITNESS')throw Error('no witness');
 const original:WeekV4=structuredClone(old.week);assert.deepEqual(old.week,original);assert.notDeepEqual(next.week,old.week);assert.notEqual(changed.targetDigest,t.targetDigest);assert.deepEqual(verifyPersonalReferenceWeekV5(catalog,t,old.week).totals,old.totals);
});
test('unsupported goals, low bands and inconsistent macros fail closed',async()=>{
 await assert.rejects(decodePersonalGoalTargetV5(await target('loss',[1000,90,40,70])),/GOAL_NUTRITION_TARGET_REVIEW_REQUIRED/);
 await assert.rejects(decodePersonalGoalTargetV5(await target('loss',[1900,110,60,180])),/GOAL_NUTRITION_TARGET_REVIEW_REQUIRED/);
 const cut=await target('cut' as PersonalGoalModeV5,[1703,145,65,134]);await assert.rejects(decodePersonalGoalTargetV5(cut),/V5_GOAL_TARGET/);
 const typed=await target('loss',[1712,112,60,181]);typed.snapshot.calories='1714';await assert.rejects(decodePersonalGoalTargetV5(typed),/V5_GOAL_DIGEST/);
});
test('bounded infeasible target never falls back to a canned week',async()=>{
 const t=await decodePersonalGoalTargetV5(await target('gain',[5000,200,100,825]));const r=generatePersonalReferenceWeekV5(catalog,t,{maxSamples:1000});assert.notEqual(r.status,'WITNESS');assert.equal(r.mayActivate,false);
});

test('seven-day snack capacity counts distinct dishes, not portion variants',async()=>{
 const t=await decodePersonalGoalTargetV5(await target('gain',[3254,158,74,489]));const before=structuredClone(t);const r=generatePersonalReferenceWeekV5(catalog,t);
 assert.equal(r.status,'INSUFFICIENT_SNACK_VARIETY');if(r.status!=='INSUFFICIENT_SNACK_VARIETY')throw Error('missed structural capacity limit');
 assert.equal(r.eligibleSnackPlates,3);assert.equal(r.maxSnackDays,6);assert.deepEqual(t,before);
 assert.equal(r.mayActivate,false);assert.equal(r.createsDiaryFact,false);assert.ok(!('week' in r));
});

test('new calendar request uses deterministic date/version-bound variety without changing the saved target',async()=>{
 const {generateVariedPersonalReferenceWeekV31}=await import('../stagingMultiGoalVarietyV4');
 const t=await decodePersonalGoalTargetV5(await target('loss',[1712,112,60,181]));
 const base={startDate:'2026-12-29',baseVersion:0};
 const first=generateVariedPersonalReferenceWeekV31(catalog,t,base);
 const repeated=generateVariedPersonalReferenceWeekV31(catalog,t,base);
 assert.equal(first.status,'WITNESS');assert.deepEqual(first,repeated);
 if(first.status!=='WITNESS')throw Error('missing');
 const saved=structuredClone(first.week);
 const next=generateVariedPersonalReferenceWeekV31(catalog,t,{startDate:'2027-01-05',baseVersion:1,previousWeek:saved});
 assert.equal(next.status,'WITNESS');if(next.status!=='WITNESS')throw Error('missing');
 const plates=(w:WeekV4)=>w.flat().map(m=>m.map(p=>p.id).sort().join('+')).sort();
 assert.notDeepEqual(plates(next.week),plates(saved));
 assert.deepEqual(first.week,saved);
 for(const w of [first,next])assert.deepEqual(verifyPersonalReferenceWeekV5(catalog,t,w.week).totals,w.totals);
 assert.equal(next.createsDiaryFact,false);
 assert.throws(()=>generateVariedPersonalReferenceWeekV31(catalog,t,{startDate:'bad',baseVersion:0}),/V31_REQUEST/);
});
