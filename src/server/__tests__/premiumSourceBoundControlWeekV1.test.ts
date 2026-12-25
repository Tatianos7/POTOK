/** Exact-source pilot, disposable only. Real nutrient data, synthetic test identities,
 * synthetic slot targets and evidence; never a source of runtime approvals. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fullFixture,check,id,useRecipe,resignEntry,fixtureWeekValidationInput} from '../../utils/__tests__/trustedGeneratedWeekFixturesV1';
import {scalePremiumRecipeCollectionV1,type GraphNutritionV1,type GraphRecipeSnapshotV1} from '../../utils/adaptiveNutritionGraphV1';
import {validateWeekSnapshotRawV2} from '../../utils/adaptiveNutritionMealBalanceV1';
import {createGenerationDayOptionsV1,createStagingExactGenerationDiagnosticV1} from '../generationDayOptionsV1';
import {enumerateExactDayFeasibilityV1} from '../generationExactDayFeasibilityV1';
import {findExactWeekFeasibilityV1} from '../generationExactWeekFeasibilityV1';
import {generationStagingUntimedWeekCheckContractV1,inspectStagingUntimedWeekRawV1} from '../generationStagingUntimedWeekCheckV1';
import {generationMenuCandidateSourceContractV1} from '../generationMenuCandidatesV1';
const read=async(name:string)=>JSON.parse(await readFile(new URL('../../../docs/premium/drafts/starter-catalog/'+name,import.meta.url),'utf8'));
const originalPacket=await read('control-1703-source-bound-week-v1.json');
const packet=await read('control-1703-source-bound-week-v2.json');
const manifest=await read('staging-publication/dinner-successor-manifest.json');
const axes=['calories','protein','fat','carbs','fiber'] as const;
const mealTypes=['breakfast','lunch','dinner','snack'] as const;
const sourceByKey=new Map<string,any>(packet.sources.map((x:any)=>[x.key,x]));
const recipeById=new Map<string,any>(packet.recipes.map((x:any)=>[x.id,x]));
const sha=(x:Uint8Array)=>createHash('sha256').update(x).digest('hex');
const micro=(x:unknown):bigint=>{
 assert.equal(typeof x,'string');
 assert.match(x as string,/^\d+(?:\.\d{1,6})?$/);
 const [a,b='']=(x as string).split('.');
 return BigInt(a)*1000000n+BigInt(b.padEnd(6,'0'));
};
const fmt6=(n:bigint)=>`${n/1000000n}.${String(n%1000000n).padStart(6,'0')}`;
const milli=(n:bigint)=> (n+500n)/1000n;
const fmt3=(n:bigint)=>`${n/1000n}.${String(n%1000n).padStart(3,'0')}`;
const existing=(r:any)=>manifest.entries.find((e:any)=>e.recipeId===r.existingManifestEntryIdentity.recipeId);
function compute(recipe:any){
 if(recipe.sourceAlreadyPublishedStage){
  const e=existing(recipe);
  assert.ok(e);
  for(const [k,v] of Object.entries(recipe.existingManifestEntryIdentity))assert.equal(e[k],v);
  assert.equal(e.recipeSnapshot.baseYield.totalYieldGrams,null);
  assert.equal(e.portionRules.assignedServingsMinimum,'1.000');
  assert.equal(e.portionRules.assignedServingsMaximum,'1.000');
  const servings=BigInt(+e.recipeSnapshot.baseYield.servings);
  return Object.fromEntries(axes.map(k=>[k,micro(e.recipeSnapshot.fullRecipeNutrition[k])/servings]));
 }
 assert.ok(recipe.ingredientInputs?.length);
 return Object.fromEntries(axes.map(k=>[k,recipe.ingredientInputs.reduce((sum:bigint,i:any)=>{
  assert.ok(Number.isInteger(i.grams)&&i.grams>0);
  const x=sourceByKey.get(i.key);assert.ok(x);
  const v=micro(x.chosenPer100g[k])*BigInt(i.grams);
  assert.equal(v%100n,0n);
  return sum+v/100n;
 },0n)]));
}
function assertNotPublished(p:any){
 assert.equal(p.runtimePublishable,false);assert.equal(p.mayActivate,false);assert.equal(p.createsDiaryFact,false);
 assert.equal(p.policyScope.slotDistributionPolicyApproved,false);
 assert.equal(p.policyScope.clinicalRestrictionSupportProven,false);
 for(const x of p.sources){assert.equal(x.sourceApprovalIssuedByThisPacket,false);assert.equal(x.allergenClearance,false);}
 for(const r of p.recipes){assert.equal(r.runtimePublishableByThisPacket,false);assert.equal(r.reviewedHere,false);}
}
function checkTotals(p:any){
 assertNotPublished(p);
 const freq=new Map(), families=new Map(), repeats=new Map(), occur=new Map<string,number[]>();
 assert.equal(p.status,'OFFLINE_SOURCE_BOUND_NOT_RUNTIME_PUBLICATION');
 assert.equal(p.days.length,7);
 for(const [idx,d] of p.days.entries()){
  assert.equal(d.day,idx+1);
  assert.deepEqual(Object.keys(d.slots),mealTypes);
  assert.equal(new Set(Object.values(d.slots)).size,4);
  const day=Object.fromEntries(axes.map(k=>[k,0n])) as Record<typeof axes[number],bigint>;
  for(const type of mealTypes){
   const rec=recipeById.get(d.slots[type]);assert.ok(rec);
   assert.ok(rec.mealTypes.includes(type));
   assert.equal(rec.runtimePublishableByThisPacket,false);
   const v=compute(rec);
   for(const k of axes){
    assert.equal(fmt6(v[k]),rec.rawReferenceNutrition[k]);
    day[k]+=v[k];
   }
   for(const [map,key] of [[freq,rec.id],[families,rec.dominantFamily],[repeats,rec.repeatFamily]] as const)map.set(key,(map.get(key)??0)+1);
   const days=occur.get(rec.id)??[];days.push(idx);occur.set(rec.id,days);
  }
  for(const k of axes)assert.equal(fmt6(day[k]),d.nutrition[k]);
  for(const k of axes.slice(0,4)){
   const [lo,hi]=p.policyScope.dailyBounds[k];
   assert.ok(day[k]>=micro(String(lo))&&day[k]<=micro(String(hi)),`day ${idx+1} ${k}`);
  }
 }
 assert.equal(freq.size,17);
 for(const n of freq.values())assert.ok(n<=2);
 for(const n of repeats.values())assert.ok(n<=3);
 for(const n of families.values())assert.ok(n<=4);
 for(const days of occur.values())if(days.length===2)assert.equal(days[1],days[0]+1);
 assert.deepEqual(Object.fromEntries([...families].sort()),p.dominantFamilyCounts);
}
test('exact source records, current heads and all 7 days, 28 slots and family limits',()=>{
 assert.equal(packet.sourceArchive.sha256,'39df5c0516a7d343ffb043bb5542ab8c29f2c9998c93608e7fd3feca82ce1cef');
 assert.equal(packet.sourceArchive.abbrevSha256,'289acf4a3f1e019f318e46c5558944a77add116e985b9f31fe17637542c40777');
 assert.equal(packet.existingStageManifest.revision,manifest.manifestRevision);
 assert.equal(packet.existingStageManifest.digest,manifest.digest);
 assert.equal(packet.existingStageManifest.observedEntryCount,2);
 assert.equal(packet.sources.length,28);assert.equal(sourceByKey.size,28);
 assert.equal(packet.recipes.length,20);
 assert.ok(!packet.recipes.some((r:any)=>r.id.endsWith('s_almond_pear')));
 assert.ok(packet.recipes.some((r:any)=>r.id==='control_20261225_s_veg_egg'));
 const familyCounts=new Map<string,number>();
 for(const day of packet.days)for(const id of Object.values(day.slots)){const family=recipeById.get(id as string).repeatFamily;familyCounts.set(family,(familyCounts.get(family)??0)+1);}
 assert.equal(familyCounts.get('fruit_nut_snack'),3);
 const oldSimilarSnackCount=originalPacket.days.filter((d:any)=>/s_apple_almond|s_almond_pear|s_pear_almond/.test(d.slots.snack)).length;
 assert.equal(oldSimilarSnackCount,4,'previous pilot grouped similar snacks too narrowly');
 let headCount=0,unissued=0;
 for(const s of packet.sources){
  const l=s.sourceArchiveRecord.rawLine;
  assert.equal(sha(Buffer.from(l,'latin1')),s.sourceArchiveRecord.rawLineSha256);
  const c=l.split('^');assert.equal(c[0],'~'+s.ndb+'~');
  const v=s.sourceArchiveRecord.nutritionPer100g;
  for(const [k,i] of Object.entries({calories:3,protein:4,fat:5,totalCarbs:7,fiber:8})){assert.notEqual(c[i],'');assert.equal(micro(v[k]),micro(c[i]));}
  assert.equal(micro(v.carbs),micro(v.totalCarbs)-micro(v.fiber));
  assert.equal(s.sourceApprovalIssuedByThisPacket,false);
  assert.equal(s.allergenClearance,false);
  if(s.sourceStatus==='CURRENT_STAGE_EXACT_HEAD'){
   headCount++;const h=s.stageExactHead;
   assert.equal(h.shared,'true');assert.equal(h.food_state,s.state);
   for(const k of axes)assert.equal(micro(s.chosenPer100g[k]),micro(h.nutrients[k]));
   assert.equal(h.digest.length,64);assert.equal(h.canonical_digest.length,64);assert.equal(h.source_digest.length,64);
   assert.equal(s.legacyCoreIdentityCandidate.id,h.canonical_food_id);
  } else if(s.sourceStatus==='CURRENT_STAGE_NONFOOD_HEAD'){
   assert.equal(s.key,'water');assert.ok(s.nonfoodDefinition.nutritionRevision);
   for(const k of axes)assert.equal(micro(s.chosenPer100g[k]),0n);
  } else {
   unissued++;assert.equal(s.identityReviewRequired,true);
   assert.equal(s.stageExactHead,null);
   for(const k of axes)assert.equal(s.chosenPer100g[k],v[k]);
  }
 }
 assert.equal(headCount,6);assert.equal(unissued,21);
 assert.equal(sourceByKey.get('pepper').sourceArchiveRecord.nutritionPer100g.calories,'31.000000');
 assert.equal(sourceByKey.get('pepper').chosenPer100g.calories,'26.000000');
 assert.equal(sourceByKey.get('beef').legacyCoreIdentityCandidate,null);
 assert.equal(sourceByKey.get('beef').sourceStatus,'PRIMARY_RECORD_EXACT_CUT_IDENTITY_MISSING');
 for(const k of ['lentil','chickpea'])assert.equal(sourceByKey.get(k).state,'cooked');
 assert.equal(packet.runtimePublishable,false);assert.equal(packet.mayActivate,false);assert.equal(packet.createsDiaryFact,false);
 assert.equal(packet.policyScope.clinicalRestrictionSupportProven,false);
 assert.equal(packet.policyScope.slotDistributionPolicyApproved,false);
 assert.ok(packet.sources.every((s:any)=>!/йогурт|творог|хлеб/i.test(s.name)));
 for(const r of packet.recipes){
  assert.equal(r.measuredCookedYieldG,null);assert.equal(r.assignedServings,'1.000');
  if(!r.sourceAlreadyPublishedStage)for(const i of r.ingredientInputs){
   assert.equal(i.finishedGrams,null);
   if(i.key==='egg')assert.equal(i.grams,i.wholeEggCount*50);
   if(['lentil','chickpea'].includes(i.key)) assert.equal(i.quantityBasis,'COOKED_EDIBLE');
  }
 }
 checkTotals(packet);
});
test('tampered totals, wrong role, same-day duplicate and source approvals fail closed',()=>{
 const p=structuredClone(packet);p.days[0].nutrition.protein='0.000000';assert.throws(()=>checkTotals(p));
 const q=structuredClone(packet);q.days[0].slots.snack=q.days[0].slots.breakfast;assert.throws(()=>checkTotals(q));
 const approved=structuredClone(packet);approved.sources[0].sourceApprovalIssuedByThisPacket=true;assert.throws(()=>checkTotals(approved));
 const live=structuredClone(packet);live.runtimePublishable=true;assert.throws(()=>checkTotals(live));
 const w=structuredClone(packet);[w.days[0].slots.breakfast,w.days[0].slots.lunch]=[w.days[0].slots.lunch,w.days[0].slots.breakfast];assert.throws(()=>checkTotals(w));
});
function snapshot(recipe:any,index:number):GraphRecipeSnapshotV1{
 const base=60000+index*100;
 if(recipe.sourceAlreadyPublishedStage){
  const snap=structuredClone(existing(recipe).recipeSnapshot);
  snap.recipeId=id(base);snap.recipeRevisionId=id(base+1);
  snap.ingredients.forEach((c:any,j:number)=>{
   c.componentId=id(base+20+j);c.recipeRevisionId=snap.recipeRevisionId;
   // Do not reuse real catalog identities in a synthetic manifest.
   if(c.identity.kind==='canonical_food')c.identity.canonicalFoodId=id(80000+index*100+j);
   else c.identity.componentDefinitionId=id(90000);
  });
  return snap;
 }
 const ingredients=recipe.ingredientInputs.map((i:any,j:number)=>{
  const s=sourceByKey.get(i.key),g=BigInt(i.grams);
  const nutrition=Object.fromEntries(axes.map(k=>[k,fmt3(milli(micro(s.chosenPer100g[k])*g/100n))])) as unknown as GraphNutritionV1;
  return {componentId:id(base+20+j),recipeRevisionId:id(base+1),
   identity:i.key==='water'?{kind:'approved_non_food',componentDefinitionId:id(90000)}:{kind:'canonical_food',canonicalFoodId:id(81000+packet.sources.findIndex((x:any)=>x.key===i.key))},
   displayNameSnapshot:s.name,state:s.state,quantity:{amount:fmt3(g*1000n),unit:'g'},normalizedGrams:fmt3(g*1000n),
   normalizationEvidenceRef:null,scaling:i.key==='egg'?{mode:'discrete',increment:'50.000'}:{mode:'continuous'},
   nutrition,sortOrder:j};
 });
 const fullRecipeNutrition=Object.fromEntries(axes.map(k=>[k,fmt3(ingredients.reduce((sum:bigint,c:any)=>sum+micro(c.nutrition[k])/1000n,0n))])) as unknown as GraphNutritionV1;
 return {recipeId:id(base),recipeRevisionId:id(base+1),displayNameSnapshot:recipe.name,
   baseYield:{servings:'1.000',servingLabel:'порция',totalYieldGrams:null},fullRecipeNutrition,ingredients};
}
const snaps:GraphRecipeSnapshotV1[]=packet.recipes.map(snapshot);
test('real Graph portion scaler: rounded component sums keep all daily bounds, no cooked weight',()=>{
 for(const r of packet.recipes){const ix=packet.recipes.indexOf(r);const s=scalePremiumRecipeCollectionV1(snaps[ix],'1.000');
  assert.equal(snaps[ix].baseYield.totalYieldGrams,null);assert.equal(s.selectedServings,'1.000');
  for(const k of axes)assert.ok((micro(s.nutrition[k])-micro(r.rawReferenceNutrition[k]))<=5000n&&(micro(s.nutrition[k])-micro(r.rawReferenceNutrition[k]))>=-5000n);
 }
 for(const d of packet.days)for(const k of axes.slice(0,4)){
  const total=Object.values(d.slots).reduce((a:bigint,recipeId:any)=>a+micro(scalePremiumRecipeCollectionV1(snaps[packet.recipes.findIndex((x:any)=>x.id===recipeId)],'1.000').nutrition[k]),0n);
  const [lo,hi]=packet.policyScope.dailyBounds[k];assert.ok(total>=micro(String(lo))&&total<=micro(String(hi)));
 }
});
// These independent, deliberately broad test-only energy bands exercise the
// existing meal-distribution validator. They are NOT a published meal split,
// medical recommendation, or generator-approved policy. No ranges are derived
// from the selected meals. Daily macro bands remain exactly user-approved.
const independentSlotEnergy = [
 [25,30,35],[20,27,35],[20,28,35],[10,15,20],
] as const;
function independentBounds(slotIndex:number){
 const [lo,target,hi]=independentSlotEnergy[slotIndex];
 const fmt=(pct:number)=>fmt3(1703000n*BigInt(pct)/100n);
 return {
  minimum:{calories:fmt(lo),protein:'0.000',fat:'0.000',carbs:'0.000',fiber:'0.000'},
  target:{calories:fmt(target),protein:'0.000',fat:'0.000',carbs:'0.000',fiber:'0.000'},
  maximum:{calories:fmt(hi),protein:'159.500',fat:'71.500',carbs:'154.100',fiber:'100.000'},
 };
}
// Explicit culinary classification over reviewed source keys, not computed from
// names, macro quantities, or selected meal type. Test taxonomy only.
const testProteinKeys=new Set(['egg','chicken','turkey','beef','cod','chickpea','lentil']);
const testProduceKeys=new Set(['apple','pear','avocado','broccoli','cabbage','carrot','cucumber','mushroom','onion','pepper','potato','tomato','zucchini']);
function recipeKeys(r:any):string[]{
 if(!r.sourceAlreadyPublishedStage)return r.ingredientInputs.map((i:any)=>i.key);
 const e=existing(r);
 const names=e.recipeSnapshot.ingredients.map((i:any)=>i.displayNameSnapshot);
 if(r.id==='control_20261225_stage_chicken'){
  assert.deepEqual(names,['Грудка куриная без кожи','Булгур medium/coarse','Кабачок с кожицей','Масло оливковое','Вода']);
  return ['chicken','bulgur','zucchini','oil','water'];
 }
 assert.equal(r.id,'control_20261225_stage_beef');
 assert.deepEqual(names,['Говяжий фарш 15%','Морковь','Масло оливковое','Соль']);
 return ['beef','carrot','oil','salt'];
}
async function controlFixture(milkExcluded=false,independent?:{recipes:any[];days:{slots:Record<string,string>}[];specialty:Set<string>;fullPool?:boolean}){
 const localRecipes=independent?.recipes??packet.recipes;
 const localDays=independent?.days??packet.days;
 const localSnaps:GraphRecipeSnapshotV1[]=independent?localRecipes.map(snapshot):snaps;
 return fullFixture(s=>{
  const seed=structuredClone(s.context.manifest.entries[0]);
  if(milkExcluded)s.context.safety.declaredAllergenCodes=['milk'];
  s.context.manifest.entries=localRecipes.map((r:any,j:number)=>{
   const snap=localSnaps[j],base=60000+j*100;
   const canonicalIds=snap.ingredients.flatMap(i=>i.identity.kind==='canonical_food'?[i.identity.canonicalFoodId]:[]).sort();
   return {...seed,recipeId:snap.recipeId,recipeRevisionId:snap.recipeRevisionId,portionRevisionId:id(base+2),eligibilityRevisionId:id(base+3),
    publicationRevision:id(base+4),canonicalEvidenceRevision:id(base+5),nutritionEvidenceRevision:id(base+6),allergenEvidenceRevision:id(base+7),dietaryEvidenceRevision:id(base+8),
    ingredientIds:[...new Set(canonicalIds)],allowedMealTypes:r.mealTypes,
    repeatFamily:r.repeatFamily,dominantIngredientFamily:r.dominantFamily,
    ...(independent?{audience:'STAGING_UNRESTRICTED_ONLY' as const,specialty:independent.specialty.has(r.id),expensive:false,accessibility:independent.specialty.has(r.id)?'SPECIALTY_PRODUCT_REQUIRED':'COMMON_RU_RETAIL'}:{}),
    portionRules:{mode:'HYBRID',assignedServingsMinimum:'1.000',assignedServingsMaximum:'1.000',assignedServingsIncrement:'1.000',
     componentIncrements:snap.ingredients.flatMap(i=>i.scaling.mode==='discrete'?[{componentId:i.componentId,increment:i.scaling.increment}]:[])},
    recipeSnapshot:snap};
  });
  const targets={calories:[1653,1703,1753],protein:[130.5,145,159.5],fat:[58.5,65,71.5],carbs:[113.9,134,154.1]} as const;
  for(const k of ['calories','protein','fat','carbs'] as const){
   const [lo,t,hi]=targets[k];s.context.input.goalNutritionTarget[k]={min:lo.toFixed(3),target:t.toFixed(3),max:hi.toFixed(3)};
  }
  s.context.input.goalNutritionTarget.fiber=null;
  s.composition.policy.patterns=[{patternId:'synthetic_control_complete',allowedMealTypes:[...mealTypes],roles:['MAIN_COMPONENT']}];
  for(const [dayIndex,dist] of s.evidence.distributionPolicy.days.entries()){
   for(const [slotIndex,slot] of dist.requiredSlots.entries()){
    const ordinal=dayIndex*4+slotIndex,mealType=mealTypes[slotIndex];
    const ix=localRecipes.findIndex((r:any)=>r.id===localDays[dayIndex].slots[mealType]);
    assert.ok(ix>=0);
    useRecipe(s,ordinal,ix);
    slot.mealType=mealType;
    const c=s.evidence.components[ordinal];
    const keys=independent?recipeKeys(localRecipes[ix]):null;
    c.proteinSource=keys?keys.some(k=>testProteinKeys.has(k)):mealType!=='snack';
    c.produceSource=keys?keys.some(k=>testProduceKeys.has(k)):true;
    const n=scalePremiumRecipeCollectionV1(localSnaps[ix],'1.000').nutrition;
    const bound=independent?independentBounds(slotIndex):{minimum:{...n},target:{...n},maximum:{...n}};
    dist.nutritionBounds[slotIndex].bounds=bound;
    dist.distributionBounds[slotIndex].bounds=structuredClone(bound);
    dist.requirements[slotIndex].proteinSourceRequired=mealType!=='snack';
    dist.requirements[slotIndex].produceRequired=!!independent; // synthetic distribution only
   }
  }
  if(independent?.fullPool){
    // Retain original selected candidates first for the fixture's seed plan;
    // add each eligible ordinary recipe to each slot with a unique binding.
    for(const [dayIndex,dist] of s.evidence.distributionPolicy.days.entries()){
      for(const [slotIndex,slot] of dist.requiredSlots.entries()){
        const seedIndex=dayIndex*4+slotIndex;
        const seedComponent=s.evidence.components[seedIndex];
        for(const [recipeIndex,recipe] of localRecipes.entries()){
          const e=s.context.manifest.entries[recipeIndex];
          if(seedComponent.recipeId===e.recipeId||!recipe.mealTypes.includes(slot.mealType)||independent.specialty.has(recipe.id))continue;
          const keys=recipeKeys(recipe);
          const copy=structuredClone(seedComponent);
          copy.mealComponentId=id(100000+seedIndex*100+recipeIndex);
          copy.proteinSource=keys.some(k=>testProteinKeys.has(k));
          copy.produceSource=keys.some(k=>testProduceKeys.has(k));
          s.evidence.components.push(copy);
          useRecipe(s,s.evidence.components.length-1,recipeIndex);
        }
      }
    }
    s.evidence.components.sort((a,b)=>a.slotId<b.slotId?-1:a.slotId>b.slotId?1:a.mealComponentId<b.mealComponentId?-1:a.mealComponentId>b.mealComponentId?1:0);
  }
 },4,'PINNED');
}
test('actual seven-day trusted validator and day/week generator on synthetic exact-source fixture',async()=>{
 const f=await controlFixture();
 const validated=await check(f);
 assert.equal(validated.status,'ACCEPTED',JSON.stringify(validated));
 const request=f.context.input.operation.requestId;
 const sourceRaw=JSON.stringify({contract:generationMenuCandidateSourceContractV1,requestOperationId:request,contextRaw:f.contextRaw,policiesRaw:f.policiesRaw,goalProfile:'MAINTENANCE',
  slotRevisions:f.plan.graph.days.flatMap(d=>d.slots.map(s=>({slotId:s.slotId,mealSnapshotRevision:s.mealSnapshotRevision})))});
 const generator=createGenerationDayOptionsV1({async loadPreparationRaw(){return sourceRaw;}},{async loadMealWarningRaw(r,slot,digest){assert.equal(r,request);return JSON.stringify(resignEntry({...f.set.entries[0],slotId:slot,mealSnapshotDigest:digest}));}});
 const result=await generator.generate(request);
 assert.equal(result.status,'FEASIBLE_PROPOSAL',JSON.stringify(result));
 assert.equal(result.days.length,7);assert.ok(result.days.every(d=>d.feasible>=1));
 // The legacy/general audience is intentionally not admissible to the Stage-only mode.
 await assert.rejects(createStagingExactGenerationDiagnosticV1({async loadPreparationRaw(){return sourceRaw;}},
    {async loadMealWarningRaw(){throw Error('must not fetch warnings for nonstage scope');}},f.context.manifest.digest).generate(request),
    /STAGING_EXACT_MANIFEST_SCOPE_MISMATCH/);
 assert.equal(packet.runtimePublishable,false);assert.equal(packet.policyScope.slotDistributionPolicyApproved,false);
});

test('declared milk allergy remains blocked; absence of ingredient milk is not allergy clearance',async()=>{
 const f=await controlFixture(true),request=f.context.input.operation.requestId;
 const sourceRaw=JSON.stringify({contract:generationMenuCandidateSourceContractV1,requestOperationId:request,contextRaw:f.contextRaw,policiesRaw:f.policiesRaw,goalProfile:'MAINTENANCE',
  slotRevisions:f.plan.graph.days.flatMap(d=>d.slots.map(s=>({slotId:s.slotId,mealSnapshotRevision:s.mealSnapshotRevision})))});
 let calls=0;
 const generator=createGenerationDayOptionsV1({async loadPreparationRaw(){return sourceRaw;}},{async loadMealWarningRaw(){calls++;throw Error('must_not_read_warning_for_blocked_request');}});
 const result=await generator.generate(request);
 assert.equal(result.status,'BLOCKED_FOOD_RESTRICTIONS');assert.equal(calls,0);
});

const ordinaryPacket=await read('control-1703-ordinary-week-v3.json');
test('ordinary fallback reference rejects the specialty-dependent V2 witness and proves a seven-day source-bound alternative',()=>{
 const p=ordinaryPacket;
 assert.equal(p.state,'OFFLINE_SOURCE_BOUND_NOT_RUNTIME_PUBLICATION');
 assert.equal(p.scope,'STAGING_UNRESTRICTED_ONLY');
 for(const k of ['runtimePublishable','mayActivate','createsDiaryFact','retailAvailabilityProven','ordinaryProofPublished'])assert.equal(p[k],false);
 const specialty=new Set<string>(p.priorStageRecipeSpecialtyIds);
 const oldSpecialty=packet.days.flatMap((d:any)=>Object.values(d.slots)).filter((id:any)=>specialty.has(id)).length;
 assert.equal(oldSpecialty,4);assert.equal(p.priorV2WitnessSpecialtyMeals,oldSpecialty);
 assert.equal(p.newRecipes.length,4); assert.equal(p.days.length,7);
 const all=[...packet.recipes,...p.newRecipes];
 const by=new Map<string,any>(all.map((r:any)=>[r.id,r]));
 const counts=new Map<string,number>(), repeat=new Map<string,number>(), dominant=new Map<string,number>(), daysByRecipe=new Map<string,number[]>();
 let added=0;
 for(const r of p.newRecipes){
   assert.equal(r.runtimePublishableByThisPacket,false);assert.equal(r.reviewedHere,false);
   assert.equal(r.testFixtureClassification,'ORDINARY_CANDIDATE_UNCONFIRMED_RETAIL');
   assert.equal(r.measuredCookedYieldG,null);assert.equal(r.assignedServings,'1.000');
   assert.ok(r.steps.length>=3);
   for(const i of r.ingredientInputs){assert.ok(sourceByKey.has(i.key));assert.ok(Number.isInteger(i.grams)&&i.grams>0);assert.equal(i.finishedGrams,null);}
 }
 for(const [index,d] of p.days.entries()){
  assert.equal(d.day,index+1);assert.deepEqual(Object.keys(d.slots),mealTypes);
  assert.equal(new Set(Object.values(d.slots)).size,4);
  const day=Object.fromEntries(axes.map(k=>[k,0n])) as Record<typeof axes[number],bigint>;
  for(const [type,rawId] of Object.entries(d.slots)){
   const id=String(rawId),r=by.get(id);assert.ok(r);assert.ok(r.mealTypes.includes(type));assert.ok(!specialty.has(id));
   if(p.newRecipes.some((x:any)=>x.id===id))added++;
   const scaled=scalePremiumRecipeCollectionV1(snapshot(r,all.indexOf(r)),'1.000');
   for(const key of axes)day[key]+=micro(scaled.nutrition[key]);
   for(const [map,key] of [[counts,id],[repeat,r.repeatFamily],[dominant,r.dominantFamily]] as const)map.set(key,(map.get(key)??0)+1);
   const used=daysByRecipe.get(id)??[];used.push(index);daysByRecipe.set(id,used);
  }
  for(const k of axes.slice(0,4)){
   assert.equal(micro(d.nutritionRounded[k]),day[k],`rounded day ${index+1} ${k}`);
   const [lo,hi]=packet.policyScope.dailyBounds[k];assert.ok(day[k]>=micro(String(lo))&&day[k]<=micro(String(hi)));
  }
 }
 assert.equal(added,4);assert.equal(p.newRecipeOccurrences,added);assert.equal(p.specialtyMeals,0);assert.equal(p.expensiveMeals,0);
 for(const n of counts.values())assert.ok(n<=2);for(const n of repeat.values())assert.ok(n<=3);for(const n of dominant.values())assert.ok(n<=4);
 for(const days of daysByRecipe.values())if(days.length===2)assert.equal(days[1],days[0]+1);
});

test('computed ordinary menu passes independently fixed distribution bounds and real full V2 validation',async()=>{
 const recipes=[...packet.recipes,...ordinaryPacket.newRecipes];
 const specialty=new Set<string>(ordinaryPacket.priorStageRecipeSpecialtyIds);
 const pools=mealTypes.map((type,index)=>recipes.filter(r=>r.mealTypes.includes(type)&&!specialty.has(r.id))
  .map(r=>({r,nutrition:scalePremiumRecipeCollectionV1(snapshot(r,recipes.indexOf(r)),'1.000').nutrition,recipeRevisions:[r.id]}))
  .filter(option=>{
   const range=independentBounds(index),keys=recipeKeys(option.r);
   return micro(option.nutrition.calories)>=micro(range.minimum.calories)&&micro(option.nutrition.calories)<=micro(range.maximum.calories)
    &&keys.some(k=>testProduceKeys.has(k))&&(index===3||keys.some(k=>testProteinKeys.has(k)));
  }));
 assert.ok(pools.every(pool=>pool.length>1),'independent policy must not select a single preset recipe');
 const b=(min:string,target:string,max:string)=>({min,target,max});
 const goal={calories:b('1653.000','1703.000','1753.000'),protein:b('130.500','145.000','159.500'),fat:b('58.500','65.000','71.500'),carbs:b('113.900','134.000','154.100'),fiber:null};
 const options=enumerateExactDayFeasibilityV1(pools,goal,{maxNodes:100000,maxMatches:16384});
 assert.equal(options.status,'COMPLETE');if(options.status!=='COMPLETE')throw Error('incomplete test');
 assert.ok(options.matches.length>16);
 const dayFacts=options.matches.map(ix=>({meals:ix.map((option,i)=>{
  const r=pools[i][option].r;return {recipes:[{recipeRevision:r.id,repeatFamily:r.repeatFamily,dominantIngredientFamily:r.dominantFamily}],specialty:false,expensive:false};
 })}));
 const result=findExactWeekFeasibilityV1(Array.from({length:7},()=>dayFacts),{ordinaryOnly:true,maxAttempts:2000000,maxLookaheadChecks:20000000});
 assert.equal(result.status,'WITNESS_IN_PROVIDED_POOL');if(result.status!=='WITNESS_IN_PROVIDED_POOL')throw Error('no test witness');
 const days=result.optionIndexes.map(i=>({slots:Object.fromEntries(options.matches[i].map((o,j)=>[mealTypes[j],pools[j][o].r.id]))}));
 const f=await controlFixture(false,{recipes,days,specialty});
 const validated=await check(f);assert.equal(validated.status,'ACCEPTED',JSON.stringify(validated));
 for(const day of f.evidence.distributionPolicy.days)for(const [i,slot] of day.nutritionBounds.entries())assert.deepEqual(slot.bounds,independentBounds(i));
 assert.equal(f.plan.graph.days.flatMap(d=>d.slots).length,28);
 // The owner's approved first technical check does not evaluate preparation time.
 // All other warning flags remain explicit synthetic fixture inputs, and the original
 // structural/nutrition policy is unchanged. No durable acceptance receipt is issued.
 const untimed=JSON.parse(JSON.stringify(fixtureWeekValidationInput(f)));
 for(const day of untimed.days)for(const slot of day.meals)slot.validationInput.warningSignals.longPreparationBurden=null;
 const checkRaw=JSON.stringify({contract:generationStagingUntimedWeekCheckContractV1,scope:'STAGING_DIAGNOSTIC_ONLY',preparationTimeAssessment:'NOT_EVALUATED',weekRaw:JSON.stringify(untimed)});
 const timingCheck=await inspectStagingUntimedWeekRawV1(checkRaw,JSON.stringify(f.context.manifest),f.context.manifest.digest);
 assert.equal(timingCheck.status,'STAGING_CHECK_PASSED');assert.equal(timingCheck.unassessedSlots,28);
 assert.equal(timingCheck.preparationTimeAssessment,'NOT_EVALUATED');assert.equal(timingCheck.mayActivate,false);assert.equal(timingCheck.admittedWarningEvidence,false);
 // A stricter meal cap is respected, never silently expanded to fit the dish.
 const invalid=structuredClone(fixtureWeekValidationInput(f));
 const slot=invalid.days[0].meals[0],bound=slot.validationInput.nutritionBounds;
 const tampered={minimum:{...bound.minimum,calories:'100.000'},target:{...bound.target,calories:'150.000'},maximum:{...bound.maximum,calories:'200.000'}};
 Object.assign(slot.validationInput,{nutritionBounds:tampered});
 Object.assign(invalid.days[0].distributionBounds[0],{bounds:tampered});
 const rejected=await validateWeekSnapshotRawV2(JSON.stringify(invalid),JSON.stringify(f.context.manifest));
 assert.ok(!['VALID','VALID_WITH_WARNINGS'].includes(rejected.status));
 console.log('Independent synthetic meal-distribution policy:',options.matches.length,'feasible days; full V2 week accepted');
});


test('Stage exact diagnostic uses normal candidate preparation, complete warnings and full V2 week validation',async()=>{
 const recipes=[...packet.recipes,...ordinaryPacket.newRecipes];
 const specialty=new Set<string>(ordinaryPacket.priorStageRecipeSpecialtyIds);
 const f=await controlFixture(false,{recipes,days:ordinaryPacket.days,specialty,fullPool:true});
 const request=f.context.input.operation.requestId;
 const sourceRaw=JSON.stringify({contract:generationMenuCandidateSourceContractV1,requestOperationId:request,contextRaw:f.contextRaw,policiesRaw:f.policiesRaw,goalProfile:'MAINTENANCE',
  slotRevisions:f.plan.graph.days.flatMap(d=>d.slots.map(s=>({slotId:s.slotId,mealSnapshotRevision:s.mealSnapshotRevision})))});
 const source={async loadPreparationRaw(){return sourceRaw;}};
 // Synthetic test warnings ONLY; never admitted to a server.
 const warningPort={async loadMealWarningRaw(r:string,slot:string,digest:string){
   assert.equal(r,request);return JSON.stringify(resignEntry({...f.set.entries[0],slotId:slot,mealSnapshotDigest:digest}));}};
 const legacy=await createGenerationDayOptionsV1(source,warningPort).generate(request);
 assert.equal(legacy.status,'DAY_SEARCH_LIMIT_REACHED');
 const missing=await createStagingExactGenerationDiagnosticV1(source,{async loadMealWarningRaw(){return null;}},f.context.manifest.digest).generate(request);
 assert.equal(missing.status,'BLOCKED_WARNING_EVIDENCE');
 await assert.rejects(createStagingExactGenerationDiagnosticV1(source,warningPort,'e'.repeat(64)).generate(request),/STAGING_EXACT_MANIFEST_SCOPE_MISMATCH/);
 const limited=await createStagingExactGenerationDiagnosticV1(source,warningPort,f.context.manifest.digest)
   .generate(request,'{"maxDayEvaluations":1,"maxWeekEvaluations":1}');
 assert.equal(limited.status,'DAY_SEARCH_LIMIT_REACHED');assert.equal('weekRaw' in limited,false);
 const result=await createStagingExactGenerationDiagnosticV1(source,warningPort,f.context.manifest.digest).generate(request);
 assert.equal(result.status,'STAGING_DIAGNOSTIC_WITNESS',JSON.stringify(result));
 if(result.status!=='STAGING_DIAGNOSTIC_WITNESS')throw Error('missing exact witness');
 assert.ok(result.days.every(d=>d.feasible>16));
 assert.equal(result.mayActivate,false);assert.equal(result.mayPersist,false);assert.equal(result.optimalityProven,false);
 assert.equal('selectionReceiptRaw' in result,false);
 const week=JSON.parse(result.weekRaw);
 assert.equal(week.days.length,7);assert.equal(week.days.flatMap((d:any)=>d.meals).length,28);
 const checked=await validateWeekSnapshotRawV2(result.weekRaw,JSON.stringify(f.context.manifest));
 assert.ok(['VALID','VALID_WITH_WARNINGS'].includes(checked.status));
});
