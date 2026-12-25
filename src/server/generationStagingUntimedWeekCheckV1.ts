import {decodeAdaptiveNutritionCandidateManifestV2,stagingUnrestrictedAudience} from '../utils/adaptiveNutritionAuthoritiesV1';
import {assertRawJsonWithoutDuplicateKeysV1,adaptiveNutritionSha256HexV1} from '../utils/adaptiveNutritionWireV1';
import {validateWeekSnapshotRawV2,weekValidatorInputContractV2} from '../utils/adaptiveNutritionMealBalanceV1';

export const generationStagingUntimedWeekCheckContractV1='potok-staging-untimed-week-check-v1';
const sha=/^[a-f0-9]{64}$/;
function parse(raw:unknown):unknown{
 if(typeof raw!=='string'||raw.length>8_000_000)throw Error('INVALID_STAGING_UNTIMED_RAW');
 assertRawJsonWithoutDuplicateKeysV1(raw);return JSON.parse(raw);
}
function record(value:unknown):Record<string,unknown>{
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.getPrototypeOf(value)!==Object.prototype)throw Error('INVALID_STAGING_UNTIMED_FIELDS');
 return value as Record<string,unknown>;
}
function exact(value:unknown,keys:readonly string[]){const r=record(value);if(Object.keys(r).length!==keys.length||keys.some(k=>!Object.prototype.hasOwnProperty.call(r,k)))throw Error('INVALID_STAGING_UNTIMED_FIELDS');return r;}
const otherSignals=['softTargetFitDeviation','shoppingListBurden','lowerConvenienceScore','repetitionApproachingLimit'] as const;
function noTimingWarning(policy:unknown){
 const p=record(policy);if(!Array.isArray(p.allowedWarningCodes)||p.allowedWarningCodes.includes('LONG_PREPARATION_BURDEN'))throw Error('STAGING_TIMING_WARNING_MUST_BE_DISABLED_EXPLICITLY');
}
/** Local/isolated test diagnostic only. An explicit unknown time stays unknown in
 * the supplied candidate. The existing V2 validator needs a boolean, so only its
 * ephemeral projection uses false for a disabled timing rule. The input must pin
 * a Stage-only manifest and already omit the timing-warning code from policies.
 * No trusted warning evidence, acceptance/optimization receipt, plan or FACT can
 * be issued here. The other warning booleans are supplied explicitly, never inferred.
 * Real server admission still requires independently trusted policy/evidence. */
export async function inspectStagingUntimedWeekRawV1(checkRaw:string,pinnedManifestRaw:string,expectedManifestDigest:string){
 const outer=exact(parse(checkRaw),['contract','scope','preparationTimeAssessment','weekRaw']);
 if(outer.contract!==generationStagingUntimedWeekCheckContractV1||outer.scope!=='STAGING_DIAGNOSTIC_ONLY'||outer.preparationTimeAssessment!=='NOT_EVALUATED')throw Error('INVALID_STAGING_UNTIMED_SCOPE');
 const week=record(parse(outer.weekRaw)),manifestOwned=parse(pinnedManifestRaw);
 if(typeof expectedManifestDigest!=='string'||!sha.test(expectedManifestDigest))throw Error('STAGING_UNTIMED_MANIFEST_PIN_REQUIRED');
 const manifest=await decodeAdaptiveNutritionCandidateManifestV2(manifestOwned);
 if(manifest.digest!==expectedManifestDigest||!manifest.entries.length||manifest.entries.some(e=>e.audience!==stagingUnrestrictedAudience))throw Error('STAGING_UNTIMED_MANIFEST_SCOPE');
 if(week.contract!==weekValidatorInputContractV2||!Array.isArray(week.days)||week.days.length!==7)throw Error('INVALID_STAGING_UNTIMED_WEEK');
 noTimingWarning(week.balancePolicy);
 let unassessedSlots=0;
 for(const dayValue of week.days){const day=record(dayValue);noTimingWarning(day.balancePolicy);
  if(!Array.isArray(day.meals)||!day.meals.length)throw Error('INVALID_STAGING_UNTIMED_MEALS');
  for(const meal of day.meals){const v=record(record(meal).validationInput);noTimingWarning(v.balancePolicy);
   const s=exact(v.warningSignals,[...otherSignals,'longPreparationBurden']);
   if(s.longPreparationBurden!==null||otherSignals.some(k=>typeof s[k]!=='boolean'))throw Error('INVALID_STAGING_UNTIMED_SIGNAL');
   s.longPreparationBurden=false; // Projection only, never persisted or returned as evidence.
   unassessedSlots++;
  }
 }
 const result=await validateWeekSnapshotRawV2(JSON.stringify(week),pinnedManifestRaw);
 const suppliedBytes=new TextEncoder().encode(checkRaw);
 if(new TextDecoder('utf-8',{fatal:true}).decode(suppliedBytes)!==checkRaw)throw Error('INVALID_STAGING_UNTIMED_UNICODE');
 return Object.freeze({contract:generationStagingUntimedWeekCheckContractV1,scope:'STAGING_DIAGNOSTIC_ONLY' as const,
  status:result.status==='VALID'||result.status==='VALID_WITH_WARNINGS'?'STAGING_CHECK_PASSED' as const:'STAGING_CHECK_FAILED' as const,
  hardValidationStatus:result.status,reasonCodes:Object.freeze(result.reasons.map(r=>r.code)),preparationTimeAssessment:'NOT_EVALUATED' as const,
  unassessedSlots,manifestDigest:manifest.digest,inputSha256:await adaptiveNutritionSha256HexV1(suppliedBytes),
  mayActivate:false as const,createsDiaryFact:false as const,admittedWarningEvidence:false as const,optimizationClaim:false as const});
}
