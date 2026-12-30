import {Check} from 'lucide-react';
import type {DrinkPreferencesV49} from '../services/stagingDrinkPolicyV49';

export default function StagingDrinkPreferencesV49({value,disabled,onChange}:{value:DrinkPreferencesV49;disabled:boolean;onChange:(value:DrinkPreferencesV49)=>void}){
 const options=[['enabled','Предлагать напитки'],['noAddedMilk','Без добавления молока'],['avoidCaffeine','Избегать кофеина'],['lactoseFree','Молочные напитки без лактозы']] as const;
 return <fieldset disabled={disabled} className="min-w-0 border-0 p-0 space-y-1 disabled:opacity-60">
   <legend className="text-sm font-medium mb-1">Напитки на завтрак</legend>
   {options.map(([key,label])=><label key={key} className={'flex min-h-10 items-center gap-2 text-sm cursor-pointer'+(key!=='enabled'&&!value.enabled?' opacity-60':'')}>
     <input type="checkbox" checked={value[key]} disabled={key!=='enabled'&&!value.enabled} className="peer sr-only" onChange={e=>onChange({...value,[key]:e.target.checked})}/>
     <span aria-hidden="true" className={'w-[18px] h-[18px] flex-shrink-0 rounded-[4px] border-2 flex items-center justify-center peer-focus-visible:ring-2 peer-focus-visible:ring-green-600 peer-focus-visible:ring-offset-2 '+(value[key]?'border-green-500 bg-green-500':'border-gray-300 dark:border-gray-600')}>{value[key]&&<Check className="w-3 h-3 text-white" strokeWidth={3}/>}</span>{label}
   </label>)}
   {value.enabled&&value.avoidCaffeine&&<p className="text-xs text-stone-600 dark:text-gray-400">Декофеинизированный кофе может содержать немного кофеина.</p>}
   {value.enabled&&value.lactoseFree&&<p className="text-xs text-stone-600 dark:text-gray-400">Настройка относится к напиткам, а не ко всем блюдам.</p>}
   <p className="text-xs text-stone-600 dark:text-gray-400">Напиток можно заменить или убрать в самом плане питания.</p>
 </fieldset>;
}
