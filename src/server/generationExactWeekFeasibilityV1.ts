import {dayPreparationReuseV1,dayRepeatOccurrencesV1} from '../utils/mealPreparationReuseV1';
/**
 * Deterministic feasibility diagnostic over complete, externally validated day
 * pools. This is NOT a validation/ordinary-fallback/optimization receipt and
 * cannot admit or publish authority. No rules are relaxed, and a spent search
 * budget does not mean that no week exists.
 */
export interface WeekRecipeFactV1{
 readonly recipeRevision:string;
 readonly repeatFamily:string;
 readonly dominantIngredientFamily:string;
 readonly reusable?:boolean;
}
export interface WeekMealFactV1{
 readonly recipes:readonly WeekRecipeFactV1[];
 readonly specialty:boolean;
 readonly expensive:boolean;
}
export interface WeekDayFactsV1{
 readonly meals:readonly WeekMealFactV1[];
}
export type ExactWeekFeasibilityResultV1=Readonly<{
 status:'WITNESS_IN_PROVIDED_POOL';optionIndexes:readonly number[];attempts:number;lookaheadChecks:number;
}>|Readonly<{status:'NO_WITNESS_IN_PROVIDED_POOL'|'SEARCH_LIMIT_REACHED';attempts:number;lookaheadChecks:number}>;

const token=(v:unknown)=>typeof v==='string'&&v.length>0&&v.length<=256;
const countMap=(xs:readonly string[])=>{
 const out=new Map<string,number>();for(const x of xs)out.set(x,(out.get(x)??0)+1);return out;
};
function allowed(counts:Map<string,number>,addition:Map<string,number>,limit:number){
 for(const [k,n] of addition)if((counts.get(k)??0)+n>limit)return false;return true;
}
function adjust(target:Map<string,number>,delta:Map<string,number>,sign:1|-1){
 for(const [key,n] of delta){const v=(target.get(key)??0)+sign*n;if(v<0)throw Error('INVALID_WEEK_COUNTS');
  if(v===0)target.delete(key);else target.set(key,v);}
}
/** Existing strict V1 balance caps, with the separately approved adjacent-day
 * repeat restriction, plus an ordinary-only option for a feasibility diagnostic.
 */
