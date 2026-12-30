import test from 'node:test';
import assert from 'node:assert/strict';
import {renderToStaticMarkup} from 'react-dom/server';
import StagingMealPrepV53 from '../StagingMealPrepV53';
import type {MultiGoalRecipe} from '../../services/stagingMultiGoalPilotV4';
test('general guide includes safe storage, specific rice caveat, official food safety sources without blogger section or plan actions',()=>{
 const html=renderToStaticMarkup(<StagingMealPrepV53 advice={null} personalMessage="Сначала составь меню"/>);
 for(const text of ['Сначала составь меню','−18 °C','24–48 часов','74 °C','в течение часа','не более 24 часов','Роспотребнадзор','USDA','FSA','Источники правил хранения'])assert(html.includes(text),text);
 assert(!html.includes('<button'));assert(!html.includes('<input'));for(const text of ['Идеи из практики','Дарья Черненко','Макс Галишников','Downshiftology','luba.sovetyet','Budget Bytes','instagram.com'])assert(!html.includes(text),text);
});
test('personal quantities render container count and original ingredient state, not invented cooked yield',()=>{
 const recipe={id:'D03',name:'Белый рис на воде',ingredients:[{name:'Рис',amount:'60',unit:'g',state:'dry'}]} as MultiGoalRecipe;
 const html=renderToStaticMarkup(<StagingMealPrepV53 personalMessage="" advice={{todayIncluded:true,groups:[{recipe,kind:'grain',totalTwelfths:27,occurrences:[{date:'2026-12-30',mealType:'lunch',twelfths:12},{date:'2027-01-01',mealType:'dinner',twelfths:15}]}]}}/>);
 for(const text of ['2 порции','30.12 · обед','01.01 · ужин','135 г','взвесить до варки','Всего: 135 г','60 г','75 г','Когда использовать:','Эти блюда уже есть в твоём плане питания','Порции разного размера','Рис: охлади в течение часа'])assert(html.includes(text),text);
});

test('multi-ingredient batch gives exact totals and separate amounts for unequal portions',()=>{
 const recipe={id:'D13',name:'Куриные котлеты',ingredients:[{name:'Курица',amount:'120',unit:'g',state:'raw'},{name:'Лук',amount:'24',unit:'g',state:'raw'}]} as MultiGoalRecipe;
 const html=renderToStaticMarkup(<StagingMealPrepV53 personalMessage="" advice={{todayIncluded:false,groups:[{recipe,kind:'protein',totalTwelfths:27,occurrences:[{date:'2026-12-31',mealType:'lunch',twelfths:12},{date:'2027-01-01',mealType:'dinner',twelfths:15}]}]}}/>);
 for(const text of ['Сколько продуктов нужно на все порции','270 г','54 г','120 г','150 г','24 г','30 г','взвесить сырым','Размеры порций различаются','Сегодняшние приёмы не включены'])assert(html.includes(text),text);
 assert(!html.includes('Количество продуктов по карточке'));assert(!html.includes('<details open'));
});
