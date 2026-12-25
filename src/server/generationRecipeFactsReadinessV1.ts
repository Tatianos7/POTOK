import {decodeAdaptiveNutritionCandidateManifestV2} from '../utils/adaptiveNutritionAuthoritiesV1';
import {adaptiveNutritionSha256HexV1,assertRawJsonWithoutDuplicateKeysV1} from '../utils/adaptiveNutritionWireV1';

export const generationRecipeFactsReadinessContractV1='potok-generation-recipe-facts-readiness-v1';
const sha=/^[a-f0-9]{64}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const is=(v:unknown,p:RegExp):v is string=>typeof v==='string'&&p.test(v);
function parse(raw:unknown):unknown{
 if(typeof raw!=='string'||raw.length>8_000_000)throw Error('INVALID_RECIPE_FACTS_RAW');
 assertRawJsonWithoutDuplicateKeysV1(raw);return JSON.parse(raw);
}
function rec(v:unknown,keys:readonly string[]):Record<string,unknown>{
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.getPrototypeOf(v)!==Object.prototype||Object.keys(v).length!==keys.length||keys.some(k=>!Object.prototype.hasOwnProperty.call(v,k)))throw Error('INVALID_RECIPE_FACTS_FIELDS');
 return v as Record<string,unknown>;
}
/** Readiness only: independently pinned test-source facts, no warning decisions,
 * no policy admission and no generation authority. Missing facts stay unknown.
 * Duration entries are reported individually, never summed as elapsed cooking time
 * (steps may overlap and preparation may not have been measured). */
export async function inspectGenerationRecipeFactsRawV1(manifestRaw:string,factsRaw:string,pinnedFactsSha256:string){
 const manifestOwned=parse(manifestRaw),factsOwned=parse(factsRaw);
 if(!is(pinnedFactsSha256,sha)||await adaptiveNutritionSha256HexV1(new TextEncoder().encode(factsRaw))!==pinnedFactsSha256)throw Error('RECIPE_FACTS_PIN_MISMATCH');
 const manifest=await decodeAdaptiveNutritionCandidateManifestV2(manifestOwned);
 const source=rec(factsOwned,['contract','manifestDigest','foods','recipes']);
 if(source.contract!==generationRecipeFactsReadinessContractV1||source.manifestDigest!==manifest.digest||!Array.isArray(source.foods)||!Array.isArray(source.recipes)||source.foods.length>8192||source.recipes.length>512)throw Error('RECIPE_FACTS_MANIFEST_MISMATCH');
 const foodIds=new Set(manifest.entries.flatMap(e=>e.recipeSnapshot.ingredients.flatMap(i=>i.identity.kind==='canonical_food'?[i.identity.canonicalFoodId]:[])));
 const foods=new Map<string,{proteinSource:boolean;produceSource:boolean}>();
 for(const row of source.foods){const f=rec(row,['canonicalFoodId','proteinSource','produceSource']);
  if(!is(f.canonicalFoodId,uuid)||!foodIds.has(f.canonicalFoodId)||foods.has(f.canonicalFoodId)||typeof f.proteinSource!=='boolean'||typeof f.produceSource!=='boolean')throw Error('INVALID_RECIPE_FOOD_FACT');
  foods.set(f.canonicalFoodId,{proteinSource:f.proteinSource,produceSource:f.produceSource});
 }
 const entries=new Map(manifest.entries.map(e=>[e.recipeRevisionId,e]));
 const steps=new Map<string,readonly (number|null)[]>();
 for(const row of source.recipes){const r=rec(row,['recipeRevisionId','recipeSnapshotDigest','stepDurationsMinutes']);
  if(!is(r.recipeRevisionId,uuid)||steps.has(r.recipeRevisionId)||!entries.has(r.recipeRevisionId)||r.recipeSnapshotDigest!==entries.get(r.recipeRevisionId)!.recipeSnapshotDigest||!Array.isArray(r.stepDurationsMinutes)||r.stepDurationsMinutes.length<1||r.stepDurationsMinutes.length>128||r.stepDurationsMinutes.some(v=>v!==null&&(!Number.isSafeInteger(v)||v<0||v>10080)))throw Error('INVALID_RECIPE_PREPARATION_FACT');
  steps.set(r.recipeRevisionId,Object.freeze([...r.stepDurationsMinutes]));
 }
 const rows=manifest.entries.map(e=>{
  const ids=[...new Set(e.recipeSnapshot.ingredients.flatMap(i=>i.identity.kind==='canonical_food'?[i.identity.canonicalFoodId]:[]))].sort();
  const missing=ids.filter(id=>!foods.has(id));const durations=steps.get(e.recipeRevisionId)??null;
  const signal=(key:'proteinSource'|'produceSource')=>ids.some(id=>foods.get(id)?.[key]===true)?true:missing.length?null:false;
  return Object.freeze({recipeRevisionId:e.recipeRevisionId,recipeSnapshotDigest:e.recipeSnapshotDigest,canonicalFoodCount:ids.length,
   missingFoodFacts:Object.freeze(missing),proteinSource:signal('proteinSource'),produceSource:signal('produceSource'),
   stepCount:durations?.length??null,knownStepDurationCount:durations?.filter(v=>v!==null).length??null,
   elapsedPreparationMinutes:null as null});
 });
 return Object.freeze({manifestDigest:manifest.digest,sourceSha256:pinnedFactsSha256,recipeCount:rows.length,canonicalFoodCount:foodIds.size,
  recipesWithAllFoodFacts:rows.filter(r=>!r.missingFoodFacts.length).length,recipesWithStepSource:rows.filter(r=>r.stepCount!==null).length,
  recipesWithAllStepDurations:rows.filter(r=>r.stepCount!==null&&r.stepCount===r.knownStepDurationCount).length,rows:Object.freeze(rows)});
}
