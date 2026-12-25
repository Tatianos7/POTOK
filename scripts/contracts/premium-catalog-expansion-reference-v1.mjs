/** Offline authoring analysis only. This module has no database/network/writer
 * capability. A full reference plan is NOT a valid runtime candidate manifest. */
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {parseMasterNutritionNote} from './starter-catalog-source-coverage.mjs';
import {auditRebalancedWeekFromFiles} from './starter-catalog-rebalanced-week.mjs';

export const SOURCE_SHA='485da00522a3014c7722a7443b63b45fd3ddfcf05ec8f0186fe7d1ca704d50af';
const root=new URL('../../docs/premium/drafts/starter-catalog/',import.meta.url);
const file=async name=>JSON.parse(await readFile(new URL(name,root),'utf8'));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const fields=['calories','protein','fat','totalCarbs','fiber'];
const axes=['calories','protein','fat','availableCarbs'];
const sums=[...axes,'fiber'];
const round=n=>Math.round(n*1000)/1000;
const minor=n=>{
  if(!Number.isFinite(n)||n<0||Math.abs(n*1000-Math.round(n*1000))>1e-6)throw Error('INVALID_NUMERIC_REFERENCE');
  return Math.round(n*1000);
};
export const TARGET={calories:[1653,1753],protein:[130.5,159.5],fat:[58.5,71.5],availableCarbs:[113.9,154.1]};
const categories=['BREAKFAST','LUNCH','LUNCH','SNACK'];
const excluded=new Set(['eggs_wholegrain_toast_cucumber','lemon_shelled_edamame','rabbit_potatoes_carrots',
  'ref_2000_gnocchi_lemon_chive_pesto','ref_2000_healthy_gnocchi','salmon_brown_rice','salmon_frozen_spinach',
  'shrimp_rice_vegetables','shrimp_zucchini','squid_mixed_vegetables','trout_broccoli','trout_green_beans']);
const defaultExcluded=id=>excluded.has(id)||/tofu|salmon|shrimp|squid|trout|rabbit|edamame/.test(id);
// Secondary selection preference for the first reference pilot only, NOT a new
// restriction in the product or a global food rule.
const pilotDefer=/liver|quinoa|peanut|ref_2000|apricot|hake|pollock|tuna|soy|hummus|canned|cannellini|lentil|chickpea/;
const mainsFamily=id=>['beef','chicken','turkey','cod'].find(f=>id.includes(f))??id;
const approvedStageIds=new Set(['beef_patties_roasted_carrot','chicken_bulgur_zucchini']);
const sourceReferenceOnly='REFERENCE_ONLY_NOT_RUNTIME_PUBLICATION';
const byId=rows=>{const m=new Map(rows.map(r=>[r.id,r]));if(m.size!==rows.length)throw Error('DUPLICATE_ID');return m;};

