import test from 'node:test';
import assert from 'node:assert/strict';
import {assertCutValuesV63,premiumCutPolicyV63,premiumGoalPolicyV19,previewSpecialGoalOfferV63,previewSpecialGoalV19,previewSpecialGoalV63,type PremiumGoalInputV19} from '../stagingPremiumGoalV19';
import {decodePersonalGoalTargetV5,personalGoalContractV5} from '../stagingPersonalGoalTargetV5';
import {canonicalJsonV1,adaptiveNutritionSha256HexV1} from '../../utils/adaptiveNutritionWireV1';
const profile:PremiumGoalInputV19={goal:'cut',gender:'female',age:39,weight:72,height:164,lifestyle:'light',trainingPlace:'gym',trainingKind:'strength',intensity:10,bodyFat:null};
test('requested 10 and 15 percent have exact, distinct targets without changing prior policy',()=>{
 for(const [intensity,calories,carbs] of [[10,1798,162],[15,1698,137]]) {
  const x={...profile,intensity};assert.deepEqual(previewSpecialGoalOfferV63(x),{goal:'cut',intensity,calories,protein:144,fat:64,carbs,bmr:1453,tdee:1997});
  assert.throws(()=>previewSpecialGoalV19(x),/V19_REVIEW/);
 }
});
test('fallback remains explicit and high load or invalid profile is not admitted on low-load rule',()=>{
 assert.throws(()=>previewSpecialGoalV63({...profile,intensity:15,trainingKind:'mixed'}),/V19_REVIEW/);
 const m=previewSpecialGoalOfferV63({...profile,intensity:15,trainingKind:'mixed'});assert(m.intensity<15);assert(m.carbs*.85>=2*profile.weight);
 for(const x of [{age:18},{weight:45},{lifestyle:'very-high'},{intensity:16}])assert.throws(()=>previewSpecialGoalOfferV63({...profile,...x} as PremiumGoalInputV19),/V19_/);
 const good=previewSpecialGoalV63({...profile,intensity:15});assert.throws(()=>assertCutValuesV63({...profile,intensity:15},{...good,carbs:129}),/V19_REVIEW/);
 const recomposition={...profile,goal:'recomposition' as const,intensity:0};assert.deepEqual(previewSpecialGoalV63(recomposition),previewSpecialGoalV19(recomposition));
});
async function signed(goal:string,policy:string){
 const snapshot={contract:personalGoalContractV5,goalRevision:'a1111111-1111-4111-8111-111111111112',goal,targetPolicyRevision:policy,calories:'1698',protein:'144',fat:'64',carbs:'137'};
 const targetDigest=await adaptiveNutritionSha256HexV1(new TextEncoder().encode(canonicalJsonV1({domain:personalGoalContractV5,payload:snapshot})));return {snapshot,targetDigest};
}
test('new policy is cut-only, legacy digests remain readable and mismatches are rejected',async()=>{
 for(const policy of [premiumCutPolicyV63,premiumGoalPolicyV19])assert.equal((await decodePersonalGoalTargetV5(await signed('cut',policy))).snapshot.targetPolicyRevision,policy);
 await assert.rejects(()=>signed('recomposition',premiumCutPolicyV63).then(decodePersonalGoalTargetV5),/V5_GOAL_TARGET/);
 const tampered=await signed('cut',premiumCutPolicyV63);tampered.snapshot.targetPolicyRevision=premiumGoalPolicyV19;await assert.rejects(()=>decodePersonalGoalTargetV5(tampered),/V5_GOAL_DIGEST/);
});
