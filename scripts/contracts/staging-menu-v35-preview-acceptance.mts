import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {generateVariedPersonalReferenceWeekV31,verifyPersonalReferenceWeekV5} from '../../src/services/stagingMultiGoalVarietyV4';
import {isOptionalSoupV35,isOptionalSmoothieV35} from '../../src/services/stagingMealCompatibilityV35';
import {personalGoalContractV5,personalGoalPolicyRevisionV5,decodePersonalGoalTargetV5,type GoalValuesV5,type PersonalGoalModeV5} from '../../src/services/stagingPersonalGoalTargetV5';
import {premiumGoalPolicyV19,isSpecialGoalV19} from '../../src/services/stagingPremiumGoalV19';
import {canonicalJsonV1,adaptiveNutritionSha256HexV1} from '../../src/utils/adaptiveNutritionWireV1';
import {decodePersonalCatalogV28,personalCatalogDigestV35,personalCatalogForDraft,personalCatalogDigestV33} from '../../src/services/stagingMultiGoalPilotV4';
import {blockedRecipeIdsV12} from '../../src/services/stagingPersonalExclusionsV12';
const path=process.argv[2];if(!path)throw Error('catalog fixture required');
const p=JSON.parse(readFileSync(path,'utf8'));const catalog=await decodePersonalCatalogV28(p.catalog,personalCatalogDigestV35);assert.equal(catalog.length,173);assert.equal(personalCatalogForDraft(catalog,personalCatalogDigestV33).length,116);
const map=new Map(catalog.map(r=>[r.id,r]));
const goals:[PersonalGoalModeV5,GoalValuesV5][]=[['loss',[1712,112,60,181]],['maintain',[2098,130,70,237]],['gain',[2399,150,75,281]],['cut',[1703,145,65,134]],['recomposition',[1930,145,62,198]]];
const results:any[]=[];
for(const [goal,nums] of goals){
 const snapshot={contract:personalGoalContractV5,goalRevision:'a1111111-1111-4111-8111-111111111111',goal,targetPolicyRevision:isSpecialGoalV19(goal)?premiumGoalPolicyV19:personalGoalPolicyRevisionV5,calories:String(nums[0]),protein:String(nums[1]),fat:String(nums[2]),carbs:String(nums[3])};
 const targetDigest=await adaptiveNutritionSha256HexV1(new TextEncoder().encode(canonicalJsonV1({domain:personalGoalContractV5,payload:snapshot})));const target=await decodePersonalGoalTargetV5({snapshot,targetDigest});
 for(const [includeSoup,includeSmoothies,keys,breakfastDrinkId] of [[false,false,[],null],[true,false,[],null],[false,true,[],null],[true,true,[],null],[true,true,['avocado','banana','cabbage','eggplant','mushrooms'],goal==='cut'?'V35_BD01':'V35_BD04']] as const){
  const unavailable=blockedRecipeIdsV12(keys,catalog);
  const started=Date.now();const res=generateVariedPersonalReferenceWeekV31(catalog,target,{startDate:'2026-12-29',baseVersion:0,unavailable,includeSoup,includeSmoothies,breakfastDrinkId});
  if(res.status!=='WITNESS'){console.log(goal,includeSoup,includeSmoothies,keys.join(','),res.status);results.push({goal,includeSoup,includeSmoothies,keys,status:res.status});continue;}
  const flat=res.week.flat().flat();
  const soups=flat.filter(x=>isOptionalSoupV35(map.get(x.id)!)).length,smoothies=flat.filter(x=>isOptionalSmoothieV35(map.get(x.id)!)).length,salads=flat.filter(x=>map.get(x.id)!.role==='SALAD').length,newCount=flat.filter(x=>x.id.startsWith('V35_')).length;
  assert.ok(includeSoup||soups===0);assert.ok(includeSmoothies||smoothies===0);
  assert.ok(flat.every(x=>!unavailable.includes(x.id)));assert.ok(goal!=='cut'||flat.every(x=>map.get(x.id)!.cutEligible));
  assert.ok(flat.every(x=>!map.get(x.id)!.allowedGoals||map.get(x.id)!.allowedGoals!.includes(goal)));
  assert.equal(verifyPersonalReferenceWeekV5(catalog,target,res.week,unavailable).totals.length,7);
  console.log(goal,includeSoup,includeSmoothies,keys.length?'excl':'none',res.status,'soup',soups,'smoothie',smoothies,'salad',salads,'new',newCount,'ms',Date.now()-started);
  results.push({goal,includeSoup,includeSmoothies,keys,breakfastDrinkId,status:res.status,soups,smoothies,salads,newCount,week:res.week,target,unavailable});
  writeFileSync(path.replace('.json','-acceptance-results.json'),JSON.stringify(results));
 }
}
writeFileSync(path.replace('.json','-acceptance-results.json'),JSON.stringify(results));
console.log('PASS',results.filter(x=>x.status==='WITNESS').length,'/',results.length);if(results.some(x=>x.status!=='WITNESS'))process.exitCode=1;
