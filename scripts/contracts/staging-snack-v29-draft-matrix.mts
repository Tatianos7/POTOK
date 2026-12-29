import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {computeGoalPlan} from '../../src/utils/goalProjection';
import {previewSpecialGoalV19,premiumGoalPolicyV19} from '../../src/services/stagingPremiumGoalV19';
import {personalGoalPolicyRevisionV5,personalGoalContractV5, decodePersonalGoalTargetV5} from '../../src/services/stagingPersonalGoalTargetV5';
import {canonicalJsonV1,adaptiveNutritionSha256HexV1} from '../../src/utils/adaptiveNutritionWireV1';
import {generatePersonalReferenceWeekV5,verifyPersonalReferenceWeekV5} from '../../src/services/stagingMultiGoalVarietyV4';
import {blockedRecipeIdsV12} from '../../src/services/stagingPersonalExclusionsV12';
import {decodeMultiGoalCatalogV4,decodePersonalCatalogV28,personalCatalogDigestV28} from '../../src/services/stagingMultiGoalPilotV4';
const root=process.env.POTOK_STAGE_FIXTURE_ROOT, additions=process.env.POTOK_V28_ADDITIONS, output=process.env.POTOK_V28_MATRIX;
if(!root||!additions||!output)throw Error('Provide verified Stage fixture root, additions JSON and matrix output.');
const old=await decodeMultiGoalCatalogV4(JSON.parse(readFileSync(root+'/recipe-review/admission-v36/live-facts-input.json','utf8')).catalog);
const screen=await decodePersonalCatalogV28([...old,...JSON.parse(readFileSync(additions,'utf8'))],personalCatalogDigestV28);
const candidates=JSON.parse(readFileSync(process.env.POTOK_V29_CANDIDATES!,'utf8'));
const expanded=[...screen,...candidates];
assert.equal(expanded.length,110);
const extra:Record<string,string[]>={dairy:['Q3','Q4','Q5','Q8','Q9','Q11'],egg:['Q4','Q11'],oats:['Q4'],apple:['Q5'],cucumber:['Q11'],rye:['Q11'],crispbread:['Q11'],strawberry:['Q3','Q8','Q9'],curd:['Q3','Q4','Q5','Q8'],kefir:['Q9'],cream_cheese:['Q11']};
function blocked(keys:string[]){return [...new Set([...blockedRecipeIdsV12(keys.filter(k=>!['strawberry','curd','kefir','cream_cheese'].includes(k)),screen),...keys.flatMap(k=>extra[k]??[])])].sort();}
for(const [k,ids] of Object.entries(extra))for(const id of ids)assert(blocked([k]).includes(id));
assert.equal(candidates.filter((r:any)=>r.cutEligible).length,3);
const profiles=[{name:'F60',gender:'female',age:30,weight:60,height:165,lifestyle:'light'},{name:'F75',gender:'female',age:35,weight:75,height:170,lifestyle:'sedentary'},{name:'M80',gender:'male',age:35,weight:80,height:180,lifestyle:'moderate'},{name:'M95',gender:'male',age:40,weight:95,height:185,lifestyle:'light'}] as const;
let count=0;const rs:any[]=[];
const group4=['avocado','cabbage','eggplant','mushrooms'];
for(const p of profiles)for(const mode of ['loss','maintain','gain','cut','recomposition'] as const){
 let values:number[];
 try{
  if(mode==='cut'||mode==='recomposition'){const a=previewSpecialGoalV19({...p,goal:mode,trainingPlace:'gym',trainingKind:'strength',intensity:mode==='cut'?10:0,bodyFat:null});values=[a.calories,a.protein,a.fat,a.carbs];}
  else {const a=computeGoalPlan({...p,goal:mode==='loss'?'weight-loss':mode,intensity:'10'});values=[a.calories,a.proteins,a.fats,a.carbs];}
 }catch(e){console.log('REVIEW',p.name,mode,e.message);continue;}
 const snapshot={contract:personalGoalContractV5,goalRevision:'a1111111-1111-4111-8111-111111111111',goal:mode,targetPolicyRevision:mode==='cut'||mode==='recomposition'?premiumGoalPolicyV19:personalGoalPolicyRevisionV5,calories:''+values[0],protein:''+values[1],fat:''+values[2],carbs:''+values[3]};
 const t=await decodePersonalGoalTargetV5({snapshot,targetDigest:await adaptiveNutritionSha256HexV1(new TextEncoder().encode(canonicalJsonV1({domain:personalGoalContractV5,payload:snapshot})))});
 for(const keys of [[],group4,['dairy','strawberry']]){
   const row:any={profile:p.name,mode,values,keys};count++;
   for(const [label,cat] of [['admitted',expanded]] as const){
    const u=blocked(keys);const r=generatePersonalReferenceWeekV5(cat as any,t,{unavailable:u});
    row[label]={status:r.status,...(r.status==='INSUFFICIENT_SNACK_VARIETY'?{snacks:r.eligibleSnackPlates}:{}),...(r.status==='WITNESS'?{newSnacks:r.week.flat(2).filter(x=>/^Q\d+$/.test(x.id)).map(x=>x.id)}:{})};
    if(r.status==='WITNESS'){assert.deepEqual(verifyPersonalReferenceWeekV5(cat as any,t,r.week,u).totals,r.totals);row.week=r.week;row.target={snapshot,targetDigest:t.targetDigest};row.blocked=u; }
   }
   rs.push(row);console.log(JSON.stringify(row));
 }
}
assert.equal(count,54);assert(rs.filter(r=>!r.keys.includes('dairy')).every(r=>r.admitted.status==='WITNESS'));
writeFileSync(output,JSON.stringify(rs,null,2));
console.log('MATRIX',count,Object.fromEntries(['admitted'].map(k=>[k,rs.filter(r=>r[k].status==='WITNESS').length])));
