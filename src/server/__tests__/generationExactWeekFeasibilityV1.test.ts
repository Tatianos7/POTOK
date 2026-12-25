import test from 'node:test';
import assert from 'node:assert/strict';
import {findExactWeekFeasibilityV1,type WeekDayFactsV1} from '../generationExactWeekFeasibilityV1';
import {enumerateExactDayFeasibilityV1} from '../generationExactDayFeasibilityV1';
import type {GraphNutritionV1} from '../../utils/adaptiveNutritionGraphV1';
const meal=(id:string,family=id,dominant=id,specialty=false,expensive=false)=>({recipes:[{recipeRevision:id,repeatFamily:family,dominantIngredientFamily:dominant}],specialty,expensive});
const day=(...meals:ReturnType<typeof meal>[]):WeekDayFactsV1=>({meals});
function valid(week:readonly WeekDayFactsV1[],ordinary=true){
 const recipes=new Map<string,number>(),family=new Map<string,number>(),dom=new Map<string,number>(),last=new Map<string,number>();
 let special=0,expensive=0;
 for(const [d,day] of week.entries()){
  const today=new Set();
  for(const meal of day.meals){
   if(meal.specialty)special++;if(meal.expensive)expensive++;
   for(const r of meal.recipes){
    if(today.has(r.recipeRevision)||last.has(r.recipeRevision)&&last.get(r.recipeRevision)!==d-1)return false;
    today.add(r.recipeRevision);last.set(r.recipeRevision,d);
    for(const [m,k] of [[recipes,r.recipeRevision],[family,r.repeatFamily],[dom,r.dominantIngredientFamily]] as const)m.set(k,(m.get(k)??0)+1);
   }
  }
 }
 return [...recipes.values()].every(n=>n<=2)&&[...family.values()].every(n=>n<=3)&&[...dom.values()].every(n=>n<=4)
  &&special<=1&&expensive<=2&&(!ordinary||special+expensive===0);
}
function exhaustive(pools:WeekDayFactsV1[][],ordinary:boolean){
 const selected:WeekDayFactsV1[]=[];
 function rec(i:number):boolean{
  if(i===7)return valid(selected,ordinary);
  for(const x of pools[i]){selected.push(x);if(rec(i+1))return true;selected.pop();}return false;
 }
 return rec(0);
}
test('exact feasibility agrees with independent exhaustive search, including ordinary, repeat and family limits',()=>{
 let seed=37;const pick=(n:number)=>(seed=(1664525*seed+1013904223)>>>0)%n;
 for(let trial=0;trial<140;trial++){
  const refs=Array.from({length:9},(_,i)=>meal('r'+i,'f'+(i%6),'d'+(i%5),pick(8)===0,pick(10)===0));
  const pools=Array.from({length:7},()=>Array.from({length:1+pick(3)},()=>day(refs[pick(refs.length)])));
  const ordinary=trial%2===0,got=findExactWeekFeasibilityV1(pools,{ordinaryOnly:ordinary,maxAttempts:100000});
  assert.notEqual(got.status,'SEARCH_LIMIT_REACHED');assert.equal(got.status==='WITNESS_IN_PROVIDED_POOL',exhaustive(pools,ordinary));
  if(got.status==='WITNESS_IN_PROVIDED_POOL')assert.ok(valid(got.optionIndexes.map((o,d)=>pools[d][o]),ordinary));
 }
});
test('unknown after cap, not infeasible; inconsistent identity metadata and special-only day rejected',()=>{
 const pool=Array.from({length:7},(_,i)=>[day(meal('r'+i))]);
 assert.equal(findExactWeekFeasibilityV1(pool,{ordinaryOnly:true,maxAttempts:3}).status,'SEARCH_LIMIT_REACHED');
 const capped=findExactWeekFeasibilityV1(pool,{ordinaryOnly:true,maxAttempts:100,maxLookaheadChecks:3});assert.equal(capped.status,'SEARCH_LIMIT_REACHED');assert.ok(!('optionIndexes' in capped));
 assert.equal(findExactWeekFeasibilityV1(pool,{ordinaryOnly:true,maxAttempts:7}).status,'WITNESS_IN_PROVIDED_POOL');
 const special=[...pool];special[0]=[day(meal('rare','family','dominant',true))];
 assert.equal(findExactWeekFeasibilityV1(special,{ordinaryOnly:true,maxAttempts:100}).status,'NO_WITNESS_IN_PROVIDED_POOL');
 assert.equal(findExactWeekFeasibilityV1(special,{ordinaryOnly:false,maxAttempts:100}).status,'WITNESS_IN_PROVIDED_POOL');
 const drift=[...pool];drift[1]=[day(meal('r0','other'))];assert.throws(()=>findExactWeekFeasibilityV1(drift,{ordinaryOnly:true,maxAttempts:100}),/METADATA_DRIFT/);
});

