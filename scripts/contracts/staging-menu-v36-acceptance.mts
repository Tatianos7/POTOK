import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {generateVariedPersonalReferenceWeekV31,verifyPersonalReferenceWeekV5,optionalMealReplacementsV36,type WeekV4} from '../../src/services/stagingMultiGoalVarietyV4';
import {isOptionalSoupV35,isOptionalSmoothieV35} from '../../src/services/stagingMealCompatibilityV35';
import {personalGoalContractV5,personalGoalPolicyRevisionV5,decodePersonalGoalTargetV5,type GoalValuesV5,type PersonalGoalModeV5} from '../../src/services/stagingPersonalGoalTargetV5';
import {premiumGoalPolicyV19,isSpecialGoalV19} from '../../src/services/stagingPremiumGoalV19';
import {canonicalJsonV1,adaptiveNutritionSha256HexV1} from '../../src/utils/adaptiveNutritionWireV1';
import {decodePersonalCatalogV28,personalCatalogDigestV35} from '../../src/services/stagingMultiGoalPilotV4';
import {decodeMenuPreferencesV36,eligibleBreakfastDrinksV36,effectiveBreakfastDrinkV36} from '../../src/services/stagingMenuPreferencesV36';
import {blockedRecipeIdsV12} from '../../src/services/stagingPersonalExclusionsV12';
const path=process.argv[2];if(!path)throw Error('catalog fixture required');
const catalog=await decodePersonalCatalogV28(JSON.parse(readFileSync(path,'utf8')).catalog,personalCatalogDigestV35);
const map=new Map(catalog.map(r=>[r.id,r]));
const goals:[PersonalGoalModeV5,GoalValuesV5][]=[['loss',[1712,112,60,181]],['maintain',[2098,130,70,237]],['gain',[2399,150,75,281]],['cut',[1703,145,65,134]],['recomposition',[1930,145,62,198]]];
const results:any[]=[];
assert.deepEqual(decodeMenuPreferencesV36({contract:'potok-staging-menu-preferences-v36',revision:0,excludeSoup:false,excludeSmoothie:false,breakfastDrinkId:'V35_B07'}),{revision:0,excludeSoup:false,excludeSmoothie:false,breakfastDrinkId:'V35_B07'});
assert.throws(()=>decodeMenuPreferencesV36({contract:'potok-staging-menu-preferences-v36',revision:0,excludeSoup:false,excludeSmoothie:false,breakfastDrinkId:'unknown'}));
for(const [goal,nums] of goals){
 const snapshot={contract:personalGoalContractV5,goalRevision:'a1111111-1111-4111-8111-111111111111',goal,targetPolicyRevision:isSpecialGoalV19(goal)?premiumGoalPolicyV19:personalGoalPolicyRevisionV5,calories:String(nums[0]),protein:String(nums[1]),fat:String(nums[2]),carbs:String(nums[3])};
 const targetDigest=await adaptiveNutritionSha256HexV1(new TextEncoder().encode(canonicalJsonV1({domain:personalGoalContractV5,payload:snapshot})));const target=await decodePersonalGoalTargetV5({snapshot,targetDigest});
 for(const [excludeSoup,excludeSmoothie,keys,drink] of [[false,false,[],null],[true,false,[],null],[false,true,[],null],[true,true,[],null],[false,false,['avocado','banana','cabbage','eggplant','mushrooms'],goal==='cut'?'V35_BD01':'V35_BD05']] as const){
  const unavailable=blockedRecipeIdsV12(keys,catalog),prefs={revision:0,excludeSoup,excludeSmoothie,breakfastDrinkId:drink};
  const breakfastDrinkId=effectiveBreakfastDrinkV36(prefs,eligibleBreakfastDrinksV36(catalog,target,unavailable));
  const start=Date.now();const res=generateVariedPersonalReferenceWeekV31(catalog,target,{startDate:'2026-12-29',baseVersion:0,unavailable,includeSoup:!excludeSoup,includeSmoothies:!excludeSmoothie,breakfastDrinkId});
  assert.equal(res.status,'WITNESS');if(res.status!=='WITNESS')throw Error('no week');
  const flat=res.week.flat().flat(),soups=flat.filter(x=>isOptionalSoupV35(map.get(x.id)!)).length,smoothies=flat.filter(x=>isOptionalSmoothieV35(map.get(x.id)!)).length;
  assert.ok(!excludeSoup||soups===0);assert.ok(!excludeSmoothie||smoothies===0);
  assert.ok(flat.every(x=>!unavailable.includes(x.id)));assert.ok(goal!=='cut'||flat.every(x=>map.get(x.id)!.cutEligible));
  assert.equal(verifyPersonalReferenceWeekV5(catalog,target,res.week,unavailable).totals.length,7);
  for(const d of res.week)assert.deepEqual(d[0].filter(x=>map.get(x.id)!.role==='BEVERAGE').map(x=>x.id),breakfastDrinkId?[breakfastDrinkId]:[]);
  let toSoup=0,fromSoup=0,toSmoothie=0,fromSmoothie=0;const witnesses:any[]=[];
  // Test all selected slots with the same catalog and actual saved week (unchanged).
  const before=JSON.stringify(res.week);
  for(let day=0;day<7;day++)for(const slot of [1,3]){
   const classify=(plate:WeekV4[number][number])=>plate.some(p=>(slot===1?isOptionalSoupV35:isOptionalSmoothieV35)(map.get(p.id)!));
   const oldOptional=classify(res.week[day][slot]);
   const options=optionalMealReplacementsV36(catalog,target,res.week,day,slot,unavailable,prefs);
   if(!oldOptional&&(slot===1?excludeSoup:excludeSmoothie))assert.equal(options.length,0);
   for(const option of options){
    assert.notEqual(classify(option.plate),oldOptional);const next=structuredClone(res.week);next[day][slot]=option.plate;
    assert.equal(verifyPersonalReferenceWeekV5(catalog,target,next,unavailable).totals.length,7);
    if(slot===1){if(oldOptional)fromSoup++;else toSoup++;}else{if(oldOptional)fromSmoothie++;else toSmoothie++;}
   }
   if(options.length)witnesses.push({day,slot,plate:options[0].plate});
  }
  assert.equal(JSON.stringify(res.week),before);
  console.log(goal,excludeSoup,excludeSmoothie,keys.length,'soups',soups,'smoothies',smoothies,'swaps',toSoup,fromSoup,toSmoothie,fromSmoothie,'ms',Date.now()-start);
  results.push({goal,prefs,target,unavailable,week:res.week,soups,smoothies,toSoup,fromSoup,toSmoothie,fromSmoothie,witnesses});
  writeFileSync(path.replace('.json','-v36-results.json'),JSON.stringify(results));
 }
}
assert.ok(results.some(x=>x.toSoup>0)&&results.some(x=>x.fromSoup>0)&&results.some(x=>x.toSmoothie>0)&&results.some(x=>x.fromSmoothie>0));
console.log('PASS',results.length,'weeks; replacements validated',results.reduce((n,x)=>n+x.toSoup+x.fromSoup+x.toSmoothie+x.fromSmoothie,0));
