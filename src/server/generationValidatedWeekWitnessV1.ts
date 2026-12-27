import {preparationReuseBalancePolicyContractV1,isReusablePreparationV1} from '../utils/mealPreparationReuseV1';
import {assertRawJsonWithoutDuplicateKeysV1,canonicalJsonV1} from '../utils/adaptiveNutritionWireV1';
import {decodeAdaptiveNutritionCandidateManifestV2} from '../utils/adaptiveNutritionAuthoritiesV1';
import {validateDaySnapshotRawV2,validateWeekSnapshotRawV2,weekValidatorInputContractV2,decodeBalancePolicyV1,type DayValidationInputV1,type ValidatorResultV1} from '../utils/adaptiveNutritionMealBalanceV1';
import {findExactWeekFeasibilityV1,type WeekDayFactsV1} from './generationExactWeekFeasibilityV1';

export const generationValidatedWeekWitnessContractV1='potok-generation-validated-week-witness-v1';
type Found=Readonly<{status:'VALIDATED_WITNESS';weekRaw:string;optionIndexes:readonly number[];validation:ValidatorResultV1;validatedDays:number;invalidDays:number;blockedDays:number}>;
type Stopped=Readonly<{status:'SEARCH_LIMIT_REACHED'|'NO_WITNESS_IN_VALIDATED_POOL'|'BLOCKED_MISSING_EVIDENCE'|'WITNESS_REJECTED_BY_WEEK_VALIDATOR';validatedDays:number;invalidDays:number;blockedDays:number}>;
const rec=(v:unknown,keys:readonly string[])=>{
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.getPrototypeOf(v)!==Object.prototype||Object.keys(v).length!==keys.length||keys.some(k=>!Object.prototype.hasOwnProperty.call(v,k)))throw Error('INVALID_VALIDATED_WITNESS_FIELDS');
 return v as Record<string,unknown>;
};
const same=(a:unknown,b:unknown)=>canonicalJsonV1(a,'SAFE_INTEGER')===canonicalJsonV1(b,'SAFE_INTEGER');
const valid=(s:string)=>s==='VALID'||s==='VALID_WITH_WARNINGS';

/** Test/preflight proof only. Each alternative crosses the existing V2 day validator,
 * cross-day facts are read from the pinned manifest, and the recovered witness must
 * pass the actual V2 week validator. It does not publish an ordinary-fallback receipt,
 * admit warning authority, claim optimality, or persist a plan. The caller still owes
 * complete independently pinned policy/evidence and the normal generation authority.
 */
