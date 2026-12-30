import test from 'node:test';
import assert from 'node:assert/strict';
import {allowedDrinkIdsByPolicyV49,decodeDrinkPreferencesV49,drinkAllowedByPolicyV49,drinkTraitsV49,proposedDrinkPreferencesV49} from '../stagingDrinkPolicyV49';
const all=Object.keys(drinkTraitsV49).map(id=>({id,role:'BEVERAGE'}));
const normal={enabled:true,noAddedMilk:false,avoidCaffeine:false,lactoseFree:false};
test('broad eligible list replaces singleton; explicit disabled generates no drinks',()=>{
 const ids=allowedDrinkIdsByPolicyV49(all,normal);
 assert(ids.includes('V35_BD02')&&ids.includes('V49_COCOA_WATER')&&ids.includes('V49_RYAZHENKA')&&ids.includes('V49_YOGURT'));
 assert(!ids.includes('V49_RYAZHENKA_LF'));
 assert(!ids.some(id=>drinkTraitsV49[id].caffeine==='decaf'));
 assert.deepEqual(allowedDrinkIdsByPolicyV49(all,{...normal,enabled:false}),[]);
});
test('all eight filter combinations intersect; unknown identities fail closed',()=>{
 for(const noAddedMilk of [true,false])for(const avoidCaffeine of [true,false])for(const lactoseFree of [true,false]){
 const p={...normal,noAddedMilk,avoidCaffeine,lactoseFree};
 const ids=allowedDrinkIdsByPolicyV49([...all,{id:'unknown',role:'BEVERAGE'},{id:'V35_BD02',role:'MAIN_COMPONENT'}],p);
 assert(ids.length>0);assert(!ids.includes('unknown'));
 for(const id of ids){const t=drinkTraitsV49[id];assert(!noAddedMilk||!t.addedMilk);assert(t.caffeine==='none'||t.caffeine===(avoidCaffeine?'decaf':'regular'));assert(!t.dairy||t.lactoseFree===lactoseFree);}
 assert(!drinkAllowedByPolicyV49('toString',p));
 }
});
test('decaf and chamomile are alternatives under caffeine avoidance; cocoa excluded',()=>{
 const ids=allowedDrinkIdsByPolicyV49(all,{...normal,avoidCaffeine:true});
 assert(ids.includes('V49_DECAF')&&ids.includes('V49_CHAMOMILE'));
 assert(!ids.includes('V49_COCOA_WATER')&&!ids.includes('V35_BD02'));
});
test('no added milk still allows fermented dairy; lactose free switches those independently',()=>{
 const ids=allowedDrinkIdsByPolicyV49(all,{...normal,noAddedMilk:true,lactoseFree:true});
 assert(ids.includes('V49_KEFIR_LF')&&ids.includes('V49_RYAZHENKA_LF')&&ids.includes('V49_YOGURT_LF'));
 assert(!ids.includes('V49_TEA_LF')&&!ids.includes('V49_RYAZHENKA')&&!ids.includes('V35_BD05'));
});
test('old choices provide a non-mutating proposal; malformed flags rejected',()=>{
 assert.deepEqual(proposedDrinkPreferencesV49(['V35_BD05']),normal);
 assert.equal(proposedDrinkPreferencesV49([]).enabled,false);
 assert.deepEqual(decodeDrinkPreferencesV49(normal),normal);
 assert.throws(()=>decodeDrinkPreferencesV49({...normal,enabled:'yes'}));
 assert.throws(()=>decodeDrinkPreferencesV49({...normal,extra:true}));
});
test('green tea is regular caffeine, chamomile remains herbal and both are milk-free',()=>{
 for(const lactoseFree of [false,true]){
  const p={...normal,noAddedMilk:true,lactoseFree};
  assert(drinkAllowedByPolicyV49('V51_GREEN_TEA',p));
  assert(drinkAllowedByPolicyV49('V49_CHAMOMILE',p));
  assert(!drinkAllowedByPolicyV49('V51_GREEN_TEA',{...p,avoidCaffeine:true}));
  assert(drinkAllowedByPolicyV49('V49_CHAMOMILE',{...p,avoidCaffeine:true}));
 }
});

test('specialized variants are opt-in independently, including simultaneous selections',()=>{
 const base={...normal,noAddedMilk:true};
 assert.deepEqual(allowedDrinkIdsByPolicyV49(all,base),['V35_BD01','V35_BD02','V35_BD03','V49_CHAMOMILE','V49_COCOA_WATER','V49_RYAZHENKA','V49_YOGURT','V51_GREEN_TEA']);
 for(const avoidCaffeine of [false,true])for(const lactoseFree of [false,true]){
  const p={...normal,avoidCaffeine,lactoseFree};
  assert.equal(drinkAllowedByPolicyV49('V49_DECAF',p),avoidCaffeine);
  assert.equal(drinkAllowedByPolicyV49('V49_DECAF_MILK',p),avoidCaffeine&&!lactoseFree);
  assert.equal(drinkAllowedByPolicyV49('V49_DECAF_LF',p),avoidCaffeine&&lactoseFree);
  assert.equal(drinkAllowedByPolicyV49('V49_COFFEE_LF',p),!avoidCaffeine&&lactoseFree);
  assert.equal(drinkAllowedByPolicyV49('V35_BD05',p),!avoidCaffeine&&!lactoseFree);
  assert.equal(drinkAllowedByPolicyV49('V49_KEFIR_LF',p),lactoseFree);
  assert.equal(drinkAllowedByPolicyV49('V35_BD03',p),!lactoseFree);
  assert(drinkAllowedByPolicyV49('V49_CHAMOMILE',p));
 }
});
