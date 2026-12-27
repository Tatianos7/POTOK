import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {generateVarietyReferenceWeek,verifyVarietyReferenceWeek,swapVarietyReferenceSide,varietyReferenceSnackIds,formerFishSnack,mainProteinGroup,type VarietyRecipe} from '../stagingComponentVarietyV3';
const catalog=JSON.parse(readFileSync(new URL('./fixtures/componentVarietyReferenceV3.json',import.meta.url),'utf8')) as VarietyRecipe[];
const by=new Map(catalog.map(x=>[x.id,x]));
const result=generateVarietyReferenceWeek(catalog);
const sig=(ids:string[])=>JSON.stringify([...ids].sort());
test('47 pinned reference candidates produce a real varied 7/7 control week, exact daily targets and six snack candidates',()=>{
 assert.equal(catalog.length,47);assert.equal(result.week.length,7);assert.equal(result.counts[3],6);assert.ok(result.distinctDayOptions>0);assert.equal(result.repeatedMainFallback,false);
 for(const d of result.week){assert.equal(d.length,4);assert.notEqual(by.get(d[1][0])!.repeatFamily,by.get(d[2][0])!.repeatFamily);assert.ok(mainProteinGroup[d[1][0]]&&mainProteinGroup[d[2][0]]);assert.notEqual(mainProteinGroup[d[1][0]],mainProteinGroup[d[2][0]]);assert.ok(varietyReferenceSnackIds.includes(d[3][0] as typeof varietyReferenceSnackIds[number]));assert.ok(!d[3].includes(formerFishSnack));}
 assert.equal(new Set(result.week.map(d=>JSON.stringify(d.map(sig).sort()))).size,7);
 for(const t of result.totals){assert.ok(t.calories>=1653&&t.calories<=1753);assert.ok(t.protein>=130.5&&t.protein<=159.5);assert.ok(t.fat>=58.5&&t.fat<=71.5);assert.ok(t.carbs>=113.9&&t.carbs<=154.1);}
 assert.equal(result.mayActivate,false);assert.equal(result.createsDiaryFact,false);assert.equal(result.createsCookEvent,false);
 assert.deepEqual(verifyVarietyReferenceWeek(catalog,result.week),result.totals);
});
test('an actual reusable main occurs on adjacent days in different combinations, not twice that day',()=>{
 const found=result.week.slice(0,6).some((d,i)=>d.slice(1,3).some(m=>m.length===2&&by.get(m[0])?.anchor==='PARTIAL'&&result.week[i+1].slice(1,3).some(n=>n.length===2&&n[0]===m[0]&&n[1]!==m[1])));
 assert.ok(found);
});
test('main dish pretending to be snack, irrelevant side and duplicate day fail closed even with old tag',()=>{
 const clone=()=>structuredClone(result.week);
 const fish=clone();fish[0][3]=[formerFishSnack];assert.throws(()=>verifyVarietyReferenceWeek(catalog,fish),/VARIETY_SLOT/);
 const main=clone();main[0][3]=main[0][1];assert.throws(()=>verifyVarietyReferenceWeek(catalog,main),/VARIETY_SLOT/);
 const unknown=clone();unknown[0][3]=['fake'];assert.throws(()=>verifyVarietyReferenceWeek(catalog,unknown),/VARIETY_UNADMITTED/);
 const duplicated=clone();duplicated[1]=duplicated[0];assert.throws(()=>verifyVarietyReferenceWeek(catalog,duplicated),/VARIETY_IDENTICAL_DAY/);
});
test('a valid side-only swap from the actual generated week preserves every other slot and exact daily targets',()=>{
 let found=false;
 for(let d=0;d<7;d++)for(const j of [1,2])if(result.week[d][j].length===2)for(const side of catalog.filter(x=>x.role==='CARB_SIDE')){
  let changed;try{changed=swapVarietyReferenceSide(catalog,result.week,d,j,side.id);}catch{continue;}
  found=true;const original=structuredClone(changed.week);original[d][j][1]=result.week[d][j][1];assert.deepEqual(original,result.week);
  assert.deepEqual(changed.totals,verifyVarietyReferenceWeek(catalog,changed.week));assert.throws(()=>swapVarietyReferenceSide(catalog,result.week,d,j,formerFishSnack));
 }assert.ok(found);
});
test('bad catalog, false snack permissions and empty source set fail without using demo dishes',()=>{
 assert.throws(()=>generateVarietyReferenceWeek([...catalog,catalog[0]]),/VARIETY_CATALOG/);
 assert.throws(()=>generateVarietyReferenceWeek(catalog.filter(x=>!varietyReferenceSnackIds.includes(x.id as typeof varietyReferenceSnackIds[number]))),/VARIETY_NO_WEEK_WITNESS/);
});
