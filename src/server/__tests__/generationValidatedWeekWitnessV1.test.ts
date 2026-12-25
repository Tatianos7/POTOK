import test from 'node:test';
import assert from 'node:assert/strict';
import {fullFixture,fixtureWeekValidationInput} from '../../utils/__tests__/trustedGeneratedWeekFixturesV1';
import {findValidatedWeekWitnessRawV1,generationValidatedWeekWitnessContractV1} from '../generationValidatedWeekWitnessV1';
import {validateWeekSnapshotRawV2} from '../../utils/adaptiveNutritionMealBalanceV1';
async function packet(){
 const f=await fullFixture(),{days,...weekHeader}=fixtureWeekValidationInput(f);
 return {manifest:JSON.stringify(f.context.manifest),input:{contract:generationValidatedWeekWitnessContractV1,weekHeader,dayOptions:days.map(d=>[d]),ordinaryOnly:true,maxAttempts:100000,maxLookaheadChecks:100000,maxDayValidations:100}};
}
test('real V2 validators accept the recovered complete seven-day witness',async()=>{
 const p=await packet();const r=await findValidatedWeekWitnessRawV1(JSON.stringify(p.input),p.manifest);
 assert.equal(r.status,'VALIDATED_WITNESS');
 if(r.status!=='VALIDATED_WITNESS')throw Error('no witness');
 assert.deepEqual(r.optionIndexes,[0,0,0,0,0,0,0]);assert.equal(r.validatedDays,7);
 assert.deepEqual(r.validation,await validateWeekSnapshotRawV2(r.weekRaw,p.manifest));
});
test('bounded incomplete search does not return a week or claim infeasibility',async()=>{
 const p=await packet();p.input.maxAttempts=2;
 const r=await findValidatedWeekWitnessRawV1(JSON.stringify(p.input),p.manifest);
 assert.equal(r.status,'SEARCH_LIMIT_REACHED');assert.ok(!('weekRaw'in r));
});
test('a tampered accessibility flag rejects at manifest binding, before search',async()=>{
 const p=await packet();p.input.dayOptions[5][0].meals[0].validationInput.componentEvidence[0].specialty=true;
 await assert.rejects(findValidatedWeekWitnessRawV1(JSON.stringify(p.input),p.manifest),/classification_mismatch/);
});
test('date mismatch across day options cannot pass even with valid local day',async()=>{
 const p=await packet();p.input.dayOptions[1]=p.input.dayOptions[0];
 await assert.rejects(findValidatedWeekWitnessRawV1(JSON.stringify(p.input),p.manifest),/HEADER_MISMATCH/);
});
test('non-string and duplicate keys fail closed',async()=>{
 const p=await packet();
 await assert.rejects(findValidatedWeekWitnessRawV1(p.input as never,p.manifest),/INVALID_VALIDATED_WITNESS_RAW/);
 await assert.rejects(findValidatedWeekWitnessRawV1(JSON.stringify(p.input).replace('{','{"contract":"fake",'),p.manifest));
});

test('invalid options are not selected and original option indexes are retained',async()=>{
 const p=await packet();const broken=structuredClone(p.input.dayOptions[0][0]);
 broken.meals[0].validationInput.requirements.proteinSourceRequired=true;
 for(const e of broken.meals[0].validationInput.componentEvidence)e.proteinSource=false;
 p.input.dayOptions[0].unshift(broken);
 const r=await findValidatedWeekWitnessRawV1(JSON.stringify(p.input),p.manifest);
 assert.equal(r.status,'VALIDATED_WITNESS');if(r.status!=='VALIDATED_WITNESS')throw Error('no witness');
 assert.equal(r.invalidDays,1);assert.equal(r.optionIndexes[0],1);
});
test('day validation budget exhausted returns no partial witness',async()=>{
 const p=await packet();p.input.maxDayValidations=6;
 const r=await findValidatedWeekWitnessRawV1(JSON.stringify(p.input),p.manifest);
 assert.equal(r.status,'SEARCH_LIMIT_REACHED');assert.equal(r.validatedDays,6);assert.ok(!('weekRaw'in r));
});
