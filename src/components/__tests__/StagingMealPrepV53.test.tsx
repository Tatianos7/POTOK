import test from 'node:test';
import assert from 'node:assert/strict';
import {renderToStaticMarkup} from 'react-dom/server';
import StagingMealPrepV53 from '../StagingMealPrepV53';
import type {PrepAdviceV53} from '../../services/stagingMealPrepV53';
import type {MultiGoalRecipe} from '../../services/stagingMultiGoalPilotV4';
const week={startDate:'2026-12-30',endDate:'2027-01-05',today:'2026-12-30',freshByMeal:{breakfast:[],lunch:[],dinner:[],snack:[]}} satisfies Omit<PrepAdviceV53,'groups'|'todayIncluded'>;
test('general guide includes safe storage, specific rice caveat, official food safety sources without blogger section or plan actions',()=>{
 const html=renderToStaticMarkup(<StagingMealPrepV53 advice={null} personalMessage="Сначала составь меню"/>);
 for(const text of ['Сначала составь меню','−18 °C','24–48 часов','74 °C','в течение часа','не более 24 часов','Роспотребнадзор','USDA','FSA','Источники правил хранения'])assert(html.includes(text),text);
 assert(!html.includes('<button'));assert(!html.includes('<input'));for(const text of ['Идеи из практики','Дарья Черненко','Макс Галишников','Downshiftology','luba.sovetyet','Budget Bytes','instagram.com'])assert(!html.includes(text),text);
});
test('personal quantities render container count and original ingredient state, not invented cooked yield',()=>{
 const recipe={id:'D03',name:'Белый рис на воде',ingredients:[{name:'Рис',amount:'60',unit:'g',state:'dry'}]} as MultiGoalRecipe;
 const html=renderToStaticMarkup(<StagingMealPrepV53 personalMessage="" advice={{...week,todayIncluded:true,groups:[{recipe,kind:'grain',mode:'freeze',totalTwelfths:27,occurrences:[{date:'2026-12-30',mealType:'lunch',twelfths:12},{date:'2027-01-01',mealType:'dinner',twelfths:15}]}]}}/>);
 for(const text of ['2 порции','30.12 · обед','01.01 · ужин','135 г','взвесить до варки','Всего: 135 г','60 г','75 г','Порции по меню:','Неделя: 30.12–05.01','Порции разного размера','Завтраки','Обеды','Ужины','Перекусы','Общие заготовки для разных приёмов','Заморозить','Холодильник до приёма','Рис: охлади в течение часа'])assert(html.includes(text),text);
});

test('multi-ingredient batch gives exact totals and separate amounts for unequal portions',()=>{
 const recipe={id:'D13',name:'Куриные котлеты',ingredients:[{name:'Курица',amount:'120',unit:'g',state:'raw'},{name:'Лук',amount:'24',unit:'g',state:'raw'}]} as MultiGoalRecipe;
 const html=renderToStaticMarkup(<StagingMealPrepV53 personalMessage="" advice={{...week,todayIncluded:false,groups:[{recipe,kind:'protein',mode:'freeze',totalTwelfths:27,occurrences:[{date:'2026-12-31',mealType:'lunch',twelfths:12},{date:'2027-01-01',mealType:'dinner',twelfths:15}]}]}}/>);
 for(const text of ['Продукты на 1 порцию и на все порции','270 г','54 г','120 г','150 г','24 г','30 г','взвесить сырым','На каждую порцию отдельно','Сегодняшние приёмы не включены'])assert(html.includes(text),text);
 assert(!html.includes('Количество продуктов по карточке'));assert(!html.includes('<details open'));
});

test('equal portions show per-container ingredients and measured weight calculator, not a fictional yield',()=>{
 const recipe={id:'P03',name:'Говяжий гуляш',ingredients:[{name:'Говядина',amount:'125',unit:'g',state:'raw'},{name:'Лук',amount:'37.5',unit:'g',state:'raw'}]} as MultiGoalRecipe;
 const html=renderToStaticMarkup(<StagingMealPrepV53 personalMessage="" advice={{...week,todayIncluded:true,groups:[{recipe,kind:'protein',mode:'freeze',totalTwelfths:24,occurrences:[{date:'2027-01-01',mealType:'dinner',twelfths:12},{date:'2027-01-02',mealType:'dinner',twelfths:12}]}]}}/>);
 for(const t of ['Говяжий гуляш','125 г','250 г','37,5 г','75 г','На 1 порцию:','раздели на 2 равные части','Вес всего готового блюда, г','Приготовь блюдо по рецепту из меню'])assert(html.includes(t),t);
 assert(!html.includes('Приготовь мясо или рыбу'));assert(!html.includes('г готового блюда на контейнер'));
});
test('breakfast dry-only prep is not a freezer suggestion and only dry ingredient included',()=>{
 const recipe={id:'H1',name:'Каша с яблоком',porridge:true,ingredients:[{name:'Крупа',amount:'50',unit:'g',state:'dry'},{name:'Яблоко',amount:'100',unit:'g',state:'raw'}]} as MultiGoalRecipe;
 const html=renderToStaticMarkup(<StagingMealPrepV53 personalMessage="" advice={{...week,freshByMeal:{...week.freshByMeal,breakfast:['Каша с яблоком','Творог']},todayIncluded:true,groups:[{recipe,kind:'breakfast',mode:'dry',totalTwelfths:12,occurrences:[{date:'2026-12-31',mealType:'breakfast',twelfths:12}]}]}}/>);
 for(const t of ['Завтраки','Каша с яблоком','50 г','Пакет сухих продуктов','Приготовить или добавить свежими','Творог'])assert(html.includes(t),t);
 assert(!html.includes('100 г'));assert(!html.includes('Можно приготовить и заморозить'));assert(!html.includes('Вес всего готового блюда, г'));
});
