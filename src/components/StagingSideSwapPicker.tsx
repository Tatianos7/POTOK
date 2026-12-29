import {useEffect,useId,useRef,useState} from 'react';
import {X} from 'lucide-react';

type Option={id:string;name:string;group?:string};

function SwapDialog({options,currentName,titleText,onClose,onSelect}:{options:readonly Option[];currentName:string;titleText:string;onClose:()=>void;onSelect:(id:string)=>void}){
 const title=useId(),dialog=useRef<HTMLDialogElement>(null),chosen=useRef(false);
 useEffect(()=>{const el=dialog.current;if(el&&!el.open)el.showModal();return()=>{if(el?.open)el.close();};},[]);
 function choose(id:string){if(chosen.current||!options.some(o=>o.id===id))return;chosen.current=true;onSelect(id);}
 return <dialog ref={dialog} aria-labelledby={title} onCancel={e=>{e.preventDefault();onClose();}}
  onClick={e=>{if(e.target===e.currentTarget){const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)onClose();}}}
  className="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-2xl bg-white p-4 text-gray-900 shadow-xl backdrop:bg-black/50 dark:bg-gray-800 dark:text-white">
  <div className="flex items-start justify-between gap-2"><h2 id={title} className="text-lg font-semibold">{titleText}</h2><button type="button" autoFocus aria-label="Закрыть" onClick={onClose} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border"><X size={20} aria-hidden="true"/></button></div>
  {currentName&&<p className="mb-3 text-sm text-stone-600">Сейчас: {currentName}</p>}
  <ul className="mt-2 space-y-2">{options.map((o,i)=><li key={o.id}>{o.group&&o.group!==options[i-1]?.group&&<p className="mt-3 mb-1 text-xs font-semibold text-stone-600">{o.group}</p>}<button type="button" onClick={()=>choose(o.id)} className="min-h-11 w-full rounded-lg border border-emerald-700 px-3 py-2 text-left text-sm text-emerald-700">{o.name}</button></li>)}</ul>
 </dialog>;
}

/** Presentation only: the parent supplies already validated, goal-compatible recipes. */
export default function StagingSideSwapPicker({options,currentName,disabled,onSelect,titleText="Заменить гарнир",showUnavailable=false,explanation}:{options:readonly Option[];currentName:string;disabled:boolean;titleText?:string;showUnavailable?:boolean;explanation?:string;onSelect:(id:string)=>void}){
 const [open,setOpen]=useState(false),trigger=useRef<HTMLButtonElement>(null);
 useEffect(()=>{if(disabled||!options.length)setOpen(false);},[disabled,options.length]);
 if(!options.length&&!showUnavailable)return null;
 function close(){setOpen(false);requestAnimationFrame(()=>trigger.current?.focus());}
 return <><button ref={trigger} type="button" disabled={disabled||!options.length} aria-haspopup="dialog" aria-expanded={open} aria-label={titleText} className="mt-3 min-h-11 w-full rounded-lg border border-emerald-700 px-3 text-sm text-emerald-700 disabled:opacity-50" onClick={()=>setOpen(true)}>Заменить</button>
 {explanation&&<p role="status" className="mt-1 text-xs text-stone-600">{explanation}</p>}
 {open&&!disabled&&<SwapDialog options={options} currentName={currentName} titleText={titleText} onClose={close} onSelect={id=>{setOpen(false);onSelect(id);}}/>}</>;
}
