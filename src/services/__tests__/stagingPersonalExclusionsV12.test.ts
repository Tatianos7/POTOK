import test from 'node:test';
import assert from 'node:assert/strict';
import {exclusionGroupsV12,normalizeExclusionsV12,blockedRecipeIdsV12,hasExcludedRecipeV12} from '../stagingPersonalExclusionsV12';
import {canonicalJsonV1,adaptiveNutritionSha256HexV1} from '../../utils/adaptiveNutritionWireV1';
import {personalGoalContractV5,personalGoalPolicyRevisionV5,decodePersonalGoalTargetV5,type PersonalGoalModeV5,type GoalValuesV5} from '../stagingPersonalGoalTargetV5';
import {generatePersonalReferenceWeekV5,verifyPersonalReferenceWeekV5,swapPersonalReferenceSideV5,type RefRecipeV4} from '../stagingMultiGoalVarietyV4';
import catalogFixture from './fixtures/stagingMultiGoalReferenceV4.json';
const catalog=catalogFixture as RefRecipeV4[];
async function target(goal:PersonalGoalModeV5,n:GoalValuesV5){
 const snapshot={contract:personalGoalContractV5,goalRevision:'a1111111-1111-4111-8111-111111111111',goal,targetPolicyRevision:personalGoalPolicyRevisionV5,calories:String(n[0]),protein:String(n[1]),fat:String(n[2]),carbs:String(n[3])};
 const targetDigest=await adaptiveNutritionSha256HexV1(new TextEncoder().encode(canonicalJsonV1({domain:personalGoalContractV5,payload:snapshot})));return decodePersonalGoalTargetV5({snapshot,targetDigest});
}
test('exact product forms, combined ingredients and overlapping groups',()=>{
 assert.equal(exclusionGroupsV12.length,123);
 assert.equal(new Set(exclusionGroupsV12.flatMap(g=>g.identities)).size,186);
 assert.ok(blockedRecipeIdsV12(['avocado']).includes('D34'));
 assert.ok(blockedRecipeIdsV12(['egg']).includes('D18'));
 assert.ok(blockedRecipeIdsV12(['potato']).includes('D06'));
 assert.ok(blockedRecipeIdsV12(['chicken']).includes('D13'));
 assert.ok(blockedRecipeIdsV12(['garlic']).includes('D13'));
 assert.ok(blockedRecipeIdsV12(['fish']).includes('D36'));
 assert.ok(blockedRecipeIdsV12(['tomato']).includes('P02'));
 assert.ok(blockedRecipeIdsV12(['dairy']).includes('G09'));
 assert.deepEqual(normalizeExclusionsV12(['fish','avocado']),['avocado','fish']);
 assert.throws(()=>normalizeExclusionsV12(['egg','egg']));assert.throws(()=>normalizeExclusionsV12(['unknown']));
 // Historical V4 fixture predates the exact V49/V51 drink IDs. Keep this
 // list explicit; the live V51 audit independently checks membership.
 const laterDrinks=new Set(['V49_COCOA_WATER','V49_DECAF','V49_DECAF_MILK','V49_CHAMOMILE','V49_RYAZHENKA','V49_YOGURT','V49_TEA_LF','V49_COFFEE_LF','V49_DECAF_LF','V49_COCOA_LF','V49_KEFIR_LF','V49_RYAZHENKA_LF','V49_YOGURT_LF','V51_GREEN_TEA']);
 assert.ok(blockedRecipeIdsV12(exclusionGroupsV12.map(g=>g.key)).every(id=>catalog.some(r=>r.id===id)||laterDrinks.has(id)||/^V(?:59|62)_[A-Z_0-9]+$/.test(id)||/^(?:Q(?:[1-9]|10|11)|H[1-6]|V35_[A-Z0-9]+|V46_(?:FIBER_BREAD|BEAN_ROLL|TUNA_TOAST|CHEESE_WAFFLE)|V45_(?:VEG_(?:CARROT|CUCUMBER|CELERY|MIX)|TOAST_GUAC|OMELET_ROLL)|V44_FR_(?:APPLE|PEAR|ORANGE|KIWI|BANANA|STRAWBERRY)|V44_SN_(?:PEAR|KIWI|ORANGE)_CURD)$/.test(id)));
 for(const [key,recipe] of [['egg','Q1'],['broccoli','Q2'],['rye','Q6'],['leaf_lettuce','Q6'],['dairy','Q7'],['yogurt','Q7'],['wheat','Q10'],['wholegrain_bread','Q10'],['dairy','Q11'],['curd','Q3'],['curd','Q8'],['strawberry','Q9'],['kefir','Q9'],['cream_cheese','Q11'],['egg','Q4'],['oats','Q4'],['apple','Q5'],['crispbread','Q11'],['rice','H1'],['pumpkin','H1'],['apple','H1'],['millet','H2'],['banana','H2'],['bulgur','H3'],['wheat','H3'],['oats','H4'],['barley','H5'],['egg','H6'],['honey','H6']])assert.ok(blockedRecipeIdsV12([key]).includes(recipe));
});
for(const [goal,nums] of [['loss',[1712,112,60,181]],['maintain',[2098,130,70,237]],['gain',[2399,150,75,281]]] as const)test('excluded avocado: seven days '+goal,async()=>{
 const t=await target(goal,nums),unavailable=blockedRecipeIdsV12(['avocado'],catalog);
 const r=generatePersonalReferenceWeekV5(catalog,t,{unavailable});
 assert.equal(r.status,'WITNESS');if(r.status!=='WITNESS')throw Error('NO_WITNESS');
 assert.equal(hasExcludedRecipeV12(r.week,unavailable),false);
 assert.deepEqual(verifyPersonalReferenceWeekV5(catalog,t,r.week,unavailable).totals,r.totals);
 assert.deepEqual(t.values,nums);
});
test('impossible preferences produce no alternative or changed goal',async()=>{
 const t=await target('loss',[1712,112,60,181]);const blocked=blockedRecipeIdsV12(exclusionGroupsV12.map(g=>g.key)).filter(id=>catalog.some(r=>r.id===id));
 const r=generatePersonalReferenceWeekV5(catalog,t,{unavailable:blocked});assert.notEqual(r.status,'WITNESS');assert.deepEqual(t.values,[1712,112,60,181]);
});
test('excluded side is rejected even when valid on original plan',async()=>{
 const t=await target('loss',[1712,112,60,181]),r=generatePersonalReferenceWeekV5(catalog,t);
 if(r.status!=='WITNESS')throw Error('NO_WITNESS');let hit=false;
 for(let d=0;d<7&&!hit;d++)for(const m of [1,2])for(const x of catalog.filter(r=>r.role==='CARB_SIDE')){
  try{swapPersonalReferenceSideV5(catalog,t,r.week,d,m,x.id);}catch{continue;}
  assert.throws(()=>swapPersonalReferenceSideV5(catalog,t,r.week,d,m,x.id,[x.id]));hit=true;break;
 }assert.ok(hit);
});

