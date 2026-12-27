import test from 'node:test';
import assert from 'node:assert/strict';
import {shoppingDisplayUnits} from '../stagingShoppingDisplayUnits';
import type {ShoppingLineV6} from '../stagingPersonalShoppingV6';

const line=(identity:string,state:string,amount:number,unit='g',kind:'food'|'water'='food',name='food'):ShoppingLineV6=>({identity,state,unit,kind,name,amount12:Math.round(amount*12000),occurrences:1,recipeIds:['test']});
const raw='canonical:77e37526-dc52-5699-af3e-9c2e50ad6538', cooked='reference:01129', white='reference:01124';
test('raw whole egg count uses source identity and edible weight, not display name',()=>{
  const x=line(raw,'raw',100,'g','food','not an egg alias');const before=JSON.stringify(x);
  assert.equal(shoppingDisplayUnits(x).primary,'≈ 2 шт.');
  assert.match(shoppingDisplayUnits(x).detail!,/100 г без скорлупы/);
  assert.equal(JSON.stringify(x),before);
  assert.equal(shoppingDisplayUnits(line('reference:99999','raw',100,'g','food','Яйцо')).primary,'100 г');
});
test('round whole eggs up once, preserve grams and mention calculation',()=>{
  const r=shoppingDisplayUnits(line(raw,'raw',125));assert.equal(r.primary,'≈ 3 шт.');assert.match(r.detail!,/125 г.*округлено вверх/);
  assert.equal(shoppingDisplayUnits(line(raw,'raw',100.001)).primary,'≈ 3 шт.');
});
test('cooked egg has separate count and explicitly remains cooked weight',()=>{
  const d=shoppingDisplayUnits(line(cooked,'cooked',300));assert.equal(d.primary,'≈ 6 шт.');assert.match(d.detail!,/300 г готовых/);
  assert.equal(shoppingDisplayUnits(line(cooked,'raw',300)).primary,'300 г');
});
test('egg white remains separate measured grams; no purchase conversion to whole eggs',()=>{
  const d=shoppingDisplayUnits(line(white,'raw',100));assert.equal(d.primary,'100 г');assert.match(d.detail!,/4 яиц/);
});
test('milk and oils use food-specific sourced volume, with original grams',()=>{
  for(const [id,g,ml] of [['reference:01174',246,'≈ 240 мл'],['canonical:0c76c008-21ea-468f-bc90-ca24af50609f',13.5,'≈ 15 мл'],['reference:04506',13.6,'≈ 15 мл'],['reference:02048',14.9,'≈ 15 мл'],['reference:02068',14.9,'≈ 15 мл'],['reference:16123',16,'≈ 15 мл'],['reference:09152',244,'≈ 240 мл']] as const){
    const d=shoppingDisplayUnits(line(id,id==='reference:09152'?'raw':'as-sold',g));assert.equal(d.primary,ml);assert.match(d.detail!,/г по рецептам/);
  }
  assert.equal(shoppingDisplayUnits(line('reference:01145','as-sold',15)).primary,'15 г');
  assert.equal(shoppingDisplayUnits(line('reference:01174','raw',246)).primary,'246 г');
});
test('metric units are retained, scaled for large amounts; water distinct from food',()=>{
  assert.equal(shoppingDisplayUnits(line('reference:99999','dry',1800)).primary,'1,8 кг');
  assert.equal(shoppingDisplayUnits(line('reference:99999','as-sold',1250,'ml')).primary,'1,25 л');
  assert.equal(shoppingDisplayUnits(line('reference:99999','as-sold',3,'piece')).primary,'3 шт.');
  const id='water:35ff5028-1446-4066-a3e1-80363b627a70';
  assert.equal(shoppingDisplayUnits(line(id,'as-sold',1200,'g','water')).primary,'≈ 1,2 л');
  assert.equal(shoppingDisplayUnits(line(id,'as-sold',1200,'ml','water')).primary,'1,2 л');
  assert.equal(shoppingDisplayUnits(line(id,'as-sold',500,'g','food')).primary,'500 г');
});
test('small quantities never show zero and unknown foods keep grams',()=>{
  assert.equal(shoppingDisplayUnits(line('reference:99999','as-sold',0.001)).primary,'0,001 г');
  assert.equal(shoppingDisplayUnits(line('reference:99999','as-sold',1/12000)).primary,'< 0,001 г');
  assert.match(shoppingDisplayUnits(line('reference:04506','as-sold',0.001)).primary,/≈ < 0,1 мл/);
});
