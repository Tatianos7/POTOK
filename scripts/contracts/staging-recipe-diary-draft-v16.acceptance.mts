import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {prepareStagingRecipeDiaryDraftV16,prepareStagingStandaloneFoodDraftV16} from '../../src/server/stagingRecipeDiaryDraftV16';
import {canonicalJsonV1} from '../../src/utils/adaptiveNutritionWireV1';
import {candidateRecipeSnapshotDigestV2} from '../../src/utils/adaptiveNutritionAuthoritiesV1';
import {decodeGraphRecipeSnapshotV1,scalePremiumRecipeCollectionV1} from '../../src/utils/adaptiveNutritionGraphV1';

const dir=process.argv[2];if(!dir)throw Error('Pass private verified Staging evidence directory');
const read=(n:string)=>JSON.parse(readFileSync(dir+'/'+n,'utf8'));
const checked=read('new.json'),linked=read('linked.json'),recipes=read('recipes.json');
const live=read('live-facts-input.json');
const digest=(v:unknown)=>createHash('sha256').update(canonicalJsonV1(v,'SAFE_INTEGER')).digest('hex');
assert.equal(digest({domain:'potok-v16-catalog-audit',payload:live.catalog}),'fc3135c9edc276b3e253cbb14242f522a710755e199eb360b7fc11926a3a39f1');
assert.equal(checked.length,57);assert.equal(linked.length,24);assert.equal(recipes.length,74);
const heads=[...checked.map((s:any)=>({key:s.key,state:s.state,identity:{kind:'canonical_food',canonicalFoodId:s.foodId,foodStableId:s.foodStableId,canonicalRevision:s.canonicalRevision,canonicalDigest:s.canonicalDigest},nutritionRevision:s.nutritionRevision,nutritionDigest:s.nutritionDigest,per100:s.per100})),
  ...linked.map(({original:s,checked,foodStableId}:any)=>{for(const k of Object.keys(s.values)){const [w,f='']=checked.values[k].split('.');assert(/^0*$/.test(f.slice(3)));assert.equal(w+'.'+f.padEnd(3,'0').slice(0,3),s.values[k]);}return {key:s.key,state:s.state,identity:s.kind==='WATER'?{kind:'approved_non_food',componentDefinitionId:s.definitionId,definitionRevision:s.definitionRevision}:{kind:'canonical_food',canonicalFoodId:s.foodId,foodStableId,canonicalRevision:s.canonicalRevision,canonicalDigest:s.canonicalDigest},nutritionRevision:s.revision,nutritionDigest:s.digest,per100:s.values};})];
