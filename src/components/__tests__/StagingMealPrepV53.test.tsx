import test from 'node:test';
import assert from 'node:assert/strict';
import {renderToStaticMarkup} from 'react-dom/server';
import StagingMealPrepV53 from '../StagingMealPrepV53';
import type {MultiGoalRecipe} from '../../services/stagingMultiGoalPilotV4';
test('general guide includes safe storage, specific rice caveat, source attribution and no automatic plan action',()=>{
 const html=renderToStaticMarkup(<StagingMealPrepV53 advice={null} personalMessage="Сначала составь меню"/>);
 for(const text of ['Сначала составь меню','−18 °C','24–48 часов','74 °C','в течение часа','не более 24 часов','Роспотребнадзор','USDA','FSA','Дарья Черненко','Макс Галишников','Downshiftology','luba.sovetyet','Budget Bytes'])assert(html.includes(text),text);
 assert(!html.includes('<button'));assert(!html.includes('<input'));assert(html.includes('не изменяют план, покупки или дневник автоматически'));
});
test('personal quantities render container count and original ingredient state, not invented cooked yield',()=>{
 const recipe={id:'D03',name:'Белый рис на воде',ingredients:[{name:'Рис',amount:'60',unit:'g',state:'dry'}]} as MultiGoalRecipe;
 const html=renderToStaticMarkup(<StagingMealPrepV53 personalMessage="" advice={{todayIncluded:true,groups:[{recipe,kind:'grain',totalTwelfths:27,occurrences:[{date:'2026-12-30',mealType:'lunch',twelfths:12},{date:'2027-01-01',mealType:'dinner',twelfths:15}]}]}}/>);
 for(const text of ['2 порции','30.12 · обед','01.01 · ужин','135 г','сухой вес','не вес покупки и не вес готовой заготовки','Рис: быстро охлади'])assert(html.includes(text),text);
});