test('full ordinary source-bound reference computes a week and rejects the cucumber-unavailable control',async()=>{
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
 const axes=['calories','protein','fat','carbs','fiber'] as const;
 const fmt=(n:bigint)=>`${n/1000n}.${String(n%1000n).padStart(3,'0')}`;
 const pools=['breakfast','lunch','dinner','snack'].map(type=>recipeRows.filter((r:any)=>r.mealTypes.includes(type)).map((r:any)=>{
  let values:bigint[];
  let ingredientKeys:readonly string[];
  if(r.sourceAlreadyPublishedStage){
   const old=previous.entries.find((e:any)=>e.recipeId===r.existingManifestEntryIdentity.recipeId).recipeSnapshot;
   // The two retained entries predate the source packet. Verify their exact
   // ingredient names from their pinned manifest rather than guessing that they
   // contain none of the ingredients examined by the availability fixture.
   const oldNames=old.ingredients.map((i:any)=>i.displayNameSnapshot);
   const knownOldNames=r.id==='control_20261225_stage_chicken'
    ? ['Грудка куриная без кожи','Булгур medium/coarse','Кабачок с кожицей','Масло оливковое','Вода']
    : ['Говяжий фарш 15%','Морковь','Масло оливковое','Соль'];
   assert.deepEqual(oldNames,knownOldNames);
   ingredientKeys=r.id==='control_20261225_stage_chicken'
    ? ['chicken','bulgur','zucchini','oil','water']
    : ['beef','carrot','oil','salt'];
   const servings=exact(old.baseYield.servings)/1000n;
   values=axes.map(a=>old.ingredients.reduce((sum:bigint,i:any)=>sum+round(exact(i.nutrition[a]),servings),0n));
  }else{
   ingredientKeys=r.ingredientInputs.map((i:any)=>String(i.key));
   values=axes.map(a=>r.ingredientInputs.reduce((sum:bigint,i:any)=>sum+round(exact(sources.get(i.key).chosenPer100g[a])*BigInt(i.grams),100000n),0n));
  }
  return {nutrition:Object.fromEntries(axes.map((a,i)=>[a,fmt(values[i])])) as unknown as GraphNutritionV1,recipeRevisions:[r.id],ingredientKeys,facts:meal(r.id,r.repeatFamily,r.dominantFamily)};
 }));
 const b=(min:string,max:string)=>({min,max,target:min});
 const goal={calories:b('1653.000','1753.000'),protein:b('130.500','159.500'),fat:b('58.500','71.500'),carbs:b('113.900','154.100'),fiber:null};
 const exactDays=enumerateExactDayFeasibilityV1(pools,goal,{maxNodes:100000,maxMatches:16384});assert.equal(exactDays.status,'COMPLETE');
 if(exactDays.status!=='COMPLETE')throw Error('unreachable');
 assert.equal(exactDays.matches.length,148);
 const facts=exactDays.matches.map(ix=>day(...ix.map((o,i)=>pools[i][o].facts)));
 const result=findExactWeekFeasibilityV1(Array.from({length:7},()=>facts),{ordinaryOnly:true,maxAttempts:2000000});
 console.log('Exact ordinary weekly witness:',result.status,'attempts:',result.attempts,result.lookaheadChecks);
 assert.equal(result.status,'WITNESS_IN_PROVIDED_POOL');
 if(result.status==='WITNESS_IN_PROVIDED_POOL')assert.ok(valid(result.optionIndexes.map(i=>facts[i])));

 // Nonmedical, offline availability stress case: the same fixed-portion pool,
 // same ranges, no special recipes. It is not a clinical food exclusion claim.
 const unavailable=pools.map(pool=>pool.filter(option=>!option.ingredientKeys.includes('cucumber')));
 const filteredDays=enumerateExactDayFeasibilityV1(unavailable,goal,{maxNodes:100000,maxMatches:16384});
 assert.equal(filteredDays.status,'COMPLETE');
 if(filteredDays.status!=='COMPLETE')throw Error('unreachable');
 assert.equal(filteredDays.matches.length,52);
 const possibleSnacks=new Set(filteredDays.matches.flatMap(ix=>unavailable[3][ix[3]].recipeRevisions));
 assert.equal(possibleSnacks.size,2);
 // Independent optimistic upper bound: even if every surviving snack could
 // occur twice, only four of seven required snack slots can be filled.
 assert.ok(possibleSnacks.size*2<7);
 const filteredFacts=filteredDays.matches.map(ix=>day(...ix.map((o,i)=>unavailable[i][o].facts)));
 const rejected=findExactWeekFeasibilityV1(Array.from({length:7},()=>filteredFacts),{ordinaryOnly:true,maxAttempts:2000000});
 assert.equal(rejected.status,'NO_WITNESS_IN_PROVIDED_POOL');
 assert.ok(!('optionIndexes' in rejected));
});
