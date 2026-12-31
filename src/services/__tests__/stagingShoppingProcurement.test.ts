import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveShoppingProcurement,procurementRuleIds,shoppingPurchaseName} from '../stagingShoppingProcurement';
import type {ShoppingLineV6} from '../stagingPersonalShoppingV6';
const l=(identity:string,state:string,amount:number,recipeIds:string[],unit='g',kind:'food'|'water'='food'):ShoppingLineV6=>({identity,state,unit,kind,name:'одинаковое имя',amount12:Math.round(amount*12000),occurrences:1,recipeIds});
const rawEgg='canonical:77e37526-dc52-5699-af3e-9c2e50ad6538', rawChicken='canonical:b2a26e9d-8c1c-476b-971f-36d9bdd92187';
test('adds raw food for other recipes exactly once; preserves confirmed plan',()=>{
 const lines=[l('reference:05065','cooked',150,['D13']),l(rawChicken,'raw',75,['P01']),l('reference:99999','raw',12,['untouched'])];const bytes=JSON.stringify(lines);
 const p=deriveShoppingProcurement(lines);assert.equal(p.estimates.length,1);const e=p.estimates[0];assert.equal(e.estimatedRawGrams,261);assert.equal(e.primary,'≈ 261 г');assert.equal(e.cookedAmount12,150*12000);assert.equal(e.directAmount12,75*12000);assert.deepEqual(e.recipeIds,['D13','P01']);assert.deepEqual(p.direct,[lines[2]]);assert.equal(JSON.stringify(lines),bytes);assert.equal(p.purchaseListComplete,false);
});
test('whole eggs rounded once across raw and boiled needs without merging whites',()=>{
 const p=deriveShoppingProcurement([l(rawEgg,'raw',12.5,['P03']),l('reference:01129','cooked',100,['D18']),l('reference:01124','raw',100,['B14'])]);assert.equal(p.estimates[0].primary,'≈ 3 шт.');assert.equal(p.estimates[0].estimatedRawGrams,113);assert.equal(p.direct[0].identity,'reference:01124');assert.match(p.estimates[0].detail,/100 г готового.*12,5 г/);
});
test('dry pulses may gain water: dry purchase reduced, not multiplied',()=>{
 const p=deriveShoppingProcurement([l('canonical:6a6b5b22-9974-5ef3-97b2-d1c62d7c0b30','cooked',207,['0c4bf1a0-a55f-5b45-a5bc-480c628b5044','34bd3772-0428-5690-998d-36b4a9cd53e3']),l('canonical:bac0fbf6-9be4-5020-8239-230656b2c180','cooked',261,['9a15ba0f-d03a-5a1a-a60f-eb837adc85bb'])]);assert.deepEqual(p.estimates.map(e=>e.estimatedRawGrams),[100,100]);assert.equal(p.held.length,0);
});
test('five fish identities never merge by name or generic coefficient',()=>{
 const ids=['15067','15016','15047','15040','15212'];const p=deriveShoppingProcurement(ids.map((id,i)=>l('reference:'+id,'cooked',70,[['D22','D23','D24','D25','D36'][i]])));assert.equal(p.estimates.length,5);assert.equal(new Set(p.estimates.map(e=>e.purchase)).size,5);assert.ok(p.estimates.every(e=>e.estimatedRawGrams===100&&e.note.includes('Средний выход')));
});
test('recognizes only reviewed identities, states, units and recipes; water isolated',()=>{
 const unknown=l('reference:99999','cooked',100,['D13']),wrongRecipe=l('reference:05065','cooked',100,['unreviewed']),wrongUnit=l('reference:11091','cooked',100,['D07'],'ml'),wrongState=l('reference:05098','raw',100,['D26']),water=l('water:35ff5028-1446-4066-a3e1-80363b627a70','as-sold',100,['D01'],'ml','water');
 const p=deriveShoppingProcurement([unknown,wrongRecipe,wrongUnit,wrongState,water]);assert.equal(p.estimates.length,0);assert.deepEqual(p.held,[unknown,wrongRecipe,wrongUnit]);assert.deepEqual(p.direct,[wrongState]);assert.deepEqual(p.water,[water]);assert.equal(deriveShoppingProcurement([l('reference:05065','cooked',100,['D13','other'])]).held.length,1);
});
test('same direct identity in wrong state/unit stays separate; frozen beans merged only with frozen',()=>{
 const p=deriveShoppingProcurement([l('reference:11061','cooked',88,['D09']),l('reference:11060','frozen',20,['G13']),l('reference:11060','raw',20,['other']),l('reference:11060','frozen',20,['other'],'ml')]);assert.equal(p.estimates[0].estimatedRawGrams,120);assert.equal(p.direct.length,2);
});
test('no rounding at recipe level, tiny values never zero, kg display, no duplicate rule ids',()=>{
 const p=deriveShoppingProcurement([l('reference:15016','cooked',700,['D23']),l('canonical:57244e3d-045e-5495-a2bb-632f8ec3cd4f','raw',0.001,['other'])]);assert.equal(p.estimates[0].primary,'≈ 1,001 кг');assert.equal(deriveShoppingProcurement([l('reference:15016','cooked',1/12000,['D23'])]).estimates[0].primary,'≈ 1 г');assert.equal(new Set(procurementRuleIds).size,21);
});

