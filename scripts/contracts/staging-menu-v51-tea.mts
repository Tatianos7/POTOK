import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {decodePersonalCatalogV28,personalCatalogDigestV49,personalCatalogDigestV51,personalCatalogForDraft} from '../../src/services/stagingMultiGoalPilotV4';
import {decodePersonalGoalTargetV5,personalGoalContractV5,personalGoalPolicyRevisionV5,type GoalValuesV5,type PersonalGoalModeV5} from '../../src/services/stagingPersonalGoalTargetV5';
import {premiumGoalPolicyV19,isSpecialGoalV19} from '../../src/services/stagingPremiumGoalV19';
import {canonicalJsonV1,adaptiveNutritionSha256HexV1} from '../../src/utils/adaptiveNutritionWireV1';
import {generateVariedPersonalReferenceWeekV31,verifyPersonalReferenceWeekV5,mealReplacementChoicesV44,type WeekV4} from '../../src/services/stagingMultiGoalVarietyV4';
import {decodeMenuPreferencesV36,eligibleBreakfastDrinksV36,effectiveBreakfastDrinkIdsV48} from '../../src/services/stagingMenuPreferencesV36';
import {blockedRecipeIdsV12} from '../../src/services/stagingPersonalExclusionsV12';
const raw=JSON.parse(readFileSync(process.argv[2],'utf8'));
const catalog=await decodePersonalCatalogV28(raw,personalCatalogDigestV51);
const oldCatalog=await decodePersonalCatalogV28(raw.slice(0,205),personalCatalogDigestV49);
assert.deepEqual(personalCatalogForDraft(catalog,personalCatalogDigestV49),oldCatalog);
assert.equal(catalog.filter(r=>r.role==='BEVERAGE').length,20);
assert.equal(blockedRecipeIdsV12(['tea'],catalog).includes('V51_GREEN_TEA'),true);
assert.equal(blockedRecipeIdsV12(['tea'],oldCatalog).includes('V51_GREEN_TEA'),false);
assert.throws(()=>personalCatalogForDraft(oldCatalog,personalCatalogDigestV51));
const map=new Map(catalog.map(r=>[r.id,r]));
const blocked=blockedRecipeIdsV12(['avocado','banana','cabbage','eggplant','mushrooms'],catalog);
const targetFor=async(goal:PersonalGoalModeV5,nums:GoalValuesV5)=>{
 const snapshot={contract:personalGoalContractV5,goalRevision:'a1111111-1111-4111-8111-111111111112',goal,targetPolicyRevision:isSpecialGoalV19(goal)?premiumGoalPolicyV19:personalGoalPolicyRevisionV5,calories:String(nums[0]),protein:String(nums[1]),fat:String(nums[2]),carbs:String(nums[3])};
 return decodePersonalGoalTargetV5({snapshot,targetDigest:await adaptiveNutritionSha256HexV1(new TextEncoder().encode(canonicalJsonV1({domain:personalGoalContractV5,payload:snapshot})))});
};
import {allowedDrinkIdsByPolicyV49,drinkAllowedByPolicyV49} from '../../src/services/stagingDrinkPolicyV49';
const goals:[PersonalGoalModeV5,GoalValuesV5][]=[['loss',[1712,112,60,181]],['maintain',[2098,130,70,237]],['gain',[2399,150,75,281]],['cut',[1703,145,65,134]],['recomposition',[1930,145,62,198]]];
let n=0,swapCount=0,greenOptions=0; const witnesses=[];
for(const [goal,nums] of goals){
 const t=await targetFor(goal,nums);
 for(const noAddedMilk of [true,false])for(const avoidCaffeine of [true,false])for(const lactoseFree of [true,false]){
  const drinkPolicy={enabled:true,noAddedMilk,avoidCaffeine,lactoseFree};
  const ids=allowedDrinkIdsByPolicyV49(eligibleBreakfastDrinksV36(catalog,t,blocked),drinkPolicy);assert(ids.length);assert.equal(ids.includes('V51_GREEN_TEA'),!avoidCaffeine);assert(ids.includes('V49_CHAMOMILE'));assert.equal(ids.includes('V49_DECAF'),avoidCaffeine);assert(ids.every(id=>!id.startsWith('V49_DECAF')||avoidCaffeine));assert(ids.every(id=>!id.endsWith('_LF')||lactoseFree));
  const prefs={revision:1,excludeSoup:false,excludeSmoothie:false,breakfastDrinkId:ids[0],breakfastDrinkIds:ids,drinkPolicy};
  const result=generateVariedPersonalReferenceWeekV31(catalog,t,{startDate:'2026-12-30',baseVersion:0,unavailable:blocked,breakfastDrinkIds:ids,maxSamples:undefined});
  assert.equal(result.status,'WITNESS',JSON.stringify({goal,drinkPolicy}));if(result.status!=='WITNESS')throw Error('no witness');
  for(const day of result.week){const p=day[0].filter(x=>map.get(x.id)!.role==='BEVERAGE');assert.equal(p.length,1);assert(ids.includes(p[0].id));assert.equal(p[0].twelfths,12);assert(drinkAllowedByPolicyV49(p[0].id,drinkPolicy));}
  verifyPersonalReferenceWeekV5(catalog,t,result.week,blocked);
  const day=0,choice=mealReplacementChoicesV44(catalog,t,result.week,day,blocked,prefs)[0];
  for(const o of [...choice.whole,...choice.components.flatMap(c=>c.options)])assert(o.plate.filter(x=>map.get(x.id)!.role==='BEVERAGE').every(x=>ids.includes(x.id)));
  const old=result.week[day][0].find(x=>map.get(x.id)!.role==='BEVERAGE')!;
  const options=choice.components.find(x=>x.componentId===old.id)?.options??[];
  for(const o of options){assert(!o.plate.some(x=>x.id===old.id));assert(o.plate.filter(x=>map.get(x.id)!.role==='BEVERAGE').every(x=>ids.includes(x.id)));const w=structuredClone(result.week);w[day][0]=o.plate;verifyPersonalReferenceWeekV5(catalog,t,w,blocked);assert.deepEqual(w.slice(1),result.week.slice(1));assert.deepEqual(w[day].slice(1),result.week[day].slice(1));swapCount++;if(o.plate.some(x=>x.id==='V51_GREEN_TEA'))greenOptions++;}
  witnesses.push({goal,drinkPolicy,week:result.week,target:t,options});
  console.log('PASS',goal,JSON.stringify(drinkPolicy),'allowed',ids.length,'options',options.length);n++;
 }
}
assert(greenOptions>0);
for(const [goal,nums] of goals){const t=await targetFor(goal,nums);const forced=generateVariedPersonalReferenceWeekV31(catalog,t,{startDate:'2026-12-30',baseVersion:0,unavailable:blocked,breakfastDrinkIds:['V51_GREEN_TEA']});assert.equal(forced.status,'WITNESS');if(forced.status==='WITNESS'){assert(forced.week.every(day=>day[0].some(p=>p.id==='V51_GREEN_TEA')));verifyPersonalReferenceWeekV5(catalog,t,forced.week,blocked);witnesses.push({goal,drinkPolicy:{enabled:true,noAddedMilk:true,avoidCaffeine:false,lactoseFree:false},week:forced.week,target:t,options:[]});}}
// A retained old week may have a decaf breakfast that was valid under the old policy.
// Do not rewrite history; replacement must switch to an admitted ordinary drink or omit it.
const legacyTarget=await targetFor('loss',goals[0][1]);
const legacy=generateVariedPersonalReferenceWeekV31(catalog,legacyTarget,{startDate:'2026-12-30',baseVersion:0,unavailable:blocked,breakfastDrinkIds:['V49_DECAF']});
assert.equal(legacy.status,'WITNESS');if(legacy.status!=='WITNESS')throw Error('legacy witness');
const normalPolicy={enabled:true,noAddedMilk:true,avoidCaffeine:false,lactoseFree:false};
const normalIds=allowedDrinkIdsByPolicyV49(eligibleBreakfastDrinksV36(catalog,legacyTarget,blocked),normalPolicy);
const legacyPrefs={revision:1,excludeSoup:false,excludeSmoothie:false,breakfastDrinkId:normalIds[0],breakfastDrinkIds:normalIds,drinkPolicy:normalPolicy};
const legacyBefore=JSON.stringify(legacy.week);const legacyChoices=mealReplacementChoicesV44(catalog,legacyTarget,legacy.week,0,blocked,legacyPrefs)[0];
const legacyDrinkOptions=legacyChoices.components.find(c=>c.componentId==='V49_DECAF')!.options;
assert(legacyDrinkOptions.some(o=>o.plate.some(p=>p.id==='V35_BD02')));
assert(legacyDrinkOptions.some(o=>o.plate.some(p=>p.id==='V51_GREEN_TEA')));
for(const o of [...legacyChoices.whole,...legacyChoices.components.flatMap(c=>c.options)]){
 assert(o.plate.filter(p=>map.get(p.id)!.role==='BEVERAGE').every(p=>normalIds.includes(p.id)));
 const next=structuredClone(legacy.week);next[0][0]=o.plate;verifyPersonalReferenceWeekV5(catalog,legacyTarget,next,blocked);
}
assert.equal(JSON.stringify(legacy.week),legacyBefore);
if(process.argv[4])writeFileSync(process.argv[4],JSON.stringify({week:legacy.week,target:legacyTarget.snapshot}));
console.log('PASS legacy decaf replacement options',legacyDrinkOptions.length);
writeFileSync(process.argv[3]??'/tmp/v49qa/witnesses-v51.json',JSON.stringify(witnesses));console.log('PASS weeks',n,'component alternatives',swapCount,'green tea choices',greenOptions,'forced green weeks',5);
