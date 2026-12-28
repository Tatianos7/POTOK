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
