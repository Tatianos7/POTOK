import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveMealPrepV53} from '../stagingMealPrepV53';
import {personalCatalogDigestV51,type MultiGoalRecipe} from '../stagingMultiGoalPilotV4';
import type {PersonalDraftV5} from '../stagingPersonalGoalPilotV5';
import {rollingCalendarDatesV17,type PersonalCalendarV17} from '../stagingPersonalCalendarV17';
import type {FactStatusV25} from '../stagingPersonalFactV25';
const dates=rollingCalendarDatesV17('2026-12-29'),goalRevision='a1111111-1111-4111-8111-111111111112';
const makeRecipe=(id:string,role='MAIN_COMPONENT')=>({id,name:id,role,reusable:true,ingredients:[]}) as unknown as MultiGoalRecipe;
const recipes=[makeRecipe('P03'),makeRecipe('D03','CARB_SIDE'),makeRecipe('S02','SALAD'),makeRecipe('V49_CHAMOMILE','BEVERAGE'),makeRecipe('V35_SM02','EXTRA'),makeRecipe('D18','EXTRA'),makeRecipe('D06','CARB_SIDE'),makeRecipe('V35_P15','VEGETABLE_SIDE'),makeRecipe('Q4','EXTRA'),makeRecipe('unknown')];
const catalog=[...recipes,...Array.from({length:206-recipes.length},(_,i)=>makeRecipe('other'+i))];
const draft={catalogDigest:personalCatalogDigestV51,version:4,target:{snapshot:{goalRevision}},days:Array.from({length:7},(_,i)=>({day:i+1,meals:[{mealType:'breakfast',portions:[{id:'D18',twelfths:12},{id:'V49_CHAMOMILE',twelfths:12},{id:'Q4',twelfths:12}]},{mealType:'lunch',portions:[{id:'P03',twelfths:i%2?15:12},{id:'D03',twelfths:12},{id:'S02',twelfths:12}]},{mealType:'dinner',portions:[{id:'V35_P15',twelfths:12},{id:'D06',twelfths:12}]},{mealType:'snack',portions:[{id:'V35_SM02',twelfths:12},{id:'unknown',twelfths:12}]}]}))} as unknown as PersonalDraftV5;
const calendar={goalRevision,version:4,revision:2,startDate:dates[0],dates} as PersonalCalendarV17;
const fact={goalRevision,version:4,calendarRevision:2,today:dates[1],recorded:[{date:dates[1],mealType:'lunch'}]} as FactStatusV25;
test('current and upcoming only, already recorded meal skipped; exact count and factors; no mutations',()=>{
 const before=JSON.stringify({draft,catalog,calendar,fact});const a=deriveMealPrepV53(draft,catalog,calendar,dates[1],[],fact)!;
 assert.equal(a.todayIncluded,true);const p=a.groups.find(x=>x.recipe.id==='P03')!;
 assert.equal(p.occurrences.length,5);assert.equal(p.totalTwelfths,66);assert.equal(p.occurrences[0].date,dates[2]);assert.equal(p.occurrences[0].twelfths,12);
 assert.equal(a.groups.find(x=>x.recipe.id==='V35_P15')!.occurrences.length,6);
 assert(!a.groups.some(x=>['D18','D06','V49_CHAMOMILE','S02','V35_SM02','unknown'].includes(x.recipe.id)));
 assert.equal(JSON.stringify({draft,catalog,calendar,fact}),before);
});
test('unknown/stale fact status excludes today, and current exclusions always apply',()=>{
 for(const f of [null,{...fact,version:3},{...fact,today:dates[0]}]){const a=deriveMealPrepV53(draft,catalog,calendar,dates[1],['P03','D03'],f)!;assert.equal(a.todayIncluded,false);assert(a.groups.every(g=>g.recipe.id!=='P03'&&g.recipe.id!=='D03'&&g.occurrences.every(o=>o.date>dates[1])));}
});
test('fail closed for wrong catalogue revision, sizes, calendar binding and unknown recipe',()=>{
 assert.equal(deriveMealPrepV53({...draft,catalogDigest:'unknown'},catalog,calendar,dates[1],[],fact),null);
 assert.equal(deriveMealPrepV53(draft,catalog.slice(1),calendar,dates[1],[],fact),null);
 assert.equal(deriveMealPrepV53(draft,catalog,{...calendar,version:5},dates[1],[],fact),null);
 assert.equal(deriveMealPrepV53(draft,catalog,{...calendar,dates:dates.slice().reverse()},dates[1],[],fact),null);
 const bad=structuredClone(draft);bad.days[3].meals[0].portions[0].id='missing';assert.equal(deriveMealPrepV53(bad,catalog,calendar,dates[1],[],fact),null);
});
test('new draft version recomputes quantities, while no remaining days produces no advice',()=>{
 const next=structuredClone(draft);next.version=5;next.days[3].meals[1].portions[0].twelfths=18;
 const a=deriveMealPrepV53(next,catalog,{...calendar,version:5},dates[1],[],{...fact,version:5})!;
 assert.equal(a.groups.find(x=>x.recipe.id==='P03')!.totalTwelfths,69);
 assert.deepEqual(deriveMealPrepV53(draft,catalog,calendar,'2027-01-05',[],null)?.groups,[]);
});

test('includes every eligible single breakfast and cross-meal component without duplicates, plus safe dry breakfast prep',()=>{
 const next=structuredClone(draft);const c=structuredClone(catalog);
 const old=c.findIndex(r=>r.id==='other0');c[old]={...makeRecipe('H1'),name:'Каша с яблоком',porridge:true,ingredients:[{name:'Крупа',amount:'50',unit:'g',state:'dry'},{name:'Яблоко',amount:'100',unit:'g',state:'raw'}]};
 for(const d of next.days)d.meals[0].portions=d.meals[0].portions.filter(p=>p.id!=='Q4');
 next.days[3].meals[0].portions.push({id:'Q4',twelfths:15},{id:'H1',twelfths:12});
 next.days[4].meals[3].portions.push({id:'D03',twelfths:9});
 const advice=deriveMealPrepV53(next,c,calendar,dates[1],[],fact)!;
 assert.equal(advice.startDate,dates[0]);assert.equal(advice.endDate,dates[6]);assert.equal(advice.today,dates[1]);
 const single=advice.groups.find(g=>g.recipe.id==='Q4')!;assert.equal(single.mode,'freeze');assert.equal(single.occurrences.length,1);assert.equal(single.totalTwelfths,15);assert.equal(single.occurrences[0].mealType,'breakfast');
 const porridge=advice.groups.find(g=>g.recipe.id==='H1')!;assert.equal(porridge.mode,'dry');assert.equal(porridge.occurrences.length,1);assert(advice.freshByMeal.breakfast.includes('Каша с яблоком'));
 const shared=advice.groups.filter(g=>g.recipe.id==='D03');assert.equal(shared.length,1);assert.equal(shared[0].occurrences.filter(o=>o.mealType==='snack').length,1);assert.equal(shared[0].totalTwelfths,69);
 assert(!advice.groups.some(g=>['S02','D18','V35_SM02','V49_CHAMOMILE'].includes(g.recipe.id)));
 assert(!deriveMealPrepV53(next,c,calendar,dates[1],['Q4','H1'],fact)!.groups.some(g=>['Q4','H1'].includes(g.recipe.id)));
});