export async function findValidatedWeekWitnessRawV1(inputRaw:string,pinnedManifestRaw:string):Promise<Found|Stopped>{
 if(typeof inputRaw!=='string'||typeof pinnedManifestRaw!=='string'||inputRaw.length>32_000_000||pinnedManifestRaw.length>8_000_000)throw Error('INVALID_VALIDATED_WITNESS_RAW');
 assertRawJsonWithoutDuplicateKeysV1(inputRaw);assertRawJsonWithoutDuplicateKeysV1(pinnedManifestRaw);
 const p=rec(JSON.parse(inputRaw),['contract','weekHeader','dayOptions','ordinaryOnly','maxAttempts','maxLookaheadChecks','maxDayValidations']);
 if(p.contract!==generationValidatedWeekWitnessContractV1||typeof p.ordinaryOnly!=='boolean'||!Number.isSafeInteger(p.maxAttempts)||!Number.isSafeInteger(p.maxLookaheadChecks)||!Number.isSafeInteger(p.maxDayValidations)||(p.maxDayValidations as number)<1||(p.maxDayValidations as number)>7168||
    (p.maxAttempts as number)<1||(p.maxAttempts as number)>2_000_000||(p.maxLookaheadChecks as number)<1||(p.maxLookaheadChecks as number)>20_000_000)throw Error('INVALID_VALIDATED_WITNESS_LIMIT');
 const header=rec(p.weekHeader,['contract','weekAnchor','timezone','goalRevision','targetPolicyRevision','planRevision','compositionPolicyRevision','balancePolicy','ordinaryFallbackProof']);
 if(header.contract!==weekValidatorInputContractV2||typeof header.weekAnchor!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(header.weekAnchor))throw Error('INVALID_VALIDATED_WITNESS_HEADER');
 const anchor=new Date(header.weekAnchor+'T00:00:00.000Z');
 if(!Number.isFinite(anchor.valueOf())||anchor.toISOString().slice(0,10)!==header.weekAnchor||anchor.getUTCDay()!==1)throw Error('INVALID_VALIDATED_WITNESS_ANCHOR');
 if(!Array.isArray(p.dayOptions)||p.dayOptions.length!==7||p.dayOptions.some(d=>!Array.isArray(d)||d.length<1||d.length>1024))throw Error('INVALID_VALIDATED_WITNESS_POOL');
 const balancePolicy=decodeBalancePolicyV1(header.balancePolicy);
 const manifest=await decodeAdaptiveNutritionCandidateManifestV2(JSON.parse(pinnedManifestRaw));
 // All inputs parser-owned. No mutable external objects or generated claims used as authority.
 const pools:Array<Array<{index:number;raw:DayValidationInputV1;facts:WeekDayFactsV1}>>=[];
 let validatedDays=0,invalidDays=0,blockedDays=0;
 const stop=(status:Stopped['status']):Stopped=>Object.freeze({status,validatedDays,invalidDays,blockedDays});
 for(const [d,options] of p.dayOptions.entries()){
   const date=new Date(anchor.valueOf()+d*86400000).toISOString().slice(0,10);
   const admitted:typeof pools[number]=[];
   for(const [i,raw] of options.entries()){
     if(validatedDays+invalidDays+blockedDays>=(p.maxDayValidations as number))return stop('SEARCH_LIMIT_REACHED');
     const v=await validateDaySnapshotRawV2(JSON.stringify(raw),pinnedManifestRaw);
     if(!valid(v.status)){if(v.status==='BLOCKED_MISSING_EVIDENCE')blockedDays++;else invalidDays++;continue;}
     const day=raw as DayValidationInputV1;
     if(day.date!==date||!['timezone','goalRevision','targetPolicyRevision','planRevision','compositionPolicyRevision','balancePolicy'].every(k=>same((day as unknown as Record<string,unknown>)[k],header[k])))throw Error('VALIDATED_WITNESS_HEADER_MISMATCH');
     const facts:WeekDayFactsV1={meals:day.meals.map(m=>{
       const entries=m.validationInput.meal.components.map(c=>{
         const entry=manifest.entries.find(e=>e.recipeId===c.recipe.recipeId&&e.recipeRevisionId===c.recipeRevision&&e.portionRevisionId===c.portionRevision&&e.eligibilityRevisionId===c.eligibility.eligibilityRevisionId);
         if(!entry)throw Error('VALIDATED_WITNESS_MANIFEST_MISMATCH');
         return entry;
       });
       return {recipes:entries.map(e=>({recipeRevision:e.recipeRevisionId,repeatFamily:e.repeatFamily,dominantIngredientFamily:e.dominantIngredientFamily,reusable:isReusablePreparationV1(e)})),specialty:entries.some(e=>e.specialty),expensive:entries.some(e=>e.expensive)};
     })};
     admitted.push({index:i,raw:day,facts});validatedDays++;
   }
   pools.push(admitted);
 }
 if(pools.some(d=>!d.length))return stop(blockedDays?'BLOCKED_MISSING_EVIDENCE':'NO_WITNESS_IN_VALIDATED_POOL');
 const selection=findExactWeekFeasibilityV1(pools.map(d=>d.map(x=>x.facts)),{ordinaryOnly:p.ordinaryOnly,maxAttempts:p.maxAttempts as number,maxLookaheadChecks:p.maxLookaheadChecks as number,allowPreparationReuse:balancePolicy.contract===preparationReuseBalancePolicyContractV1});
 if(selection.status==='SEARCH_LIMIT_REACHED')return stop('SEARCH_LIMIT_REACHED');
 if(selection.status!=='WITNESS_IN_PROVIDED_POOL')return stop(blockedDays?'BLOCKED_MISSING_EVIDENCE':'NO_WITNESS_IN_VALIDATED_POOL');
 const picked=selection.optionIndexes.map((i,d)=>pools[d][i]);
 const weekRaw=JSON.stringify({...header,days:picked.map(x=>x.raw)});
 const validation=await validateWeekSnapshotRawV2(weekRaw,pinnedManifestRaw);
 if(!valid(validation.status))return stop(validation.status==='BLOCKED_MISSING_EVIDENCE'?'BLOCKED_MISSING_EVIDENCE':'WITNESS_REJECTED_BY_WEEK_VALIDATOR');
 return Object.freeze({status:'VALIDATED_WITNESS',weekRaw,optionIndexes:Object.freeze(picked.map(x=>x.index)),validation,validatedDays,invalidDays,blockedDays});
}
