import {useEffect,useRef,useState} from 'react';
import {supabase} from '../lib/supabaseClient';
import type {PersonalDraftV5} from '../services/stagingPersonalGoalPilotV5';
import type {MultiGoalRecipe} from '../services/stagingMultiGoalPilotV4';
import {decodePrep,plannedMainGrams,storageStatus,civilDate,dateFor,toLocal,fromLocal,type Group,type Note,type PrepView} from '../services/stagingPreparationV10';
const slots=['Завтрак','Обед','Ужин','Перекус'];
const fmt=(n:number)=>n.toLocaleString('ru-RU',{maximumFractionDigits:2});
function Batch({g,recipe,view,now,readonly,busy,save}:{g:Group;recipe:MultiGoalRecipe;view:PrepView;now:number;readonly:boolean;busy:boolean;save:(g:Group,n:Note)=>Promise<void>}){
 const offset=view.anchor?.offsetMinutes??-new Date().getTimezoneOffset();
 const [editing,setEditing]=useState(false),[note,setNote]=useState<Note>(()=>g.record??{weekStart:view.anchor?.weekStart??civilDate(now,offset),offsetMinutes:offset,weightGrams:null,cookedAt:null,chilledAt:null,mealTimes:g.occurrences.map(()=>null),coldConfirmed:false,notReheated:false});
 const update=(patch:Partial<Note>)=>setNote(n=>({...n,...patch}));const actual=g.record,main=plannedMainGrams(g,recipe);
 const weightType=main===null?'Вес всей готовой заготовки, г':'Готовый вес основного продукта (без специй), г';
 return <article className="my-3 rounded-lg bg-stone-50 p-3 text-sm"><strong>{g.name}</strong><p>Приготовить: {fmt(g.portions12/12)} расч. порций.</p>{main!==null?<p>Основной продукт в готовом виде: {fmt(main)} г.</p>:<p className="text-stone-600">Готовый вес неизвестен, взвешивание по желанию.</p>}
 <ul className="mt-2 space-y-1">{g.occurrences.map((o,i)=><li key={o.day+':'+o.slot}>День {o.day}, {slots[o.slot-1].toLowerCase()}: {fmt(o.twelfths/12)} порц.{actual?.weightGrams!=null&&main===null?' · ≈ '+fmt(actual.weightGrams*o.twelfths/g.portions12)+' г при пропорциональном делении':''}{actual&&storageStatus(actual,g.hours,actual.mealTimes[i],now)==='outside'&&<span className="block text-red-700">Не использовать эту заготовку для данного приёма.</span>}{actual&&storageStatus(actual,g.hours,actual.mealTimes[i],now)==='within'&&<span className="block text-stone-600">По указанному времени в пределах осторожного ориентира; это не гарантия безопасности.</span>}</li>)}</ul>
 {actual?.weightGrams!=null&&<p className="mt-2">Указанный вес: {fmt(actual.weightGrams)} г.{main!==null&&<span> {actual.weightGrams>=main?'Разница к плану: +':'Не хватает по плану: '}{fmt(Math.abs(actual.weightGrams-main))} г.</span>}</p>}
 <p className="mt-2 text-xs text-stone-600">{g.hours===null?'Для этого блюда нет подтверждённого ориентира хранения. Готовь отдельно, не рассчитывай на хранение.':('Осторожный ориентир: до '+g.hours+' ч от приготовления только при быстром охлаждении (до часа), закрытой посуде и 0–4°C, без повторного разогрева всей заготовки. Разогревай только нужную порцию один раз. Не гарантия безопасности.')}</p>
 {!readonly&&!editing&&<button type="button" className="mt-2 min-h-11 w-full rounded border border-emerald-700 text-emerald-700" onClick={()=>setEditing(true)}>{actual?'Уточнить заготовку':'Указать готовую заготовку'}</button>}
 {editing&&<form className="mt-3 space-y-3" onSubmit={async e=>{e.preventDefault();await save(g,note);setEditing(false);}}>
 <label className="block">{weightType}<input type="number" min="1" max="100000" step="1" className="w-full rounded border p-2" value={note.weightGrams??''} onChange={e=>update({weightGrams:e.target.value?Number(e.target.value):null})}/></label>
 <label className="block">Дата первого дня недели (фиксируется после первого сохранения)<input required type="date" disabled={!!view.anchor} value={note.weekStart} onChange={e=>update({weekStart:e.target.value,mealTimes:g.occurrences.map(()=>null)})} className="w-full rounded border p-2"/></label>
 <label className="block">Когда приготовлено (необязательно)<input type="datetime-local" value={toLocal(note.cookedAt,note.offsetMinutes)} onChange={e=>update({cookedAt:fromLocal(e.target.value,note.offsetMinutes)})} className="w-full rounded border p-2"/></label>
 <label className="block">Когда охладили и убрали в холодильник<input type="datetime-local" value={toLocal(note.chilledAt,note.offsetMinutes)} onChange={e=>update({chilledAt:fromLocal(e.target.value,note.offsetMinutes)})} className="w-full rounded border p-2"/></label>
 {g.occurrences.map((o,i)=><label className="block" key={i}>{dateFor(note.weekStart||civilDate(now,offset),o.day)} · {slots[o.slot-1]}<input type="datetime-local" value={toLocal(note.mealTimes[i],note.offsetMinutes)} min={dateFor(note.weekStart||civilDate(now,offset),o.day)+'T00:00'} max={dateFor(note.weekStart||civilDate(now,offset),o.day)+'T23:59'} onChange={e=>update({mealTimes:note.mealTimes.map((v,j)=>j===i?fromLocal(e.target.value,note.offsetMinutes):v)})} className="w-full rounded border p-2"/></label>)}
 <label className="flex items-start gap-2"><input type="checkbox" checked={note.coldConfirmed} onChange={e=>update({coldConfirmed:e.target.checked})}/>Хранилось в закрытой посуде при 0–4°C.</label>
 <label className="flex items-start gap-2"><input type="checkbox" checked={note.notReheated} onChange={e=>update({notReheated:e.target.checked})}/>Всю заготовку не разогревали повторно.</label>
 <button disabled={busy} className="min-h-11 w-full rounded bg-emerald-700 text-white">Сохранить заготовку</button><button type="button" className="min-h-11 w-full rounded border" onClick={()=>setEditing(false)}>Отмена</button></form>}
 </article>;
}
export default function StagingPreparationV10({accountId,draft,catalog,readonly}:{accountId:string;draft:PersonalDraftV5;catalog:readonly MultiGoalRecipe[];readonly:boolean}){
 const [view,setView]=useState<PrepView|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[now,setNow]=useState(0);
 const requested=useRef(false),epoch=useRef(0),clock=useRef({server:0,mono:0}),working=useRef(false);
 useEffect(()=>{const sub=supabase?.auth.onAuthStateChange((_e,s)=>{if(s?.user.id!==accountId){++epoch.current;setView(null);setBusy(false);}});const t=window.setInterval(()=>{if(clock.current.server)setNow(clock.current.server+Math.max(0,performance.now()-clock.current.mono));},1000);return()=>{++epoch.current;sub?.data.subscription.unsubscribe();window.clearInterval(t);};},[accountId]);
 async function call(g?:Group,n?:Note){
 if(working.current)return;requested.current=true;working.current=true;const job=++epoch.current;setBusy(true);setError('');if(!g)setView(null);
 try{const c=supabase;if(!c)throw Error('V10_CLIENT');const session=await c.auth.getSession();if(session.error||session.data.session?.user.id!==accountId||job!==epoch.current)throw Error('V10_OWNER');
 const args={p_goal_revision:draft.target.snapshot.goalRevision,p_version:draft.version};
 const r=g&&n?await c.rpc('staging_preparation_save_v10',{...args,p_batch_key:g.key,p_revision:g.revision,p_record:n}):await c.rpc('staging_preparation_read_v10',args);
 const again=await c.auth.getSession();if(r.error||again.error||again.data.session?.user.id!==accountId||job!==epoch.current)throw Error('V10_READ');
 const decoded=decodePrep(r.data,draft,catalog);clock.current={server:decoded.checkedAt,mono:performance.now()};setNow(decoded.checkedAt);setView(decoded);
 }catch{if(job===epoch.current){setError('Не удалось подтвердить заготовку. Проверь время, дату недели и версию меню, затем открой план снова.');setView(null);}}finally{working.current=false;if(job===epoch.current)setBusy(false);}
 }
 useEffect(()=>{++epoch.current;setView(null);setBusy(false);if(requested.current){working.current=false;void call();}},[draft.version,readonly]);
 return <section className="my-5 rounded-xl border p-4" aria-label="План заготовок"><h2 className="text-lg font-semibold">План заготовок</h2><p className="text-sm text-stone-600">На всю неделю. Расчёт порций по меню; можно указать фактический вес. Дневник, покупки и КБЖУ не меняются.</p><button disabled={busy} type="button" onClick={()=>void call()} className="my-3 min-h-11 w-full rounded-lg border border-emerald-700 text-emerald-700">{busy?'Проверяем…':'Показать план заготовок'}</button>{error&&<p role="alert" className="text-red-700 text-sm">{error}</p>}{view?.version===draft.version&&<>{view.unassigned>0&&<p className="text-sm text-amber-900">После изменений меню отдельно сохранено {view.unassigned} прежних записей; в текущий план они не включены.</p>}{view.groups.length?view.groups.map(g=><Batch key={g.key+':'+g.revision+':'+(view.anchor?.weekStart??'')} g={g} recipe={catalog.find(c=>c.id===g.recipe)!} view={view} now={now} readonly={readonly} busy={busy} save={call}/>):<p>Нет повторяющихся заготовок.</p>}</>}</section>;
}
