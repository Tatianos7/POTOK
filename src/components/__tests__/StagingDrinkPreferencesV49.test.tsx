import test from 'node:test';
import assert from 'node:assert/strict';
import {renderToStaticMarkup} from 'react-dom/server';
import StagingDrinkPreferencesV49 from '../StagingDrinkPreferencesV49';
const value={enabled:true,noAddedMilk:false,avoidCaffeine:true,lactoseFree:true};
const render=(p=value,disabled=false)=>renderToStaticMarkup(<StagingDrinkPreferencesV49 value={p} disabled={disabled} onChange={()=>{}}/>);
test('compact four independent settings, no whitelist and no duplicate buttons',()=>{
 const html=render();
 assert.equal([...html.matchAll(/type="checkbox"/g)].length,4);
 assert.equal([...html.matchAll(/checked=""/g)].length,3);
 assert.match(html,/Без добавления молока/);
 assert.match(html,/Избегать кофеина/);
 assert.match(html,/Молочные напитки без лактозы/);
 assert.match(html,/Декофеинизированный кофе может содержать немного кофеина/);
 assert.doesNotMatch(html,/<button|<select|В35_BD/);
});
test('off disables restrictions without losing them, no caffeine or lactose note until enabled',()=>{
 const html=render({...value,enabled:false});assert.equal([...html.matchAll(/disabled=""/g)].length,3);
 assert.equal([...html.matchAll(/checked=""/g)].length,2);
 assert.doesNotMatch(html,/немного кофеина|Настройка относится/);
});
