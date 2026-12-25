import {enumerateExactDayFeasibilityV1} from '../server/generationExactDayFeasibilityV1';
import {findExactWeekFeasibilityV1} from '../server/generationExactWeekFeasibilityV1';
import type {GraphNutritionV1} from '../utils/adaptiveNutritionGraphV1';
export const pilotCatalogDigest='46a2848bc3cf0e163b9b6a1a7b969dd72eafc6217c0148711fa1d04c06430be4';
const types=['breakfast','lunch','dinner','snack'] as const;
const axes=['calories','protein','fat','carbs','fiber'] as const;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const dec=/^(0|[1-9][0-9]{0,8})\.[0-9]{3}$/;
const range=(min:string,target:string,max:string)=>({min,target,max});
const goal={calories:range('1653.000','1703.000','1753.000'),protein:range('130.500','145.000','159.500'),fat:range('58.500','65.000','71.500'),carbs:range('113.900','134.000','154.100'),fiber:null};
const split=[[25,35],[20,35],[20,35],[10,20]] as const;
export function isStagingNutritionPilotEnabled(env:Record<string,string|undefined>=import.meta.env){return env.MODE==='staging-preview'&&env.VITE_POTOK_STAGING_PREVIEW==='true'&&env.VITE_SUPABASE_URL==='https://ozidryfvhkcbtpnulakq.supabase.co'&&env.VITE_POTOK_STAGING_NUTRITION_PILOT==='true';}
function record(v:unknown){if(!v||typeof v!=='object'||Array.isArray(v))throw Error('PILOT_INVALID_RESPONSE');return v as Record<string,unknown>;}
function parseNutrition(v:unknown):GraphNutritionV1{const row=record(v);if(!axes.every(k=>typeof row[k]==='string'&&dec.test(row[k] as string)))throw Error('PILOT_INVALID_NUTRITION');return {calories:row.calories as string,protein:row.protein as string,fat:row.fat as string,carbs:row.carbs as string,fiber:row.fiber as string};}
/** Test-only deterministic search from server-projected recipe identities. The
 * independently validating SQL server calculates all stored values; client
 * submits only recipe IDs. No user goals, payment, diary or plan authority. */
export function generateStagingNutritionPilotWeekV1(raw:unknown){
 const r=record(raw);if(r.contract!=='potok-staging-nutrition-pilot-v1'||r.catalogDigest!==pilotCatalogDigest||!Array.isArray(r.catalog)||r.catalog.length!==24)throw Error('PILOT_CATALOG_CHANGED');
 const ids=new Set<string>();const catalog=r.catalog.map(value=>{const e=record(value);if(typeof e.recipeRevision!=='string'||!uuid.test(e.recipeRevision)||ids.has(e.recipeRevision)||typeof e.repeatFamily!=='string'||!e.repeatFamily||typeof e.dominantFamily!=='string'||!e.dominantFamily||!Array.isArray(e.allowedMealTypes)||e.allowedMealTypes.some(t=>!types.includes(t))||['specialty','expensive','proteinSource','produceSource'].some(k=>typeof e[k]!=='boolean'))throw Error('PILOT_INVALID_CATALOG');ids.add(e.recipeRevision);
 return {recipeRevision:e.recipeRevision,repeatFamily:e.repeatFamily,dominantFamily:e.dominantFamily,allowedMealTypes:e.allowedMealTypes as string[],specialty:e.specialty as boolean,expensive:e.expensive as boolean,proteinSource:e.proteinSource as boolean,produceSource:e.produceSource as boolean,nutrition:parseNutrition(e.nutrition),recipeRevisions:[e.recipeRevision]};});
 const pools=types.map((type,j)=>catalog.filter(e=>{const n=BigInt(e.nutrition.calories.replace('.',''));return e.allowedMealTypes.includes(type)&&!e.specialty&&!e.expensive&&e.produceSource&&(j===3||e.proteinSource)&&n>=1703000n*BigInt(split[j][0])/100n&&n<=1703000n*BigInt(split[j][1])/100n;}));
 const options=enumerateExactDayFeasibilityV1(pools,goal,{maxNodes:100000,maxMatches:1024});if(options.status!=='COMPLETE')throw Error('PILOT_SEARCH_LIMIT');
 const facts=options.matches.map(ix=>({meals:ix.map((x,j)=>{const e=pools[j][x];return {recipes:[{recipeRevision:e.recipeRevision,repeatFamily:e.repeatFamily,dominantIngredientFamily:e.dominantFamily}],specialty:e.specialty,expensive:e.expensive};})}));
 const week=findExactWeekFeasibilityV1(Array.from({length:7},()=>facts),{ordinaryOnly:true,maxAttempts:2000000,maxLookaheadChecks:20000000});
 if(week.status!=='WITNESS_IN_PROVIDED_POOL')throw Error(week.status==='SEARCH_LIMIT_REACHED'?'PILOT_SEARCH_LIMIT':'PILOT_NO_WEEK');
 return week.optionIndexes.map(i=>options.matches[i].map((x,j)=>pools[j][x].recipeRevision));
}
export interface PilotDraftV1{contract:'potok-staging-nutrition-pilot-draft-v1';status:'TEST_DRAFT_ONLY';catalogDigest:string;mayActivate:false;createsDiaryFact:false;days:Array<{day:number;totals:Record<string,number>;meals:Array<{mealType:string;name:string;servings:string;nutrition:GraphNutritionV1;ingredients:Array<{name:string;amount:string;unit:string;state:string}>}>}>;createdAt:string;}
export function decodePilotDraftV1(v:unknown):PilotDraftV1{
 const o=record(v);if(o.contract!=='potok-staging-nutrition-pilot-draft-v1'||o.status!=='TEST_DRAFT_ONLY'||o.catalogDigest!==pilotCatalogDigest||o.mayActivate!==false||o.createsDiaryFact!==false||!Array.isArray(o.days)||o.days.length!==7||typeof o.createdAt!=='string')throw Error('PILOT_INVALID_DRAFT');
 const days=o.days.map((d,i)=>{const day=record(d);if(day.day!==i+1||!Array.isArray(day.meals)||day.meals.length!==4)throw Error('PILOT_INVALID_DRAFT');const totals=record(day.totals);if(!axes.every(k=>typeof totals[k]==='number'&&Number.isFinite(totals[k])&&(totals[k] as number)>=0))throw Error('PILOT_INVALID_TOTALS');
 const meals=day.meals.map((v,j)=>{const m=record(v);if(m.mealType!==types[j]||typeof m.name!=='string'||m.servings!=='1.000'||!Array.isArray(m.ingredients)||!m.ingredients.length)throw Error('PILOT_INVALID_MEAL');return {mealType:m.mealType as string,name:m.name,servings:m.servings,nutrition:parseNutrition(m.nutrition),ingredients:m.ingredients.map(v=>{const a=record(v);if(typeof a.name!=='string'||typeof a.amount!=='string'||!dec.test(a.amount)||typeof a.unit!=='string'||!['g','ml','piece'].includes(a.unit)||typeof a.state!=='string')throw Error('PILOT_INVALID_INGREDIENT');return {name:a.name,amount:a.amount,unit:a.unit,state:a.state};})};});return {day:i+1,totals:totals as Record<string,number>,meals};});
 return {contract:'potok-staging-nutrition-pilot-draft-v1',status:'TEST_DRAFT_ONLY',catalogDigest:pilotCatalogDigest,mayActivate:false,createsDiaryFact:false,days,createdAt:o.createdAt};
}
