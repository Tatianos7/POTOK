import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {decodePersonalCatalogV28,personalCatalogDigestV49} from '../../src/services/stagingMultiGoalPilotV4';
import {decodePersonalGoalTargetV5,personalGoalContractV5} from '../../src/services/stagingPersonalGoalTargetV5';
import {canonicalJsonV1,adaptiveNutritionSha256HexV1} from '../../src/utils/adaptiveNutritionWireV1';
import {mealReplacementChoicesV44,verifyPersonalReferenceWeekV5,type WeekV4} from '../../src/services/stagingMultiGoalVarietyV4';
import {eligibleBreakfastDrinksV36} from '../../src/services/stagingMenuPreferencesV36';
import {allowedDrinkIdsByPolicyV49} from '../../src/services/stagingDrinkPolicyV49';
import {blockedRecipeIdsV12} from '../../src/services/stagingPersonalExclusionsV12';

// Regression input is an external, de-identified Staging witness, not committed personal data.
const catalog=await decodePersonalCatalogV28(JSON.parse(readFileSync(process.argv[2],'utf8')),personalCatalogDigestV49);
const sample=JSON.parse(readFileSync(process.argv[3],'utf8')) as {target:Record<string,string>;week:WeekV4};
const snapshot={...sample.target,goalRevision:'a1111111-1111-4111-8111-111111111112'};
const target=await decodePersonalGoalTargetV5({snapshot,targetDigest:await adaptiveNutritionSha256HexV1(new TextEncoder().encode(canonicalJsonV1({domain:personalGoalContractV5,payload:snapshot})))});
const week=sample.week,blocked=blockedRecipeIdsV12(['avocado','banana','cabbage','eggplant','mushrooms'],catalog);
const by=new Map(catalog.map(r=>[r.id,r]));
const before=JSON.stringify(week);
verifyPersonalReferenceWeekV5(catalog,target,week,blocked);
const policy={enabled:true,noAddedMilk:true,avoidCaffeine:false,lactoseFree:false};
const prefsFor=(drinkPolicy:typeof policy)=>{
 const ids=allowedDrinkIdsByPolicyV49(eligibleBreakfastDrinksV36(catalog,target,blocked),drinkPolicy);
 return {revision:1,excludeSoup:false,excludeSmoothie:false,breakfastDrinkId:ids[0]??null,breakfastDrinkIds:ids,drinkPolicy};
};
const current=week[0][0],old=current.find(p=>by.get(p.id)?.role==='BEVERAGE');
assert.equal(old?.id,'V49_DECAF');assert(old);
const options=mealReplacementChoicesV44(catalog,target,week,0,blocked,prefsFor(policy))[0].components.find(c=>c.componentId===old.id)?.options??[];
for(const expected of ['V35_BD01','V35_BD02','V49_COCOA_WATER','V49_CHAMOMILE'])assert(options.some(o=>o.plate.some(p=>p.id===expected)),'missing '+expected);
assert(options.some(o=>!o.plate.some(p=>by.get(p.id)?.role==='BEVERAGE')));
const changed=[];
for(const o of options){
 const next=structuredClone(week);next[0][0]=o.plate;
 const ids=o.plate.filter(p=>by.get(p.id)?.role!=='BEVERAGE').map(p=>p.id);
 assert.deepEqual(ids,current.filter(p=>p.id!==old.id).map(p=>p.id));
 for(const p of o.plate){const q=current.find(x=>x.id===p.id);if(q)assert(Math.abs(q.twelfths-p.twelfths)<=3);if(by.get(p.id)?.role==='BEVERAGE')assert.equal(p.twelfths,12);}
 assert.deepEqual(next.slice(1),week.slice(1));assert.deepEqual(next[0].slice(1),week[0].slice(1));
 const checked=verifyPersonalReferenceWeekV5(catalog,target,next,blocked);
 changed.push({name:o.name,plate:o.plate,totals:checked.totals[0],week:next});
}
const restricted=mealReplacementChoicesV44(catalog,target,week,0,blocked,prefsFor({...policy,avoidCaffeine:true}))[0].components.find(c=>c.componentId===old.id)?.options??[];
assert(restricted.every(o=>!o.plate.some(p=>['V35_BD01','V35_BD02','V49_COCOA_WATER'].includes(p.id))));
const invalid=structuredClone(week);invalid[0][0][1].twelfths=16;
assert.throws(()=>verifyPersonalReferenceWeekV5(catalog,target,invalid,blocked),/V4_BREAKFAST_COMPANION/);
const removed=changed.find(x=>!x.plate.some(p=>by.get(p.id)?.role==='BEVERAGE'));assert(removed);
const restore=mealReplacementChoicesV44(catalog,target,removed.week,0,blocked,prefsFor(policy))[0].components.find(c=>c.componentId==='V48_ADD_DRINK')?.options??[];
for(const expected of ['V35_BD01','V35_BD02'])assert(restore.some(o=>o.plate.some(p=>p.id===expected)),'missing restore '+expected);
assert.equal(JSON.stringify(week),before);
const black=changed.find(x=>x.plate.some(p=>p.id==='V35_BD02'));assert(black);
assert(black.plate.filter(p=>current.some(q=>q.id===p.id&&q.twelfths!==p.twelfths)).length>=1);
console.log('PASS boundary, choices, exclusions, unchanged slots and portions, bounded companion',changed.map(x=>({name:x.name,plate:x.plate,totals:x.totals})));
if(process.argv[4])writeFileSync(process.argv[4],JSON.stringify({target,blocked,changed}));
