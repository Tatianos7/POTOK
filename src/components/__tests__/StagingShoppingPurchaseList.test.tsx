import test from 'node:test';
import assert from 'node:assert/strict';
import {renderToStaticMarkup} from 'react-dom/server';
import StagingShoppingPurchaseList,{unifiedShoppingRows} from '../StagingShoppingPurchaseList';
import {deriveShoppingProcurement} from '../../services/stagingShoppingProcurement';
import type {ShoppingLineV6} from '../../services/stagingPersonalShoppingV6';
const l=(identity:string,state:string,amount:number,name:string,recipeIds:string[],unit='g',kind:'food'|'water'='food'):ShoppingLineV6=>({identity,state,unit,kind,name,amount12:Math.round(amount*12000),occurrences:1,recipeIds});
const rawChicken='canonical:b2a26e9d-8c1c-476b-971f-36d9bdd92187';
test('direct and converted products appear in one sorted list, each exactly once',()=>{
 const input=[l('reference:05065','cooked',250,'готовая',['D13']),l(rawChicken,'raw',400,'грудка',['P01']),l('reference:99999','raw',500,'Апельсин',['other']),l('reference:20009','dry',60,'Гречка на воде, без масла',['D01']),l('reference:01129','cooked',300,'яйца',['D18']),l('canonical:77e37526-dc52-5699-af3e-9c2e50ad6538','raw',350,'яйцо',['P03'])];const before=JSON.stringify(input);const p=deriveShoppingProcurement(input);const rows=unifiedShoppingRows(p);assert.equal(rows.length,4);assert.deepEqual(rows.map(x=>x.name),['Апельсин','Гречка обжаренная, сухая','Куриная грудка, сырое филе без кожи и костей','Яйца куриные, целые']);assert.deepEqual(rows.map(x=>x.primary),['500 г','60 г','≈ 709 г','≈ 13 шт.']);assert.equal(JSON.stringify(input),before);assert.equal(rows[2].source,'Texas A&M AgriLife, табл. 1');
 const html=renderToStaticMarkup(<StagingShoppingPurchaseList procurement={p} catalog={[]}/>);assert.equal((html.match(/<ul aria-label="Список покупок"/g)??[]).length,1);assert.equal((html.match(/<details class=/g)??[]).length,4);assert.doesNotMatch(html,/<details[^>]*\bopen=""/);assert.match(html,/250 г готового по рецептам \+ 400 г/);assert.match(html,/Источник:/);assert.doesNotMatch(html,/Купить ориентировочно|Продукты до приготовления/);
});
test('unresolved cooked rows and preparation water never masquerade as purchase totals',()=>{
 const input=[l('reference:99999','cooked',150,'Неизвестный',['other']),l('water:35ff5028-1446-4066-a3e1-80363b627a70','as-sold',500,'Вода',['D01'],'ml','water')];const p=deriveShoppingProcurement(input);assert.equal(p.held.length,1);assert.equal(p.water.length,1);assert.equal(unifiedShoppingRows(p).length,0);const html=renderToStaticMarkup(<StagingShoppingPurchaseList procurement={p} catalog={[]}/>);assert.match(html,/Нет позиций/);assert.doesNotMatch(html,/Неизвестный|Вода/);
});
test('different identities or preparation forms are not collapsed by display name',()=>{
 const p=deriveShoppingProcurement([l('reference:11111','raw',100,'Фасоль',['a']),l('reference:22222','frozen',100,'Фасоль',['b'])]);const rows=unifiedShoppingRows(p);assert.equal(rows.length,2);assert.notEqual(rows[0].key,rows[1].key);const h=renderToStaticMarkup(<StagingShoppingPurchaseList procurement={p} catalog={[]}/>);assert.match(h,/замороженный/);assert.match(h,/сырой, съедобная часть/);
});
test('volume and whole egg approximations remain intact',()=>{
 const p=deriveShoppingProcurement([l('reference:01174','as-sold',246,'Молоко',['a']),l('canonical:77e37526-dc52-5699-af3e-9c2e50ad6538','raw',125,'Яйцо',['b'])]);const rows=unifiedShoppingRows(p);assert.deepEqual(rows.map(x=>x.primary),['≈ 240 мл','≈ 3 шт.']);assert.match(rows[1].detail!,/125 г без скорлупы/);
});

test('chicken crisps Q6 and boiled chicken are listed together as raw purchase estimate',()=>{
 const p=deriveShoppingProcurement([l('reference:05065','cooked',162,'Грудка куриная, приготовленная в воде',['Q6','D13']),l(rawChicken,'raw',75,'Грудка сырая',['P01'])]);
 assert.equal(p.held.length,0);const rows=unifiedShoppingRows(p);assert.equal(rows.length,1);assert.equal(rows[0].name,'Куриная грудка, сырое филе без кожи и костей');assert.equal(rows[0].primary,'≈ 275 г');
 const h=renderToStaticMarkup(<StagingShoppingPurchaseList procurement={p} catalog={[]}/>);assert.match(h,/≈ 275 г/);assert.match(h,/162 г готового по рецептам \+ 75 г/);assert.equal((h.match(/<details class=/g)??[]).length,1);
});
