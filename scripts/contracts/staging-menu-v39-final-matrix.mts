/** Read-only acceptance with the live, digest-pinned V35 catalog as input.
 * No account/session or database access. Runs the exact generation worker
 * entry point, then an independent numeric + repetition checker. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {computeGoalPlan} from '../../src/utils/goalProjection';
import {previewSpecialGoalV19,premiumGoalPolicyV19,isSpecialGoalV19} from '../../src/services/stagingPremiumGoalV19';
import {personalGoalPolicyRevisionV5,personalGoalContractV5, decodePersonalGoalTargetV5,type GoalValuesV5,type PersonalGoalModeV5} from '../../src/services/stagingPersonalGoalTargetV5';
import {canonicalJsonV1,adaptiveNutritionSha256HexV1} from '../../src/utils/adaptiveNutritionWireV1';
import {decodePersonalCatalogV28,personalCatalogDigestV35} from '../../src/services/stagingMultiGoalPilotV4';
import {personalPilotContractV5} from '../../src/services/stagingPersonalGoalPilotV5';
import {blockedRecipeIdsV12,exclusionGroupsV12} from '../../src/services/stagingPersonalExclusionsV12';
import {eligibleBreakfastDrinksV36,effectiveBreakfastDrinkV36} from '../../src/services/stagingMenuPreferencesV36';
import {isOptionalSoupV35,isOptionalSmoothieV35} from '../../src/services/stagingMealCompatibilityV35';
import {verifyPersonalReferenceWeekV5,swapPersonalReferenceSideV5,optionalMealReplacementsV36,type WeekV4} from '../../src/services/stagingMultiGoalVarietyV4';
const file=process.argv[2];if(!file)throw Error('Provide verified catalog JSON');
const catalog=await decodePersonalCatalogV28(JSON.parse(readFileSync(file,'utf8')).catalog,personalCatalogDigestV35);
const byId=new Map(catalog.map(r=>[r.id,r]));
const goals=['loss','maintain','gain','cut','recomposition'] as const;
const profiles=[{name:'F60',gender:'female',age:30,weight:60,height:165,lifestyle:'light'},{name:'F75',gender:'female',age:35,weight:75,height:170,lifestyle:'sedentary'},{name:'M80',gender:'male',age:35,weight:80,height:180,lifestyle:'moderate'},{name:'M95',gender:'male',age:40,weight:95,height:185,lifestyle:'light'}] as const;
const post:any[]=[];const worker:any={postMessage:(x:any)=>post.push(x)};Object.defineProperty(globalThis,'self',{value:worker,configurable:true});
await import('../../src/services/stagingPersonalGoalWorkerV5');
const requests:any[]=[];
const portionTable={fixed:[12],grain:[12,15,18,21,24],fruit:[12,15,18],cookedProtein:[10,12,14,16]} as const;
const axes=['calories','protein','fat','carbs'] as const;
const counts=(xs:string[])=>Object.values(xs.reduce<Record<string,number>>((acc,x)=>(acc[x]=(acc[x]??0)+1,acc),{}));
const signature=(p:WeekV4[number][number])=>JSON.stringify(p.filter(a=>byId.get(a.id)!.role!=='BEVERAGE').map(x=>x.id).sort());
function independent(week:WeekV4,values:GoalValuesV5,goal:PersonalGoalModeV5,blocked:string[],drink:string|null,includeSoup:boolean,includeSmoothies:boolean){
 assert.equal(week.length,7);assert.equal(new Set(week.map(day=>JSON.stringify(day.map(signature).sort()))).size,7);
 assert.ok(counts(week.flat().map(signature)).every(n=>n<=2));
 const mains=week.flatMap(d=>[d[1][0].id,d[2][0].id]);assert.ok(counts(mains).every(n=>n<=2));assert.ok(counts(mains.map(id=>byId.get(id)!.repeatFamily)).every(n=>n<=3));
 for(const day of week){assert.equal(day.length,4);assert.notEqual(byId.get(day[1][0].id)!.repeatFamily,byId.get(day[2][0].id)!.repeatFamily);
  assert.deepEqual(day[0].filter(p=>byId.get(p.id)!.role==='BEVERAGE').map(p=>p.id),drink?[drink]:[]);
  for(const [j,plate] of day.entries())for(const p of plate){const r=byId.get(p.id)!;assert.ok(r&&!blocked.includes(p.id));assert.ok((portionTable[r.portionKind] as readonly number[]).includes(p.twelfths));assert.ok(goal!=='cut'||r.cutEligible);assert.ok(!r.allowedGoals||r.allowedGoals.includes(goal));assert.ok(!isOptionalSoupV35(r)||includeSoup&&j===1);assert.ok(!isOptionalSmoothieV35(r)||includeSmoothies&&j===3);assert.ok(r.role!=='BEVERAGE'||j===0);}
  for(const [i,axis] of axes.entries()){const n=day.flat().reduce((s,p)=>s+Number(byId.get(p.id)!.nutrition[axis])*p.twelfths/12,0);const tol=i===0?50:values[i]*(i===3?.15:.1);assert.ok(n>=values[i]-tol-1e-8&&n<=values[i]+tol+1e-8,`${goal} ${axis} ${n}`);}
 }
 return week.flat(2).filter(p=>!byId.get(p.id)!.method).map(p=>p.id);
}
// All reference ingredient keys specified by an exclusion must map to ALL
// affected recipe IDs, including every new V35 recipe, not just its name.
for(const group of exclusionGroupsV12){const blocked=blockedRecipeIdsV12([group.key],catalog);const identities=new Set(group.identities.filter(x=>x.startsWith('reference:')).map(x=>x.slice(10)));for(const recipe of catalog){if(recipe.ingredients.some(x=>x.sourceKey&&identities.has(x.sourceKey)))assert.ok(blocked.includes(recipe.id),`${group.key} misses ${recipe.id}`)}}
let i=0;
for(const profile of profiles)for(const goal of goals){
 let values:GoalValuesV5;
 try{if(isSpecialGoalV19(goal)){const x=previewSpecialGoalV19({...profile,goal,trainingPlace:'gym',trainingKind:'strength',intensity:goal==='cut'?10:0,bodyFat:null});values=[x.calories,x.protein,x.fat,x.carbs];}else{const x=computeGoalPlan({...profile,goal:goal==='loss'?'weight-loss':goal,intensity:'10'});values=[x.calories,x.proteins,x.fats,x.carbs];}}catch(e){console.log('GOAL_REVIEW',profile.name,goal,(e as Error).message);continue;}
 const snapshot={contract:personalGoalContractV5,goalRevision:'a1111111-1111-4111-8111-111111111111',goal,targetPolicyRevision:isSpecialGoalV19(goal)?premiumGoalPolicyV19:personalGoalPolicyRevisionV5,calories:''+values[0],protein:''+values[1],fat:''+values[2],carbs:''+values[3]};
 const targetDigest=await adaptiveNutritionSha256HexV1(new TextEncoder().encode(canonicalJsonV1({domain:personalGoalContractV5,payload:snapshot})));const target=await decodePersonalGoalTargetV5({snapshot,targetDigest});
 let keys:string[]=i%3===0?['dairy','strawberry']:i%3===1?['avocado','cabbage','eggplant','mushrooms']:[];
 // A previously selected milk drink must be safely ignored under a dairy exclusion or cut.
 const desired=goal==='cut'?'V35_BD03':profile.name==='F60'&&goal==='maintain'?'V35_BD04':['V35_BD01','V35_BD02','V35_BD03','V35_BD04','V35_BD05','V35_B07'][i%6];
 const prefs={revision:1,excludeSoup:i%4===0,excludeSmoothie:i%4===1,breakfastDrinkId:desired};i++;
 const unavailable=blockedRecipeIdsV12(keys,catalog);const drink=effectiveBreakfastDrinkV36(prefs,eligibleBreakfastDrinksV36(catalog,target,unavailable));
 assert.ok(!(goal==='cut'||keys.includes('dairy'))||drink===null||['V35_BD01','V35_BD02'].includes(drink));
 const input={contract:personalPilotContractV5,catalogDigest:personalCatalogDigestV35,status:'CONFIRMED',target:{snapshot,targetDigest},catalog,draft:null,history:[],exclusionKeys:keys,startDate:'2027-01-03',baseVersion:0,breakfastDrinkId:drink,includeSoup:!prefs.excludeSoup,includeSmoothies:!prefs.excludeSmoothie};
 const row:any={profile:profile.name,goal,values,keys,prefs,drink};
 post.length=0;const start=Date.now();await worker.onmessage({data:input});assert.equal(post.length,1);row.status=post[0].kind;row.ms=Date.now()-start;
 if(row.status==='ready'){
  const week:WeekV4=post[0].week;row.missingMethods=independent(week,values,goal,unavailable,drink,!prefs.excludeSoup,!prefs.excludeSmoothie);verifyPersonalReferenceWeekV5(catalog,target,week,unavailable);
  const before=JSON.stringify(week);let sides=0;for(let d=0;d<7;d++)for(const slot of [1,2])for(const recipe of catalog.filter(r=>r.role==='CARB_SIDE')){let next:WeekV4;try{next=swapPersonalReferenceSideV5(catalog,target,week,d,slot,recipe.id,unavailable).week;}catch{continue;}assert.equal(next.filter((day,j)=>j!==d).map(x=>JSON.stringify(x)).join('|'),week.filter((day,j)=>j!==d).map(x=>JSON.stringify(x)).join('|'));assert.deepEqual(next[d].filter((m,j)=>j!==slot),week[d].filter((m,j)=>j!==slot));independent(next,values,goal,unavailable,drink,!prefs.excludeSoup,!prefs.excludeSmoothie);sides++;}
  row.sideSwaps=sides;assert.equal(JSON.stringify(week),before);
  if(profile.name==='F60'){
   // Changing a persisted taste preference must prevent *adding* the
   // newly excluded category, but still permit its removal from the old week.
   let removals=0;
   for(const slot of [1,3]){
    const classify=(plate:WeekV4[number][number])=>plate.some(p=>(slot===1?isOptionalSoupV35:isOptionalSmoothieV35)(byId.get(p.id)!));
    const changed={excludeSoup:true,excludeSmoothie:true};
    const d0=week.findIndex(d=>!classify(d[slot]));
    if(d0>=0)assert.equal(optionalMealReplacementsV36(catalog,target,week,d0,slot,unavailable,changed).length,0);
    const d1=week.findIndex(d=>classify(d[slot]));
    if(d1>=0)for(const option of optionalMealReplacementsV36(catalog,target,week,d1,slot,unavailable,changed)){assert.ok(!classify(option.plate));const next=structuredClone(week);next[d1][slot]=option.plate;verifyPersonalReferenceWeekV5(catalog,target,next,unavailable);removals++;}
   }
   row.removals=removals;assert.equal(JSON.stringify(week),before);
   post.length=0;await worker.onmessage({data:{...input,startDate:'2027-01-10',baseVersion:1,previousWeek:week}});assert.equal(post.length,1);row.next=post[0].kind;
   if(row.next==='ready'){independent(post[0].week,values,goal,unavailable,drink,!prefs.excludeSoup,!prefs.excludeSmoothie);row.overlap=post[0].week.flat().map(signature).filter((x:string)=>week.flat().map(signature).includes(x)).length;assert.ok(row.overlap<28);}
  }
  row.week=week;row.target={snapshot,targetDigest};
 }
 requests.push(row);console.log(JSON.stringify({...row,week:undefined,target:undefined,missingMethods:row.missingMethods?.length}));
 if(process.argv[3])writeFileSync(process.argv[3],JSON.stringify(requests));
}
console.log('MATRIX',requests.length,'generated',requests.filter(r=>r.status==='ready').length,'next',requests.filter(r=>r.next==='ready').length,'side swaps',requests.reduce((n,r)=>n+(r.sideSwaps??0),0));
// These are a fixed, approved-profile acceptance set, not a claim that
// every conceivable human goal or combination has a feasible menu.
assert.equal(requests.length,18);assert.ok(requests.every(r=>r.status==='ready'));
assert.equal(requests.filter(r=>r.next==='ready').length,5);
assert.equal(new Set(requests.filter(r=>r.drink!==null).map(r=>r.drink)).size,6);
assert.ok(requests.reduce((n,r)=>n+(r.removals??0),0)>0);
assert.ok(requests.reduce((n,r)=>n+(r.sideSwaps??0),0)>0);
