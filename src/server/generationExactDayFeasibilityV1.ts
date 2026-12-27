import {dayPreparationReuseV1,type PreparationOccurrenceV1} from '../utils/mealPreparationReuseV1';
import type { GraphNutritionV1 } from '../utils/adaptiveNutritionGraphV1';
import type { GoalNutritionTargetV1 } from '../utils/adaptiveNutritionMealBalanceV1';

const axes=['calories','protein','fat','carbs','fiber'] as const;
type Axis=typeof axes[number];
type GoalBands=Pick<GoalNutritionTargetV1,Axis>;
type Candidate=Readonly<{nutrition:GraphNutritionV1;recipeRevisions:readonly string[];reusableRecipeRevisions?:readonly string[]}>;
type Limits=Readonly<{maxNodes:number;maxMatches:number;allowPreparationReuse?:boolean}>;
export type ExactDayFeasibilityResultV1=Readonly<{
 status:'COMPLETE';visitedNodes:number;matches:readonly (readonly number[])[];
}>|Readonly<{status:'RESOURCE_LIMIT_REACHED';visitedNodes:number}>;

const minor=(v:string):bigint=>{
 if(typeof v!=='string'||!/^(0|[1-9][0-9]{0,8})\.[0-9]{3}$/.test(v))throw Error('INVALID_EXACT_DAY_DECIMAL');
 return BigInt(v.replace('.',''));
};
function validLimit(v:number,max:number){return Number.isSafeInteger(v)&&v>=1&&v<=max;}

/**
 * Exact proof of the necessary nutrition bounds and no same-day recipe repeat.
 * It selects no meals, does not admit evidence, does not check other meal/day
 * constraints, and must never be treated as a generation or validation receipt.
 * On resource exhaustion no partially enumerated set is returned. Original
 * slot/option indexes remain stable and lexicographic.
 */
export function enumerateExactDayFeasibilityV1(
 pools:readonly (readonly Candidate[])[],goal:GoalBands,limits:Limits,
):ExactDayFeasibilityResultV1{
 if(!validLimit(limits.maxNodes,1_000_000)||!validLimit(limits.maxMatches,16_384)
    ||pools.length<1||pools.length>12||pools.some(pool=>pool.length>1024))throw Error('INVALID_EXACT_DAY_LIMIT');
 const bands=axes.filter(a=>goal[a]!==null).map(a=>{
  const b=goal[a]!;
  const low=minor(b.min),high=minor(b.max),target=minor(b.target);
  if(low>target||target>high)throw Error('INVALID_EXACT_DAY_BAND');
  return {axis:a,low,high};
 });
 if(!bands.some(b=>b.axis==='calories'))throw Error('INVALID_EXACT_DAY_BAND');
 const reuse=limits.allowPreparationReuse===true;
 if(limits.allowPreparationReuse!==undefined&&typeof limits.allowPreparationReuse!=='boolean')throw Error('INVALID_REUSE_OPTION');
 const metadata=new Map<string,boolean>();
 const options=pools.map(pool=>pool.map(candidate=>{
  const recipes=[...candidate.recipeRevisions];
  if(recipes.length<1||recipes.length>5||recipes.some(r=>typeof r!=='string'||!r))throw Error('INVALID_EXACT_DAY_RECIPE');
  // A repeated recipe inside one composed meal cannot pass the existing day validator.
  const unique=new Set(recipes);
  const reuseIds=candidate.reusableRecipeRevisions??[];
  if(!Array.isArray(reuseIds)||new Set(reuseIds).size!==reuseIds.length||reuseIds.some(r=>!unique.has(r)))throw Error('INVALID_REUSABLE_RECIPE_FACTS');
  const facts:PreparationOccurrenceV1[]=recipes.map(recipeRevision=>({recipeRevision,reusable:reuse&&reuseIds.includes(recipeRevision)}));
  for(const f of facts){const was=metadata.get(f.recipeRevision);if(was!==undefined&&was!==f.reusable)throw Error('EXACT_DAY_RECIPE_METADATA_DRIFT');metadata.set(f.recipeRevision,!!f.reusable);}
  return {nutrition:bands.map(b=>minor(candidate.nutrition[b.axis])),recipes,facts,valid:unique.size===recipes.length};
 }));
 if(options.some(pool=>!pool.length||!pool.some(c=>c.valid)))return Object.freeze({status:'COMPLETE',visitedNodes:0,matches:Object.freeze([])});
 const low=Array.from({length:pools.length+1},()=>bands.map(()=>0n));
 const high=Array.from({length:pools.length+1},()=>bands.map(()=>0n));
 for(let d=pools.length-1;d>=0;d--){
  const valid=options[d].filter(c=>c.valid);
  for(let i=0;i<bands.length;i++){
   let min=valid[0].nutrition[i],max=min;
   for(const c of valid){const x=c.nutrition[i];if(x<min)min=x;if(x>max)max=x;}
   low[d][i]=low[d+1][i]+min;high[d][i]=high[d+1][i]+max;
  }
 }
 const matches:number[][]=[],path:number[]=[],seen=new Set<string>(),selected:PreparationOccurrenceV1[][]=[];
 let visitedNodes=0,stopped=false;
 function walk(depth:number,total:bigint[]){
  if(stopped)return;
  if(visitedNodes>=limits.maxNodes){stopped=true;return;}
  visitedNodes++;
  if(bands.some((b,i)=>total[i]+low[depth][i]>b.high||total[i]+high[depth][i]<b.low))return;
  if(depth===options.length){
   if(matches.length>=limits.maxMatches){stopped=true;return;}
   matches.push([...path]);return;
  }
  for(const [index,c] of options[depth].entries()){
   if(stopped)break;
   if(!c.valid||(reuse?!dayPreparationReuseV1([...selected,c.facts],true):c.recipes.some(r=>seen.has(r))))continue;
   if(!reuse)c.recipes.forEach(r=>seen.add(r));selected.push(c.facts);path.push(index);
   walk(depth+1,total.map((v,i)=>v+c.nutrition[i]));
   path.pop();selected.pop();if(!reuse)c.recipes.forEach(r=>seen.delete(r));
  }
 }
 walk(0,bands.map(()=>0n));
 if(stopped)return Object.freeze({status:'RESOURCE_LIMIT_REACHED',visitedNodes});
 return Object.freeze({status:'COMPLETE',visitedNodes,matches:Object.freeze(matches.map(row=>Object.freeze(row)))});
}
