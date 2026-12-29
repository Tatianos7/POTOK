import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import methods from '../stagingLegacyRecipeMethodsV40.json';
import {recipeMethodV40} from '../stagingRecipePresentationV40';
import type {MultiGoalRecipe} from '../stagingMultiGoalPilotV4';
const sourceBase=new URL('../../../docs/premium/drafts/starter-catalog/',import.meta.url);
const read=(file:string)=>JSON.parse(readFileSync(new URL(file,sourceBase),'utf8'));
const sources=Object.fromEntries(read('control-1703-source-bound-week-v2.json').sources.map((x:{key:string;name:string})=>[x.key,x.name]));
const recipe=(id:string,data:(typeof methods)[keyof typeof methods]):Pick<MultiGoalRecipe,'id'|'name'|'ingredients'|'method'>=>({id,name:data.name,ingredients:data.ingredients.map(([name,amount,unit,state])=>({name,amount,unit,state}))});
const sorted=(a:string[][])=>a.map(x=>JSON.stringify(x)).sort();
test('all 24 legacy method records match retained source recipe steps and exact portion ingredients',()=>{
 assert.equal(Object.keys(methods).length,24);
 for(const [id,m] of Object.entries(methods)){
  const source=read(m.source);
  if(m.batchServings===2){
   assert.equal(source.authoringRecipeId,m.sourceId);
   assert.equal(Number(source.baseYield.servings),2);
   assert.deepEqual(m.steps,source.steps.map((x:{instruction:string})=>x.instruction));
   assert.deepEqual(m.ingredients,source.ingredients.map((i:{nameRu:string;amount:string;unit:string;state:string})=>[i.nameRu,(Number(i.amount)/2).toFixed(3),i.unit,i.state]));
   assert.match(recipeMethodV40(recipe(id,m))!,/на 2 порции/);
  }else{
   const row=(source.recipes??source.newRecipes).find((x:{id:string})=>x.id===m.sourceId);
   assert.ok(row);
   assert.equal(row.name,m.name);
   assert.deepEqual(row.sourceRecipeSteps??row.steps,m.steps);
   assert.deepEqual(sorted(m.ingredients.map(([name,amount])=>[name,Number(amount).toString()])),sorted(row.ingredientInputs.map((i:{key:string;grams:number})=>[sources[i.key],String(i.grams)])));
   assert.equal(recipeMethodV40(recipe(id,m)),m.steps.join(' '));
  }
 }
});
test('only exact immutable legacy recipe receives its method; never override catalog method',()=>{
 const [id,m]=Object.entries(methods)[0];const r=recipe(id,m);
 assert.equal(recipeMethodV40({...r,id:'another'}),null);
 assert.equal(recipeMethodV40({...r,name:'Different dish'}),null);
 const ingredients=structuredClone(r.ingredients);ingredients[0].amount='999.000';
 assert.equal(recipeMethodV40({...r,ingredients}),null);
 assert.equal(recipeMethodV40({...r,method:'Existing source method'}),'Existing source method');
});
