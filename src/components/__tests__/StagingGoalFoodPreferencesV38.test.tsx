import test from 'node:test';
import assert from 'node:assert/strict';
import {renderToStaticMarkup} from 'react-dom/server';
import {GoalMenuPreferenceChoicesV38} from '../StagingGoalFoodPreferencesV18';
import StagingFoodExclusionsV12 from '../StagingFoodExclusionsV12';
const drinks=[{id:'V35_BD01',name:'Чай без сахара'},{id:'V35_BD05',name:'Кофе с молоком 2%, без сахара'}];
const prefs:import('../../services/stagingMenuPreferencesV36').MenuPreferencesV36={revision:1,excludeSoup:true,excludeSmoothie:false,breakfastDrinkId:'V35_BD05'};
const render=(p={...prefs},disabled=false,confirmed=true)=>renderToStaticMarkup(<GoalMenuPreferenceChoicesV38 menuEdit={p} drinks={drinks} disabled={disabled} hasConfirmedTarget={confirmed} onChange={()=>{}}/>);
test('drinks are independent checkboxes, multiple allowed, empty selection disables drinks',()=>{
 const html=render({...prefs,breakfastDrinkId:'V35_BD01',breakfastDrinkIds:['V35_BD01','V35_BD05']}),inputs=[...html.matchAll(/<input[^>]*type="checkbox"[^>]*>/g)].map(m=>m[0]),drinks=inputs.filter(r=>r.includes('name="goal-breakfast-drink"')),checks=inputs.filter(r=>!r.includes('name="goal-breakfast-drink"'));
 assert.equal(drinks.length,3);assert.equal(drinks.filter(r=>r.includes('checked=""')).length,2);assert(drinks.some(r=>r.includes('checked=""')&&r.includes('value="V35_BD01"')));assert(drinks.some(r=>r.includes('checked=""')&&r.includes('value="V35_BD05"')));
 assert.equal(checks.length,2);assert.doesNotMatch(checks[0],/checked=/);assert.match(checks[1],/checked=""/);assert.match(html,/Без напитка/);assert.doesNotMatch(html,/<select|type="radio"|Предпочтения к меню/);
 assert.match(render({...prefs,breakfastDrinkId:null}),/checked="" value=""/);
});
test('unavailable previous beverage identity stays selected until explicit change; disabled and first-goal states remain accurate',()=>{
 const html=render({...prefs,breakfastDrinkId:'V35_B07'},true,false);
 assert.match(html,/<fieldset disabled=""/);assert.match(html,/Какао с молоком \(не подходит текущей цели\)/);assert.match(html,/checked="" value="V35_B07"/);assert.match(html,/Напиток проверим по цели после расчёта/);
});
test('compact exclusions use a flat divider; legacy generator card remains unchanged',()=>{
 const props={value:{revision:1,keys:['cabbage'],blocked:[]},disabled:false,onSave:async()=>{}};
 const compact=renderToStaticMarkup(<StagingFoodExclusionsV12 {...props} compact/>);
 assert.match(compact,/border-t/);assert.doesNotMatch(compact,/rounded-xl border p-3/);assert.match(compact,/Не ем продукты \(1\)/);
 const old=renderToStaticMarkup(<StagingFoodExclusionsV12 {...props}/>);assert.match(old,/rounded-xl border p-3/);
});