test('dry ingredients use exact purchase labels, not names of cooked dishes',()=>{
 const x=l('reference:20009','dry',60,['D01']);const old=JSON.stringify(x);assert.equal(shoppingPurchaseName(x),'Гречка обжаренная, сухая');assert.equal(JSON.stringify(x),old);assert.equal(shoppingPurchaseName(l('reference:20009','cooked',60,['other'])),'одинаковое имя');assert.equal(shoppingPurchaseName(l('reference:99999','dry',60,['other'])),'одинаковое имя');
});
test('new snack hard-boiled egg shares existing egg purchase line with raw syrniki egg',()=>{
 const p=deriveShoppingProcurement([l(rawEgg,'raw',25,['Q4']),l('reference:01129','cooked',50,['Q11'])]);
 assert.equal(p.estimates.length,1);assert.equal(p.estimates[0].primary,'≈ 2 шт.');assert.equal(p.estimates[0].estimatedRawGrams,75);assert.deepEqual(p.estimates[0].recipeIds,['Q11','Q4']);assert.equal(p.held.length,0);assert.equal(p.direct.length,0);
});
test('green tea is counted as a prepared drink, not 250 g of dry leaves',()=>{
 const line=l('canonical:29e7a924-074b-5c30-94a1-4af3c6b4e5ec','cooked',250,['V51_GREEN_TEA']);
 const p=deriveShoppingProcurement([line]);
 assert.deepEqual(p.preparedDrinks,[line]);assert.equal(p.direct.length,0);assert.equal(p.held.length,0);assert.equal(p.estimates.length,0);
 const historic=l('reference:14278','cooked',250,['DR_GREEN_TEA']);
 assert.deepEqual(deriveShoppingProcurement([historic]).preparedDrinks,[historic]);
});

test('Q6 bread crisps with cooked chicken share the same exact purchase estimate as D13 and raw chicken',()=>{
 const lines=[l('reference:05065','cooked',162,['D13','Q6']),l(rawChicken,'raw',75,['P01'])];
 const before=JSON.stringify(lines),p=deriveShoppingProcurement(lines);
 assert.equal(p.held.length,0);assert.equal(p.direct.length,0);assert.equal(p.estimates.length,1);
 assert.equal(p.estimates[0].estimatedRawGrams,275);assert.equal(p.estimates[0].primary,'≈ 275 г');
 assert.deepEqual(p.estimates[0].recipeIds,['D13','P01','Q6']);assert.equal(JSON.stringify(lines),before);
 assert.equal(deriveShoppingProcurement([l('reference:05065','cooked',81,['Q6'])]).estimates[0].estimatedRawGrams,100);
});

test('exact raw top-round identity is displayed with a clear Russian purchase name',()=>{
 const line=l('canonical:59fc8866-1444-51b0-a78e-d276f3f60dc5','raw',150,['OLD043']);const original=JSON.stringify(line);
 assert.equal(shoppingPurchaseName(line),'Говядина, верхняя часть бедра, без видимого жира');assert.equal(JSON.stringify(line),original);
 assert.equal(shoppingPurchaseName({...line,state:'cooked'}),line.name);
});

test('boiled and roasted chicken share one purchase with separate verified yields',()=>{
 const lines=[l('reference:05064','cooked',150,['V59_CHICKEN_ROAST']),l('reference:05065','cooked',150,['D13']),l(rawChicken,'raw',75,['V59_CHICKEN_OAT'])];
 const result=deriveShoppingProcurement(lines);assert.equal(result.estimates.length,1);assert.equal(result.direct.length,0);assert.equal(result.held.length,0);
 assert.equal(result.estimates[0].estimatedRawGrams,Math.ceil(150/.73+150/.81+75));assert.deepEqual(result.estimates[0].recipeIds,['D13','V59_CHICKEN_OAT','V59_CHICKEN_ROAST']);
});
test('new white bean and lentil purchase quantities account for absorption',()=>{
 const x=deriveShoppingProcurement([l('reference:16050','cooked',238,['V59_TUNA_BEAN']),l('canonical:bac0fbf6-9be4-5020-8239-230656b2c180','cooked',261,['9a15ba0f-d03a-5a1a-a60f-eb837adc85bb']),l('canonical:cdbc008d-e78a-5140-b939-3ec843ca9306','dry',60,['V59_LENTILS'])]);
 assert.deepEqual(x.estimates.map(y=>y.estimatedRawGrams),[100,160]);assert.equal(x.held.length,0);assert.equal(x.direct.length,0);
});

test('raw seafood from the new recipes merges with the same species only; cooked chicken roll uses existing yield',()=>{
 const items=[l('reference:15067','cooked',140,['D22']),l('reference:15066','raw',200,['V62_POLLOCK_PATTIES']),l('reference:15175','raw',200,['V62_SQUID_STEAM']),l('reference:05065','cooked',81,['V62_CUCUMBER_CHICKEN_ROLL'])];
 const x=deriveShoppingProcurement(items);
 assert.equal(x.held.length,0);assert.equal(x.estimates.find(e=>e.identity==='reference:15067')?.estimatedRawGrams,400);
 assert.equal(x.estimates.find(e=>e.identity==='reference:05065')?.estimatedRawGrams,100);
 assert.deepEqual(x.direct.map(e=>e.identity),['reference:15175']);
});