export function findExactWeekFeasibilityV1(pools:readonly (readonly WeekDayFactsV1[])[],
 options:Readonly<{ordinaryOnly:boolean;maxAttempts:number;maxLookaheadChecks?:number;allowPreparationReuse?:boolean;preferVariedDays?:boolean}>):ExactWeekFeasibilityResultV1{
 const reuse=options.allowPreparationReuse===true;
 const varied=options.preferVariedDays===true;
 if(options.preferVariedDays!==undefined&&typeof options.preferVariedDays!=='boolean')throw Error('INVALID_VARIETY_OPTION');
 if(options.allowPreparationReuse!==undefined&&typeof options.allowPreparationReuse!=='boolean')throw Error('INVALID_REUSE_OPTION');
 const lookaheadBudget=options.maxLookaheadChecks??10_000_000;
 if(!Number.isSafeInteger(lookaheadBudget)||lookaheadBudget<1||lookaheadBudget>20_000_000||pools.length!==7||typeof options.ordinaryOnly!=='boolean'||!Number.isSafeInteger(options.maxAttempts)
  ||options.maxAttempts<1||options.maxAttempts>2_000_000||pools.some(pool=>pool.length>1024))throw Error('INVALID_EXACT_WEEK_LIMIT');
 const metadata=new Map<string,string>();
 const days=pools.map(pool=>pool.map((day,index)=>{
  if(!Array.isArray(day.meals)||day.meals.length<1||day.meals.length>12)throw Error('INVALID_EXACT_WEEK_DAY');
  const meals:WeekRecipeFactV1[][]=[];let specialty=0,expensive=0;
  for(const meal of day.meals){
   if(typeof meal.specialty!=='boolean'||typeof meal.expensive!=='boolean'||!Array.isArray(meal.recipes)||meal.recipes.length<1||meal.recipes.length>5)throw Error('INVALID_EXACT_WEEK_MEAL');
   specialty+=Number(meal.specialty);expensive+=Number(meal.expensive);
   const facts:WeekRecipeFactV1[]=[];
   for(const r of meal.recipes){
    if(!token(r.recipeRevision)||!token(r.repeatFamily)||!token(r.dominantIngredientFamily)||(r.reusable!==undefined&&typeof r.reusable!=='boolean'))throw Error('INVALID_EXACT_WEEK_RECIPE');
    const m=JSON.stringify([r.repeatFamily,r.dominantIngredientFamily,reuse&&r.reusable===true]),known=metadata.get(r.recipeRevision);
    if(known!==undefined&&known!==m)throw Error('EXACT_WEEK_RECIPE_METADATA_DRIFT');
    metadata.set(r.recipeRevision,m);facts.push(r);
   }
   meals.push(facts);
  }
  const facts=dayRepeatOccurrencesV1(meals,reuse);
  const recipes=countMap(facts.map(r=>r.recipeRevision)),families=countMap(facts.map(r=>r.repeatFamily)),dominant=countMap(facts.map(r=>r.dominantIngredientFamily));
  const valid=dayPreparationReuseV1(meals,reuse)&&[...recipes.values()].every(n=>n===1)&&[...families.values()].every(n=>n<=3)&&[...dominant.values()].every(n=>n<=4)
   &&specialty<=1&&expensive<=2&&(!options.ordinaryOnly||specialty+expensive===0);
  const plateSignatures=meals.map(rs=>JSON.stringify(rs.map(r=>r.recipeRevision).sort()));
  const daySignature=JSON.stringify([...plateSignatures].sort());
  return {index,recipes,families,dominant,specialty,expensive,valid,facts,plateSignatures,daySignature};
 }).filter(x=>x.valid));
 if(days.some(d=>!d.length))return Object.freeze({status:'NO_WITNESS_IN_PROVIDED_POOL',attempts:0,lookaheadChecks:0});
 const recipes=new Map<string,number>(),families=new Map<string,number>(),dominant=new Map<string,number>(),last=new Map<string,number>();
 const path:number[]=[];const selected:typeof days[number][number][]=[];let attempts=0,lookaheadChecks=0,hitLimit=false;
 const budget=options.maxAttempts;
 // Necessary lookahead. Earlier used recipes may recur only on the next day;
 // subsequent future days cannot contain them. Aggregate remaining maxima can
 // only overestimate real capacity, so an impossibility here is safe to prune.
 function forwardPossible(depth:number,specialty:number,expensive:number):boolean{
  const rp=new Map<string,number>(),fp=new Map<string,number>(),dp=new Map<string,number>();
  let needed=0;
  for(let i=depth;i<7;i++){
   let min=Number.MAX_SAFE_INTEGER;
   const dr=new Map<string,number>(),df=new Map<string,number>(),dd=new Map<string,number>();
   for(const d of days[i]){
    if(lookaheadChecks>=lookaheadBudget){hitLimit=true;return false;}lookaheadChecks++;
    if(specialty+d.specialty>1||expensive+d.expensive>2||!allowed(recipes,d.recipes,2)||!allowed(families,d.families,3)||!allowed(dominant,d.dominant,4))continue;
    if([...d.recipes.keys()].some(k=>recipes.has(k)&&(i!==depth||last.get(k)!==i-1)))continue;
    min=Math.min(min,d.facts.length);
    for(const [dst,src] of [[dr,d.recipes],[df,d.families],[dd,d.dominant]] as const)for(const [k,n] of src)dst.set(k,Math.max(dst.get(k)??0,n));
   }
   if(min===Number.MAX_SAFE_INTEGER)return false;
   needed+=min;
   adjust(rp,dr,1);adjust(fp,df,1);adjust(dp,dd,1);
  }
  const cap=(p:Map<string,number>,used:Map<string,number>,limit:number)=>[...p.entries()].reduce((s,[k,n])=>s+Math.min(n,Math.max(0,limit-(used.get(k)??0))),0);
  return cap(rp,recipes,2)>=needed&&cap(fp,families,3)>=needed&&cap(dp,dominant,4)>=needed;
 }
 // Optimize traversal only; all surviving candidates remain enumerable. Stable
 // original indexes tie-break so no random selection or policy preference is added.
 function walk(depth:number,specialty:number,expensive:number):boolean{
  if(depth===7)return true;
  const previous=selected[depth-1];
  const rank=(day:typeof days[number][number])=>day.facts.reduce((sum,r)=>sum+10*(dominant.get(r.dominantIngredientFamily)??0)
   +3*(families.get(r.repeatFamily)??0)-(last.get(r.recipeRevision)===depth-1?(varied?(r.reusable?18:-12):18):0),0)
   +(varied&&previous?day.plateSignatures.filter(p=>previous.plateSignatures.includes(p)).length*40:0);
  const candidates=days[depth].map(d=>({d,rank:rank(d)})).sort((a,b)=>a.rank-b.rank||a.d.index-b.d.index);
  for(const {d} of candidates){
   if(attempts>=budget){hitLimit=true;return false;}attempts++;
   if(varied&&selected.some(p=>p.daySignature===d.daySignature))continue;
   if(specialty+d.specialty>1||expensive+d.expensive>2||!allowed(recipes,d.recipes,2)||!allowed(families,d.families,3)||!allowed(dominant,d.dominant,4))continue;
   if([...d.recipes.keys()].some(k=>recipes.has(k)&&last.get(k)!==depth-1))continue;
   const previous=[...d.recipes.keys()].map(k=>[k,last.get(k)] as const);
   adjust(recipes,d.recipes,1);adjust(families,d.families,1);adjust(dominant,d.dominant,1);
   for(const key of d.recipes.keys())last.set(key,depth);
   path.push(d.index);selected.push(d);
   if(forwardPossible(depth+1,specialty+d.specialty,expensive+d.expensive)&&walk(depth+1,specialty+d.specialty,expensive+d.expensive))return true;
   path.pop();selected.pop();for(const [k,v] of previous){if(v===undefined)last.delete(k);else last.set(k,v);}
   adjust(recipes,d.recipes,-1);adjust(families,d.families,-1);adjust(dominant,d.dominant,-1);
   if(hitLimit)return false;
  }
  return false;
 }
 if(walk(0,0,0))return Object.freeze({status:'WITNESS_IN_PROVIDED_POOL',optionIndexes:Object.freeze([...path]),attempts,lookaheadChecks});
 return Object.freeze({status:hitLimit?'SEARCH_LIMIT_REACHED':'NO_WITNESS_IN_PROVIDED_POOL',attempts,lookaheadChecks});
}
