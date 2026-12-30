import {useEffect,useId,useRef,useState} from 'react';
import {X,ChevronDown} from 'lucide-react';

type Option={id:string;name:string;group?:string;details?:readonly {label:string;amounts:string}[]};
export type ComponentOptions={id:string;label:string;options:readonly Option[];explanation?:string};

function SwapDialog({options,components,currentName,titleText,onClose,onSelect,emptyMessage}:{options:readonly Option[];components:readonly ComponentOptions[];currentName:string;titleText:string;onClose:()=>void;onSelect:(id:string)=>void;emptyMessage?:string}){
 const title=useId(),selector=useId(),dialog=useRef<HTMLDialogElement>(null),chosen=useRef(false),[selected,setSelected]=useState('meal'),[expanded,setExpanded]=useState<string|null>(null);
 const component=components.find(c=>c.id===selected),shown=component?.options??options;
 useEffect(()=>{const el=dialog.current;if(el&&!el.open)el.showModal();return()=>{if(el?.open)el.close();};},[]);
 function choose(id:string){if(chosen.current||!shown.some(o=>o.id===id))return;chosen.current=true;onSelect(id);}
 return <dialog ref={dialog} aria-labelledby={title} onCancel={e=>{e.preventDefault();onClose();}}
  onClick={e=>{if(e.target===e.currentTarget){const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)onClose();}}}
  className="fixed inset-x-0 top-[max(1rem,env(safe-area-inset-top))] bottom-[max(1rem,env(safe-area-inset-bottom))] m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-2xl bg-white p-4 text-gray-900 shadow-xl backdrop:bg-black/50 dark:bg-gray-800 dark:text-white">
  <div className="sticky -top-4 z-10 flex items-start justify-between gap-2 bg-white py-2 dark:bg-gray-800"><h2 id={title} className="text-lg font-semibold">{titleText}</h2><button type="button" autoFocus aria-label="Закрыть" onClick={onClose} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border"><X size={20} aria-hidden="true"/></button></div>
  {currentName&&<p className="mb-3 text-sm text-stone-600">Сейчас: {currentName}</p>}
  {components.length>0&&<div className="mb-3"><label htmlFor={selector} className="block text-sm font-medium">Что заменить?</label><select id={selector} value={selected} onChange={e=>{setSelected(e.target.value);setExpanded(null);}} className="mt-1 min-h-11 w-full rounded-lg border px-2 text-sm"><option value="meal">Весь приём пищи</option>{components.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select></div>}
  {(component?.explanation??(!component?emptyMessage:undefined))&&<p role="status" className="mb-2 text-sm text-stone-600">{component?.explanation??emptyMessage}</p>}
  {!shown.length&&!(component?.explanation??(!component?emptyMessage:undefined))&&<p role="status" className="text-sm text-stone-600">Нет подходящей замены с сохранением КБЖУ.</p>}
  <ul className="mt-2 space-y-2">{shown.map((o,i)=><li key={o.id}>{o.group&&o.group!==shown[i-1]?.group&&<p className="mt-3 mb-1 text-xs font-semibold text-stone-600">{o.group}</p>}
   <div className="rounded-lg border border-emerald-700">
    <button type="button" aria-expanded={expanded===o.id} onClick={()=>setExpanded(expanded===o.id?null:o.id)} className="flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm text-emerald-700"><span className="min-w-0 break-words">{o.name}</span><ChevronDown size={18} aria-hidden="true" className={expanded===o.id?'shrink-0 rotate-180':'shrink-0'}/></button>
    {expanded===o.id&&<div className="border-t border-emerald-100 px-3 pb-3 pt-2">{o.details?.map((d,i)=><div key={i} className="mb-2 text-xs text-stone-700 dark:text-stone-200"><span className="block font-medium">{d.label}</span><span className="block">{d.amounts}</span></div>)}<button type="button" onClick={()=>choose(o.id)} className="min-h-11 w-full rounded-lg bg-emerald-700 px-3 text-sm text-white">Выбрать</button></div>}
   </div></li>)}</ul>
 </dialog>;
}

/** Presentation only: the parent supplies already validated, goal-compatible recipes. */
export default function StagingSideSwapPicker({options,currentName,disabled,onSelect,titleText="Заменить гарнир",showUnavailable=false,explanation,components=[],emptyMessage}:{options:readonly Option[];components?:readonly ComponentOptions[];emptyMessage?:string;currentName:string;disabled:boolean;titleText?:string;showUnavailable?:boolean;explanation?:string;onSelect:(id:string)=>void}){
 const [open,setOpen]=useState(false),trigger=useRef<HTMLButtonElement>(null);const hasOptions=options.length>0||components.some(c=>c.options.length>0);
 useEffect(()=>{if(disabled||!hasOptions)setOpen(false);},[disabled,hasOptions]);
 if(!hasOptions&&!showUnavailable)return null;
 function close(){setOpen(false);requestAnimationFrame(()=>trigger.current?.focus());}
 return <><button ref={trigger} type="button" disabled={disabled||!hasOptions} aria-haspopup="dialog" aria-expanded={open} aria-label={titleText} className="mt-3 min-h-11 w-full rounded-lg border border-emerald-700 px-3 text-sm text-emerald-700 disabled:opacity-50" onClick={()=>setOpen(true)}>Заменить</button>
 {explanation&&<p role="status" className="mt-1 text-xs text-stone-600">{explanation}</p>}
 {open&&!disabled&&<SwapDialog options={options} components={components} emptyMessage={emptyMessage} currentName={currentName} titleText={titleText} onClose={close} onSelect={id=>{setOpen(false);onSelect(id);}}/>}</>;
}
