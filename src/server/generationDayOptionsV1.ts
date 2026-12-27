import {preparationReuseBalancePolicyContractV1,isReusablePreparationV1} from '../utils/mealPreparationReuseV1';
import {enumerateExactDayFeasibilityV1} from './generationExactDayFeasibilityV1';
import {findExactWeekFeasibilityV1,type WeekDayFactsV1} from './generationExactWeekFeasibilityV1';
import { createGenerationMenuCandidatePreparerV1, type GenerationMenuCandidateSourcePortV1,
  type GenerationMenuCandidateSlotV1 } from './generationMenuCandidatesV1';
import { generationWeekSearchContractV1, searchGenerationWeekRawV1,
  type GenerationWeekSearchResultV1 } from './generationWeekSearchV1';
import {optimizeGenerationWeekRawV1,optimizeGenerationWeekWithConvenienceBoundsRawV1,type GenerationWeekOptimizationConfigV1,
  type GenerationWeekOptimizationResultV1,type GenerationWeekBoundedResultV1} from './generationWeekOptimizationV1';
import { decodeTrustedGenerationInputV1 } from '../utils/adaptiveNutritionGraphV2';
import { decodeAdaptiveNutritionCandidateManifestV2, decodeNutritionPreferenceSnapshotV1,
  decodeNutritionSafetySnapshotV1 } from '../utils/adaptiveNutritionAuthoritiesV1';
import { decodeTrustedValidationEvidenceV1 } from '../utils/trustedValidationEvidenceV1';
import { decodeTrustedValidationPoliciesRawV2 } from '../utils/trustedValidationPoliciesV1';
import { createPreparedMealWarningDecoderRawV2, type MealWarningEvidenceV1 } from '../utils/trustedMealWarningEvidenceV1';
import { assertRawJsonWithoutDuplicateKeysV1,adaptiveNutritionSha256HexV1,canonicalJsonV1 } from '../utils/adaptiveNutritionWireV1';
import { dayValidatorInputContractV1, mealValidatorInputContractV1, mealCandidateEvidenceContractV2,
  weekValidatorInputContractV2, validateDaySnapshotRawV2,validateWeekSnapshotRawV2 } from '../utils/adaptiveNutritionMealBalanceV1';

/** Read-only independently admitted warning source. Null never means all signals are false. */
export interface GenerationPreparationWarningPortV1 {
  loadMealWarningRaw(requestOperationId: string, slotId: string, mealSnapshotDigest: string,
    validationEvidenceDigest: string, validationPoliciesDigest: string): Promise<string | null>;
}
export interface GenerationDayDiagnosticV1 {
  date: string;
  evaluated: number;
  invalid: number;
  blocked: number;
  feasible: number;
  missingWarningOptions: number;
}
type FeasibleWeek = Extract<GenerationWeekSearchResultV1, { status: 'FEASIBLE_PROPOSAL' }>;
function isOptimizedWeek(value:FeasibleWeek):value is Extract<GenerationWeekOptimizationResultV1,{status:'FEASIBLE_PROPOSAL'}>{
  return 'optimizationResultDigest' in value&&typeof value.optimizationResultDigest==='string'
    &&'optimizationReceiptRaw' in value&&typeof value.optimizationReceiptRaw==='string'
    &&'score' in value&&typeof value.score==='string'&&'scope' in value
    &&(value.scope==='BEST_IN_VALIDATED_POOL'||value.scope==='BEST_EVALUATED_PREFIX');
}
function isBoundedWeek(value:FeasibleWeek):value is Extract<GenerationWeekBoundedResultV1,{status:'FEASIBLE_PROPOSAL'}>{
  if(!('scoreBounds' in value)||!value.scoreBounds||typeof value.scoreBounds!=='object')return false;
  const bounds=value.scoreBounds as Record<string,unknown>;
  return typeof bounds.minimum==='string'&&typeof bounds.maximum==='string'
    &&'unknownMetrics' in value&&Array.isArray(value.unknownMetrics)&&value.unknownMetrics.every(v=>v==='convenience')
    &&'score' in value&&(value.score===null||typeof value.score==='string')
    &&'optimizationResultDigest' in value&&typeof value.optimizationResultDigest==='string'
    &&'optimizationReceiptRaw' in value&&typeof value.optimizationReceiptRaw==='string'
    &&'scope' in value&&(value.scope==='BEST_IN_VALIDATED_POOL'||value.scope==='BEST_EVALUATED_PREFIX');
}
export type GenerationDayOptionsResultV1 =
  | { status: 'FEASIBLE_PROPOSAL'; requestOperationId: string; week: FeasibleWeek;
      selectedWarningEntriesRaw: string[]; days: GenerationDayDiagnosticV1[] }
  | { status: 'BLOCKED_FOOD_RESTRICTIONS' | 'BLOCKED_SOURCE_MISSING' | 'RESOURCE_LIMIT_REACHED' | 'INCOMPLETE_MEAL_POOL'
      | 'DAY_SEARCH_LIMIT_REACHED' | 'NO_FEASIBLE_DAY' | 'BLOCKED_WARNING_EVIDENCE'
      | 'BLOCKED_MISSING_EVIDENCE' | 'NO_FEASIBLE_WEEK_IN_POOL' | 'SEARCH_LIMIT_REACHED' | 'BLOCKED_OPTIMIZATION_METRICS'
      | 'BLOCKED_OPTIMIZATION_UNCERTAINTY' | 'STAGING_WITNESS_REJECTED_BY_VALIDATOR';
      requestOperationId: string; days: GenerationDayDiagnosticV1[] };
