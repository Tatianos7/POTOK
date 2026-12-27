/** Draft, reference-only extension of the isolated v2 pilot. Never publish
 * unadmitted recipes or treat planned portions as consumption/cooking evidence.
 * The validator receives the same independently validated, pinned catalog. */
import {enumerateExactDayFeasibilityV1} from '../server/generationExactDayFeasibilityV1';
import {findExactWeekFeasibilityV1} from '../server/generationExactWeekFeasibilityV1';
import type {GraphNutritionV1} from '../utils/adaptiveNutritionGraphV1';
import type {ComponentPilotRecipe} from './stagingComponentPilotV2';

export type VarietyRecipe = Pick<ComponentPilotRecipe,'id'|'name'|'allowedMealTypes'|'role'|'anchor'|'reusable'|'repeatFamily'|'dominantFamily'|'specialty'|'expensive'|'proteinSource'|'produceSource'|'nutrition'>;
const slots=['breakfast','lunch','dinner','snack'] as const;
const axes=['calories','protein','fat','carbs','fiber'] as const;
const bands={calories:{min:'1653.000',target:'1703.000',max:'1753.000'},protein:{min:'130.500',target:'145.000',max:'159.500'},fat:{min:'58.500',target:'65.000',max:'71.500'},carbs:{min:'113.900',target:'134.000',max:'154.100'},fiber:null};
const ranges=[[.25,.35],[.20,.35],[.20,.35],[.10,.20]];
const dec=/^(0|[1-9][0-9]{0,8})\.[0-9]{3}$/;
export const varietyReferenceSnackIds=Object.freeze([
 '2625d36f-2671-5f16-b50e-333f87a6b4fb', // eggs, avocado, cucumber
 '5bcd8e31-53f4-5f25-a81e-8d1b87c5336b', // vegetables and egg
 'e73bd691-ae63-5583-b4c5-cc00a11c9e1f', // apple and almonds
 '448e0ba3-30ab-53ee-b288-99e699d8e23f', // pear and almonds
 'D31','B14', // source-covered banana/walnuts, steamed omelet, still reference-only
] as const);
export const formerFishSnack='59718a40-3152-5196-919c-aabeabae2fa7';
const snacks=new Set<string>(varietyReferenceSnackIds);
const key=(ids:readonly string[])=>JSON.stringify([...ids].sort());
type Meal=ReturnType<typeof meal>;
type Day=Meal[];
function meal(rs:VarietyRecipe[]) {
 return {parts:rs,nutrition:Object.fromEntries(axes.map(k=>[k,(rs.reduce((s,x)=>s+Math.round(Number(x.nutrition[k])*1000),0)/1000).toFixed(3)])) as unknown as GraphNutritionV1,
 recipeRevisions:rs.map(x=>x.id),reusableRecipeRevisions:rs.filter(x=>x.reusable).map(x=>x.id),
 facts:{recipes:rs.map(x=>({recipeRevision:x.id,repeatFamily:x.repeatFamily,dominantIngredientFamily:x.dominantFamily,reusable:x.reusable})),specialty:rs.some(x=>x.specialty),expensive:rs.some(x=>x.expensive)}};
}
function catalogMap(catalog:readonly VarietyRecipe[]){
 const by=new Map<string,VarietyRecipe>();
 for(const r of catalog){
  if(!r.id||by.has(r.id)||!r.name||!r.repeatFamily||!r.dominantFamily||!axes.every(k=>dec.test(r.nutrition[k]))||!Array.isArray(r.allowedMealTypes)||r.allowedMealTypes.some(t=>!slots.includes(t as typeof slots[number]))||!['COMPLETE','PARTIAL','NONE'].includes(r.anchor))throw Error('VARIETY_CATALOG');
  const roleOk=r.anchor==='COMPLETE'?r.role==='MAIN_COMPONENT'&&!r.reusable:r.anchor==='PARTIAL'?r.role==='MAIN_COMPONENT'&&r.reusable:r.role==='CARB_SIDE'&&r.reusable;
  if(!roleOk)throw Error('VARIETY_ROLE');by.set(r.id,r);
 }return by;
}
function slotAllowed(r:VarietyRecipe,j:number){
 // The old fish snack is a complete main dish; never re-infer snack permission
 // from its original allowedMealTypes or its energy. Its portion is unchanged.
 if(r.specialty||r.expensive)return false;
 if(j===3)return r.anchor==='COMPLETE'&&snacks.has(r.id)&&r.allowedMealTypes.includes('snack');
 if(r.id===formerFishSnack)return j===1||j===2;
 return r.allowedMealTypes.includes(slots[j]);
}
function mealAllowed(rs:VarietyRecipe[],j:number){
 if(!rs.length||rs.some(r=>!slotAllowed(r,j)))return false;
 if(j===0||j===3){if(rs.length!==1||rs[0].anchor!=='COMPLETE'||(j===0&&(!rs[0].proteinSource||!rs[0].produceSource)))return false;}
 else if(rs.length===1){if(rs[0].anchor!=='COMPLETE'||!rs[0].proteinSource||!rs[0].produceSource)return false;}
 else if(rs.length!==2||rs[0].anchor!=='PARTIAL'||!rs[0].proteinSource||rs[1].anchor!=='NONE'||rs[1].role!=='CARB_SIDE'||!rs.some(r=>r.produceSource))return false;
 const n=Number(meal(rs).nutrition.calories);return n>=1703*ranges[j][0]&&n<=1703*ranges[j][1];
}
export const mainProteinGroup:Readonly<Record<string,string>>=Object.freeze({"0955b6f4-95a9-5443-adf8-df27f7e3079c":"fish","827dbbbf-980e-435d-803a-fec2378fac35":"poultry","53da7aa9-a31c-5e7c-b618-bc671550f7ff":"beef","8de7f37b-1a2c-5f19-8d42-1094c8ffe3fb":"egg","4f8589d5-eee9-539f-8f0b-700cc3c8c980":"poultry","9a15ba0f-d03a-5a1a-a60f-eb837adc85bb":"beef","0b2c9ce7-c5e5-4b5e-b89f-67acfbfc2f32":"beef","34bd3772-0428-5690-998d-36b4a9cd53e3":"poultry","5776339f-7b1b-5df6-bb97-76624be939ac":"fish","d004887e-5563-5868-9506-0da017962464":"fish","59718a40-3152-5196-919c-aabeabae2fa7":"fish","a8960ad1-cf81-5ffc-94fe-0394dc75b17f":"beef","6ad719f0-be77-5501-b22b-0be3bcfd1a02":"poultry","P02":"beef","P01":"poultry","P03":"poultry","P14":"beef","P16":"poultry","P20":"fish","OLD043":"beef","OLD044":"poultry","OLD045":"poultry","OLD056":"fish","OLD070":"poultry","OLD076":"fish","OLD083":"poultry"});
function sameProteinGroup(d:Day){const a=mainProteinGroup[d[1].parts[0].id],b=mainProteinGroup[d[2].parts[0].id];return !!a&&a===b;}
function sameMain(d:Day){return d[1].parts[0].repeatFamily===d[2].parts[0].repeatFamily;}
function daySignature(d:Day){return JSON.stringify(d.map(m=>key(m.recipeRevisions)).sort());}
export type VarietyWeek=string[][][];
export function verifyVarietyReferenceWeek(catalog:readonly VarietyRecipe[],week:VarietyWeek,allowRepeatedMain=false){
 const by=catalogMap(catalog);if(week.length!==7)throw Error('VARIETY_WEEK_LENGTH');
 const days=week.map(day=>{if(day.length!==4)throw Error('VARIETY_DAY_LENGTH');const d=day.map((ids,j)=>{if(!Array.isArray(ids)||new Set(ids).size!==ids.length)throw Error('VARIETY_PLATE');const rs=ids.map(id=>{const r=by.get(id);if(!r)throw Error('VARIETY_UNADMITTED');return r;});if(!mealAllowed(rs,j))throw Error('VARIETY_SLOT');return meal(rs);});
  if(!allowRepeatedMain&&sameMain(d))throw Error('VARIETY_SAME_MAIN');
  const exact=enumerateExactDayFeasibilityV1(d.map(m=>[m]),bands,{maxNodes:100,maxMatches:1,allowPreparationReuse:true});
  if(exact.status!=='COMPLETE'||exact.matches.length!==1)throw Error('VARIETY_DAILY_TARGET');return d;
 });
 const sigs=days.map(daySignature);if(new Set(sigs).size!==7)throw Error('VARIETY_IDENTICAL_DAY');
 const result=findExactWeekFeasibilityV1(days.map(d=>[{meals:d.map(m=>m.facts)}]),{ordinaryOnly:true,maxAttempts:100,maxLookaheadChecks:1000,allowPreparationReuse:true,preferVariedDays:true});
 if(result.status!=='WITNESS_IN_PROVIDED_POOL')throw Error('VARIETY_WEEK_POLICY');
 return days.map(d=>Object.fromEntries(axes.map(k=>[k,d.reduce((s,m)=>s+Math.round(Number(m.nutrition[k])*1000),0)/1000])));
}
function buildDays(catalog:readonly VarietyRecipe[]){
 catalogMap(catalog);
 const composite=catalog.filter(x=>x.anchor==='PARTIAL').flatMap(p=>catalog.filter(x=>x.anchor==='NONE'&&x.role==='CARB_SIDE').map(g=>[p,g]));
 const choices=slots.map((_,j)=>[...catalog.filter(x=>x.anchor==='COMPLETE').map(x=>[x]),...(j===1||j===2?composite:[])].filter(rs=>mealAllowed(rs,j)).map(meal));
 const matches=enumerateExactDayFeasibilityV1(choices,bands,{maxNodes:1_000_000,maxMatches:16_384,allowPreparationReuse:true});
 if(matches.status!=='COMPLETE')throw Error('VARIETY_SEARCH_LIMIT');
 const days=matches.matches.map(row=>row.map((n,j)=>choices[j][n]));
 const unique=[...new Map(days.map(d=>[daySignature(d),d])).values()];
 return {days:unique,counts:choices.map(x=>x.length)};
}
type SearchDay={day:Day,counts:number[][],recipes:Set<string>,plates:string[],prep:Set<string>,soft:number};
function rankSearch(days:Day[],seed:number,maxRestarts:number,maxIterations:number){
 if(!days.length)return null;
 const tokens=new Map<string,number>(),caps:number[]=[];
 const token=(k:string,v:string,cap:number)=>{const a=JSON.stringify([k,v]);if(!tokens.has(a)){tokens.set(a,tokens.size);caps.push(cap);}return tokens.get(a)!;};
 const pool:SearchDay[]=days.map(d=>{
  const facts=[...new Map(d.flatMap(m=>m.facts.recipes).map(r=>[r.recipeRevision,r])).values()], count=new Map<number,number>();
  for(const r of facts)for(const [k,v,cap] of [['recipe',r.recipeRevision,2],['family',r.repeatFamily,3],['dominant',r.dominantIngredientFamily,4]] as const){const n=token(k,v,cap);count.set(n,(count.get(n)??0)+1);}
  return {day:d,counts:[...count],recipes:new Set(facts.map(r=>r.recipeRevision)),plates:d.map(m=>key(m.recipeRevisions)),prep:new Set(d.flatMap(m=>m.parts.filter(r=>r.anchor==='PARTIAL').map(r=>r.id))),soft:Number(d[1].parts[0].dominantFamily===d[2].parts[0].dominantFamily)*4};
 });
 let state=seed|0;const rand=()=>{state=(Math.imul(state,1664525)+1013904223)|0;return (state>>>0)/4294967296;};
 const hardWeight=1000;
 const pair=(a:SearchDay,b:SearchDay,diff:number)=>{
  if(a===b)return hardWeight;let score=0;
  if(diff>1){for(const r of a.recipes)if(b.recipes.has(r))score+=hardWeight;}
  else {for(const p of a.plates)if(b.plates.includes(p))score+=5;
   for(const r of a.prep)if(b.prep.has(r)&&!a.plates.some(p=>b.plates.includes(p)&&JSON.parse(p).includes(r)))score-=10;}
  return score;
 };
 let best:number[]|null=null,bestScore=Infinity;
 for(let restart=0;restart<maxRestarts;restart++){
  const selected=Array.from({length:7},()=>Math.floor(rand()*pool.length)),counts=new Int16Array(tokens.size);
  for(const i of selected)for(const [k,v] of pool[i].counts)counts[k]+=v;
  for(let it=0;it<maxIterations;it++){
   let hard=0,soft=0;
   for(let k=0;k<caps.length;k++)hard+=Math.max(0,counts[k]-caps[k]);
   for(let j=0;j<7;j++){soft+=pool[selected[j]].soft;for(let h=0;h<j;h++){const sc=pair(pool[selected[j]],pool[selected[h]],j-h);if(sc>=hardWeight)hard+=Math.floor(sc/hardWeight);else soft+=sc;}}
   if(hard===0&&soft<bestScore){bestScore=soft;best=selected.slice();if(soft<=0)break;}
   const j=Math.floor(rand()*7);for(const [k,v] of pool[selected[j]].counts)counts[k]-=v;
   let cur=Infinity,ties=0,idx=0;const noise=rand()<.08;
   for(let i=0;i<pool.length;i++){const a=pool[i];let sc=a.soft;
    for(const [k,v] of a.counts)sc+=(Math.max(0,counts[k]+v-caps[k])-Math.max(0,counts[k]-caps[k]))*hardWeight;
    for(let h=0;h<7;h++)if(h!==j)sc+=pair(a,pool[selected[h]],Math.abs(h-j));
    if(noise)sc+=rand()*hardWeight*2;
    if(sc<cur){cur=sc;idx=i;ties=1;}else if(sc===cur&&rand()<1/(++ties))idx=i;
   }
   selected[j]=idx;for(const [k,v] of pool[idx].counts)counts[k]+=v;
  }
  if(best&&bestScore<=0)break;
 }
 return best?{week:best.map(i=>pool[i].day.map(m=>m.recipeRevisions)),score:bestScore}:null;
}
/** Strict preference first. On an exhausted heuristic search, do not claim
 * infeasibility or silently choose repetition. Explicit fallback is reserved
 * for a proven empty diverse week pool, and still validates all targets. */
