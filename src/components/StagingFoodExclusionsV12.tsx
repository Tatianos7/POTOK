import {useState} from 'react';
import {exclusionGroupsV12,type ExclusionsV12} from '../services/stagingPersonalExclusionsV12';
export default function StagingFoodExclusionsV12({value,disabled,onSave,onEditingChange,compact=false}:{value:ExclusionsV12;disabled:boolean;compact?:boolean;onSave:(keys:string[])=>Promise<void>;onEditingChange?:(pending:boolean)=>void}){
 const [open,setOpen]=useState(false),[search,setSearch]=useState(''),[keys,setKeys]=useState<string[]>(value.keys);
 const all=[...exclusionGroupsV12].sort((a,b)=>a.label.localeCompare(b.label,'ru'));
 const visible=all.filter(x=>x.label.toLocaleLowerCase('ru').includes(search.trim().toLocaleLowerCase('ru')));
 const toggle=(k:string)=>setKeys(old=>old.includes(k)?old.filter(x=>x!==k):[...old,k]);
 return <section className={compact?"border-t border-gray-200 pt-1 dark:border-gray-700":"my-3 rounded-xl border p-3"} aria-label="Нежелательные продукты">
 <button type="button" className="min-h-11 w-full text-left text-sm font-medium flex items-center justify-between gap-2" aria-expanded={open} disabled={disabled} onClick={()=>{onEditingChange?.(!open);setOpen(!open);setKeys(value.keys);setSearch('');}}><span>Не ем продукты{value.keys.length?' ('+value.keys.length+')':''}</span><span aria-hidden="true">{open?'▴':'▾'}</span></button>
 {value.keys.length>0&&!open&&<p className="text-xs text-stone-600">{value.keys.map(key=>all.find(g=>g.key===key)?.label).join(', ')}</p>}
 {open&&<div><p className="text-xs text-stone-600 mb-2">Выбери продукты, которые не хочешь видеть в меню. Исключаем блюда по подтверждённому составу; это не проверка аллергенов.</p>
 <input aria-label="Поиск продуктов" placeholder="Найти продукт" value={search} disabled={disabled} onChange={e=>setSearch(e.target.value)} className="w-full rounded-lg border p-2 text-sm"/>
 <div className="my-2 max-h-64 overflow-y-auto">{visible.map(g=><label key={g.key} className="flex items-center gap-3 min-h-11 border-b text-sm"><input type="checkbox" className={compact?"h-5 w-5 accent-green-600":"h-5 w-5"} disabled={disabled} checked={keys.includes(g.key)} onChange={()=>toggle(g.key)}/><span>{g.label}</span></label>)}{!visible.length&&<p className="text-sm py-3">Нет продуктов по этому названию.</p>}</div>
 <p className="text-xs text-stone-600">Выбрано: {keys.length}</p><button type="button" disabled={disabled} className="mt-2 min-h-11 w-full rounded-lg bg-emerald-700 px-3 text-white" onClick={async()=>{await onSave([...keys].sort());setOpen(false);onEditingChange?.(false);}}>Применить</button></div>}</section>;
}
