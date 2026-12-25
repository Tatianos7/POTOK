/** Offline preflight against an independently pinned, published Stage catalogue.
 * Synthetic account/slots/warnings only; never imports credentials, connects to
 * a database, admits evidence, publishes a policy or saves a user's plan. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {decodeAdaptiveNutritionCandidateManifestV2,stagingUnrestrictedAudience} from '../../src/utils/adaptiveNutritionAuthoritiesV1';
import {assertRawJsonWithoutDuplicateKeysV1} from '../../src/utils/adaptiveNutritionWireV1';
import {scalePremiumRecipeCollectionV1} from '../../src/utils/adaptiveNutritionGraphV1';
import {fullFixture,check,useRecipe,id,resignEntry} from '../../src/utils/__tests__/trustedGeneratedWeekFixturesV1';
import {inspectGenerationRecipeFactsRawV1} from '../../src/server/generationRecipeFactsReadinessV1';
import {enumerateExactDayFeasibilityV1} from '../../src/server/generationExactDayFeasibilityV1';
import {findExactWeekFeasibilityV1} from '../../src/server/generationExactWeekFeasibilityV1';
import {createStagingExactGenerationDiagnosticV1} from '../../src/server/generationDayOptionsV1';
import {generationMenuCandidateSourceContractV1} from '../../src/server/generationMenuCandidatesV1';
import {validateWeekSnapshotRawV2} from '../../src/utils/adaptiveNutritionMealBalanceV1';
const args=process.argv.slice(2);
assert.equal(args.length,4,'manifest JSON, manifest digest, facts JSON, facts SHA256 required');
const [manifestPath,manifestPin,factsPath,factsPin]=args;
assert.match(manifestPin,/^[0-9a-f]{64}$/);assert.match(factsPin,/^[0-9a-f]{64}$/);
const manifestRaw=await readFile(manifestPath,'utf8'),factsRaw=await readFile(factsPath,'utf8');
assertRawJsonWithoutDuplicateKeysV1(manifestRaw);
const manifest=await decodeAdaptiveNutritionCandidateManifestV2(JSON.parse(manifestRaw));
assert.equal(manifest.digest,manifestPin);assert.ok(manifest.entries.length>0&&manifest.entries.every(e=>e.audience===stagingUnrestrictedAudience));
assert.equal(createHash('sha256').update(factsRaw).digest('hex'),factsPin);
const facts=await inspectGenerationRecipeFactsRawV1(manifestRaw,factsRaw,factsPin);
assert.equal(facts.recipesWithAllFoodFacts,manifest.entries.length);
const byRevision=new Map(facts.rows.map(r=>[r.recipeRevisionId,r]));
const types=['breakfast','lunch','dinner','snack'] as const;
// Independently fixed, owner-approved only for the test. Not a production policy.
const split=[[25,30,35],[20,27,35],[20,28,35],[10,15,20]] as const;
const range=(min:string,target:string,max:string)=>({min,target,max});
const goal={calories:range('1653.000','1703.000','1753.000'),protein:range('130.500','145.000','159.500'),fat:range('58.500','65.000','71.500'),carbs:range('113.900','134.000','154.100'),fiber:null};
const milli=(x:string)=>BigInt(x.replace('.',''));
const fmt=(n:bigint)=>`${n/1000n}.${String(n%1000n).padStart(3,'0')}`;
const bounds=(slot:number)=>{const [lo,t,hi]=split[slot];const percent=(p:number)=>fmt(milli(goal.calories.target)*BigInt(p)/100n);
 return {minimum:{calories:percent(lo),protein:'0.000',fat:'0.000',carbs:'0.000',fiber:'0.000'},target:{calories:percent(t),protein:'0.000',fat:'0.000',carbs:'0.000',fiber:'0.000'},maximum:{calories:percent(hi),protein:goal.protein.max,fat:goal.fat.max,carbs:goal.carbs.max,fiber:'100.000'}};};
const pools=types.map((type,slot)=>manifest.entries.map((entry,index)=>({entry,index,fact:byRevision.get(entry.recipeRevisionId)!})).filter(({entry,fact})=>
 entry.allowedMealTypes.includes(type)&&!entry.specialty&&!entry.expensive&&fact.produceSource===true&&(slot===3||fact.proteinSource===true))
 .map(row=>{assert.equal(row.entry.portionRules.assignedServingsMinimum,'1.000');assert.equal(row.entry.portionRules.assignedServingsMaximum,'1.000');return {...row,nutrition:scalePremiumRecipeCollectionV1(row.entry.recipeSnapshot,'1.000').nutrition,recipeRevisions:[row.entry.recipeRevisionId]};})
 .filter(row=>milli(row.nutrition.calories)>=milli(bounds(slot).minimum.calories)&&milli(row.nutrition.calories)<=milli(bounds(slot).maximum.calories)));
assert.ok(pools.every(p=>p.length>1),'nontrivial real catalogue pool required');
console.log('Pinned Stage catalogue / candidate pools',manifest.digest,manifest.entries.length,pools.map(p=>p.length));
const options=enumerateExactDayFeasibilityV1(pools,goal,{maxNodes:100000,maxMatches:16384});
assert.equal(options.status,'COMPLETE');if(options.status!=='COMPLETE')throw Error('day search incomplete');
const dayFacts=options.matches.map(ix=>({meals:ix.map((option,i)=>{const e=pools[i][option].entry;return {recipes:[{recipeRevision:e.recipeRevisionId,repeatFamily:e.repeatFamily,dominantIngredientFamily:e.dominantIngredientFamily}],specialty:e.specialty,expensive:e.expensive};})}));
const week=findExactWeekFeasibilityV1(Array.from({length:7},()=>dayFacts),{ordinaryOnly:true,maxAttempts:2000000,maxLookaheadChecks:20000000});
assert.equal(week.status,'WITNESS_IN_PROVIDED_POOL');if(week.status!=='WITNESS_IN_PROVIDED_POOL')throw Error('no exact witness');
const selected=week.optionIndexes.map(i=>options.matches[i].map((o,j)=>pools[j][o].index));
const f=await fullFixture(s=>{
 Object.assign(s.context.manifest,structuredClone(manifest));
 Object.assign(s.context.input.goalNutritionTarget,goal);
 s.composition.policy.patterns=[{patternId:'synthetic_control_complete',allowedMealTypes:[...types],roles:['MAIN_COMPONENT']}];
 for(const [d,day] of s.evidence.distributionPolicy.days.entries())for(const [j,slot] of day.requiredSlots.entries()){
  const ordinal=d*4+j,index=selected[d][j],entry=manifest.entries[index],fact=byRevision.get(entry.recipeRevisionId)!;
  useRecipe(s,ordinal,index);slot.mealType=types[j];
  const c=s.evidence.components[ordinal];c.proteinSource=fact.proteinSource===true;c.produceSource=fact.produceSource===true;
  day.nutritionBounds[j].bounds=bounds(j);day.distributionBounds[j].bounds=structuredClone(bounds(j));
  day.requirements[j].proteinSourceRequired=j!==3;day.requirements[j].produceRequired=true;
  // Retain every ordinary eligible alternative, binding exact recipe/portion evidence.
  for(const candidate of pools[j]){if(candidate.index===index)continue;
   const copy=structuredClone(c);copy.mealComponentId=id(100000+ordinal*100+candidate.index);
   copy.proteinSource=candidate.fact.proteinSource===true;copy.produceSource=candidate.fact.produceSource===true;
   s.evidence.components.push(copy);useRecipe(s,s.evidence.components.length-1,candidate.index);
  }
 }
 s.evidence.components.sort((a,b)=>a.slotId<b.slotId?-1:a.slotId>b.slotId?1:a.mealComponentId<b.mealComponentId?-1:a.mealComponentId>b.mealComponentId?1:0);
},4,'PINNED');
assert.equal(f.context.manifest.digest,manifestPin,'fixture must not replace real manifest identities');
const result=await check(f);assert.equal(result.status,'ACCEPTED',JSON.stringify(result));
const days=f.plan.graph.days;assert.equal(days.length,7);assert.equal(days.flatMap(d=>d.slots).length,28);
for(const day of days)for(const slot of day.slots)for(const component of slot.mealSnapshot.components)assert.ok(manifest.entries.some(e=>e.recipeRevisionId===component.recipe.recipeRevisionId));
console.log('PASS exact published Stage recipe identities / independent slot ranges / full trusted validator',options.matches.length,'feasible days; 7/7 28 slots');
console.log('Daily totals',days.map(d=>d.nutritionTotal));
const request=f.context.input.operation.requestId;
const preparationRaw=JSON.stringify({contract:generationMenuCandidateSourceContractV1,requestOperationId:request,contextRaw:f.contextRaw,policiesRaw:f.policiesRaw,goalProfile:'MAINTENANCE',
 slotRevisions:f.plan.graph.days.flatMap(d=>d.slots.map(slot=>({slotId:slot.slotId,mealSnapshotRevision:slot.mealSnapshotRevision})))});
const source={async loadPreparationRaw(){return preparationRaw;}};
// Intentionally synthetic warning records; never upload or admit these in Stage.
const warnings={async loadMealWarningRaw(r:string,slot:string,digest:string){assert.equal(r,request);return JSON.stringify(resignEntry({...f.set.entries[0],slotId:slot,mealSnapshotDigest:digest}));}};
const noSource=await createStagingExactGenerationDiagnosticV1(source,{async loadMealWarningRaw(){return null;}},manifestPin).generate(request);
assert.equal(noSource.status,'BLOCKED_WARNING_EVIDENCE');
const generated=await createStagingExactGenerationDiagnosticV1(source,warnings,manifestPin).generate(request);
assert.equal(generated.status,'STAGING_DIAGNOSTIC_WITNESS');if(generated.status!=='STAGING_DIAGNOSTIC_WITNESS')throw Error('normal candidate generator failed');
assert.equal(generated.mayPersist,false);assert.equal(generated.mayActivate,false);
const independentlyChecked=await validateWeekSnapshotRawV2(generated.weekRaw,manifestRaw);assert.ok(['VALID','VALID_WITH_WARNINGS'].includes(independentlyChecked.status));
const generatedWeek=JSON.parse(generated.weekRaw);assert.equal(generatedWeek.days.length,7);assert.equal(generatedWeek.days.flatMap((d:any)=>d.meals).length,28);
console.log('PASS actual candidate preparation and exact search with pinned real Stage recipe revisions; independently checked 28 slots');
console.log('SYNTHETIC ONLY: no runtime source admissions, no live request, no persistence; warnings are fixture data, not approved assessments');
