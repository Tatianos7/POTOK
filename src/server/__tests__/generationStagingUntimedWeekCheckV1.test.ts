import test from 'node:test';
import assert from 'node:assert/strict';
import {fullFixture,fixtureWeekValidationInput} from '../../utils/__tests__/trustedGeneratedWeekFixturesV1';
import {validateWeekSnapshotRawV2} from '../../utils/adaptiveNutritionMealBalanceV1';
import {generationStagingUntimedWeekCheckContractV1,inspectStagingUntimedWeekRawV1} from '../generationStagingUntimedWeekCheckV1';
async function packet(stage=true){
 const f=await fullFixture(s=>{if(stage)for(const e of s.context.manifest.entries)e.audience='STAGING_UNRESTRICTED_ONLY';});
 const week=JSON.parse(JSON.stringify(fixtureWeekValidationInput(f)));
 for(const day of week.days)for(const meal of day.meals)meal.validationInput.warningSignals.longPreparationBurden=null;
 return {manifest:JSON.stringify(f.context.manifest),digest:f.context.manifest.digest,week};
}
function raw(week:unknown){return JSON.stringify({contract:generationStagingUntimedWeekCheckContractV1,scope:'STAGING_DIAGNOSTIC_ONLY',preparationTimeAssessment:'NOT_EVALUATED',weekRaw:JSON.stringify(week)});}
async function run(p:Awaited<ReturnType<typeof packet>>){return inspectStagingUntimedWeekRawV1(raw(p.week),p.manifest,p.digest);}
test('approved untimed test passes strict validator but issues no authority and leaves timing unknown',async()=>{const p=await packet();const r=await run(p);assert.equal(r.status,'STAGING_CHECK_PASSED');assert.equal(r.unassessedSlots,7);assert.equal(r.preparationTimeAssessment,'NOT_EVALUATED');assert.equal(r.mayActivate,false);assert.equal(r.admittedWarningEvidence,false);assert.equal(r.createsDiaryFact,false);assert.equal(r.optimizationClaim,false);assert.ok(!('subjectDigest'in r));assert.equal(p.week.days[0].meals[0].validationInput.warningSignals.longPreparationBurden,null);await assert.rejects(validateWeekSnapshotRawV2(JSON.stringify(p.week),p.manifest));});
test('non-stage manifest and stale pin reject before projection',async()=>{await assert.rejects(run(await packet(false)),/MANIFEST_SCOPE/);const p=await packet();p.digest='a'.repeat(64);await assert.rejects(run(p),/MANIFEST_SCOPE/);});
test('timing cannot be quietly disabled and other warning signals cannot be omitted',async()=>{const p=await packet();p.week.balancePolicy.allowedWarningCodes=['LONG_PREPARATION_BURDEN'];await assert.rejects(run(p),/TIMING_WARNING/);const q=await packet();q.week.days[0].meals[0].validationInput.warningSignals.shoppingListBurden=null;await assert.rejects(run(q),/UNTIMED_SIGNAL/);});
test('calorie target and portion constraints are not relaxed by skipping timing',async()=>{const p=await packet();const day=p.week.days[0];day.goalTarget.calories={min:'1.000',target:'2.000',max:'3.000'};const r=await run(p);assert.equal(r.status,'STAGING_CHECK_FAILED');assert.ok(r.reasonCodes.includes('DAY_TARGET_MISMATCH')||r.reasonCodes.includes('STALE_POLICY_REVISION'));});
test('explicit incorrect false timing and duplicate raw keys are rejected',async()=>{const p=await packet();p.week.days[0].meals[0].validationInput.warningSignals.longPreparationBurden=false;await assert.rejects(run(p),/UNTIMED_SIGNAL/);await assert.rejects(inspectStagingUntimedWeekRawV1(raw(p.week).replace('{','{"scope":"PRODUCTION",'),p.manifest,p.digest));});
test('other explicitly enabled warnings remain visible in the diagnostic',async()=>{const p=await packet();const codes=['SHOPPING_LIST_BURDEN'];p.week.balancePolicy.allowedWarningCodes=codes;
 for(const day of p.week.days){day.balancePolicy.allowedWarningCodes=codes;for(const meal of day.meals){meal.validationInput.balancePolicy.allowedWarningCodes=codes;meal.validationInput.warningSignals.shoppingListBurden=true;}}
 const r=await run(p);assert.equal(r.status,'STAGING_CHECK_PASSED');assert.equal(r.hardValidationStatus,'VALID_WITH_WARNINGS');assert.ok(r.reasonCodes.includes('SHOPPING_LIST_BURDEN'));assert.ok(!r.reasonCodes.includes('LONG_PREPARATION_BURDEN'));});
