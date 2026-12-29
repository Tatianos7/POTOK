import test from 'node:test';
import assert from 'node:assert/strict';
import {renderToStaticMarkup} from 'react-dom/server';
import StagingSideSwapPicker from '../StagingSideSwapPicker';
const options=[{id:'one',name:'Гречка на воде'},{id:'two',name:'Булгур на воде'}];
test('swap picker has one compact trigger; options are hidden initially',()=>{
 const html=renderToStaticMarkup(<StagingSideSwapPicker options={options} currentName="Рис" disabled={false} onSelect={()=>{}}/>);
 assert.equal((html.match(/<button/g)??[]).length,1);assert.match(html,/aria-haspopup="dialog"/);assert.match(html,/>Заменить<\/button>/);
 assert.doesNotMatch(html,/Гречка|Булгур|<dialog/);
});
test('no button without eligible swaps; pending replacement disables the trigger',()=>{
 assert.equal(renderToStaticMarkup(<StagingSideSwapPicker options={[]} currentName="Рис" disabled={false} onSelect={()=>{}}/>),'');
 const html=renderToStaticMarkup(<StagingSideSwapPicker options={options} currentName="Рис" disabled onSelect={()=>{}}/>);assert.match(html,/disabled=""/);
});
test('all meal slots retain a compact honest disabled control when no valid swap exists',()=>{
 const html=renderToStaticMarkup(<StagingSideSwapPicker options={[]} currentName="Омлет" disabled={false} titleText="Заменить · Завтрак" showUnavailable explanation="Нет подходящей замены с сохранением КБЖУ." onSelect={()=>{}}/>);
 assert.match(html,/disabled=""/);assert.match(html,/Заменить · Завтрак/);assert.match(html,/Нет подходящей замены/);assert.doesNotMatch(html,/<dialog/);
});
