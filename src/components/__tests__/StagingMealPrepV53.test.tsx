import test from 'node:test';
import assert from 'node:assert/strict';
import {renderToStaticMarkup} from 'react-dom/server';
import StagingMealPrepV53 from '../StagingMealPrepV53';

test('static freezer guide has exactly three practical examples, no personalized plan or portion inputs',()=>{
 const html=renderToStaticMarkup(<StagingMealPrepV53/>);
 for(const t of ['Примеры заморозки','Гарнир · Гречка','Завтрак · Овсяная каша','Мясо · Бедро индейки','Свари гречку на воде','Свари овсянку на воде','Сырым:','Готовым:','завакуумируй','74 °C','сразу заморозь'])assert(html.includes(t),t);
 assert.equal((html.match(/<article\b/g)??[]).length,3);
 for(const t of ['Неделя:','План заморозки','Порции по меню','Когда использовать:','Всего:','Продукты на 1 порцию','Вес всего готового блюда','Составь меню','Сегодняшние приёмы','Пакет сухих продуктов','<input','<button'])assert(!html.includes(t),t);
});
test('retains all core advice and cold-chain, rice, vacuum, reheating safety with official sources',()=>{
 const html=renderToStaticMarkup(<StagingMealPrepV53/>);
 for(const t of ['Как организовать заготовки','Что удобно замораживать','Что лучше оставить свежим','Безопасное хранение','Каши и крупы','Брокколи','Супы и соусы','Ягоды и тесто','−18 °C','+4 °C','24–48 часов','2 часов','в течение часа','не более 24 часов','Вакуум не заменяет','открой её перед размораживанием','74 °C','3–4 месяца','Роспотребнадзор','USDA','FSA','OSU Extension','Tufts','UMN Extension','FDA','Источники правил хранения'])assert(html.includes(t),t);
 for(const t of ['Идеи из практики','Дарья Черненко','Макс Галишников','Downshiftology','luba.sovetyet','Budget Bytes','instagram.com'])assert(!html.includes(t),t);
 assert(!html.includes('<details open'));
});
