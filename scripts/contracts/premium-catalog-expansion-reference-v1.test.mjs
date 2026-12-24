import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {SOURCE_SHA,dayNutrition,fits,validateReferenceWeek,inspectCatalog} from './premium-catalog-expansion-reference-v1.mjs';

const root=new URL('../../docs/premium/drafts/starter-catalog/',import.meta.url);
const bytes=await readFile(new URL('expanded-1703-reference-review-v1.json',root));
const report=JSON.parse(bytes);
const queue=JSON.parse(await readFile(new URL('expanded-1703-source-review-queue-v1.json',root)));
const all=[...report.selectedPrior,...report.proposals];
const selected=all.filter(r=>report.selectedRecipeIds.includes(r.id));
const byId=new Map(all.map(r=>[r.id,r]));
const clone=x=>structuredClone(x);
const sha=x=>createHash('sha256').update(x).digest('hex');
const round=n=>Math.round(n*1000)/1000;

test('exact source lineage and reference boundary',()=>{
 assert.equal(report.source.sha256,SOURCE_SHA);
 assert.equal(report.original.recipes,132);assert.equal(report.original.ingredientRows,730);
 assert.equal(report.runtimePublishable,false);assert.equal(report.mayActivate,false);assert.equal(report.createsDiaryFact,false);
 assert.equal(queue.referenceReportSha256,sha(bytes));
 for(const r of all){assert.equal(r.runtimePublishable,false);assert.equal(r.sourceApproved,false);}
});
test('source byte drift rejected before use',async()=>assert.rejects(inspectCatalog(Buffer.from('{}')),/SOURCE_DIGEST_MISMATCH/));
test('existing candidate pool cannot cover a week at exact original portion',()=>{
 assert.equal(report.original.fixedOnePortionDistinctMainPairs,368940);
 assert.equal(report.original.qualifyingDayPairs,16);
 assert.deepEqual(report.original.commonRecipeIds,['beef_patties_roasted_carrot']);
 assert.equal(report.original.provenUpperBoundDays,2);
});
test('seven days reference math, four meal slots, 16 recipes, maximum two consecutive uses',()=>{
 assert.equal(selected.length,16);
 assert.deepEqual(validateReferenceWeek(report.week,selected),{days:7,uniqueRecipes:16,maxOccurrences:2,publishable:false});
 assert.equal(report.unpublishedSelectedCount,14);assert.equal(report.selectedNewProposalCount,7);
 for(const d of report.week.days){assert.ok(fits(dayNutrition(d.ids.map(id=>byId.get(id)))));}
});
test('a seventh day cannot be fabricated from six',()=>{
 const w=clone(report.week);w.days.pop();assert.throws(()=>validateReferenceWeek(w,selected),/REFERENCE_BOUNDARY/);
});
test('reject any promoted report or recipe',()=>{
 const w=clone(report.week);w.runtimePublishable=true;
 assert.throws(()=>validateReferenceWeek(w,selected),/REFERENCE_BOUNDARY/);
 const c=clone(selected);c[0].runtimePublishable=true;
 assert.throws(()=>validateReferenceWeek(report.week,c),/REFERENCE_BOUNDARY/);
});
test('reject diary fact, forged nutrition, missing recipe, and swapped meal role',()=>{
 let w=clone(report.week);w.createsDiaryFact=true;assert.throws(()=>validateReferenceWeek(w,selected),/REFERENCE_BOUNDARY/);
 w=clone(report.week);w.days[0].nutrition.protein+=1;assert.throws(()=>validateReferenceWeek(w,selected),/TARGET_OR_TOTAL_MISMATCH/);
 w=clone(report.week);w.days[0].ids[0]='unbound';assert.throws(()=>validateReferenceWeek(w,selected),/INVALID_DAY_BINDING/);
 w=clone(report.week);[w.days[0].ids[0],w.days[0].ids[1]]=[w.days[0].ids[1],w.days[0].ids[0]];
 assert.throws(()=>validateReferenceWeek(w,selected),/INVALID_REFERENCE_DAY/);
});
test('reject duplicates in a day, over-repeat and non-adjacent batch',()=>{
 let w=clone(report.week);w.days[0].ids[1]=w.days[0].ids[2];assert.throws(()=>validateReferenceWeek(w,selected),/INVALID_REFERENCE_DAY/);
 w=clone(report.week);w.days[6]={...clone(w.days[0]),day:7};
 assert.throws(()=>validateReferenceWeek(w,selected),/REPEAT_LIMIT_OR_BATCH_ADJACENCY/);
 w=clone(report.week);[w.days[1],w.days[2]]=[w.days[2],w.days[1]];w.days[1].day=2;w.days[2].day=3;
 assert.throws(()=>validateReferenceWeek(w,selected),/REPEAT_LIMIT_OR_BATCH_ADJACENCY/);
});
test('adjacent inclusive boundary and missing or non-numeric axes',()=>{
 assert.ok(fits({calories:1653,protein:130.5,fat:58.5,availableCarbs:113.9}));
 assert.ok(fits({calories:1753,protein:159.5,fat:71.5,availableCarbs:154.1}));
 assert.equal(fits({calories:1653,protein:130.499,fat:58.5,availableCarbs:113.9}),false);
 assert.throws(()=>fits({calories:1703,protein:undefined,fat:65,availableCarbs:134}),/INVALID_NUMERIC_REFERENCE/);
});
test('nine proposals use only source vectors and explicit edible input grams, no measured yield',()=>{
 assert.equal(report.proposals.length,9);
 for(const r of report.proposals){
  assert.equal(r.proposedServings,1);assert.equal(r.measuredYieldG,null);assert.equal(r.confirmedServings,null);
  assert.equal(r.allergenEvidenceReview,'NOT_REVIEWED');assert.equal(r.mayContain,'UNKNOWN');
  assert.equal(r.servingPolicy,'PROPOSED_INPUT_ONLY_NO_RUNTIME_SCALING');assert.ok(r.steps.length>=2);
  const keys=['calories','protein','fat','totalCarbs','fiber'], sums=Object.fromEntries(keys.map(k=>[k,0]));
  for(const i of r.ingredients){
   assert.ok(i.proposedEdibleInputGrams>0);assert.ok(i.sourceRow);assert.ok(i.sourceNote);assert.ok(i.state);
   assert.equal(i.nutritionRevision,null);assert.equal(i.sourceApproved,false);
   if(i.key==='egg'){assert.equal(i.wholeEggCount,2);assert.equal(i.proposedEdibleInputGrams,100);}
   for(const k of keys){assert.ok(Number.isFinite(i.referencePer100g[k]));sums[k]+=i.referencePer100g[k]*i.proposedEdibleInputGrams/100;}
  }
  for(const k of keys)assert.equal(r.nutrition[k],round(sums[k]));
  assert.equal(r.nutrition.availableCarbs,round(sums.totalCarbs-sums.fiber));
 }
});
test('source queue maps all unbound selected rows, never issues evidence',()=>{
 assert.equal(queue.rows.length,68);assert.equal(queue.candidateExactNumericMatchRows,25);assert.equal(queue.remainingRows,43);
 const expected=new Map();
 for(const r of report.selectedPrior)for(const i of r.ingredientReferenceRows)if(!i.existingNutritionRevision)expected.set(r.id+'|'+i.rowId,i.referencePer100g);
 for(const r of selected.filter(r=>r.basis==='NEW_UNAPPROVED_RECIPE_PROPOSAL'))for(const i of r.ingredients)expected.set(r.id+'|'+i.key,i.referencePer100g);
 assert.equal(expected.size,68);
 let count=0;
 for(const i of queue.rows){
  assert.deepEqual(i.referencePer100g,expected.get(i.recipe+'|'+i.row));expected.delete(i.recipe+'|'+i.row);
  assert.equal(i.sourceApproved,false);assert.equal(i.runtimePublishable,false);assert.equal(i.issuedNutritionRevision,null);
  if(i.candidateCurrentEvidence){
   count++;
   const ref=queue.candidateHeads[i.candidateCurrentEvidence];
   assert.ok(ref.revision_id);assert.equal(ref.digest.length,64);assert.equal(ref.basis,'PER_100_G_EDIBLE');
   assert.equal(i.status,'EXACT_NUMERIC_MATCH_PENDING_IDENTITY_STATE_AND_REVIEW');
   for(const k of ['calories','protein','fat','fiber'])assert.equal(+ref.nutrients[k],i.referencePer100g[k]);
   assert.equal(+ref.nutrients.carbs,round(i.referencePer100g.totalCarbs-i.referencePer100g.fiber));
  }
 }
 assert.equal(expected.size,0);assert.equal(count,25);
 assert.equal(queue.runtimePublishable,false);assert.equal(queue.mayActivate,false);
});
test('seven primary-source input candidates preserve total carbs and fiber separately; no authority created',()=>{
 assert.equal(queue.primaryReferenceCandidates.length,7);
 for(const r of queue.primaryReferenceCandidates){
  assert.ok(r.sourceURL.startsWith('https://www.ars.usda.gov/'));
  assert.ok(/^\d{5}$/.test(r.ndb));
  assert.equal(+r.primaryFacts.availableCarbs,round(r.primaryFacts.totalCarbs-r.primaryFacts.fiber));
  assert.equal(r.sourceApproved,false);assert.equal(r.serverEvidenceIssued,false);
 }
});
test('actual Stage legacy core snapshot not inferred to be five-nutrient proof',()=>{
 assert.equal(queue.stageObservation.foodEvidenceHeadCount,8);assert.equal(queue.stageObservation.nonfoodNutritionHeadCount,1);
 assert.equal(queue.coreFoodCandidates.length,21);assert.equal(queue.stageObservation.fiberNull,21);
 assert.ok(queue.coreFoodCandidates.every(r=>r.fiber===null));
 assert.equal(queue.coreFoodCandidates.find(r=>r.stable_food_id==='cottage_cheese_5_percent').protein,'17.20');
 assert.equal(report.proposals.find(r=>r.id==='draft_curd_pear_almonds').ingredients.find(i=>i.key==='curd').referencePer100g.protein,17);
});
// Full input is intentionally not copied into git. The exact Library source
// can be supplied for a complete independent replay; ordinary CI tests the
// retained candidate and review queue without private Library access.
if(process.env.POTOK_PINNED_AUTHORING_FILE){
 test('full 132-recipe calculation reproduces every byte of the retained report',async()=>{
  const actual=await inspectCatalog(await readFile(process.env.POTOK_PINNED_AUTHORING_FILE));
  assert.equal(JSON.stringify(actual,null,2)+'\n',bytes.toString());
 });
}
test('complete official SR28 archive review preserves source record hashes, exact five fields and conflicts',()=>{
 const a=queue.completeArchiveReview;
 assert.equal(a.sourceApproved,false);assert.equal(a.runtimePublishable,false);assert.equal(a.mayActivate,false);
 assert.equal(a.archiveSha256,'39df5c0516a7d343ffb043bb5542ab8c29f2c9998c93608e7fd3feca82ce1cef');
 assert.deepEqual(a.counts,{FIVE_FIELD_NUMERIC_MATCH_IDENTITY_STATE_REVIEW_REQUIRED:36,REFERENCE_CONFLICT_RECALCULATION_REQUIRED:4,GENERIC_CURD_PRIMARY_SOURCE_UNRESOLVED:3});
 assert.equal(a.mappedRows.length,43);
 const records=new Map(a.records.map(r=>[r.ndb,r]));
 assert.equal(records.size,a.sourceRecordCount);
 const originalRows=new Map(queue.rows.filter(r=>!r.candidateCurrentEvidence).map(r=>[r.recipe+'|'+r.row,r]));
 for(const r of a.records){
  assert.equal(sha(Buffer.from(r.rawLine,'latin1')),r.rawLineSha256);
  const c=r.rawLine.split('^');assert.equal(c[0],'~'+r.ndb+'~');
  const v=r.nutritionPer100gEdible;
  for(const [k,i] of Object.entries({calories:3,protein:4,fat:5,totalCarbs:7,fiber:8})){assert.notEqual(c[i],'');assert.equal(v[k],c[i]);}
  assert.equal(+v.availableCarbs,round(+v.totalCarbs-+v.fiber));assert.equal(r.runtimeEvidenceIssued,false);
 }
 for(const r of a.mappedRows){
  const key=r.recipe+'|'+r.row,old=originalRows.get(key);assert.ok(old);originalRows.delete(key);
  assert.equal(r.sourceApproved,false);assert.equal(r.runtimeEvidenceIssued,false);
  if(!r.ndbCandidate){assert.equal(r.name,'Творог 5%');assert.equal(r.status,'GENERIC_CURD_PRIMARY_SOURCE_UNRESOLVED');continue;}
  const ref=records.get(r.ndbCandidate).nutritionPer100gEdible;
  const diffs=Object.fromEntries(['calories','protein','fat','totalCarbs','fiber'].map(k=>[k,round(+ref[k]-old.referencePer100g[k])]));
  if(r.status==='FIVE_FIELD_NUMERIC_MATCH_IDENTITY_STATE_REVIEW_REQUIRED')assert.ok(Object.values(diffs).every(n=>n===0));
  else{assert.equal(r.status,'REFERENCE_CONFLICT_RECALCULATION_REQUIRED');for(const k of Object.keys(diffs))assert.equal(+r.differencePer100g[k],diffs[k]);}
 }
 assert.equal(originalRows.size,0);
 assert.equal(records.get('01287').nutritionPer100gEdible.protein,'9.95');
 assert.equal(records.get('18075').nutritionPer100gEdible.totalCarbs,'42.71');
});
test('source-conflict what-if still fits all four bands without changing confirmed recipes',()=>{
 const a=queue.completeArchiveReview, adjustments=new Map();
 for(const r of a.mappedRows.filter(r=>r.status==='REFERENCE_CONFLICT_RECALCULATION_REQUIRED')){
  const recipe=byId.get(r.recipe);
  const i=recipe.basis==='NEW_UNAPPROVED_RECIPE_PROPOSAL'?recipe.ingredients.find(i=>i.key===r.row):recipe.ingredientReferenceRows.find(i=>i.rowId===r.row);
  const grams=recipe.basis==='NEW_UNAPPROVED_RECIPE_PROPOSAL'?i.proposedEdibleInputGrams:i.weightG/recipe.declaredServings;
  const changes={...r.differencePer100g,availableCarbs:+r.differencePer100g.totalCarbs-+r.differencePer100g.fiber};
  const adjustment=adjustments.get(r.recipe)??{};
  for(const [k,v] of Object.entries(changes))adjustment[k]=(adjustment[k]??0)+v*grams/100;
  adjustments.set(r.recipe,adjustment);
 }
 assert.equal(a.whatIfOnly.status,'NOT_AUTHORIZED_REPLACEMENT');assert.equal(a.whatIfOnly.remainingCurdRowsUseProvisionalReference,true);
 assert.equal(a.whatIfOnly.days.length,7);
 for(const d of report.week.days){
  const c=a.whatIfOnly.days[d.day-1];assert.equal(c.day,d.day);
  const n=Object.fromEntries(Object.entries(d.nutrition).map(([k,v])=>[k,round(v+d.ids.reduce((s,id)=>s+(adjustments.get(id)?.[k]??0),0))]));
  for(const [k,v] of Object.entries(n))assert.equal(round(+c.nutrition[k]),v);
  assert.ok(fits(n));assert.equal(c.fitsRecordedFourBands,true);
 }
 assert.equal(a.whatIfOnly.daysFittingFourBands,7);
});