export function dayNutrition(recipes){
 if(recipes.length!==4||new Set(recipes.map(r=>r.id)).size!==4||recipes.some((r,i)=>r.category!==categories[i]))throw Error('INVALID_REFERENCE_DAY');
 return Object.fromEntries(sums.map(k=>[k,recipes.reduce((a,r)=>a+minor(r.nutrition[k]),0)/1000]));
}
export function fits(n){return axes.every(k=>minor(n[k])>=minor(TARGET[k][0])&&minor(n[k])<=minor(TARGET[k][1]));}
export function validateReferenceWeek(week,catalog){
 if(week.status!==sourceReferenceOnly||week.runtimePublishable!==false||week.createsDiaryFact!==false||
  week.days?.length!==7||catalog.some(r=>r.runtimePublishable!==false))throw Error('REFERENCE_BOUNDARY');
 const index=byId(catalog),occ=new Map();
 for(const [i,d] of week.days.entries()){
  if(d.day!==i+1||!Array.isArray(d.ids)||d.ids.length!==4||d.ids.some(id=>!index.has(id)||defaultExcluded(id)))throw Error('INVALID_DAY_BINDING');
  const actual=dayNutrition(d.ids.map(id=>index.get(id)));
  if(!fits(actual)||sums.some(k=>actual[k]!==d.nutrition[k]))throw Error('TARGET_OR_TOTAL_MISMATCH');
  for(const id of d.ids){const days=occ.get(id)??[];days.push(i+1);occ.set(id,days);}
 }
 if([...occ.values()].some(days=>days.length>2||days.length===2&&days[1]!==days[0]+1))throw Error('REPEAT_LIMIT_OR_BATCH_ADJACENCY');
 return {days:7,uniqueRecipes:occ.size,maxOccurrences:Math.max(...[...occ.values()].map(v=>v.length)),publishable:false};
}
function scan(candidates){
 const group=k=>candidates.filter(r=>r.category===k);
 const breakfasts=group('BREAKFAST'),mains=group('LUNCH'),snacks=group('SNACK');
 const qualifying=[];let combinations=0;
 for(const b of breakfasts)for(const l of mains)for(const d of mains)for(const s of snacks){
  if(l.id>=d.id)continue;combinations++;
  const rs=[b,l,d,s],nutrition=dayNutrition(rs);
  if(!fits(nutrition))continue;
  const margin=Math.min(...axes.map(k=>Math.min(nutrition[k]-TARGET[k][0],TARGET[k][1]-nutrition[k])/(TARGET[k][1]-TARGET[k][0])));
  qualifying.push({ids:rs.map(r=>r.id),nutrition,margin,missing:rs.reduce((a,r)=>a+r.missing,0),
    proposals:rs.filter(r=>r.basis==='NEW_UNAPPROVED_RECIPE_PROPOSAL').length});
 }
 return {counts:{breakfast:breakfasts.length,lunchOrDinner:mains.length,snack:snacks.length},combinations,qualifying};
}
function choosePatterns(qualifying){
 const acceptable=qualifying.filter(d=>!d.ids.some(id=>pilotDefer.test(id))&&mainsFamily(d.ids[1])!==mainsFamily(d.ids[2]));
 acceptable.sort((a,b)=>b.margin-a.margin||a.missing-b.missing||a.ids.join().localeCompare(b.ids.join()));
 const disjoint=(d,used)=>d.ids.every(id=>!used.has(id));
 // Reuse both already published Stage recipes, choose one existing fish meal
 // and four non-overlapping day patterns. This is a review queue, not the
 // production solver. Keep a bounded deterministic search of this finite set.
 for(const a of acceptable.filter(x=>[...approvedStageIds].every(id=>x.ids.includes(id)))) {
  const usedA=new Set(a.ids);
  for(const b of acceptable.filter(x=>x.ids.includes('cod_potatoes_carrots')&&disjoint(x,usedA))){
   const usedB=new Set([...usedA,...b.ids]);
   for(const c of acceptable.filter(x=>disjoint(x,usedB))){
    const usedC=new Set([...usedB,...c.ids]);const d=acceptable.find(x=>disjoint(x,usedC));
    if(d)return [a,b,c,d];
   }
  }
 }
 throw Error('NO_FOUR_DISJOINT_REFERENCE_PATTERNS');
}

