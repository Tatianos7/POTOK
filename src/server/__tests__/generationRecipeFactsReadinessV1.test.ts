import test from 'node:test';
import assert from 'node:assert/strict';
import {fullFixture} from '../../utils/__tests__/trustedGeneratedWeekFixturesV1';
import {adaptiveNutritionSha256HexV1} from '../../utils/adaptiveNutritionWireV1';
import {generationRecipeFactsReadinessContractV1,inspectGenerationRecipeFactsRawV1} from '../generationRecipeFactsReadinessV1';
const hash=(raw:string)=>adaptiveNutritionSha256HexV1(new TextEncoder().encode(raw));
async function packet(){
 const f=await fullFixture(),m=f.context.manifest;
 const ids=[...new Set(m.entries.flatMap(e=>e.recipeSnapshot.ingredients.flatMap(i=>i.identity.kind==='canonical_food'?[i.identity.canonicalFoodId]:[])))];
 const p={contract:generationRecipeFactsReadinessContractV1,manifestDigest:m.digest,foods:ids.map(canonicalFoodId=>({canonicalFoodId,proteinSource:true,produceSource:false})),recipes:m.entries.map(e=>({recipeRevisionId:e.recipeRevisionId,recipeSnapshotDigest:e.recipeSnapshotDigest,stepDurationsMinutes:[5,null] as (number|null)[]}))};
 return {manifest:JSON.stringify(m),p};
}
async function run(x:Awaited<ReturnType<typeof packet>>){const raw=JSON.stringify(x.p);return inspectGenerationRecipeFactsRawV1(x.manifest,raw,await hash(raw));}
test('exact manifest facts preserve missing times; never invent elapsed preparation or warning decisions',async()=>{
 const x=await packet(),r=await run(x);assert.equal(r.recipesWithAllFoodFacts,r.recipeCount);assert.equal(r.recipesWithStepSource,r.recipeCount);assert.equal(r.recipesWithAllStepDurations,0);assert.ok(r.rows.every(v=>v.proteinSource===true&&v.produceSource===false&&v.knownStepDurationCount===1&&v.elapsedPreparationMinutes===null));
});
test('unknown ingredient and missing recipe evidence remain unknown',async()=>{const x=await packet();x.p.foods=[];x.p.recipes=[];const r=await run(x);assert.equal(r.recipesWithAllFoodFacts,0);assert.ok(r.rows.every(v=>v.proteinSource===null&&v.produceSource===null&&v.stepCount===null));});
test('tampered source, wrong pin, stale recipe and unrelated canonical food are rejected',async()=>{const x=await packet();const raw=JSON.stringify(x.p);await assert.rejects(inspectGenerationRecipeFactsRawV1(x.manifest,raw,'0'.repeat(64)),/PIN_MISMATCH/);x.p.recipes[0].recipeSnapshotDigest='0'.repeat(64);await assert.rejects(run(x),/INVALID_RECIPE_PREPARATION_FACT/);x.p.recipes=[];x.p.foods.push({canonicalFoodId:'abbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',proteinSource:true,produceSource:true});await assert.rejects(run(x),/INVALID_RECIPE_FOOD_FACT/);});
test('duplicate classifications, negative durations and duplicate raw keys are rejected',async()=>{const x=await packet();x.p.foods.push(x.p.foods[0]);await assert.rejects(run(x),/INVALID_RECIPE_FOOD_FACT/);x.p.foods.pop();x.p.recipes[0].stepDurationsMinutes=[-1];await assert.rejects(run(x),/INVALID_RECIPE_PREPARATION_FACT/);const raw=JSON.stringify(x.p).replace('{','{"contract":"other",');await assert.rejects(inspectGenerationRecipeFactsRawV1(x.manifest,raw,await hash(raw)));});