test('new ingredient groups cover alternate forms; legacy catalogs keep their exact recipe IDs',()=>{
 assert.ok(blockedRecipeIdsV12(['apple']).includes('V35_SM11'));
 assert.ok(blockedRecipeIdsV12(['onion']).includes('V35_UMAIN01A'));
 assert.ok(blockedRecipeIdsV12(['dairy']).includes('V35_USAL08A'));
 assert.ok(blockedRecipeIdsV12(['cabbage']).includes('V35_P01'));
 assert.ok(blockedRecipeIdsV12(['tea']).includes('V35_BD04'));
 assert.ok(blockedRecipeIdsV12(['milk']).includes('V35_BD04'));
 assert.ok(blockedRecipeIdsV12(['fish']).includes('V35_SM10'));
 assert.ok(blockedRecipeIdsV12(['avocado'],catalog).every(id=>catalog.some(r=>r.id===id)));
 assert.ok(blockedRecipeIdsV12(['avocado'],catalog).every(id=>!id.startsWith('V35_')));
});

test('V44 fruit and curd exclusions include every new composite, with historic catalog isolated',()=>{
 assert.ok(blockedRecipeIdsV12(['pear']).includes('V44_FR_PEAR'));assert.ok(blockedRecipeIdsV12(['pear']).includes('V44_SN_PEAR_CURD'));assert.ok(blockedRecipeIdsV12(['dairy']).includes('V44_SN_KIWI_CURD'));assert.ok(blockedRecipeIdsV12(['curd']).includes('V44_SN_ORANGE_CURD'));assert.ok(blockedRecipeIdsV12(['banana']).includes('V44_FR_BANANA'));
});

