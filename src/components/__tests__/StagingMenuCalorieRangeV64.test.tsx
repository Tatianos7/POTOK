import {test} from 'node:test';
import assert from 'node:assert/strict';
import {renderToStaticMarkup} from 'react-dom/server';
import StagingMenuCalorieRangeV64 from '../StagingMenuCalorieRangeV64';
import {personalMenuCalorieRangeV64,personalMenuCalorieToleranceV5} from '../../services/stagingPersonalGoalTargetV5';
const text=(n:number,enabled=true)=>renderToStaticMarkup(<StagingMenuCalorieRangeV64 calories={n} enabled={enabled}/>).replace(/[\u00a0\u202f]/g,' ');
test('menu range matches the confirmed target and existing strict 50 kcal allowance',()=>{
 assert.equal(personalMenuCalorieToleranceV5,50);
 for(const [k,min,max] of [[1798,1748,1848],[1698,1648,1748],[1861,1811,1911],[2100,2050,2150],[1050,1000,1100]]){
  assert.deepEqual(personalMenuCalorieRangeV64(k),[min,max]);
  const fmt=(n:number)=>n.toLocaleString('ru-RU').replace(/[\u00a0\u202f]/g,' ');
  assert(text(k).includes(`${fmt(min)}–${fmt(max)} ккал`));
  assert(text(k).includes('Диапазон меню на день:'));
 }
});
test('does not imply a menu range for non-Premium or unsupported calorie targets',()=>{
 assert.equal(text(1798,false),'');
 for(const k of [1000,1049,NaN,Infinity,-5,1700.5])assert.equal(text(k),'');
});
