import test from 'node:test';
import assert from 'node:assert/strict';
import {enumerateExactDayFeasibilityV1} from '../generationExactDayFeasibilityV1';
import type {GraphNutritionV1} from '../../utils/adaptiveNutritionGraphV1';
const fmt=(n:number)=> (n/1000).toFixed(3);
const nutr=(values:number[]):GraphNutritionV1=>Object.fromEntries(['calories','protein','fat','carbs','fiber'].map((a,i)=>[a,fmt(values[i]??0)])) as unknown as GraphNutritionV1;
const b=(lo:number,hi:number)=>({min:fmt(lo),max:fmt(hi),target:fmt(lo)});
const limits={maxNodes:100000,maxMatches:16384};
const c=(v:number[],...r:string[])=>({nutrition:nutr(v),recipeRevisions:r});
type C=ReturnType<typeof c>;
const axes=['calories','protein','fat','carbs','fiber'] as const;
function exhaustive(pools:C[][],goal:Parameters<typeof enumerateExactDayFeasibilityV1>[1]){
 const out:number[][]=[];
 function run(path:number[],total:number[],seen:string[]){
  if(path.length===pools.length){
   if(axes.every((a,i)=>!goal[a]||(total[i]>=Math.round(+goal[a]!.min*1000)&&total[i]<=Math.round(+goal[a]!.max*1000))))out.push(path);
   return;
  }
  pools[path.length].forEach((opt,i)=>{
   const next=[...seen,...opt.recipeRevisions];if(new Set(next).size!==next.length)return;
   run([...path,i],total.map((v,j)=>v+Math.round(+opt.nutrition[axes[j]]*1000)),next);
  });
 }
 run([],axes.map(()=>0),[]);return out;
}
test('exact interval pruning equals exhaustive cartesian enumeration for mixed bounds, zero, duplicates and five axes',()=>{
 let seed=5;const pick=(n:number)=>(seed=(1664525*seed+1013904223)>>>0)%n;
 for(let trial=0;trial<220;trial++){
  const pools=Array.from({length:1+pick(5)},()=>Array.from({length:1+pick(5)},()=>c(axes.map(()=>pick(15)),String(pick(7)),...(pick(4)===0?[String(pick(7))]:[]))));
  const goal={calories:b(pick(20),20+pick(30)),protein:b(0,pick(70)),fat:trial%2?null:b(pick(20),20+pick(30)),carbs:b(0,pick(60)),fiber:trial%3?null:b(0,pick(60))};
  const got=enumerateExactDayFeasibilityV1(pools,goal,limits);
  assert.equal(got.status,'COMPLETE');if(got.status==='COMPLETE')assert.deepEqual(got.matches,exhaustive(pools,goal));
 }
});
test('bounds inclusive exactly, and resource exhaustion never returns a partial set',()=>{
 const goal={calories:b(2000,2000),protein:b(2,2),fat:b(0,0),carbs:b(0,0),fiber:null};
 const pool=[[c([1000,1,0,0],'a'),c([1000,1,0,0],'b')],[c([1000,1,0,0],'c'),c([1000,1,0,0],'d')]];
 const got=enumerateExactDayFeasibilityV1(pool,goal,limits);
 assert.equal(got.status,'COMPLETE');if(got.status==='COMPLETE')assert.deepEqual(got.matches,[[0,0],[0,1],[1,0],[1,1]]);
 for(const budget of [{maxNodes:2,maxMatches:100},{maxNodes:100,maxMatches:3}]){
  const limited=enumerateExactDayFeasibilityV1(pool,goal,budget);assert.equal(limited.status,'RESOURCE_LIMIT_REACHED');assert.ok(!('matches' in limited));
 }
});
test('meaningful pruning: a 50^4 pool proves impossibility at its root',()=>{
 const pool=Array.from({length:4},(_,j)=>Array.from({length:50},(_,i)=>c([1000,100,100,100],`${j}-${i}`)));
 const goal={calories:b(5000,6000),protein:null,fat:null,carbs:null,fiber:null};
 const result=enumerateExactDayFeasibilityV1(pool,goal,limits);
 assert.deepEqual(result,{status:'COMPLETE',visitedNodes:1,matches:[]});
});

test('all ordinary 24-catalog reference choices exceed Cartesian legacy cap but prune exactly without dropping a possible day',async()=>{
 const {readFile}=await import('node:fs/promises');
 const base=new URL('../../../docs/premium/drafts/starter-catalog/',import.meta.url);
 const read=async(name:string)=>JSON.parse(await readFile(new URL(name,base),'utf8'));
 const v2=await read('control-1703-source-bound-week-v2.json'),v3=await read('control-1703-ordinary-week-v3.json');
 const previous=await read('staging-publication/dinner-successor-manifest.json');
 const sources=new Map<string,any>(v2.sources.map((s:any)=>[s.key,s]));
 const special=new Set(v3.priorStageRecipeSpecialtyIds);
 const recipeRows=[...v2.recipes,...v3.newRecipes].filter((r:any)=>!special.has(r.id));
 const exact=(value:string)=>{const [w,f='']=value.split('.');return BigInt(w)*1000000n+BigInt(f.padEnd(6,'0'))};
 const round=(n:bigint,d:bigint)=>(n+d/2n)/d;
 const pools=['breakfast','lunch','dinner','snack'].map(type=>recipeRows.filter((r:any)=>r.mealTypes.includes(type)).map((r:any)=>{
  if(r.sourceAlreadyPublishedStage){
   const old=previous.entries.find((e:any)=>e.recipeId===r.existingManifestEntryIdentity.recipeId).recipeSnapshot;
   const servings=exact(old.baseYield.servings)/1000n;
   return c(axes.map(a=>Number(old.ingredients.reduce((sum:bigint,i:any)=>sum+round(exact(i.nutrition[a]),servings),0n))),r.id);
  }
  return c(axes.map(a=>Number(r.ingredientInputs.reduce((sum:bigint,i:any)=>sum+round(exact(sources.get(i.key).chosenPer100g[a])*BigInt(i.grams),100000n),0n))),r.id);
 }));
 const product=pools.reduce((n,p)=>n*p.length,1);assert.ok(product>1024);
 const goal={calories:b(1653000,1753000),protein:b(130500,159500),fat:b(58500,71500),carbs:b(113900,154100),fiber:null};
 const got=enumerateExactDayFeasibilityV1(pools,goal,limits);
 assert.equal(got.status,'COMPLETE');if(got.status==='COMPLETE'){
  assert.deepEqual(got.matches,exhaustive(pools,goal));
  assert.ok(got.matches.length>16); // week pool capacity is an independent problem; not fixed by pruning alone.
  assert.ok(got.visitedNodes<product+product/2);
  console.log(`Ordinary candidate day pool: ${product} raw combinations, ${got.matches.length} necessary feasible matches, ${got.visitedNodes} visited nodes`);
 }
});
