/** Authoring diagnostics ONLY. Existing source references are not admitted
 * recipes. This never generates/publishes a runtime menu or touches a DB. */
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {decodeGoalNutritionTargetV1,type GoalNutritionTargetV1} from '../../src/utils/adaptiveNutritionMealBalanceV1';
import {auditRebalancedWeekFromFiles} from './starter-catalog-rebalanced-week.mjs';

const root=new URL('../../docs/premium/drafts/starter-catalog/',import.meta.url);
const file=async(name:string)=>JSON.parse(await readFile(new URL(name,root),'utf8'));
// Recorded isolated reference inputs in POTOK_1703_server_run_inputs_v1.json,
// not a personal goal, recommendation, publication approval or invented recipe.
const referenceTarget=decodeGoalNutritionTargetV1({
 contract:'potok-adaptive-goal-nutrition-target-v1',
 goalRevision:'55b89000-0000-4000-8000-000000000011',
 targetPolicyRevision:'55b89e33-34dc-5ba9-a356-939de8f1b120',
 calories:{target:'1703.000',min:'1653.000',max:'1753.000'},
 protein:{target:'145.000',min:'130.500',max:'159.500'},
 fat:{target:'65.000',min:'58.500',max:'71.500'},
 carbs:{target:'134.000',min:'113.900',max:'154.100'},fiber:null,
});
const axes=['calories','protein','fat','carbs'] as const;
type Axis=typeof axes[number];
type ReferenceNutrition={calories:number; protein:number;fat:number;availableCarbs:number;fiber:number};
const minor=(v:number)=> {
 const n=Math.round(v*1000);
 if(!Number.isFinite(v)||v<0||!Number.isSafeInteger(n)||Math.abs(v*1000-n)>1e-6)throw Error('INVALID_REFERENCE_NUTRITION');
 return n;
};
const axisMinor=(x:string)=>Number(x.replace('.',''));
function review(values:ReferenceNutrition,target:GoalNutritionTargetV1){
 const violations: {axis:Axis;actual:number;min:number;max:number;distance:number}[]=[];
 for(const a of axes){
  const b=target[a];if(!b)throw Error('ALL_FOUR_TARGET_AXES_REQUIRED');
  const actual=minor(a==='carbs'?values.availableCarbs:values[a]);
  const min=axisMinor(b.min),max=axisMinor(b.max);
  if(actual<min||actual>max)violations.push({axis:a,actual:actual/1000,min:min/1000,max:max/1000,distance:(actual<min?min-actual:actual-max)/1000});
 }
 return {fits:violations.length===0,violations};
}
export function reviewReferenceNutritionTargetV1(values:ReferenceNutrition,rawTarget:unknown){
 return review(values,decodeGoalNutritionTargetV1(rawTarget));
}
// Preserve exclusions from recorded 1703 isolated reference scenario; the
// later fixed-reference catalog's default eligibility is strictly narrower.
const excluded=new Set(['eggs_wholegrain_toast_cucumber','lemon_shelled_edamame','rabbit_potatoes_carrots',
 'ref_2000_gnocchi_lemon_chive_pesto','ref_2000_healthy_gnocchi','salmon_brown_rice','salmon_frozen_spinach',
 'shrimp_rice_vegetables','shrimp_zucchini','squid_mixed_vegetables','trout_broccoli','trout_green_beans']);
export async function inspectReferenceTargetReadinessV1(){
 const [prior,fixedWeek,fixedCatalog,bindings]=await Promise.all([
  file('evidence/selected-prior-catalog-reference.json'),file('1600-fixed-reference-week-v1.json'),
  file('fixed-average-selected-catalog-v1.json'),file('ingredient-bindings.json')]);
 const previous=await auditRebalancedWeekFromFiles();
 // This existing validator matches fixed reference values back to reviewed
 // ingredient source records; it still labels every result not publishable.
 await auditRebalancedWeekFromFiles(fixedWeek,prior);
 const days=previous.days.map((d:any)=>({day:d.dayNumber,...review(d.referenceNutrition,referenceTarget)}));
 const blocked=new Set(previous.publicationBlockers.map((r:any)=>r.recipeId));
 const sourceCategory=new Map<string,string>(bindings.recipes.map((r:any)=>[r.recipeId,r.sourceCategory]));
 const candidates=new Map<string,ReferenceNutrition>();
 for(const r of fixedCatalog.recipes){
  if(r.defaultWeekEligible===true&&!excluded.has(r.recipeId)&&!blocked.has(r.recipeId))
    candidates.set(r.recipeId,r.referencePerServing);
 }
 for(const r of prior.recipes){
  if(excluded.has(r.recipeId)||blocked.has(r.recipeId))continue;
  const source=previous.sourceChecks.find((v:any)=>v.recipeId===r.recipeId);
  if(!source||source.canonical!==false)throw Error('PRIOR_SOURCE_BOUNDARY_REQUIRED');
  sourceCategory.set(r.recipeId,r.sourceRecipe.meal_type_primary);
  candidates.set(r.recipeId,source.perServing);
 }
 const groups=Object.fromEntries(['BREAKFAST','LUNCH','SNACK'].map(c=>[c,[...candidates.keys()].filter(id=>sourceCategory.get(id)===c).sort()]));
 let combinations=0,fitting=0;
 const missCounts:Record<Axis,number>={calories:0,protein:0,fat:0,carbs:0};
 let closest:{ids:string[];values:ReferenceNutrition;violations:ReturnType<typeof review>['violations'];score:number}|null=null;
 // One original serving per slot only; do not invent scalable portions,
 // claim source LUNCH is approved for DINNER, or create a synthetic ingredient.
 // Lunch-as-dinner is the reference-only fallback recorded in the source.
 for(const b of groups.BREAKFAST)for(const l of groups.LUNCH)for(const d of groups.LUNCH)for(const s of groups.SNACK){
  const ids=[b,l,d,s];if(new Set(ids).size!==4)continue;combinations++;
  const values=Object.fromEntries(['calories','protein','fat','availableCarbs','fiber'].map(k=>[
    k,ids.reduce((sum,id)=>sum+minor(candidates.get(id)![k as keyof ReferenceNutrition]),0)/1000
  ])) as ReferenceNutrition;
  const result=review(values,referenceTarget);
  if(result.fits){fitting++;continue;}
  for(const v of result.violations)missCounts[v.axis]++;
  const score=result.violations.reduce((tot,v)=>tot+v.distance/(axisMinor(referenceTarget[v.axis]!.target)/1000||1),0);
  if(closest===null||score<closest.score)closest={ids,values,violations:result.violations,score};
 }
 return {
  status:'REFERENCE_ONLY_NOT_RUNTIME_PUBLICATION',
  target:referenceTarget,
  days,fitDays:days.filter(d=>d.fits).length,
  fixedOriginalPortionScreen:{
   candidateCounts:{breakfast:groups.BREAKFAST.length,lunchOrDinner:groups.LUNCH.length,snack:groups.SNACK.length},
   combinations,fitting,missCounts,closest,
   blockedRecipeIds:[...blocked].sort(),
   sourceNotice:'Reference composition only; lunch/dinner fallback and portion admission not proven for runtime.',
  },
  runtimePublishable:false,createsDiaryFact:false,
 };
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 console.log(JSON.stringify(await inspectReferenceTargetReadinessV1(),null,2));
}
