import {deriveShoppingProcurement,shoppingPurchaseName} from '../services/stagingShoppingProcurement';
import {shoppingDisplayUnits} from '../services/stagingShoppingDisplayUnits';
import type {ShoppingLineV6} from '../services/stagingPersonalShoppingV6';
import type {MultiGoalRecipe} from '../services/stagingMultiGoalPilotV4';

export const shoppingStateLabels:Record<string,string>={raw:'сырой, съедобная часть',dry:'сухой',frozen:'замороженный',cooked:'готовый вес','as-sold':'как приобретено'};
type Procurement=ReturnType<typeof deriveShoppingProcurement>;
type PurchaseRow={key:string;name:string;primary:string;detail?:string;state:string;note?:string;source?:string;recipeIds:string[]};
// Composition only: no recalculation, rounding, identity matching or merging.
// Every verified procurement row appears exactly once, with its source details.
export function unifiedShoppingRows(procurement:Procurement):PurchaseRow[]{
 const direct=procurement.direct.map((l:ShoppingLineV6)=>{const display=shoppingDisplayUnits(l);return {key:JSON.stringify(['direct',l.identity,l.state,l.unit]),name:shoppingPurchaseName(l),primary:display.primary,detail:display.detail,state:shoppingStateLabels[l.state],note:l.identity.startsWith('reference:')?'Справочные данные':undefined,recipeIds:l.recipeIds};});
 const estimated=procurement.estimates.map(e=>({key:JSON.stringify(['estimate',e.identity]),name:e.purchase,primary:e.primary,detail:e.detail,state:'Расчётный вес покупки',note:e.note,source:e.source,recipeIds:e.recipeIds}));
 const prepared=(procurement.preparedDrinks??[]).map(l=>({key:JSON.stringify(['prepared',l.identity]),name:l.name,primary:l.occurrences.toLocaleString('ru-RU')+' чаш.',detail:shoppingDisplayUnits(l).primary+' готового напитка по меню',state:'Для заваривания',note:'Количество сухого чая или кофе зависит от способа заваривания; не пересчитано в покупочный вес.',recipeIds:l.recipeIds}));
 const ready=(procurement.readyFoods??[]).map(l=>({key:JSON.stringify(['ready',l.identity]),name:'Свёкла отварная без добавок',primary:shoppingDisplayUnits(l).primary,state:'Готовый вес',note:'Можно купить готовую свёклу без добавок или отварить и взвесить. Сырой вес не утверждён.',recipeIds:l.recipeIds}));
 return [...direct,...estimated,...prepared,...ready].sort((a,b)=>a.name.localeCompare(b.name,'ru')||a.key.localeCompare(b.key));
}
export default function StagingShoppingPurchaseList({procurement,catalog}:{procurement:Procurement;catalog:readonly MultiGoalRecipe[]}){
 const rows=unifiedShoppingRows(procurement);const seen=new Map<string,number>();for(const row of rows)seen.set(row.name,(seen.get(row.name)??0)+1);
 return <>
  <h3 className="my-3 font-semibold">Список покупок</h3>
  <p className="mb-2 text-xs text-stone-600">≈ означает примерное количество. Нажми на продукт, чтобы увидеть расчёт.</p>
  {rows.length?<ul aria-label="Список покупок" className="divide-y divide-stone-200">{rows.map(row=><li key={row.key} className="text-sm">
   <details className="group">
    <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700 [&::-webkit-details-marker]:hidden">
     <span className="min-w-0 flex-1 break-words">{row.name}{(seen.get(row.name)??0)>1&&<span className="block text-xs text-stone-500">{row.state}</span>}</span>
     <strong className="shrink-0 whitespace-nowrap tabular-nums">{row.primary}</strong><span aria-hidden="true" className="shrink-0 text-stone-500 group-open:rotate-180">▾</span>
    </summary>
    <div className="space-y-1 pb-3 text-xs text-stone-600">
     <p>{row.state}</p>{row.detail&&<p>{row.detail}</p>}{row.note&&<p>{row.note}</p>}{row.source&&<p>Источник: {row.source}</p>}
     <p>Для: {row.recipeIds.map(id=>catalog.find(c=>c.id===id)?.name??id).join(', ')}</p>
    </div>
   </details>
  </li>)}</ul>:<p className="text-sm text-stone-500">Нет позиций.</p>}
 </>;
}