const raw=JSON.stringify(heads),pin=createHash('sha256').update(raw).digest('hex');
const byId=new Map<string,any>(live.catalog.map((c:any)=>[c.id,c]));
const input=recipes.map((r:any)=>{const c=byId.get(r.id);assert(c.referenceOnly);assert.deepEqual(c.nutrition,r.nutrition);return {id:r.id,name:r.name,method:r.method,baseServings:r.baseServings,nutrition:r.nutrition,ingredients:r.ingredients,portionKind:c.portionKind};});
const all=prepareStagingRecipeDiaryDraftV16(input,raw,pin);
assert.equal(all.entries.length,74);assert.equal(new Set(all.entries.map(r=>r.recipeId)).size,74);
assert.equal(all.entries.reduce((n,r)=>n+r.sourceBindings.length,0),318);
const variants=all.entries.flatMap(r=>r.options);assert.equal(variants.length,207);
assert.equal(new Set(variants.map(r=>r.snapshot.recipeRevisionId)).size,207);
const prior=await Promise.all(read('prior24.json').map(async(e:any)=>{const r=decodeGraphRecipeSnapshotV1(e.recipeSnapshot);assert.equal(r.recipeRevisionId,e.recipeRevisionId);assert.equal(await candidateRecipeSnapshotDigestV2(r),Buffer.from(e.digest.data).toString('hex'));const c=byId.get(e.recipeRevisionId);assert(c&&!c.referenceOnly);return {referenceId:e.recipeRevisionId,snapshot:r};}));
assert.equal(prior.length,24);
const w=byId.get('REFERENCE_SINGLE_WALNUT_30G');
const standalone=prepareStagingStandaloneFoodDraftV16('12155','30.000',w.nutrition,raw,pin);
const max=Object.fromEntries(['calories','protein','fat','carbs','fiber'].map(k=>[k,Math.max(...variants.map(v=>Math.abs(Number(v.deltaFromReference12000[k]))))/12000]));
assert.equal(variants.filter(v=>v.snapshot.baseYield.totalYieldGrams!==null).length,0);
assert.throws(()=>prepareStagingRecipeDiaryDraftV16(input,raw,'0'.repeat(64)),/V16_SOURCE_PIN/);
const changed=structuredClone(input);changed[0].ingredients[0].state='cooked';assert.throws(()=>prepareStagingRecipeDiaryDraftV16(changed,raw,pin),/V16_SOURCE_STATE/);
assert.throws(()=>prepareStagingRecipeDiaryDraftV16([...input,input[0]],raw,pin),/V16_DUPLICATE_RECIPE/);
const wrong=structuredClone(input);wrong[0].nutrition.calories='1.000';assert.throws(()=>prepareStagingRecipeDiaryDraftV16(wrong,raw,pin),/V16_REFERENCE_NUTRITION_MISMATCH/);
const repeat=prepareStagingRecipeDiaryDraftV16(input,raw,pin);assert.equal(repeat.digest,all.digest);
const cooked=all.entries.find(r=>r.referenceId==='D13')!;
assert.deepEqual(cooked.options.map(o=>o.snapshot.ingredients[0].normalizedGrams),['125.000','150.000','175.000','200.000']);
const planSamples=read('isolated-rehearsal.json');
const axes=['calories','protein','fat','carbs','fiber'] as const;
const available=new Map(prior.map(p=>[p.referenceId,p.snapshot]));
const newOptions=new Map(all.entries.flatMap(r=>r.options.map(o=>[r.referenceId+':'+o.twelfths,o.snapshot.fullRecipeNutrition] as const)));
let days=0,meals=0;let maxDailyDelta=0;
for(const sample of planSamples){
 const targets=sample.target.values;
 for(const day of sample.week){
  const values=axes.map(()=>0), reference=axes.map(()=>0);
  for(const meal of day){meals++; for(const p of meal){
    const c=byId.get(p.id);assert(c);
    const priorSnapshot=available.get(p.id);const n=p.id==='REFERENCE_SINGLE_WALNUT_30G'?standalone.nutrition:newOptions.get(p.id+':'+p.twelfths)??(priorSnapshot?scalePremiumRecipeCollectionV1(priorSnapshot,(Number(priorSnapshot.baseYield.servings)*p.twelfths/12).toFixed(3)).nutrition:undefined);
    assert(n);
    axes.forEach((k,i)=>{values[i]+=Number(n[k]);reference[i]+=Number(c.nutrition[k])*p.twelfths/12;});
  }}
  assert(values[0]>=targets[0]-50&&values[0]<=targets[0]+50);
  for(let i=1;i<=3;i++){const tol=i===3?.15:.10;assert(values[i]>=targets[i]*(1-tol)&&values[i]<=targets[i]*(1+tol));}
  maxDailyDelta=Math.max(maxDailyDelta,...values.map((n,i)=>Math.abs(n-reference[i])));
  days++;
 }
}
assert.equal(days,28);assert.equal(meals,112);
const result={draft:all,prior24:prior,standalone,maxDeltaFromReference:max,days,meals,maxDailyDelta};
writeFileSync(dir+'/bound-draft.json',JSON.stringify(result));console.log(JSON.stringify({newRecipes:all.entries.length,priorRecipes:prior.length,standalone:1,sourceHeads:heads.length,ingredientPositions:318,portionVariants:variants.length,days,meals,maxDailyDelta,maxDeltaFromReference:max,digest:all.digest,publication:false,createsDiaryFact:false},null,2));
