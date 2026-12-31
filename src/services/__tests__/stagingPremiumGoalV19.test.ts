import test from 'node:test';
import assert from 'node:assert/strict';
import {isStagingPremiumGoalEnabledV19,previewSpecialGoalV19,previewSpecialGoalOfferV60,assertSpecialValuesV19,premiumGoalPolicyV19,premiumGoalIssueTextV19,type PremiumGoalInputV19} from '../stagingPremiumGoalV19';
import {decodePersonalGoalTargetV5,personalGoalContractV5} from '../stagingPersonalGoalTargetV5';
import {canonicalJsonV1,adaptiveNutritionSha256HexV1} from '../../utils/adaptiveNutritionWireV1';
import {generatePersonalReferenceWeekV5,verifyPersonalReferenceWeekV5} from '../stagingMultiGoalVarietyV4';
import catalog from './fixtures/stagingMultiGoalReferenceV4.json';
import type {RefRecipeV4} from '../stagingMultiGoalVarietyV4';
const env={MODE:'staging-preview',VITE_POTOK_STAGING_PREVIEW:'true',VITE_SUPABASE_URL:'https://ozidryfvhkcbtpnulakq.supabase.co',VITE_POTOK_STAGING_PERSONAL_GOAL_PILOT:'true',VITE_POTOK_STAGING_CALENDAR:'true',VITE_POTOK_STAGING_PERSONAL_CALENDAR:'true',VITE_POTOK_STAGING_GOAL_PREFERENCES:'true',VITE_POTOK_STAGING_PREMIUM_GOALS:'true'};
const input:PremiumGoalInputV19={goal:'cut',gender:'female',age:35,weight:65,height:170,lifestyle:'light',trainingPlace:'gym',trainingKind:'strength',intensity:10,bodyFat:null};
test('only exact opted-in staging build',()=>{assert(isStagingPremiumGoalEnabledV19(env));for(const k of Object.keys(env).filter(k=>k!=='VITE_POTOK_STAGING_CALENDAR'))assert(!isStagingPremiumGoalEnabledV19({...env,[k]:'false'}));});
test('sports mode calculations are individual, not a canned target or duplicate activity',()=>{
 const p=previewSpecialGoalV19(input);assert.equal(p.calories,Math.round(p.tdee*.9));assert.equal(p.protein,130);assert(p.fat*.9>=.8*input.weight);assert(p.carbs*.85>=2*input.weight);assert.deepEqual(previewSpecialGoalV19({...input,bodyFat:24}),p);
 const m=previewSpecialGoalV19({...input,goal:'recomposition',intensity:0});assert.equal(m.calories,m.tdee);assert(m.calories>p.calories);
 const r=previewSpecialGoalV19({...input,goal:'recomposition',intensity:5});assert.equal(r.calories,Math.round(r.tdee*.95));
 const male=previewSpecialGoalV19({...input,gender:'male'});assert(male.calories>p.calories);const cut15=previewSpecialGoalV19({...input,gender:'male',weight:75,height:175,intensity:15});assert.equal(cut15.intensity,15);
 assert.deepEqual(previewSpecialGoalV19({...input,trainingKind:'mixed'}),p);
});
test('incompatible and unsafe proposals fail instead of changing target',()=>{
 for(const bad of [{goal:'recomposition',intensity:0,trainingKind:'cardio'},{goal:'recomposition',intensity:0,trainingKind:'none',trainingPlace:'none'},{intensity:20},{age:18},{age:80},{weight:45},{lifestyle:'very-high'},{bodyFat:101},{trainingKind:'none'}])assert.throws(()=>previewSpecialGoalV19({...input,...bad} as PremiumGoalInputV19),/V19_/);
 const good=previewSpecialGoalV19(input); assert.throws(()=>assertSpecialValuesV19(input,{calories:1000,protein:110,fat:40,carbs:50}),/V19_REVIEW/);
 assert.throws(()=>assertSpecialValuesV19(input,{...good,protein:0}),/V19_REVIEW/);
});
test('low-activity trial profile offers the nearest lower tenth, with unchanged guards',()=>{
 const profile={...input,age:39,weight:72,height:164};
 for(const intensity of [10,15]){
  assert.throws(()=>previewSpecialGoalV19({...profile,intensity}),/V19_REVIEW/);
  const p=previewSpecialGoalOfferV60({...profile,intensity});
  assert.deepEqual(p,{goal:'cut',intensity:6.8,bmr:1453,tdee:1997,calories:1861,protein:144,fat:64,carbs:177});
  assert.throws(()=>previewSpecialGoalV19({...profile,intensity:6.9}),/V19_REVIEW/);
  assert.deepEqual(previewSpecialGoalV19({...profile,intensity:p.intensity}),p);
  assert.equal(p.calories+50<=p.tdee,true);
  assert(p.carbs*.85>=2*profile.weight);
  assert(p.fat*.9>=.8*profile.weight);
 }
 assert.deepEqual(previewSpecialGoalOfferV60(input),previewSpecialGoalV19(input));
 // Exact equality at the upper fat band: decimal SQL and JS must agree.
 const boundary=previewSpecialGoalOfferV60({...profile,age:19,weight:110,lifestyle:'moderate'});
 assert.equal(boundary.intensity,3.7);
 assert.equal(990*boundary.fat,35*(boundary.calories-50));
 for(const bad of [{age:18},{weight:45},{lifestyle:'very-high'},{intensity:6.84},{intensity:0},{intensity:20}]){
  assert.throws(()=>previewSpecialGoalOfferV60({...profile,...bad} as PremiumGoalInputV19),/V19_/);
 }
 const accepted={...profile,intensity:6.8};
 const p=previewSpecialGoalV19(accepted);
 assert.throws(()=>assertSpecialValuesV19(accepted,{...p,calories:p.calories+4,carbs:p.carbs+1}),/V19_REVIEW/);
 assert.match(premiumGoalIssueTextV19(Error('V19_REVIEW')),/ограничения по калориям или КБЖУ/);
 assert.doesNotMatch(premiumGoalIssueTextV19(Error('V19_REVIEW')),/подключение/);
 assert.match(premiumGoalIssueTextV19(Error('V19_SAVE')),/подключение/);
 assert.match(premiumGoalIssueTextV19(Error('V19_SESSION')),/доступ/);
});
async function target(goal:'cut'|'recomposition',values:number[]){
 const snapshot={contract:personalGoalContractV5,goalRevision:'a1111111-1111-4111-8111-111111111111',goal,targetPolicyRevision:premiumGoalPolicyV19,calories:String(values[0]),protein:String(values[1]),fat:String(values[2]),carbs:String(values[3])};
 const targetDigest=await adaptiveNutritionSha256HexV1(new TextEncoder().encode(canonicalJsonV1({domain:personalGoalContractV5,payload:snapshot})));
 return decodePersonalGoalTargetV5({snapshot,targetDigest});
}
test('exact personal specialized target keeps mode and all four tolerances; cut rejects noncut',async()=>{
 for(const [mode,values] of [['cut',[1703,145,65,134]],['recomposition',[2098,130,70,237]]] as const){
  const t=await target(mode,[...values]);const rs=catalog as RefRecipeV4[];const r=generatePersonalReferenceWeekV5(rs,t,{maxSamples:4_000_000});
  assert.equal(t.snapshot.goal,mode);assert.equal(r.status,'WITNESS');if(r.status!=='WITNESS')throw Error('missing witness');
  assert.equal(r.week.length,7);assert.equal(r.week.flat().length,28);assert.deepEqual(verifyPersonalReferenceWeekV5(rs,t,r.week).totals,r.totals);
  for(const d of r.totals){assert(Math.abs(d.calories-values[0])<=50);assert(Math.abs(d.protein-values[1])<=values[1]*.1);assert(Math.abs(d.fat-values[2])<=values[2]*.1);assert(Math.abs(d.carbs-values[3])<=values[3]*.15);}
  if(mode==='cut')for(const p of r.week.flat(2))assert(rs.find(x=>x.id===p.id)?.cutEligible);
  assert.equal(r.createsDiaryFact,false);assert.equal(r.mayActivate,false);
 }
});
