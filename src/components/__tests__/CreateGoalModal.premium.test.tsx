import test from 'node:test';
import assert from 'node:assert/strict';
import {renderToStaticMarkup} from 'react-dom/server';
import CreateGoalModal, {type GoalFormData} from '../CreateGoalModal';
import type {GoalScopeV19} from '../../services/stagingPremiumGoalV19';
const scope:GoalScopeV19={revision:null,goal:null,trainingKind:null,bodyFat:null};
const form:GoalFormData={gender:'female',age:'35',weight:'65',height:'170',lifestyle:'light',trainingPlace:'none',trainingKind:'none',goal:'maintain',targetWeight:'65',intensity:'10'};
const render=(patch:Partial<GoalFormData>={},premium=true)=>renderToStaticMarkup(<CreateGoalModal isOpen onClose={()=>{}} onCalculate={()=>{}} initialForm={{...form,...patch}} premiumScope={premium?scope:null}/>);
const radio=(html:string,value:string)=>html.match(new RegExp(`<input[^>]*name="goal"[^>]*value="${value}"[^>]*>`))?.[0]??html.match(new RegExp(`<input[^>]*value="${value}"[^>]*name="goal"[^>]*>`))?.[0];
test('no training: type hidden, recomposition disabled with explanation, optional fat collapsed',()=>{
 const html=render();assert.doesNotMatch(html,/id="premium-training-kind"/);assert.match(radio(html,'recomposition')??'',/disabled/);assert.match(html,/id="goal-recomposition-unavailable"/);assert.match(html,/cursor-not-allowed text-gray-500/);assert.match(html,/<details[^>]*><summary[^>]*>Дополнительные сведения/);assert.doesNotMatch(html,/<details[^>]* open/);
});
test('home/gym explicit workout types use exclusive radios; only strength and mixed enable recomposition',()=>{
 for(const place of ['home','gym'] as const)for(const kind of [undefined,'cardio','strength','mixed'] as const){
  const html=render({trainingPlace:place,trainingKind:kind});assert.equal((html.match(/name="trainingKind"/g)??[]).length,3);assert.doesNotMatch(html,/<select[^>]*id="premium-training-kind"/);assert.equal(/disabled/.test(radio(html,'recomposition')??''),kind!=='strength'&&kind!=='mixed');
 }
});
test('saved optional fat remains in form; inconsistent no-training strength cannot enable recomposition',()=>{
 const html=render({bodyFat:'23.5',trainingKind:'strength'});assert.match(html,/value="23.5"/);assert.match(radio(html,'recomposition')??'',/disabled/);
});
test('Free retains its three goals without Premium controls',()=>{
 const html=render({},false);assert.equal((html.match(/name="goal"/g)??[]).length,3);assert.doesNotMatch(html,/premium-training-kind|Дополнительные сведения|Рекомпозиция тела/);
});

test('Premium form fills mobile viewport with a sticky header while Free retains existing layout',()=>{
 const html=render();assert.match(html,/data-goal-form-layout="responsive-fullscreen"/);assert.match(html,/role="dialog" aria-modal="true"/);assert.match(html,/h-full max-h-\[100dvh\]/);assert.match(html,/md:max-h-\[90vh\]/);assert.match(html,/sticky top-0/);assert.match(html,/safe-area-inset-bottom/);
 const free=render({},false);assert.doesNotMatch(free,/data-goal-form-layout|100dvh|safe-area-inset-bottom/);assert.match(free,/max-h-\[90vh\]/);
});