type Option = GenerationMenuCandidateSlotV1['meals'][number];
type WarnedOption = { option: Option; warning: MealWarningEvidenceV1; warningRaw: string };
interface SelectionPoolV1 {
  contract:string;requestOperationId:string;generationInputDigest:string;slotId:string;candidateSetDigest:string;
  candidates:{mealSnapshotDigest:string;sourceKind:Option['sourceKind'];isolatedCompositionScore:string}[];
  admittedWarnings:{mealSnapshotDigest:string;warningEvidenceDigest:string}[];
}
export const generationSelectionReceiptContractV1='potok-generation-selection-receipt-v1';
export const generationSelectionReceiptContractV2='potok-generation-selection-receipt-v2';
export const generationSelectionReceiptContractV3='potok-generation-selection-receipt-v3';
export type GenerationSelectionResultV1=Exclude<GenerationDayOptionsResultV1,{status:'FEASIBLE_PROPOSAL'}>
  | (Extract<GenerationDayOptionsResultV1,{status:'FEASIBLE_PROPOSAL'}>&{selectionReceiptRaw:string});
type InternalResult=GenerationDayOptionsResultV1&{selectionReceiptRaw?:string};
async function receiptHash(value:unknown):Promise<string>{
  return adaptiveNutritionSha256HexV1(new TextEncoder().encode(canonicalJsonV1(value,'SAFE_INTEGER')));
}

function parse(raw: unknown): unknown {
  if (typeof raw !== 'string') throw new Error('DAY_PREPARATION_RAW_REQUIRED');
  if (raw.length > 8_000_000) throw new Error('DAY_PREPARATION_RAW_TOO_LARGE');
  assertRawJsonWithoutDuplicateKeysV1(raw);
  return JSON.parse(raw);
}
function record(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype
      || Object.keys(value).length !== keys.length || !keys.every(k => Object.prototype.hasOwnProperty.call(value, k))) {
    throw new Error('INVALID_DAY_PREPARATION_FIELDS');
  }
  return value as Record<string, unknown>;
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
function limits(raw: string) {
  const row = record(parse(raw), ['maxDayEvaluations', 'maxWeekEvaluations']);
  for (const v of Object.values(row)) if (!Number.isSafeInteger(v) || (v as number) < 1 || (v as number) > 1024) {
    throw new Error('INVALID_DAY_PREPARATION_BUDGET');
  }
  return { maxDayEvaluations: row.maxDayEvaluations as number, maxWeekEvaluations: row.maxWeekEvaluations as number };
}