const proposalSpecs=[
 ['draft_oats_curd_raspberry_almonds','Овсяная каша с творогом, малиной и миндалём','BREAKFAST',{oats:60,water:150,curd:150,raspberry:100,almond:20},['Сварить хлопья на воде.','Добавить творог, малину и миндаль к готовой каше.']],
 ['draft_egg_chicken_toast_tomato','Яичница с куриной грудкой, тостом и помидором','BREAKFAST',{egg:100,chicken:100,bread:60,tomato:120,oil:10},['Приготовить куриную грудку до полной готовности на части отмеренного масла.','Отдельно приготовить оба яйца на оставшемся масле.','Подать с тостом и нарезанным помидором.']],
 ['draft_buckwheat_egg_mushroom_curd','Гречневая каша с яйцами, грибами и творогом','BREAKFAST',{buckwheat:60,water:150,egg:100,mushroom:120,curd:120,oil:8},['Сварить гречку в отмеренной воде.','Приготовить грибы на отмеренном масле и оба яйца до готовности.','Подать вместе с творогом.']],
 ['draft_greek_yogurt_banana_oats_almonds','Греческий йогурт с овсянкой, бананом и миндалём','BREAKFAST',{yogurt:200,oats:60,banana:120,almond:20},['Перемешать хлопья с йогуртом и выдержать в холодильнике до размягчения.','Добавить нарезанный очищенный банан и миндаль.']],
 ['draft_curd_pear_almonds','Творог с грушей и миндалём','SNACK',{curd:150,pear:100,almond:25},['Удалить сердцевину груши и нарезать съедобную часть.','Подать с творогом и миндалём.']],
 ['draft_chicken_cucumber_almond_salad','Салат из куриной грудки, огурца и миндаля','SNACK',{chicken:110,cucumber:130,almond:25,oil:5},['Приготовить грудку до полной готовности.','Нарезать огурец, добавить миндаль и отмеренное масло.']],
 ['draft_egg_avocado_cucumber','Яйца с авокадо и огурцом','SNACK',{egg:100,avocado:100,cucumber:120},['Сварить два яйца вкрутую и очистить.','Нарезать мякоть авокадо и огурец, подать с яйцами.']],
 ['draft_greek_yogurt_apple_almonds','Греческий йогурт с яблоком и миндалём','SNACK',{yogurt:250,apple:100,almond:30},['Нарезать яблоко без сердцевины.','Добавить к йогурту вместе с миндалём.']],
 ['draft_turkey_tomato_avocado_toast','Тост с индейкой, помидором и авокадо','SNACK',{turkey:100,tomato:100,avocado:70,bread:40},['Приготовить индейку до полной готовности.','Выложить на тост с томатом и мякотью авокадо.']],
];
const sources={
 curd:['cottage_cheese_pear_ing_01','as-sold',['milk']],raspberry:['tvorog_raspberries_ing_02','unsweetened-fresh-or-frozen',[]],
 pear:['pear_almonds_ing_01','raw-edible-core-excluded',[]],almond:['pear_almonds_ing_02','raw-unsalted-kernels',['tree_nuts']],
 egg:['wholegrain_toast_egg_avocado_ing_02','raw-edible-before-cooking',['egg']],bread:['wholegrain_toast_tvorog_tomato_ing_01','as-sold',['wheat']],
 tomato:['wholegrain_toast_tvorog_tomato_ing_03','raw',[]],chicken:['chicken_breast_rice_ing_01','raw-edible-skinless-boneless',[]],
 turkey:['turkey_buckwheat_ing_01','raw-edible-skinless-boneless',[]],buckwheat:['buckwheat_porridge_mushrooms_ing_01','dry',[]],
 mushroom:['buckwheat_porridge_mushrooms_ing_02','raw',[]],oil:['chicken_breast_rice_ing_04','as-sold',[]],
 water:['chicken_breast_rice_ing_03','process-input',[]],cucumber:['boiled_eggs_cucumber_ing_02','raw-with-peel',[]],
 yogurt:['greek_yogurt_banana_ing_01','as-sold-plain-2-percent',['milk']],banana:['greek_yogurt_banana_ing_02','raw-peeled',[]],
 avocado:['wholegrain_toast_egg_avocado_ing_03','raw-edible-skin-seed-excluded',[]],apple:['cottage_cheese_apple_cinnamon_ing_02','raw-with-skin-core-excluded',[]],
};
function makeProposals(original,fixed,appleEvidence){
 const allRows=new Map(original.flatMap(r=>r.ingredients.map(i=>[i.ingredient_row_id,i])));
 const inputs=new Map();
 for(const [key,[sourceRow,state,allergenLeads]] of Object.entries(sources)){
  const r=allRows.get(sourceRow),nutrition=parseMasterNutritionNote(r?.notes);
  if(!nutrition)throw Error('MISSING_SOURCE_ROW:'+sourceRow);
  inputs.set(key,{sourceRow,name:r.ingredient_name_ru,state,allergenLeads,referencePer100g:nutrition,sourceNote:r.notes});
 }
 // Use the explicitly retained source for new apple recipes; do not silently
 // modify the historical recipe whose apple figure was rounded to 13.8.
 const app=appleEvidence.products.find(r=>r.stableFoodId==='apple');
 if(app?.statuses.sourceDecision!=='ACCEPTED_BY_OWNER'||app.sourceFactsPer100GEdible.carbsDefinition!=='TOTAL_CARBOHYDRATE_BY_DIFFERENCE_INCLUDING_FIBER')throw Error('APPLE_SOURCE_MISMATCH');
 const p=app.sourceFactsPer100GEdible;
 inputs.set('apple',{...inputs.get('apple'),sourceRow:'retained-sources/p5-03/apple-usda-sr27-ndb-09003.txt',
  referencePer100g:{calories:+p.caloriesKcal,protein:+p.proteinG,fat:+p.fatG,totalCarbs:+p.carbsG,fiber:+p.fiberG},
  sourceNote:'USDA SR27 NDB09003, owner-accepted source, server evidence not issued'});
 const oat=fixed.recipes.find(r=>r.recipeId==='ref_2000_banana_overnight_oats')?.ingredients.find(i=>i.name==='Овсяные хлопья');
 if(!oat?.referencePer100g)throw Error('OAT_REFERENCE_MISSING');
 inputs.set('oats',{sourceRow:oat.rowId,name:oat.name,state:'dry-plain-unfortified',allergenLeads:['oats_gluten_cross_contact_unknown'],referencePer100g:oat.referencePer100g,sourceNote:oat.referenceSourceNote});
 return proposalSpecs.map(([id,name,category,grams,steps])=>{
  const totals=Object.fromEntries(fields.map(k=>[k,0]));
  const ingredients=Object.entries(grams).map(([key,weightG])=>{
   const d=inputs.get(key);if(!d||!Number.isInteger(weightG)||weightG<=0)throw Error('INVALID_DRAFT_INPUT');
   if(key==='egg'&&weightG!==100)throw Error('WHOLE_EGGS_REQUIRED');
   for(const k of fields)totals[k]+=d.referencePer100g[k]*weightG/100;
   return {key,...d,proposedEdibleInputGrams:weightG,wholeEggCount:key==='egg'?2:null,
    nutritionRevision:null,sourceApproved:false};
  });
  const nutrition={...Object.fromEntries(fields.map(k=>[k,round(totals[k])])),availableCarbs:round(totals.totalCarbs-totals.fiber)};
  return {id,name,category,basis:'NEW_UNAPPROVED_RECIPE_PROPOSAL',nutrition,ingredients,steps,missing:ingredients.length,
   proposedServings:1,measuredYieldG:null,confirmedServings:null,allergenEvidenceReview:'NOT_REVIEWED',
   allergenLeads:[...new Set(ingredients.flatMap(i=>i.allergenLeads))].sort(),mayContain:'UNKNOWN',
   servingPolicy:'PROPOSED_INPUT_ONLY_NO_RUNTIME_SCALING',sourceApproved:false,runtimePublishable:false,sourceBlock:true};
 });
}