test('nutrition mode uses goal-specific exclusive radios, preserving existing calculation values',()=>{
 const modes=(html:string)=>Array.from(html.matchAll(/<input[^>]*name="intensity"[^>]*>/g),m=>m[0]);
 const values=(html:string)=>modes(html).map(input=>input.match(/value="([^"]+)"/)?.[1]);
 for(const [goal,expected] of [['weight-loss',['10','15','20']],['cut',['10','15']],['recomposition',['0','5']],['maintain',[]],['gain',[]]] as const){
  for(const intensity of expected.length?expected:['10']){
   const html=render({goal,intensity,trainingPlace:'gym',trainingKind:'strength'});
   assert.deepEqual(values(html),expected);
   assert.deepEqual(modes(html).filter(input=>input.includes('checked=""')).map(input=>input.match(/value="([^"]+)"/)?.[1]),expected.length?[intensity]:[]);
   assert(modes(html).every(input=>input.includes('type="radio"')));
   if(goal==='cut'||goal==='recomposition'){
    assert.match(html,/id="premium-nutrition-mode-hint"/);
    assert.doesNotMatch(html,/<select/);
   }
  }
 }
 assert.match(render({goal:'cut'}),/Интенсивность сушки:.*Дефицит 10%.*Дефицит 15%/);
 assert.match(render({goal:'recomposition',intensity:'0'}),/Режим питания:.*Поддержание \(0%\).*Дефицит 5%/);
 const free=render({goal:'weight-loss'},false);
 assert.deepEqual(values(free),['10','15','20']);
 assert.doesNotMatch(free,/premium-nutrition-mode-hint|На выбранный процент меньше/);
});

test('guided first goal uses fullscreen and step count while a scoped Free account receives only Free goals',()=>{
 const html=renderToStaticMarkup(<CreateGoalModal isOpen guided onClose={()=>{}} onCalculate={()=>{}} initialForm={{...form,goal:''}} premiumScope={null}/>);
 assert.match(html,/data-goal-form-layout="responsive-fullscreen"/);
 assert.match(html,/Шаг 1 из 2/);
 assert.equal((html.match(/name="goal"/g)??[]).length,3);
 assert.doesNotMatch(html,/Рекомпозиция тела|Тип тренировок:/);
 const premium=renderToStaticMarkup(<CreateGoalModal isOpen guided onClose={()=>{}} onCalculate={()=>{}} initialForm={{...form,goal:''}} premiumScope={scope}/>);
 assert.match(premium,/Шаг 1 из 3/);
 assert.equal((premium.match(/name="goal"/g)??[]).length,5);
});

test('goal and food are separate Premium sections and all goal controls remain inside goal',()=>{
 const food=<div data-fixture-food="true"><label>Включать супы<input type="checkbox" defaultChecked/></label><button type="button">Сохранить питание</button></div>;
 const html=renderToStaticMarkup(<CreateGoalModal isOpen guided onClose={()=>{}} onCalculate={()=>{}} initialForm={{...form,goal:'weight-loss'}} premiumScope={scope} foodPreferences={food}/>);
 const blocks=[...html.matchAll(/<section aria-label="(Образ жизни|Тренировки|Цель|Питание)"/g)].map(x=>x[1]);
 assert.deepEqual(blocks,['Образ жизни','Тренировки','Цель','Питание']);
 const start=html.indexOf('aria-label="Цель"'),foodStart=html.indexOf('aria-label="Питание"'),end=html.indexOf('type="submit"');
 assert(start>=0&&foodStart>start&&end>foodStart);
 assert.match(html.slice(start,foodStart),/Интенсивность похудения/);
 assert.match(html.slice(start,foodStart),/Дополнительные сведения/);
 assert.doesNotMatch(html.slice(start,foodStart),/data-fixture-food/);
 assert.match(html.slice(foodStart,end),/data-fixture-food="true"/);
 assert.doesNotMatch(html.slice(foodStart,end),/name="goal"/);
 const blocked=renderToStaticMarkup(<CreateGoalModal isOpen guided onClose={()=>{}} onCalculate={()=>{}} initialForm={form} premiumScope={scope} foodPreferences={food} foodPreferencesUncommitted/>);
 assert.match(blocked,/<button[^>]*type="submit" disabled=""[^>]*>/);
 assert.match(blocked,/Сохраните или отмените изменения в питании/);
 const free=renderToStaticMarkup(<CreateGoalModal isOpen guided onClose={()=>{}} onCalculate={()=>{}} initialForm={form} premiumScope={null} foodPreferences={food} foodPreferencesUncommitted/>);
 assert.doesNotMatch(free,/aria-label="Питание"|data-fixture-food/);
 assert.doesNotMatch(free,/<button[^>]*type="submit" disabled=""/);
});

test('accepted adaptive cut is shown as current intensity on reopening, never in Free or other goals',()=>{
 const html=render({goal:'cut',intensity:'6.8',trainingPlace:'gym',trainingKind:'strength'});
 assert.match(html,/Текущий дефицит 6,8%/);
 const checked=[...html.matchAll(/<input[^>]*name="intensity"[^>]*>/g)].map(m=>m[0]).filter(v=>v.includes('checked=""'));
 assert.equal(checked.length,1);assert.match(checked[0],/value="6.8"/);
 const other=render({goal:'recomposition',intensity:'5',trainingPlace:'gym',trainingKind:'strength'});
 assert.doesNotMatch(other,/Текущий дефицит/);
 assert.doesNotMatch(render({goal:'weight-loss',intensity:'10'},false),/Текущий дефицит/);
});