/** Inactive catalog -> meal options -> validated day alternatives -> bounded weekly proposal. */
function createGenerationDayOptionsInternalV1(sourcePort: GenerationMenuCandidateSourcePortV1,
  warningPort: GenerationPreparationWarningPortV1,captureSelection:boolean,optimization?:GenerationWeekOptimizationConfigV1,boundConvenience=false,stageExactManifestDigest?:string) {
  return Object.freeze({ async generate(requestOperationId: string,
    limitsRaw = '{"maxDayEvaluations":1024,"maxWeekEvaluations":1024}'): Promise<InternalResult> {
    const budget = limits(limitsRaw);
    if (typeof requestOperationId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(requestOperationId)) {
      throw new Error('INVALID_DAY_PREPARATION_REQUEST');
    }
    // One preparation snapshot per call. No second source read, cross-call cache or retry.
    const raw = await sourcePort.loadPreparationRaw(requestOperationId);
    const prepared = await createGenerationMenuCandidatePreparerV1({ async loadPreparationRaw() { return raw; } }).prepare(requestOperationId);
    const days: GenerationDayDiagnosticV1[] = [];
    const stop = (status: Exclude<GenerationDayOptionsResultV1['status'], 'FEASIBLE_PROPOSAL'>): GenerationDayOptionsResultV1 =>
      freeze({ status, requestOperationId, days });
    if (!('slots' in prepared)) return stop(prepared.status);
    if (prepared.status === 'INCOMPLETE') return stop('INCOMPLETE_MEAL_POOL');
    // Source has already crossed the strict preparation boundary. Reuse its owned raw snapshots.
    const source = parse(raw) as { contextRaw: string; policiesRaw: string };
    const context = parse(source.contextRaw) as { trustedGenerationInputRaw: string; candidateManifestRaw: string;
      preferenceSnapshotRaw: string; safetySnapshotRaw: string; trustedValidationEvidenceRaw: string };
    const owned = { input: parse(context.trustedGenerationInputRaw), manifest: parse(context.candidateManifestRaw),
      preference: parse(context.preferenceSnapshotRaw), safety: parse(context.safetySnapshotRaw) };
    const input = decodeTrustedGenerationInputV1(owned.input);
    const manifest = await decodeAdaptiveNutritionCandidateManifestV2(owned.manifest);
    if(stageExactManifestDigest!==undefined&&(manifest.digest!==stageExactManifestDigest
       ||manifest.entries.some(e=>e.audience!=='STAGING_UNRESTRICTED_ONLY')))throw Error('STAGING_EXACT_MANIFEST_SCOPE_MISMATCH');
    const preference = await decodeNutritionPreferenceSnapshotV1(owned.preference);
    const safety = await decodeNutritionSafetySnapshotV1(owned.safety);
    const evidence = await decodeTrustedValidationEvidenceV1(parse(context.trustedValidationEvidenceRaw), owned);
    const policies = await decodeTrustedValidationPoliciesRawV2(source.policiesRaw, source.contextRaw);
    const slotPools = new Map(prepared.slots.map(s => [s.slotId, s.meals]));
    for (const day of evidence.distributionPolicy.days) {
      const count = day.requiredSlots.reduce((n, s) => n * slotPools.get(s.slotId)!.length, 1);
      if (stageExactManifestDigest===undefined&&(!Number.isSafeInteger(count) || count > budget.maxDayEvaluations)) return stop('DAY_SEARCH_LIMIT_REACHED');
    }
    const warningDecoder = await createPreparedMealWarningDecoderRawV2(source.policiesRaw, source.contextRaw);
    const warnings = new Map<string, WarnedOption>();
    const warnedPools = new Map<string, WarnedOption[]>();
    const missingBySlot = new Map<string, number>();
    for (const slot of prepared.slots) {
      const options: WarnedOption[] = [];
      for (const option of slot.meals) {
        const warningRaw = await warningPort.loadMealWarningRaw(requestOperationId, slot.slotId, option.meal.digest,
          evidence.digest, policies.digest);
        if (warningRaw === null) { missingBySlot.set(slot.slotId, (missingBySlot.get(slot.slotId) ?? 0) + 1); continue; }
        parse(warningRaw); // Size, primitive raw and duplicate-key admission before decoding.
        const warning = await warningDecoder.decode(warningRaw, JSON.stringify(option.meal));
        const warned = { option, warning, warningRaw };
        options.push(warned); warnings.set(`${slot.slotId}:${option.meal.digest}`, warned);
      }
      warnedPools.set(slot.slotId, options);
    }
    const projectDay = (day: typeof evidence.distributionPolicy.days[number], chosen: WarnedOption[]) => ({
      contract: dayValidatorInputContractV1, date: day.date, timezone: input.timezone,
      goalRevision: input.goalNutritionTarget.goalRevision, targetPolicyRevision: input.goalNutritionTarget.targetPolicyRevision,
      planRevision: input.selection.proposedPlanRevision, compositionPolicyRevision: input.compositionPolicyRevision,
      balancePolicy: policies.balance.policy, requiredSlots: day.requiredSlots,
      goalTarget: input.goalNutritionTarget, distributionBounds: day.distributionBounds,
      meals: day.requiredSlots.map((slot, index) => {
        const { option, warning } = chosen[index];
        return { ...slot, date: day.date, validationInput: { contract: mealValidatorInputContractV1,
          sourceKind: option.sourceKind, meal: option.meal,
          compositionPolicy: { ...policies.composition.policy, maxComponents: policies.balance.policy.maxComponents,
            patterns: policies.composition.policy.patterns.filter(p => p.roles.length <= policies.balance.policy.maxComponents) },
          balancePolicy: policies.balance.policy,
          expected: { goalRevision: input.goalNutritionTarget.goalRevision, compositionPolicyRevision: input.compositionPolicyRevision },
          userConstraints: { revisionId: preference.revisionId, excludedAllergens: safety.declaredAllergenCodes,
            excludedIngredientFamilies: [], requiredDietaryTags: preference.hard.dietaryPattern === 'UNSPECIFIED' ? [] : [preference.hard.dietaryPattern.toLowerCase()],
            forbiddenDietaryTags: safety.dietaryHardExclusionCodes },
          componentEvidence: option.meal.components.map(component => {
            const e = evidence.components.find(c => c.slotId === slot.slotId && c.mealComponentId === component.mealComponentId)!;
            const entry = manifest.entries.find(c => c.recipeId === e.recipeId && c.recipeRevisionId === e.recipeRevisionId
              && c.portionRevisionId === e.portionRevisionId && c.eligibilityRevisionId === e.eligibilityRevisionId)!;
            return { contract: mealCandidateEvidenceContractV2, mealComponentId: e.mealComponentId, recipeRevision: entry.recipeRevisionId,
              recipeId: entry.recipeId, portionRevision: entry.portionRevisionId, eligibilityRevision: entry.eligibilityRevisionId,
              manifestRevision: manifest.manifestRevision, manifestDigest: manifest.digest, specialty: entry.specialty, expensive: entry.expensive,
              publicationStatus: entry.publicationStatus, publicationRevision: e.publicationRevision,
              canonicalStatus: 'READY', canonicalEvidenceRevision: e.canonicalEvidenceRevision,
              nutritionStatus: 'COMPLETE', nutritionEvidenceRevision: e.nutritionEvidenceRevision,
              allergenStatus: 'REVIEWED', allergenEvidenceRevision: e.allergenEvidenceRevision,
              dietaryStatus: 'REVIEWED', dietaryEvidenceRevision: e.dietaryEvidenceRevision,
              portionPolicyRevision: e.portionPolicyRevision, accessibility: entry.accessibility,
              allergens: entry.allergenCodes, dietaryTags: entry.dietaryCodes, ingredientFamilies: e.ingredientFamilies,
              dominantIngredientFamily: entry.dominantIngredientFamily, repeatFamily: entry.repeatFamily,
              assignedServingsMinimum: entry.portionRules.assignedServingsMinimum, assignedServingsMaximum: entry.portionRules.assignedServingsMaximum,
              proteinSource: e.proteinSource, produceSource: e.produceSource };
          }),
          nutritionBounds: day.nutritionBounds[index].bounds,
          requirements: { proteinSourceRequired: day.requirements[index].proteinSourceRequired, produceRequired: day.requirements[index].produceRequired },
          warningSignals: warning.signals } };
      }),
    });
    if(stageExactManifestDigest!==undefined&&missingBySlot.size)return stop('BLOCKED_WARNING_EVIDENCE');
    const dayOptions: Array<ReturnType<typeof projectDay>[]> = [];
    const stageDayChoices: WarnedOption[][][] = [];
    for (const day of evidence.distributionPolicy.days) {
      const pools = day.requiredSlots.map(s => warnedPools.get(s.slotId)!);
      const count = pools.reduce((n, pool) => n * pool.length, 1);
      const diagnostic = { date: day.date, evaluated: 0, invalid: 0, blocked: 0, feasible: 0,
        missingWarningOptions: day.requiredSlots.reduce((n, s) => n + (missingBySlot.get(s.slotId) ?? 0), 0) };
      days.push(diagnostic);
      const options: ReturnType<typeof projectDay>[] = [];
      const stageChoices: WarnedOption[][]=[];
      const exact=stageExactManifestDigest===undefined?null:enumerateExactDayFeasibilityV1(
        pools.map(pool=>pool.map(({option})=>({nutrition:option.meal.nutrition,
          recipeRevisions:option.meal.components.map(c=>c.recipeRevision),
          reusableRecipeRevisions:option.meal.components.filter(c=>isReusablePreparationV1(c.eligibility)).map(c=>c.recipeRevision)}))),input.goalNutritionTarget,
        {maxNodes:100000,maxMatches:budget.maxDayEvaluations,allowPreparationReuse:policies.balance.policy.contract===preparationReuseBalancePolicyContractV1});
      if(exact?.status==='RESOURCE_LIMIT_REACHED')return stop('DAY_SEARCH_LIMIT_REACHED');
      const indexes = pools.map(() => 0);
      for (let n = 0; n < (exact?exact.matches.length:count); n++) {
        const chosenIndexes=exact?exact.matches[n]:indexes;
        const choice=pools.map((pool,i)=>pool[chosenIndexes[i]]);
        const draft = projectDay(day, choice);
        const dayRaw = JSON.stringify(draft);
        if (dayRaw.length > 8_000_000) return stop('RESOURCE_LIMIT_REACHED');
        const validation = await validateDaySnapshotRawV2(dayRaw, context.candidateManifestRaw);
        diagnostic.evaluated++;
        if (validation.status === 'VALID' || validation.status === 'VALID_WITH_WARNINGS') {
          if(stageExactManifestDigest===undefined)options.push(draft);else stageChoices.push(choice);
          diagnostic.feasible++;
          if (diagnostic.feasible > (stageExactManifestDigest===undefined?16:budget.maxDayEvaluations)) return stop('RESOURCE_LIMIT_REACHED');
        } else if (validation.status === 'BLOCKED_MISSING_EVIDENCE') diagnostic.blocked++;
        else diagnostic.invalid++;
        for (let i = pools.length - 1; i >= 0; i--) {
          indexes[i]++;
          if (indexes[i] < pools[i].length) break;
          indexes[i] = 0;
        }
      }
      if (!diagnostic.feasible) return stop(diagnostic.missingWarningOptions ? 'BLOCKED_WARNING_EVIDENCE'
        : diagnostic.blocked ? 'BLOCKED_MISSING_EVIDENCE' : 'NO_FEASIBLE_DAY');
      if(stageExactManifestDigest===undefined)dayOptions.push(options);else stageDayChoices.push(stageChoices);
    }
    const fallback = evidence.ordinaryFallback;
    const weekHeader = { contract: weekValidatorInputContractV2, weekAnchor: input.weekStartLocal, timezone: input.timezone,
        goalRevision: input.goalNutritionTarget.goalRevision, targetPolicyRevision: input.goalNutritionTarget.targetPolicyRevision,
        planRevision: input.selection.proposedPlanRevision, compositionPolicyRevision: input.compositionPolicyRevision,
        balancePolicy: policies.balance.policy, ordinaryFallbackProof: { candidatePoolDigest: fallback.candidatePoolDigest,
          status: fallback.status, ordinaryWeekDigest: fallback.ordinaryWeekDigest } };
    if(stageExactManifestDigest!==undefined){
      if(captureSelection||optimization)throw Error('STAGING_EXACT_CANNOT_ADMIT_OR_OPTIMIZE');
      // These days have already crossed the V2 validator in this invocation.
      // Keep only compact pinned manifest facts for cross-day pruning instead
      // of serializing hundreds of full recipes repeatedly into a giant JSON.
      const facts:WeekDayFactsV1[][]=stageDayChoices.map(pool=>pool.map(choice=>({meals:choice.map(m=>{
        const entries=m.option.meal.components.map(c=>{
          const e=manifest.entries.find(e=>e.recipeId===c.recipe.recipeId&&e.recipeRevisionId===c.recipeRevision
            &&e.portionRevisionId===c.portionRevision&&e.eligibilityRevisionId===c.eligibility.eligibilityRevisionId);
          if(!e)throw Error('STAGING_EXACT_MANIFEST_COMPONENT_MISMATCH');
          return e;
        });
        return {recipes:entries.map(e=>({recipeRevision:e.recipeRevisionId,repeatFamily:e.repeatFamily,
          dominantIngredientFamily:e.dominantIngredientFamily,reusable:isReusablePreparationV1(e)})),specialty:entries.some(e=>e.specialty),
          expensive:entries.some(e=>e.expensive)};
      })})));
      const result=findExactWeekFeasibilityV1(facts,{ordinaryOnly:true,maxAttempts:2_000_000,maxLookaheadChecks:20_000_000,allowPreparationReuse:policies.balance.policy.contract===preparationReuseBalancePolicyContractV1});
      if(result.status!=='WITNESS_IN_PROVIDED_POOL')return stop(result.status==='SEARCH_LIMIT_REACHED'
        ?'SEARCH_LIMIT_REACHED':days.some(d=>d.blocked)?'BLOCKED_MISSING_EVIDENCE':'NO_FEASIBLE_WEEK_IN_POOL');
      const selectedDays=stageDayChoices.map((pool,d)=>projectDay(evidence.distributionPolicy.days[d],pool[result.optionIndexes[d]]));
      const weekRaw=JSON.stringify({...weekHeader,days:selectedDays});
      if(weekRaw.length>8_000_000)return stop('RESOURCE_LIMIT_REACHED');
      const validation=await validateWeekSnapshotRawV2(weekRaw,context.candidateManifestRaw);
      if(validation.status!=='VALID'&&validation.status!=='VALID_WITH_WARNINGS')return stop(validation.status==='BLOCKED_MISSING_EVIDENCE'
        ?'BLOCKED_MISSING_EVIDENCE':'STAGING_WITNESS_REJECTED_BY_VALIDATOR');
      const totalCombinations=stageDayChoices.reduce((n,options)=>n*options.length,1);
      if(!Number.isSafeInteger(totalCombinations))return stop('RESOURCE_LIMIT_REACHED');
      const selectedWarningEntriesRaw=selectedDays.flatMap(day=>day.meals.map(meal=>({
        slotId:meal.slotId,raw:warnings.get(`${meal.slotId}:${meal.validationInput.meal.digest}`)!.warningRaw
      }))).sort((a,b)=>a.slotId<b.slotId?-1:a.slotId>b.slotId?1:0).map(w=>w.raw);
      return freeze({status:'FEASIBLE_PROPOSAL',requestOperationId,days,selectedWarningEntriesRaw,
        week:{status:'FEASIBLE_PROPOSAL',evaluated:1,totalCombinations,optionIndexes:result.optionIndexes,
          weekRaw,validation}});
    }
    const searchRaw = JSON.stringify({contract:generationWeekSearchContractV1,weekHeader,dayOptions,maxEvaluations:budget.maxWeekEvaluations});
    if (searchRaw.length > 8_000_000) return stop('RESOURCE_LIMIT_REACHED');
    const week = optimization
      ?await (boundConvenience?optimizeGenerationWeekWithConvenienceBoundsRawV1:optimizeGenerationWeekRawV1)(searchRaw,
        context.candidateManifestRaw,optimization.policyRaw,context.trustedGenerationInputRaw,optimization.metrics)
      :await searchGenerationWeekRawV1(searchRaw, context.candidateManifestRaw);
    if (week.status !== 'FEASIBLE_PROPOSAL') {
      return stop(week.status === 'NO_FEASIBLE_WEEK_IN_POOL' && days.some(d => d.missingWarningOptions) ? 'BLOCKED_WARNING_EVIDENCE' : week.status);
    }
    const selectedWarningEntriesRaw = dayOptions.flatMap((pool, day) => pool[week.optionIndexes[day]].meals.map(meal => {
      const key = `${meal.slotId}:${meal.validationInput.meal.digest}`;
      return { slotId: meal.slotId, raw: warnings.get(key)!.warningRaw };
    })).sort((a, b) => a.slotId < b.slotId ? -1 : a.slotId > b.slotId ? 1 : 0).map(w => w.raw);
    const result={status:'FEASIBLE_PROPOSAL' as const,requestOperationId,week,selectedWarningEntriesRaw,days};
    if(!captureSelection)return freeze(result);
    // Capture the actual owned pools and actual search result in this invocation, never a
    // second source read/replayed generator or a producer-supplied claim of optimality.
    const pools:SelectionPoolV1[]=[];
    for(const slot of prepared.slots){
      const content={contract:'potok-generation-slot-candidate-set-v1',requestOperationId,
        generationInputDigest:prepared.generationInputDigest,slotId:slot.slotId,
        candidates:slot.meals.map(option=>({mealSnapshotDigest:option.meal.digest,sourceKind:option.sourceKind,
          isolatedCompositionScore:option.isolatedCompositionScore})),
        admittedWarnings:warnedPools.get(slot.slotId)!.map(option=>({mealSnapshotDigest:option.option.meal.digest,
          warningEvidenceDigest:option.warning.digest}))};
      pools.push({...content,candidateSetDigest:await receiptHash(content)});
    }
    const selectedSlots=dayOptions.flatMap((pool,day)=>pool[week.optionIndexes[day]].meals.map(meal=>({
      slotId:meal.slotId,sourceKind:meal.validationInput.sourceKind,
      selectedCandidateDigest:meal.validationInput.meal.digest,
      candidateSetDigest:pools.find(p=>p.slotId===meal.slotId)!.candidateSetDigest})));
    const optimized=optimization?(boundConvenience?(isBoundedWeek(week)?week:null):(isOptimizedWeek(week)?week:null)):null;
    if(optimization&&!optimized)throw Error('GENERATION_WEEK_OPTIMIZATION_RECEIPT_MISSING');
    const receiptContract=optimized?(boundConvenience?generationSelectionReceiptContractV3:generationSelectionReceiptContractV2):generationSelectionReceiptContractV1;
    const content={contract:receiptContract,requestOperationId,
      generationInputDigest:prepared.generationInputDigest,candidateManifestDigest:manifest.digest,
      generationPolicyRevision:input.generationPolicyRevision,validationEvidenceDigest:evidence.digest,
      validationPoliciesDigest:policies.digest,scope:optimized?optimized.scope:'BOUNDED_FIRST_FEASIBLE',
      warningCoverage:[...missingBySlot.values()].some(n=>n>0)?'PARTIAL':'COMPLETE',
      budget,searchInputRawSha256:await adaptiveNutritionSha256HexV1(new TextEncoder().encode(searchRaw)),
      weekRawSha256:await adaptiveNutritionSha256HexV1(new TextEncoder().encode(week.weekRaw)),
      evaluated:week.evaluated,totalCombinations:week.totalCombinations,optionIndexes:week.optionIndexes,
      weekValidationResultDigest:week.validation.subjectDigest,pools,selectedSlots,
      ...(optimized?{weekOptimizationResultDigest:optimized.optimizationResultDigest,weekOptimizationReceiptRaw:optimized.optimizationReceiptRaw}:{}),
      ...(optimized&&boundConvenience&&isBoundedWeek(optimized)?{comparison:'ROBUST_CONVENIENCE_BOUNDS',
        selectedScore:optimized.score,selectedScoreBounds:optimized.scoreBounds,unknownMetrics:optimized.unknownMetrics}:{})};
    const receipt={...content,digest:await receiptHash({contract:receiptContract,
      encoding:optimized?(boundConvenience?'potok-generation-selection-receipt-canonical-json-v3':'potok-generation-selection-receipt-canonical-json-v2')
        :'potok-generation-selection-receipt-canonical-json-v1',receipt:content})};
    const selectionReceiptRaw=canonicalJsonV1(receipt,'SAFE_INTEGER');
    if(selectionReceiptRaw.length>8_000_000)return stop('RESOURCE_LIMIT_REACHED');
    return freeze({...result,selectionReceiptRaw});
  } });
}

