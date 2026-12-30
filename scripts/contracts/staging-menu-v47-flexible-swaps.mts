/** Exact V46 catalogue fixture, no real account or database writes. Execute
 * actual replacement worker; verify every one-slot alternative independently. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {decodePersonalCatalogV28,personalCatalogDigestV46} from '../../src/services/stagingMultiGoalPilotV4';
import {decodePersonalGoalTargetV5,personalGoalContractV5,personalGoalPolicyRevisionV5,type GoalValuesV5,type PersonalGoalModeV5} from '../../src/services/stagingPersonalGoalTargetV5';
import {premiumGoalPolicyV19,isSpecialGoalV19} from '../../src/services/stagingPremiumGoalV19';
import {canonicalJsonV1,adaptiveNutritionSha256HexV1} from '../../src/utils/adaptiveNutritionWireV1';
import {generateVariedPersonalReferenceWeekV31,verifyPersonalReferenceWeekV5,type MealSwapOptionV41,type WeekV4} from '../../src/services/stagingMultiGoalVarietyV4';
import {eligibleBreakfastDrinksV36,effectiveBreakfastDrinkV36,type MenuPreferencesV36} from '../../src/services/stagingMenuPreferencesV36';
import {blockedRecipeIdsV12} from '../../src/services/stagingPersonalExclusionsV12';
import {isOptionalSoupV35,isOptionalSmoothieV35} from '../../src/services/stagingMealCompatibilityV35';
const [file,output='/tmp/potok-v47-swap-matrix.json']=process.argv.slice(2);
if(!file)throw Error('Usage: catalog.json [output.json]');
const raw=JSON.parse(readFileSync(file,'utf8')).catalog,catalog=await decodePersonalCatalogV28(raw,personalCatalogDigestV46);
const map=new Map(catalog.map(r=>[r.id,r]));
let received:any;
const worker:any={postMessage:(x:any)=>{received=x}};
Object.defineProperty(globalThis,'self',{value:worker,configurable:true});
await import('../../src/services/stagingMenuReplacementWorkerV41');
const values:[PersonalGoalModeV5,GoalValuesV5][]=[['loss',[1712,112,60,181]],['maintain',[2098,130,70,237]],['gain',[2399,150,75,281]],['cut',[1703,145,65,134]],['recomposition',[1930,145,62,198]]];
const axes=['calories','protein','fat','carbs'] as const;
const sign=(p:WeekV4[number][number])=>JSON.stringify(p.filter(x=>map.get(x.id)!.role!=='BEVERAGE').map(x=>x.id).sort());

// Synthetic target, recipe IDs and weighed factors only. Reproduces the
// tight-protein day for which the original fixed-grid options were empty.
const tightWeek:WeekV4=JSON.parse(readFileSync(new URL('./staging-menu-v47-tight-fixture.json',import.meta.url),'utf8'));
const tightSnapshot={contract:personalGoalContractV5,goalRevision:'a1111111-1111-4111-8111-111111111112',goal:'loss',targetPolicyRevision:personalGoalPolicyRevisionV5,calories:'1698',protein:'111',fat:'54',carbs:'192'};
const tightDigest=await adaptiveNutritionSha256HexV1(new TextEncoder().encode(canonicalJsonV1({domain:personalGoalContractV5,payload:tightSnapshot})));
const tightTarget=await decodePersonalGoalTargetV5({snapshot:tightSnapshot,targetDigest:tightDigest});
const tightBlocked=blockedRecipeIdsV12(['avocado','banana','cabbage','eggplant','mushrooms'],catalog);
const tightPrefs={revision:0,excludeSoup:false,excludeSmoothie:false,breakfastDrinkId:'V35_BD05'};
await worker.onmessage({data:{catalog,target:tightTarget,week:tightWeek,day:0,unavailable:tightBlocked,prefs:tightPrefs}});
assert.equal(received.kind,'ready');
for(const [slot,ids] of [[0,['B14','V35_USAL06']],[2,['D23','D06','V35_USAL03A']],[3,['Q5','V44_FR_KIWI']]] as const)for(const id of ids){
 const options=received.components[slot].find((c:any)=>c.componentId===id).options;
 assert.ok(options.length>0, 'missing replacement '+id);
 for(const o of options){const next=structuredClone(tightWeek);next[0][slot]=o.plate;verifyPersonalReferenceWeekV5(catalog,tightTarget,next,tightBlocked); assert.deepEqual(next.slice(1),tightWeek.slice(1));assert.deepEqual(next[0].filter((_,i)=>i!==slot),tightWeek[0].filter((_,i)=>i!==slot));}
}
assert.ok(received.options[0].length>0,'whole breakfast must not be empty');
assert.equal(received.components[0].find((c:any)=>c.componentId==='V35_BD05').options.length,0);
console.log('TIGHT DAY',received.options.map((x:any)=>x.length),received.components.map((x:any)=>x.map((y:any)=>y.options.length)));
const reports:any[]=[];
let allOptions=0,allSlotsWithAlternatives=0,allSlots=0,optionalTransitions=0,componentOptions=0;
for(const [goal,nums] of values){
 const snapshot={contract:personalGoalContractV5,goalRevision:'a1111111-1111-4111-8111-111111111111',goal,targetPolicyRevision:isSpecialGoalV19(goal)?premiumGoalPolicyV19:personalGoalPolicyRevisionV5,calories:String(nums[0]),protein:String(nums[1]),fat:String(nums[2]),carbs:String(nums[3])};
 const targetDigest=await adaptiveNutritionSha256HexV1(new TextEncoder().encode(canonicalJsonV1({domain:personalGoalContractV5,payload:snapshot})));const target=await decodePersonalGoalTargetV5({snapshot,targetDigest});
 const keys=['avocado','banana','cabbage','eggplant','mushrooms'];
 const unavailable=blockedRecipeIdsV12(keys,catalog);
 const prefs:MenuPreferencesV36={revision:1,excludeSoup:false,excludeSmoothie:false,breakfastDrinkId:goal==='cut'?'V35_BD01':'V35_BD05'};
 const drink=effectiveBreakfastDrinkV36(prefs,eligibleBreakfastDrinksV36(catalog,target,unavailable));
 const res=generateVariedPersonalReferenceWeekV31(catalog,target,{startDate:'2026-12-29',baseVersion:0,unavailable,includeSoup:!prefs.excludeSoup,includeSmoothies:!prefs.excludeSmoothie,breakfastDrinkId:drink});
 assert.equal(res.status,'WITNESS');if(res.status!=='WITNESS')throw Error('no week');
 const original=JSON.stringify(res.week);
 const counts=[0,0,0,0],withAlternatives=[0,0,0,0],witnesses:any[]=[];
 for(let day=0;day<7;day++){
  const start=Date.now(); received=undefined;
  await worker.onmessage({data:{catalog,target,week:res.week,day,unavailable,prefs}});
  assert.equal(received?.kind,'ready');const options=received.options as MealSwapOptionV41[][];
  assert.equal(options.length,4);assert.equal(received.components.length,4);
  for(let slot=0;slot<4;slot++){
   const current=res.week[day][slot],choices=received.components[slot];assert.deepEqual(choices.map((x:any)=>x.componentId),current.map(p=>p.id));
   for(const comp of choices){const keep=current.filter(p=>p.id!==comp.componentId);for(const candidate of comp.options){assert(!candidate.plate.some((p:any)=>p.id===comp.componentId));assert(keep.every(p=>candidate.plate.some((q:any)=>p.id===q.id)));const changedKeep=keep.filter(p=>candidate.plate.some((q:any)=>p.id===q.id&&p.twelfths!==q.twelfths));assert(changedKeep.length<=1);for(const p of changedKeep){assert(map.get(p.id)!.role!=='BEVERAGE');assert(Math.abs(candidate.plate.find(q=>q.id===p.id)!.twelfths-p.twelfths)<=3);}assert(candidate.plate.length>=keep.length&&candidate.plate.length<=keep.length+1);const next=structuredClone(res.week);next[day][slot]=candidate.plate;verifyPersonalReferenceWeekV5(catalog,target,next,unavailable);componentOptions++;}}
  }
  for(let slot=0;slot<4;slot++){
   const rows=options[slot];
   allSlots++;if(rows.length){allSlotsWithAlternatives++;withAlternatives[slot]++;witnesses.push({day,slot,plate:rows[0].plate});}
   counts[slot]+=rows.length;allOptions+=rows.length;
   assert.equal(new Set(rows.map(x=>sign(x.plate))).size,rows.length);
   for(const option of rows){
    assert.notEqual(sign(option.plate),sign(res.week[day][slot]));
    assert.equal(option.id,JSON.stringify(option.plate));
    assert.ok(option.plate.every(p=>!unavailable.includes(p.id)));
    assert.ok(option.plate.every(p=>goal!=='cut'||map.get(p.id)!.cutEligible));
    assert.ok(option.plate.every(p=>!map.get(p.id)!.allowedGoals||map.get(p.id)!.allowedGoals!.includes(goal)));
    if(slot===0)assert.deepEqual(option.plate.filter(p=>map.get(p.id)!.role==='BEVERAGE').map(p=>p.id),drink?[drink]:[]);
    else assert.ok(option.plate.every(p=>map.get(p.id)!.role!=='BEVERAGE'));
    const next=structuredClone(res.week);next[day][slot]=option.plate;
    const structure=verifyPersonalReferenceWeekV5(catalog,target,next,unavailable);assert.equal(structure.totals.length,7);
    for(const d of next){
     const n=axes.map(k=>d.flat().reduce((s,p)=>s+Number(map.get(p.id)!.nutrition[k])*p.twelfths/12,0));
     assert.ok(n[0]>=nums[0]-50&&n[0]<=nums[0]+50);assert.ok(n[1]>=nums[1]*.9-1e-8&&n[1]<=nums[1]*1.1+1e-8);assert.ok(n[2]>=nums[2]*.9-1e-8&&n[2]<=nums[2]*1.1+1e-8);assert.ok(n[3]>=nums[3]*.85-1e-8&&n[3]<=nums[3]*1.15+1e-8);
    }
    const revert=structuredClone(next);revert[day][slot]=res.week[day][slot];assert.equal(JSON.stringify(revert),original);
    if(slot===1||slot===3){
     const classify=(plate:typeof option.plate)=>plate.some(p=>(slot===1?isOptionalSoupV35:isOptionalSmoothieV35)(map.get(p.id)!));
     if(classify(option.plate)!==classify(res.week[day][slot])){optionalTransitions++;assert.notEqual(option.group,'Приём пищи');}
    }
   }
  }
  assert.equal(JSON.stringify(res.week),original);
  console.log(goal,'day',day+1,'options',options.map(x=>x.length).join('/'),'ms',Date.now()-start);
 }
 // Also test prospective preferences on same retained week; existing plates
 // stay intact while new alternatives can only be non-soup/non-smoothie.
 const changed={...prefs,revision:2,excludeSoup:true,excludeSmoothie:true,breakfastDrinkId:null};
 await worker.onmessage({data:{catalog,target,week:res.week,day:0,unavailable,prefs:changed}});
 assert.equal(received.kind,'ready');
 for(const [slot,options] of (received.options as MealSwapOptionV41[][]).entries())for(const o of options){
  assert.ok(o.plate.every(p=>!isOptionalSoupV35(map.get(p.id)!)&&!isOptionalSmoothieV35(map.get(p.id)!)));
  if(slot===0)assert.ok(o.plate.every(p=>map.get(p.id)!.role!=='BEVERAGE'));
 }
 assert.equal(JSON.stringify(res.week),original);
 assert.ok(withAlternatives.every(n=>n>0),goal+' needs at least one valid replacement in each slot across seven days');
 reports.push({goal,prefs,unavailable,target,week:res.week,counts,withAlternatives,witnesses});
 writeFileSync(output,JSON.stringify(reports));
 console.log(goal,'options totals',counts,'days with replacements',withAlternatives);
}
// Fail closed on modified catalogue, stale target digest, invalid selection,
// and malformed preferences: the worker never publishes unverified choices.
const fixture=reports[0];
const request={catalog,target:fixture.target,week:fixture.week,day:0,unavailable:fixture.unavailable,prefs:fixture.prefs};
const tampered=structuredClone(catalog);tampered[0].nutrition={...tampered[0].nutrition,calories:'123.000'};
for(const invalid of [{...request,catalog:tampered},{...request,target:{...fixture.target,targetDigest:'0'.repeat(64)}},{...request,day:7},{...request,prefs:{...fixture.prefs,breakfastDrinkId:'unknown'}}]){
 await worker.onmessage({data:invalid});assert.equal(received.kind,'failed');
}
assert.ok(optionalTransitions>0);
console.log('Component replacements verified:',componentOptions);console.log('PASS',reports.length,'goals',allOptions,'validated replacements',allSlotsWithAlternatives+'/'+allSlots,'slots with honest options',optionalTransitions,'soup/smoothie transitions');