export async function inspectCatalog(referenceBytes){
 if(digest(referenceBytes)!==SOURCE_SHA)throw Error('SOURCE_DIGEST_MISMATCH');
 const a=JSON.parse(referenceBytes);
 if(a.contract!=='potok-consolidated-authoring-candidate-catalog-v1'||a.sourceApproved!==false||a.runtimePublishable!==false||a.mayActivate!==false||
  a.originalAuthoringCatalog?.recipes?.length!==132||a.recipeReviews?.length!==132)throw Error('SOURCE_BOUNDARY');
 const [fixed,bindings,prior,appleEvidence]=await Promise.all([file('fixed-average-selected-catalog-v1.json'),file('ingredient-bindings.json'),
  file('evidence/selected-prior-catalog-reference.json'),file('../../retained-sources/p5-03/source-review-package-v1.json')]);
 if(prior.source.sha256!==SOURCE_SHA)throw Error('SOURCE_LINEAGE_MISMATCH');
 // Existing independently checked authoring bundle and exact Stage beef override.
 await auditRebalancedWeekFromFiles(await file('1600-fixed-reference-week-v1.json'),prior);
 const original=a.originalAuthoringCatalog.recipes,review=new Map(a.recipeReviews.map(r=>[r.recipeId,r]));
 if(new Set(original.map(r=>r.recipeId)).size!==132||review.size!==132)throw Error('DUPLICATE_SOURCE_RECIPE');
 const existingRevision=new Map(bindings.recipes.flatMap(r=>r.ingredients.map(i=>[i.id,i.foodNutritionRevision])));
 const fixedMap=new Map(fixed.recipes.map(r=>[r.recipeId,r]));
 const candidates=[],rejections={};
 const makeFixed=(f,b,r)=>({id:f.recipeId,name:f.nameRu,category:b.sourceCategory,nutrition:f.referencePerServing,
  basis:f.nutritionBasis,sourceBlock:!approvedStageIds.has(f.recipeId),missing:b.ingredients.filter(i=>!i.foodNutritionRevision).length,
  sourceApproved:false,runtimePublishable:false,sourceRecipeAlreadyPublishedStage:approvedStageIds.has(f.recipeId)});
 for(const r of original){
  const id=r.recipeId,f=fixedMap.get(id), reasons=[];
  if(r.sourceStatus!=='READY_FOR_REVIEW'||!review.get(id)?.referenceSearchEligible)reasons.push('NOT_REFERENCE_READY');
  if(defaultExcluded(id)||f&&f.defaultWeekEligible!==true)reasons.push('CONTROL_EXCLUDED');
  if(!['BREAKFAST','LUNCH','SNACK'].includes(r.sourceRecipe.meal_type_primary))reasons.push('MEAL_CATEGORY');
  if(!Number.isInteger(r.declaredServings)||r.declaredServings<1)reasons.push('SERVINGS_UNKNOWN');
  if(r.ingredients.some(i=>!Number.isFinite(i.weight_g)||i.weight_g<=0||!parseMasterNutritionNote(i.notes)))reasons.push('INCOMPLETE_COMPONENT_REFERENCE');
  const totals=Object.fromEntries(fields.map(k=>[k,0]));
  if(!reasons.includes('INCOMPLETE_COMPONENT_REFERENCE')&&!reasons.includes('SERVINGS_UNKNOWN')){
   for(const i of r.ingredients){const n=parseMasterNutritionNote(i.notes);for(const k of fields)totals[k]+=n[k]*i.weight_g/100/r.declaredServings;}
   const exp=r.referenceNutrition.values;
   if(fields.some(k=>!Number.isFinite(exp[k==='totalCarbs'?'carbs':k])||Math.abs(totals[k]-exp[k==='totalCarbs'?'carbs':k])>0.11))reasons.push('SOURCE_TOTAL_DRIFT');
  }
  if(reasons.length){rejections[id]=reasons;continue;}
  if(f){candidates.push(makeFixed(f,bindings.recipes.find(b=>b.recipeId===id),r));continue;}
  const nutrition={...Object.fromEntries(fields.map(k=>[k,round(totals[k])])),availableCarbs:round(totals.totalCarbs-totals.fiber)};
  candidates.push({id,name:r.name,category:r.sourceRecipe.meal_type_primary,nutrition,basis:'HISTORICAL_ORIGINAL_REFERENCE',
   sourceBlock:/PUBLICATION_BLOCKED|REVIEW PROXY|REFERENCE PROXY|AUTHORING PROXY/i.test([r.sourceRecipe.owner_notes,...r.ingredients.map(i=>i.notes)].join(' ')),
   missing:r.ingredients.filter(i=>!existingRevision.get(i.ingredient_row_id)).length,sourceApproved:false,runtimePublishable:false});
 }
 for(const f of fixed.recipes){
  if(candidates.some(x=>x.id===f.recipeId)||f.defaultWeekEligible!==true||defaultExcluded(f.recipeId))continue;
  const b=bindings.recipes.find(x=>x.recipeId===f.recipeId);
  if(!b)throw Error('MISSING_FIXED_BINDING');
  candidates.push(makeFixed(f,b));
 }
 byId(candidates);
 const baseline=scan(candidates),common=baseline.qualifying.length?[...baseline.qualifying[0].ids].filter(id=>baseline.qualifying.every(d=>d.ids.includes(id))):[];
 const proposals=makeProposals(original,fixed,appleEvidence);
 const combined=[...candidates,...proposals],index=byId(combined);
 const expanded=scan(combined),patterns=choosePatterns(expanded.qualifying);
 const dayPatterns=[patterns[0],patterns[0],patterns[1],patterns[1],patterns[2],patterns[2],patterns[3]];
 const week={status:sourceReferenceOnly,runtimePublishable:false,createsDiaryFact:false,days:dayPatterns.map((d,i)=>({day:i+1,ids:d.ids,nutrition:d.nutrition}))};
 const selected=[...new Set(week.days.flatMap(d=>d.ids))].map(id=>index.get(id));
 const verifiedWeek=validateReferenceWeek(week,selected);
 const selectedPrior=selected.filter(r=>r.basis!=='NEW_UNAPPROVED_RECIPE_PROPOSAL').map(r=>{
  const f=fixedMap.get(r.id),originalRecipe=original.find(x=>x.recipeId===r.id);
  return {...r,ingredientReferenceRows:f?.ingredients.map(i=>({rowId:i.rowId,name:i.name,weightG:i.weightG,
   existingNutritionRevision:i.existingNutritionRevision,referencePer100g:i.referencePer100g,sourceNote:i.referenceSourceNote}))
   ??originalRecipe?.ingredients.map(i=>({rowId:i.ingredient_row_id,name:i.ingredient_name_ru,weightG:i.weight_g,unit:i.unit,
    referencePer100g:parseMasterNutritionNote(i.notes),sourceNote:i.notes,preparationNote:i.preparation_note,
    existingNutritionRevision:existingRevision.get(i.ingredient_row_id)??null})),
   declaredServings:f?.servings??originalRecipe?.declaredServings,measuredYieldG:null,ownerReviewRequired:!approvedStageIds.has(r.id)};
 });
 // Retain only the 16 selected rows and proposal formulas, not the entire
 // externally supplied authoring catalog or every search permutation.
 return {
  contract:'potok-premium-catalog-expansion-reference-v1',status:sourceReferenceOnly,source:{name:'POTOK_consolidated_candidate_catalog_20261104.json',sha256:SOURCE_SHA,sourceApproved:false},
  original:{recipes:132,ingredientRows:original.reduce((s,r)=>s+r.ingredients.length,0),referenceCandidates:baseline.counts,
   fixedOnePortionDistinctMainPairs:baseline.combinations,qualifyingDayPairs:baseline.qualifying.length,commonRecipeIds:common,
   provenUpperBoundDays:common.length?2:null,rejectionCounts:Object.fromEntries([...new Set(Object.values(rejections).flat())].sort().map(k=>[k,Object.values(rejections).filter(rs=>rs.includes(k)).length]))},
  expansion:{newProposalCount:proposals.length,fixedOnePortionDistinctMainPairs:expanded.combinations,qualifyingDayPairs:expanded.qualifying.length,
   sourceApproved:false,allergenOrDietaryEligibilityVerified:false,portionRulesReviewed:false},
  target:TARGET,week,validatedReferenceOnly:verifiedWeek,selectedRecipeIds:selected.map(r=>r.id),
  selectedPrior,proposals,unpublishedSelectedCount:selected.filter(r=>!approvedStageIds.has(r.id)).length,
  selectedNewProposalCount:selected.filter(r=>r.basis==='NEW_UNAPPROVED_RECIPE_PROPOSAL').length,
  runtimePublishable:false,mayActivate:false,createsDiaryFact:false,
  notes:['Lunch-as-dinner used only in authoring reference; requires explicit meal-type admission for each new recipe.',
    'Authoring quantities of new recipes are proposals; no cooked yield, serving weights, runtime nutrition revisions or evidence are issued.',
    'Allergen leads are incomplete and may-contain remains unknown. No user exclusion or dietary selection is validated.',
    'Exact historical source conflicts (curd, dairy, grain, branded proxies) remain unresolved. Never publish by changing a status field.'],
 };
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 if(!process.argv[2])throw Error('PINNED_SOURCE_FILE_REQUIRED');
 console.log(JSON.stringify(await inspectCatalog(await readFile(process.argv[2])),null,2));
}