export function generateVarietyReferenceWeek(catalog:readonly VarietyRecipe[],seed=4){
 if(!Number.isSafeInteger(seed))throw Error('VARIETY_SEED');
 const {days,counts}=buildDays(catalog),distinct=days.filter(d=>!sameMain(d));
 const differentProtein=distinct.filter(d=>!sameProteinGroup(d));
 const preferred=rankSearch(differentProtein,seed,10,250);
 const strict=preferred??rankSearch(distinct,seed,18,250);
 if(strict){const totals=verifyVarietyReferenceWeek(catalog,strict.week);return {week:strict.week,totals,counts,distinctDayOptions:distinct.length,repeatedMainFallback:false,mayActivate:false,createsDiaryFact:false,createsCookEvent:false};}
 if(distinct.length){
  if(distinct.length>1024)throw Error('VARIETY_SEARCH_LIMIT');
  const exact=findExactWeekFeasibilityV1(Array.from({length:7},()=>distinct.map(d=>({meals:d.map(m=>m.facts)}))),{ordinaryOnly:true,maxAttempts:200_000,maxLookaheadChecks:2_000_000,allowPreparationReuse:true,preferVariedDays:true});
  if(exact.status==='SEARCH_LIMIT_REACHED')throw Error('VARIETY_SEARCH_LIMIT');
  if(exact.status==='WITNESS_IN_PROVIDED_POOL'){
   const week=exact.optionIndexes.map(i=>distinct[i].map(m=>m.recipeRevisions));
   return {week,totals:verifyVarietyReferenceWeek(catalog,week),counts,distinctDayOptions:distinct.length,repeatedMainFallback:false,mayActivate:false,createsDiaryFact:false,createsCookEvent:false};
  }
 }
 const fallback=rankSearch(days,seed,18,250);if(!fallback)throw Error('VARIETY_NO_WEEK_WITNESS');
 const totals=verifyVarietyReferenceWeek(catalog,fallback.week,true);return {week:fallback.week,totals,counts,distinctDayOptions:distinct.length,repeatedMainFallback:true,mayActivate:false,createsDiaryFact:false,createsCookEvent:false};
}
/** Replace one garnish only. No quantity inference, no silent changes to
 * other slots, and no new publication authority. */
export function swapVarietyReferenceSide(catalog:readonly VarietyRecipe[],week:VarietyWeek,day:number,slot:number,side:string,allowRepeatedMain=false){
 verifyVarietyReferenceWeek(catalog,week,allowRepeatedMain);
 if(!Number.isInteger(day)||day<0||day>6||![1,2].includes(slot)||week[day][slot].length!==2||week[day][slot][1]===side)throw Error('VARIETY_SWAP_SLOT');
 const next=week.map(d=>d.map(ids=>[...ids]));next[day][slot][1]=side;
 const totals=verifyVarietyReferenceWeek(catalog,next,allowRepeatedMain);
 return {week:next,totals};
}
