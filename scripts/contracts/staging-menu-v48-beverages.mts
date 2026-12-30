import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {decodePersonalCatalogV28,personalCatalogDigestV46} from '../../src/services/stagingMultiGoalPilotV4';
import {decodePersonalGoalTargetV5,personalGoalContractV5,personalGoalPolicyRevisionV5,type GoalValuesV5,type PersonalGoalModeV5} from '../../src/services/stagingPersonalGoalTargetV5';
import {premiumGoalPolicyV19,isSpecialGoalV19} from '../../src/services/stagingPremiumGoalV19';
import {canonicalJsonV1,adaptiveNutritionSha256HexV1} from '../../src/utils/adaptiveNutritionWireV1';
import {generateVariedPersonalReferenceWeekV31,verifyPersonalReferenceWeekV5,mealReplacementChoicesV44,type WeekV4} from '../../src/services/stagingMultiGoalVarietyV4';
import {decodeMenuPreferencesV36,eligibleBreakfastDrinksV36,effectiveBreakfastDrinkIdsV48} from '../../src/services/stagingMenuPreferencesV36';
import {blockedRecipeIdsV12} from '../../src/services/stagingPersonalExclusionsV12';
const catalog=await decodePersonalCatalogV28(JSON.parse(readFileSync(process.argv[2],'utf8')).catalog,personalCatalogDigestV46);
const map=new Map(catalog.map(r=>[r.id,r]));
const blocked=blockedRecipeIdsV12(['avocado','banana','cabbage','eggplant','mushrooms'],catalog);
const targetFor=async(goal:PersonalGoalModeV5,nums:GoalValuesV5)=>{
 const snapshot={contract:personalGoalContractV5,goalRevision:'a1111111-1111-4111-8111-111111111112',goal,targetPolicyRevision:isSpecialGoalV19(goal)?premiumGoalPolicyV19:personalGoalPolicyRevisionV5,calories:String(nums[0]),protein:String(nums[1]),fat:String(nums[2]),carbs:String(nums[3])};
 return decodePersonalGoalTargetV5({snapshot,targetDigest:await adaptiveNutritionSha256HexV1(new TextEncoder().encode(canonicalJsonV1({domain:personalGoalContractV5,payload:snapshot})))});
};
const base={contract:'potok-staging-menu-preferences-v36',revision:0,excludeSoup:false,excludeSmoothie:false,breakfastDrinkId:'V35_BD05'};
assert.equal(decodeMenuPreferencesV36(base).breakfastDrinkId,'V35_BD05');
const prefs=decodeMenuPreferencesV36({...base,breakfastDrinkId:'V35_BD01',breakfastDrinkIds:['V35_BD01','V35_BD02','V35_BD04','V35_BD05']});
for(const p of [{...prefs,breakfastDrinkIds:['V35_BD02','V35_BD01']},{...prefs,breakfastDrinkIds:['V35_BD01','V35_BD01']},{...prefs,breakfastDrinkIds:['V35_BD01','Q1']},{...prefs,breakfastDrinkId:'V35_BD03'}])assert.throws(()=>decodeMenuPreferencesV36({...p,contract:base.contract}));
const tight:WeekV4=JSON.parse(readFileSync(new URL('./staging-menu-v47-tight-fixture.json',import.meta.url),'utf8'));
const target=await targetFor('loss',[1698,111,54,192]);
const original=JSON.stringify(tight);
const choices=mealReplacementChoicesV44(catalog,target,tight,0,blocked,prefs)[0];
const drink=choices.components.find(x=>x.componentId==='V35_BD05')!;
assert.ok(drink.options.some(x=>x.plate.some(p=>p.id==='V35_BD01')));
assert.ok(drink.options.some(x=>x.plate.some(p=>p.id==='V35_BD02')));
const witnesses=[];
for(const option of drink.options){
 assert(!option.plate.some(x=>x.id==='V35_BD05'));
 const nonDrink=option.plate.filter(p=>map.get(p.id)!.role!=='BEVERAGE');
 assert.deepEqual(nonDrink.map(x=>x.id),tight[0][0].slice(0,-1).map(x=>x.id));
 assert(nonDrink.filter((p,i)=>p.twelfths!==tight[0][0][i].twelfths).length<=1);
 assert(nonDrink.every((p,i)=>Math.abs(p.twelfths-tight[0][0][i].twelfths)<=3));
 assert(option.plate.filter(p=>map.get(p.id)!.role==='BEVERAGE').every(p=>prefs.breakfastDrinkIds!.includes(p.id)&&p.twelfths===12));
 const w=structuredClone(tight);w[0][0]=option.plate;verifyPersonalReferenceWeekV5(catalog,target,w,blocked);assert.deepEqual(w.slice(1),tight.slice(1));assert.deepEqual(w[0].slice(1),tight[0].slice(1));witnesses.push({name:option.name,w});
}
const removed=drink.options.find(x=>x.plate.every(p=>map.get(p.id)!.role!=='BEVERAGE'));assert(removed);const after=structuredClone(tight);after[0][0]=removed.plate;const added=mealReplacementChoicesV44(catalog,target,after,0,blocked,prefs)[0].components.find(c=>c.componentId==='V48_ADD_DRINK');assert(added?.options.some(o=>o.plate.some(p=>p.id==='V35_BD05')));
assert.equal(JSON.stringify(tight),original);
assert(choices.components.filter(x=>x.componentId!=='V35_BD05').flatMap(x=>x.options).every(x=>x.plate.some(p=>p.id==='V35_BD05'&&p.twelfths===12)));
const singleton=mealReplacementChoicesV44(catalog,target,tight,0,blocked,{...prefs,breakfastDrinkId:'V35_BD05',breakfastDrinkIds:['V35_BD05']})[0].components.find(c=>c.componentId==='V35_BD05')!;
assert(singleton.options.every(o=>o.plate.every(p=>map.get(p.id)!.role!=='BEVERAGE')));
writeFileSync('/tmp/v48qa/beverage-witnesses.json',JSON.stringify(witnesses));
console.log('PASS tight breakfast allowed alternatives',drink.options.map(x=>x.name));
const goals:[PersonalGoalModeV5,GoalValuesV5][]=[['loss',[1712,112,60,181]],['maintain',[2098,130,70,237]],['gain',[2399,150,75,281]],['cut',[1703,145,65,134]],['recomposition',[1930,145,62,198]]];
for(const [goal,nums] of goals){
 const t=await targetFor(goal,nums);const ids=effectiveBreakfastDrinkIdsV48(prefs,eligibleBreakfastDrinksV36(catalog,t,blocked));assert(ids.length);
 const result=generateVariedPersonalReferenceWeekV31(catalog,t,{startDate:'2026-12-30',baseVersion:0,unavailable:blocked,breakfastDrinkIds:ids,maxSamples:undefined});
 assert.equal(result.status,'WITNESS');if(result.status!=='WITNESS')throw Error('no witness');
 for(const day of result.week){const p=day[0].filter(x=>map.get(x.id)!.role==='BEVERAGE');assert.equal(p.length,1);assert(ids.includes(p[0].id));assert.equal(p[0].twelfths,12);}
 verifyPersonalReferenceWeekV5(catalog,t,result.week,blocked);console.log('PASS',goal,'generation',result.week.map(d=>d[0].at(-1)?.id).join(','));
}
