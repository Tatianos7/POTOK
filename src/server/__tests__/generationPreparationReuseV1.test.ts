import test from 'node:test';
import assert from 'node:assert/strict';
import {findExactWeekFeasibilityV1,type WeekDayFactsV1} from '../generationExactWeekFeasibilityV1';
import {enumerateExactDayFeasibilityV1} from '../generationExactDayFeasibilityV1';
import {dayPreparationReuseV1,isReusablePreparationV1} from '../../utils/mealPreparationReuseV1';

const n={calories:'400.000',protein:'30.000',fat:'10.000',carbs:'40.000',fiber:'5.000'};
const goal={calories:{min:'800.000',target:'800.000',max:'800.000'},protein:{min:'60.000',target:'60.000',max:'60.000'},fat:{min:'20.000',target:'20.000',max:'20.000'},carbs:{min:'80.000',target:'80.000',max:'80.000'},fiber:null};
const a={nutrition:n,recipeRevisions:['gravy','buckwheat'],reusableRecipeRevisions:['gravy','buckwheat']};
const b={nutrition:n,recipeRevisions:['gravy','rice'],reusableRecipeRevisions:['gravy','rice']};
const opts={maxNodes:100,maxMatches:10};
const matches=(result:ReturnType<typeof enumerateExactDayFeasibilityV1>)=>{assert.equal(result.status,'COMPLETE');if(result.status!=='COMPLETE')throw Error('test search exceeded');return result.matches;};
test('two portions of the same preparation pass only under the opt-in rule with different compositions and both portions counted',()=>{
 assert.deepEqual(matches(enumerateExactDayFeasibilityV1([[a],[b]],goal,opts)),[]);
 assert.deepEqual(matches(enumerateExactDayFeasibilityV1([[a],[b]],goal,{...opts,allowPreparationReuse:true})),[[0,0]]);
 const one={...goal,calories:{min:'400.000',target:'400.000',max:'400.000'}};
 assert.deepEqual(matches(enumerateExactDayFeasibilityV1([[a],[b]],one,{...opts,allowPreparationReuse:true})),[]);
 assert.deepEqual(matches(enumerateExactDayFeasibilityV1([[a],[a]],goal,{...opts,allowPreparationReuse:true})),[]);
 const complete={...a,reusableRecipeRevisions:['buckwheat']};
 assert.throws(()=>enumerateExactDayFeasibilityV1([[complete],[b]],goal,{...opts,allowPreparationReuse:true}),/METADATA_DRIFT/);
 assert.equal(isReusablePreparationV1({role:'MAIN_COMPONENT',anchorKind:'COMPLETE'}),false);
 assert.equal(isReusablePreparationV1({role:'MAIN_COMPONENT',anchorKind:'PARTIAL'}),true);
 assert.equal(isReusablePreparationV1({role:'CARB_SIDE',anchorKind:'NONE'}),true);
 assert.equal(isReusablePreparationV1({role:'BEVERAGE',anchorKind:'NONE'}),false);
});
test('repeating three times, duplicating one recipe in a plate, or reordering an identical plate fails',()=>{
 const r={recipeRevision:'gravy',reusable:true}, s=(v:string)=>({recipeRevision:v,reusable:true});
 assert(dayPreparationReuseV1([[r,s('rice')],[r,s('buckwheat')]],true));
 assert(!dayPreparationReuseV1([[r,s('rice')],[s('rice'),r]],true));
 assert(!dayPreparationReuseV1([[r,r]],true));
 assert(!dayPreparationReuseV1([[r,s('rice')],[r,s('buckwheat')],[r,s('vegetables')]],true));
 assert(!dayPreparationReuseV1([[{...r,reusable:false},s('rice')],[{...r,reusable:false},s('buckwheat')]],true));
});
const fact=(id:string,reusable=false)=>({recipeRevision:id,repeatFamily:'family_'+id,dominantIngredientFamily:'dominant_'+id,reusable});
const meal=(...recipes:ReturnType<typeof fact>[])=>({recipes,specialty:false,expensive:false});
const day=(...meals:ReturnType<typeof meal>[]):WeekDayFactsV1=>({meals});
const repeatDay=(d:number)=>day(meal(fact('gravy',true),fact('side_'+d+'_a',true)),meal(fact('gravy',true),fact('side_'+d+'_b',true)));
const ordinary=(d:number)=>day(meal(fact('complete_'+d)));
const wopt={ordinaryOnly:true,maxAttempts:1000,allowPreparationReuse:true};
test('weekly selection counts two distinct adjacent preparation days, not four eaten portions',()=>{
 const pools=Array.from({length:7},(_,i)=>[i<2?repeatDay(i):ordinary(i)]);
 assert.equal(findExactWeekFeasibilityV1(pools,{...wopt,allowPreparationReuse:false}).status,'NO_WITNESS_IN_PROVIDED_POOL');
 assert.equal(findExactWeekFeasibilityV1(pools,wopt).status,'WITNESS_IN_PROVIDED_POOL');
 for(const indices of [[0,2],[0,1,2]]){
  const alternative=Array.from({length:7},(_,i)=>[indices.includes(i)?repeatDay(i):ordinary(i)]);
  assert.equal(findExactWeekFeasibilityV1(alternative,wopt).status,'NO_WITNESS_IN_PROVIDED_POOL');
 }
});