/** Existing V1 API keeps its exact runtime output, without a selection receipt. */
export function createGenerationDayOptionsV1(source:GenerationMenuCandidateSourcePortV1,warnings:GenerationPreparationWarningPortV1):{
  readonly generate:(requestOperationId:string,limitsRaw?:string)=>Promise<GenerationDayOptionsResultV1>;
}{return createGenerationDayOptionsInternalV1(source,warnings,false);}

/** Actual bounded-search provenance, not a weighted/global optimization certificate. */
export function createGenerationSelectionV1(source:GenerationMenuCandidateSourcePortV1,warnings:GenerationPreparationWarningPortV1){
  const engine=createGenerationDayOptionsInternalV1(source,warnings,true);
  return Object.freeze({async generate(requestOperationId:string,limitsRaw?:string):Promise<GenerationSelectionResultV1>{
    const result=await engine.generate(requestOperationId,limitsRaw);
    if(result.status!=='FEASIBLE_PROPOSAL')return result;
    if(typeof result.selectionReceiptRaw!=='string')throw Error('GENERATION_SELECTION_RECEIPT_MISSING');
    return freeze({...result,selectionReceiptRaw:result.selectionReceiptRaw});
  }});
}

/** Explicit opt-in only. No fallback to first-feasible selection when metrics are missing. */
function optimizedSelection(source:GenerationMenuCandidateSourcePortV1,
  warnings:GenerationPreparationWarningPortV1,optimization:GenerationWeekOptimizationConfigV1,boundConvenience:boolean){
  if(!optimization||typeof optimization.policyRaw!=='string'||!optimization.metrics
    ||typeof optimization.metrics.assessWeekRaw!=='function')throw Error('INVALID_WEEK_OPTIMIZATION_CONFIG');
  const owned=Object.freeze({policyRaw:optimization.policyRaw,metrics:optimization.metrics});
  const engine=createGenerationDayOptionsInternalV1(source,warnings,true,owned,boundConvenience);
  return Object.freeze({async generate(requestOperationId:string,limitsRaw?:string):Promise<GenerationSelectionResultV1>{
    const result=await engine.generate(requestOperationId,limitsRaw);
    if(result.status!=='FEASIBLE_PROPOSAL')return result;
    if(typeof result.selectionReceiptRaw!=='string')throw Error('GENERATION_SELECTION_RECEIPT_MISSING');
    return freeze({...result,selectionReceiptRaw:result.selectionReceiptRaw});
  }});
}
export function createOptimizedGenerationSelectionV1(source:GenerationMenuCandidateSourcePortV1,
  warnings:GenerationPreparationWarningPortV1,optimization:GenerationWeekOptimizationConfigV1){
  return optimizedSelection(source,warnings,optimization,false);
}
/** Unknown convenience is allowed only when interval dominance proves the same winner. */
export function createConvenienceBoundedGenerationSelectionV1(source:GenerationMenuCandidateSourcePortV1,
  warnings:GenerationPreparationWarningPortV1,optimization:GenerationWeekOptimizationConfigV1){
  return optimizedSelection(source,warnings,optimization,true);
}


