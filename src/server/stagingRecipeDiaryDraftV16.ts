import { createHash } from 'node:crypto';
import { canonicalJsonV1, assertRawJsonWithoutDuplicateKeysV1 } from '../utils/adaptiveNutritionWireV1';
import { decodeGraphRecipeSnapshotV1, type GraphFoodStateV1, type GraphNutritionV1, type GraphRecipeSnapshotV1 } from '../utils/adaptiveNutritionGraphV1';

/** Offline, Staging-only admission rehearsal. The independently fetched CURRENT
 * review heads are inputs, not claims minted by this compiler. No publication,
 * activation, date inference, database write, or diary permission follows. */
export const stagingRecipeDiaryDraftContractV16 = 'potok-staging-recipe-diary-draft-v16';
const axes = ['calories','protein','fat','carbs','fiber'] as const;
const factors = { fixed:[12], grain:[12,15,18,21,24], fruit:[12,15,18], cookedProtein:[10,12,14,16] } as const;
const validStates: readonly GraphFoodStateV1[] = ['raw','dry','frozen','cooked','as-sold'];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const sha = /^[a-f0-9]{64}$/;
export type SourceHeadV16 = {
  key:string; state:GraphFoodStateV1; identity:
    {kind:'canonical_food'; canonicalFoodId:string; foodStableId:string; canonicalRevision:string; canonicalDigest:string}
    | {kind:'approved_non_food'; componentDefinitionId:string; definitionRevision:string};
  nutritionRevision:string; nutritionDigest:string; per100:GraphNutritionV1;
};
export type ReferenceRecipeInputV16 = {
  id:string; name:string; method:string; baseServings:string; nutrition:GraphNutritionV1;
  ingredients:readonly {name:string; grams:string; sourceKey:string; state:GraphFoodStateV1}[];
  portionKind:keyof typeof factors;
};
const hash=(v:unknown)=>createHash('sha256').update(canonicalJsonV1(v,'SAFE_INTEGER')).digest('hex');
function draftUuid(domain:string,key:unknown):string {
  // UUID v8 is a local deterministic content identity, NOT a server receipt.
  const b=Buffer.from(hash({domain,key}).slice(0,32),'hex'); b[6]=(b[6]&15)|128; b[8]=(b[8]&63)|128;
  const h=b.toString('hex'); return [h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-');
}
function minor(v:string,positive=false):bigint {
  if(typeof v!=='string'||!/^(0|[1-9][0-9]{0,8})\.[0-9]{3}$/.test(v))throw Error('V16_DECIMAL');
  const n=BigInt(v.replace('.','')); if(positive&&n===0n)throw Error('V16_ZERO');return n;
}
function decimal(n:bigint):string {return (n/1000n).toString()+'.'+(n%1000n).toString().padStart(3,'0');}
function divide(n:bigint,d:bigint):bigint {return (n+d/2n)/d;}
function nutrition(values:readonly bigint[]):GraphNutritionV1 {
  return Object.fromEntries(axes.map((k,i)=>[k,decimal(values[i])])) as unknown as GraphNutritionV1;
}
function sum(ingredients:readonly {nutrition:GraphNutritionV1}[]):GraphNutritionV1 {
  return nutrition(axes.map(k=>ingredients.reduce((a,i)=>a+minor(i.nutrition[k]),0n)));
}
function sourceMap(raw:string,independentPin:string) {
  if(!sha.test(independentPin)||createHash('sha256').update(raw).digest('hex')!==independentPin)throw Error('V16_SOURCE_PIN');
  assertRawJsonWithoutDuplicateKeysV1(raw);
  const records=JSON.parse(raw) as SourceHeadV16[];
  if(!Array.isArray(records)||records.length===0||records.length>512)throw Error('V16_SOURCES');
  const map=new Map<string,SourceHeadV16>();
  for(const s of records) {
    if(typeof s.key!=='string'||!s.key||map.has(s.key)||!validStates.includes(s.state)||!uuid.test(s.nutritionRevision)||!sha.test(s.nutritionDigest))throw Error('V16_SOURCE_IDENTITY');
    if(s.identity.kind==='canonical_food') {
      if(!uuid.test(s.identity.canonicalFoodId)||!uuid.test(s.identity.canonicalRevision)||!sha.test(s.identity.canonicalDigest)||!s.identity.foodStableId)throw Error('V16_CANONICAL_PIN');
    } else if(s.identity.kind==='approved_non_food') {
      if(!uuid.test(s.identity.componentDefinitionId)||!uuid.test(s.identity.definitionRevision)||axes.some(k=>minor(s.per100[k])!==0n))throw Error('V16_NONFOOD_PIN');
    } else throw Error('V16_SOURCE_IDENTITY');
    axes.forEach(k=>minor(s.per100[k]));map.set(s.key,s);
  }
  return map;
}
function compileRecipe(r:ReferenceRecipeInputV16,sources:ReadonlyMap<string,SourceHeadV16>){
  if(!/^[A-Za-z0-9_-]+$/.test(r.id)||!r.name.trim()||!r.method.trim()||!r.ingredients.length||!Object.prototype.hasOwnProperty.call(factors,r.portionKind))throw Error('V16_RECIPE_METADATA');
  const servings=minor(r.baseServings,true);
  const bound=r.ingredients.map(i=>{
    const s=sources.get(i.sourceKey);if(!s||s.state!==i.state||!i.name.trim())throw Error('V16_SOURCE_STATE');
    return {i,s,g:minor(i.grams,true)};
  });
  // Source compiler's reference nutrition is round(sum of unrounded
  // contributions / declared servings), independently recomputed here.
  const reference=nutrition(axes.map(k=>divide(bound.reduce((a,b)=>a+minor(b.s.per100[k])*b.g,0n),servings*100n)));
  if(axes.some(k=>reference[k]!==r.nutrition[k]))throw Error('V16_REFERENCE_NUTRITION_MISMATCH');
  const recipeId=draftUuid('potok-staging-recipe-id-v16',r.id);
  const evidenceDigest=hash({recipe:r,heads:bound.map(b=>b.s)});
  function snapshot(selected: number|null): GraphRecipeSnapshotV1 {
    const revision=draftUuid('potok-staging-recipe-revision-v16',{recipeId,evidenceDigest,selected});
    const ingredients=bound.map((b,index)=>{
      // Store actual edible input grams, rounded once at established graph
      // precision. Never approximate 10/12 as 0.833 servings. Recalculate
      // nutrition from the stored grams, not from already rounded pilot totals.
      const grams=selected===null?b.g:divide(b.g*BigInt(selected)*1000n,servings*12n);
      if(grams===0n)throw Error('V16_PORTION_ZERO');
      const identity=b.s.identity.kind==='canonical_food'
        ?{kind:'canonical_food' as const,canonicalFoodId:b.s.identity.canonicalFoodId}
        :{kind:'approved_non_food' as const,componentDefinitionId:b.s.identity.componentDefinitionId};
      return {componentId:draftUuid('potok-staging-recipe-component-v16',{revision,index}),recipeRevisionId:revision,
        identity,displayNameSnapshot:b.i.name,state:b.i.state,quantity:{amount:decimal(grams),unit:'g' as const},
        normalizedGrams:decimal(grams),normalizationEvidenceRef:null,scaling:{mode:'continuous' as const},sortOrder:index,
        nutrition:nutrition(axes.map(k=>divide(minor(b.s.per100[k])*grams,100000n)))};
    });
    return decodeGraphRecipeSnapshotV1({recipeId,recipeRevisionId:revision,displayNameSnapshot:r.name,
      baseYield:{servings:selected===null?r.baseServings:'1.000',servingLabel:'порция',totalYieldGrams:null},
      fullRecipeNutrition:sum(ingredients),ingredients});
  }
  const wholeRecipe=snapshot(null);
  const options=factors[r.portionKind].map(twelfths=>{
    const portion=snapshot(twelfths);
    const delta=Object.fromEntries(axes.map(k=>[k,(minor(portion.fullRecipeNutrition[k])*12n-minor(reference[k])*BigInt(twelfths)).toString()]));
    // Exact signed delta in 1/12000 units, not an adjustment hidden from the user.
    // These are prospective selected-portion snapshots; old saved pilot weeks
    // are not rewritten. Activation must revalidate targets against these totals.
    return {twelfths,portionRevisionId:draftUuid('potok-staging-portion-revision-v16',{recipeId,revision:portion.recipeRevisionId,twelfths}),
      snapshot:portion,deltaFromReference12000:delta};
  });
  return {referenceId:r.id,recipeId,wholeRecipe,method:r.method,sourceEvidenceDigest:evidenceDigest,
    sourceBindings:bound.map((b,index)=>({sortOrder:index,...b.s})),options,reference,
    state:'DRAFT_NOT_PUBLISHED' as const,mayActivate:false,createsDiaryFact:false,physicalYieldConfirmed:false};
}
/** Pin the independently obtained read-back bytes, then compile a draft. The
 * caller must separately authenticate and verify review heads in Staging. */
export function prepareStagingRecipeDiaryDraftV16(recipes:readonly ReferenceRecipeInputV16[],headsRaw:string,headsPin:string){
  const sources=sourceMap(headsRaw,headsPin);const seen=new Set<string>();
  if(!Array.isArray(recipes)||!recipes.length||recipes.length>512)throw Error('V16_RECIPE_COUNT');
  const entries=recipes.map(r=>{if(seen.has(r.id))throw Error('V16_DUPLICATE_RECIPE');seen.add(r.id);return compileRecipe(r,sources);});
  return {contract:stagingRecipeDiaryDraftContractV16,stageOnly:true,publication:false,mayActivate:false,createsDiaryFact:false,
    sourceReadbackPin:headsPin,entries,digest:hash(entries)} as const;
}

/** A weighed standalone food is not manufactured into a recipe merely to
 * make the diary accept it. Its actual canonical source and grams are retained. */
export function prepareStagingStandaloneFoodDraftV16(sourceKey:string,grams:string,expected:GraphNutritionV1,headsRaw:string,headsPin:string){
  const source=sourceMap(headsRaw,headsPin).get(sourceKey);
  if(!source||source.identity.kind!=='canonical_food')throw Error('V16_STANDALONE_IDENTITY');
  const g=minor(grams,true);
  const values=nutrition(axes.map(k=>divide(minor(source.per100[k])*g,100000n)));
  if(axes.some(k=>values[k]!==expected[k]))throw Error('V16_STANDALONE_NUTRITION_MISMATCH');
  return {state:'DRAFT_NOT_PUBLISHED',kind:'canonical_food',source,grams,nutrition:values,mayActivate:false,createsDiaryFact:false} as const;
}
