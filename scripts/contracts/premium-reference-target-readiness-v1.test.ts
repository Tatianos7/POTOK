import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectReferenceTargetReadinessV1,reviewReferenceNutritionTargetV1} from './premium-reference-target-readiness-v1';
const r=await inspectReferenceTargetReadinessV1();
test('actual 1703 authoring week passes energy but fails simultaneous all-axis target on every day',()=>{
 assert.equal(r.days.length,7);assert.equal(r.fitDays,0);
 assert.ok(r.days.every(d=>!d.violations.some(v=>v.axis==='calories')));
 assert.equal(r.runtimePublishable,false);assert.equal(r.createsDiaryFact,false);
});
test('all fixed single-serving combinations are screened with previously allowed categories only',()=>{
 assert.deepEqual(r.fixedOriginalPortionScreen.candidateCounts,{breakfast:4,lunchOrDinner:7,snack:5});
 assert.equal(r.fixedOriginalPortionScreen.combinations,840);
 assert.equal(r.fixedOriginalPortionScreen.fitting,0);
 assert.ok(r.fixedOriginalPortionScreen.blockedRecipeIds.includes('apple_peanut_butter'));
 assert.ok(r.fixedOriginalPortionScreen.closest?.violations.length);
});
test('inclusive axes and available carbohydrate semantics, no fabricated fiber goal',()=>{
 const target=r.target;
 assert.deepEqual(reviewReferenceNutritionTargetV1({calories:1653,protein:130.5,fat:58.5,availableCarbs:113.9,fiber:0},target),{fits:true,violations:[]});
 assert.deepEqual(reviewReferenceNutritionTargetV1({calories:1753,protein:159.5,fat:71.5,availableCarbs:154.1,fiber:100},target),{fits:true,violations:[]});
 const outside=reviewReferenceNutritionTargetV1({calories:1753.001,protein:130.499,fat:71.501,availableCarbs:154.101,fiber:0},target);
 assert.equal(outside.fits,false);assert.equal(outside.violations.length,4);
 assert.throws(()=>reviewReferenceNutritionTargetV1({calories:1703,protein:145,fat:65,availableCarbs:134,fiber:0},{...target,protein:null}),/ALL_FOUR_TARGET_AXES_REQUIRED/);
});