/** Opt-in test-only path from the normal preparation port to the exact search.
 * Complete admitted warning inputs are still required; no missing signal is
 * fabricated. It cannot produce a selection/optimization receipt or persist.
 * Changing the manifest requires an explicit new invocation with its digest.
 * maxDayEvaluations caps full per-day validation; the exact combinatorial search
 * has separate fixed node/attempt limits and validates only one selected week.
 */
export function createStagingExactGenerationDiagnosticV1(source:GenerationMenuCandidateSourcePortV1,
  warnings:GenerationPreparationWarningPortV1,manifestDigest:string){
  if(typeof manifestDigest!=='string'||!/^[0-9a-f]{64}$/.test(manifestDigest))throw Error('INVALID_STAGING_EXACT_MANIFEST_PIN');
  const engine=createGenerationDayOptionsInternalV1(source,warnings,false,undefined,false,manifestDigest);
  return Object.freeze({async generate(requestOperationId:string,limitsRaw?:string){
    const value=await engine.generate(requestOperationId,limitsRaw);
    if(value.status!=='FEASIBLE_PROPOSAL')return value;
    return freeze({status:'STAGING_DIAGNOSTIC_WITNESS' as const,requestOperationId,
      mayActivate:false as const,mayPersist:false as const,optimalityProven:false as const,
      weekRaw:value.week.weekRaw,days:value.days});
  }});
}