test('V45 new vegetables and derived recipes honor existing ingredient exclusions',()=>{
 for(const [key,recipe] of [['carrot','V45_VEG_MIX'],['cucumber','V45_TOAST_GUAC'],['celery','V45_VEG_CELERY'],['celery','V45_VEG_MIX'],['avocado','V45_OMELET_ROLL'],['dairy','V45_OMELET_ROLL'],['wholegrain_bread','V45_TOAST_GUAC'],['coriander','V45_TOAST_GUAC']])assert.ok(blockedRecipeIdsV12([key]).includes(recipe));
});
test('V46 reference snacks honor food preferences',()=>{
 for(const [key,recipe] of [['wheat','V46_FIBER_BREAD'],['kefir','V46_FIBER_BREAD'],['egg','V46_FIBER_BREAD'],['beans','V46_BEAN_ROLL'],['rye','V46_TUNA_TOAST'],['tuna','V46_TUNA_TOAST'],['dairy','V46_TUNA_TOAST'],['rice','V46_CHEESE_WAFFLE'],['cheese','V46_CHEESE_WAFFLE'],['curd','V46_CHEESE_WAFFLE']])assert.ok(blockedRecipeIdsV12([key]).includes(recipe));
});

test('V49/V51 drinks are included in exact exclusions and historic catalog stays isolated',()=>{
 for(const [key,id] of [['tea','V51_GREEN_TEA'],['tea','V49_CHAMOMILE'],['coffee','V49_DECAF'],['coffee','V49_DECAF_LF'],['milk','V49_DECAF_MILK'],['milk','V49_TEA_LF'],['dairy','V49_RYAZHENKA_LF'],['yogurt','V49_YOGURT_LF'],['kefir','V49_KEFIR_LF'],['cocoa','V49_COCOA_WATER']])assert.ok(blockedRecipeIdsV12([key]).includes(id),key+':'+id);
 for(const key of ['milk','dairy'])assert.ok(blockedRecipeIdsV12([key],catalog).every(id=>catalog.some(r=>r.id===id)));
 for(const key of ['tea','coffee'])assert.throws(()=>blockedRecipeIdsV12([key],catalog),/V12_CATALOG/);
});

test('V59 new foods and variants honor all relevant preferences',()=>{
 for(const [key,recipe] of [['quinoa','V59_QUINOA'],['pasta','V59_WHOLE_PASTA'],['wheat','V59_WHOLE_PASTA'],['egg','V59_EGG_WHITE'],['chicken','V59_CHICKEN_ROAST'],['dairy','V59_CURD_APPLE'],['tuna','V59_TUNA_EGG'],['beans','V59_TUNA_BEAN'],['olives','V59_TUNA_FETA'],['lentils','V59_LENTILS']])assert.ok(blockedRecipeIdsV12([key]).includes(recipe),key+':'+recipe);
 assert.deepEqual(blockedRecipeIdsV12(['quinoa'],catalog),[]);
});

test('V62 seafood, poultry, egg and vegetables honor exact exclusions; historical catalog ignores new squid',()=>{
 for(const [key,id] of [['pollock','V62_POLLOCK_PATTIES'],['fish','V62_POLLOCK_PATTIES'],['seafood','V62_SQUID_STEAM'],['squid','V62_SQUID_STEAM'],['chicken','V62_CUCUMBER_CHICKEN_ROLL'],['turkey','V62_TURKEY_MEATBALLS'],['buckwheat','V62_CHICKEN_BUCKWHEAT_SOUP'],['egg','V62_SHAKSHUKA'],['wheat','V62_EGG_WHITE_TOAST'],['broccoli','V62_ROAST_VEG_MIX']])assert.ok(blockedRecipeIdsV12([key]).includes(id));
 assert.deepEqual(blockedRecipeIdsV12(['squid'],catalog),[]);
});
