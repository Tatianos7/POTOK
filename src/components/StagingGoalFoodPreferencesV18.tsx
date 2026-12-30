import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {Check} from 'lucide-react';
import {supabase} from '../lib/supabaseClient';
import {decodeExclusionContextV12,normalizeExclusionsV12,type ExclusionsV12} from '../services/stagingPersonalExclusionsV12';
import {isStagingGoalPreferencesEnabledV18} from '../services/stagingGoalPreferencesV18';
import {decodeMenuPreferencesV36,eligibleBreakfastDrinksV36,selectedBreakfastDrinksV48,type MenuPreferencesV36} from '../services/stagingMenuPreferencesV36';
import type {MultiGoalRecipe} from '../services/stagingMultiGoalPilotV4';
import StagingFoodExclusionsV12 from './StagingFoodExclusionsV12';
import StagingDrinkPreferencesV49 from './StagingDrinkPreferencesV49';
import {drinkPreferenceKeysV49,drinkAllowedByPolicyV49} from '../services/stagingDrinkPolicyV49';

export default function StagingGoalFoodPreferencesV18({accountId,hideMenuLink=false,embedded=false,onPendingChange,onUncommittedChange}:{accountId:string;hideMenuLink?:boolean;embedded?:boolean;onPendingChange?:(pending:boolean)=>void;onUncommittedChange?:(pending:boolean)=>void}){
 const [preferences,setPreferences]=useState<ExclusionsV12|null>(null);
 const [menuPrefs,setMenuPrefs]=useState<MenuPreferencesV36|null>(null),[menuEdit,setMenuEdit]=useState<MenuPreferencesV36|null>(null),[drinks,setDrinks]=useState<MultiGoalRecipe[]>([]);
 const [status,setStatus]=useState<'loading'|'ready'|'busy'|'failed'|'denied'>('loading');
 const [notice,setNotice]=useState('');
 const [hasConfirmedTarget,setHasConfirmedTarget]=useState(false);
 const selectDrinks=(decoded:Awaited<ReturnType<typeof decodeExclusionContextV12>>)=>decoded.target?eligibleBreakfastDrinksV36(decoded.catalog,decoded.target,decoded.exclusions.blocked):decoded.catalog.filter(r=>r.role==='BEVERAGE'&&!decoded.exclusions.blocked.includes(r.id));
 const [editing,setEditing]=useState(false);
 const menuDirty=!!menuPrefs&&!!menuEdit&&JSON.stringify(menuPrefs)!==JSON.stringify(menuEdit);
 const uncommitted=status==='busy'||editing||menuDirty;
 useLayoutEffect(()=>{onUncommittedChange?.(uncommitted);return()=>onUncommittedChange?.(false);},[uncommitted,onUncommittedChange]);
 const pending=status!=='ready'||editing||menuDirty;
 useLayoutEffect(()=>{onPendingChange?.(pending);return()=>onPendingChange?.(false);},[pending,onPendingChange]);
 const live=useRef(false),epoch=useRef(0),working=useRef(false),section=useRef<HTMLElement|null>(null),didScroll=useRef(false);
 const currentClient=supabase;
 async function requireOwner(){
  if(!currentClient||!isStagingGoalPreferencesEnabledV18())throw Error('V18_DISABLED');
  const s=await currentClient.auth.getSession();
  if(s.error||s.data.session?.user.id!==accountId)throw Error('V18_SESSION');
  return currentClient;
 }
 async function load(){
  const job=++epoch.current;working.current=true;setEditing(false);setPreferences(null);setMenuPrefs(null);setMenuEdit(null);setDrinks([]);setStatus('loading');setNotice('');
  try{
   const c=await requireOwner();
   const r=await c.rpc('staging_personal_calendar_read_v17');
   await requireOwner();
   if(!live.current||job!==epoch.current)return;
   if(r.error){
    if(r.error.code==='42501'||r.error.message.includes('V5_ACCESS')){setStatus('denied');return;}
    throw Error('V18_READ');
   }
   const decoded=await decodeExclusionContextV12(r.data);
   await requireOwner();
   if(!live.current||job!==epoch.current)return;
   const prefResponse=await c.rpc('staging_menu_preferences_read_v36');await requireOwner();if(!live.current||job!==epoch.current)return;if(prefResponse.error)throw Error('V36_PREF_READ');const prefs=decodeMenuPreferencesV36(prefResponse.data);setMenuPrefs(prefs);setMenuEdit(prefs);setHasConfirmedTarget(!!decoded.target);setDrinks(selectDrinks(decoded));setPreferences(decoded.exclusions);setStatus('ready');
  }catch{if(live.current&&job===epoch.current){setPreferences(null);setStatus('failed');}}
  finally{if(live.current&&job===epoch.current)working.current=false;}
 }
 useEffect(()=>{
  live.current=true;void load();
  const subscription=currentClient?.auth.onAuthStateChange((_event,session)=>{
   if(session?.user.id!==accountId){++epoch.current;working.current=false;setPreferences(null);setMenuPrefs(null);setMenuEdit(null);setDrinks([]);setNotice('');setStatus('denied');}
  });
  return()=>{live.current=false;++epoch.current;working.current=false;subscription?.data.subscription.unsubscribe();};
 },[accountId]);
 useEffect(()=>{if(status==='ready'&&!didScroll.current&&window.location.hash==='#food-preferences'){didScroll.current=true;(embedded?section.current?.closest('section[aria-label="Питание"]')??section.current:section.current)?.scrollIntoView({block:'start'});}},[status,embedded]);
 async function save(keys:string[]){
  if(working.current||status!=='ready'||!preferences)return;
  working.current=true;const job=++epoch.current;
  const previous=preferences;setStatus('busy');setNotice('');
  try{
   const selected=normalizeExclusionsV12(keys);
   const c=await requireOwner();
   if(!live.current||job!==epoch.current)return;
   // Same account-wide V12 preference lineage, via already tested V17 wrapper.
   // No separate storage, goal revision or date write.
   const r=await c.rpc('staging_personal_calendar_exclusions_v17',{p_revision:previous.revision,p_keys:selected});
   await requireOwner();
   if(!live.current||job!==epoch.current)return;
   if(r.error)throw Error('V18_SAVE');
   const decoded=await decodeExclusionContextV12(r.data);
   const changed=JSON.stringify(selected)!==JSON.stringify(previous.keys);
   if(JSON.stringify(decoded.exclusions.keys)!==JSON.stringify(selected)||decoded.exclusions.revision!==previous.revision+(changed?1:0))throw Error('V18_SAVE_MISMATCH');
   await requireOwner();
   if(!live.current||job!==epoch.current)return;
   setPreferences(decoded.exclusions);setHasConfirmedTarget(!!decoded.target);setDrinks(selectDrinks(decoded));setStatus('ready');
   setNotice(decoded.previousPlanIncompatible?'Предпочтения сохранены. Прежнее меню не удалено; в генераторе можно подобрать новое.':'Предпочтения сохранены. Цель не изменена.');
  }catch{if(live.current&&job===epoch.current){setPreferences(null);setStatus('failed');setNotice('Сохранение не подтверждено. Обнови список перед повтором.');}}
  finally{if(live.current&&job===epoch.current)working.current=false;}
 }
 async function saveMenu(){
  if(working.current||status!=='ready'||!menuPrefs||!menuEdit||!menuDirty)return;
  working.current=true;const job=++epoch.current;setStatus('busy');setNotice('');
  try{
   const c=await requireOwner();if(!live.current||job!==epoch.current)return;
   const r=menuEdit.drinkPolicy?await c.rpc('staging_menu_preferences_set_v49',{p_revision:menuPrefs.revision,p_exclude_soup:menuEdit.excludeSoup,p_exclude_smoothie:menuEdit.excludeSmoothie,p_drink_policy:menuEdit.drinkPolicy}):await c.rpc('staging_menu_preferences_set_v48',{p_revision:menuPrefs.revision,p_exclude_soup:menuEdit.excludeSoup,p_exclude_smoothie:menuEdit.excludeSmoothie,p_breakfast_drink_ids:selectedBreakfastDrinksV48(menuEdit)});
   await requireOwner();if(!live.current||job!==epoch.current)return;if(r.error)throw Error('V36_PREF_SAVE');
   const next=decodeMenuPreferencesV36(r.data);
   if(menuEdit.drinkPolicy){
    const p=menuEdit.drinkPolicy;
    if(next.revision!==menuPrefs.revision+1||next.excludeSoup!==menuEdit.excludeSoup||next.excludeSmoothie!==menuEdit.excludeSmoothie||!next.drinkPolicy||drinkPreferenceKeysV49.some(k=>next.drinkPolicy![k]!==p[k])||drinks.some(d=>selectedBreakfastDrinksV48(next).includes(d.id)!==drinkAllowedByPolicyV49(d.id,p)))throw Error('V49_PREF_MISMATCH');
   }else if(JSON.stringify(next)!==JSON.stringify({...menuEdit,revision:menuPrefs.revision+1,breakfastDrinkIds:selectedBreakfastDrinksV48(menuEdit)}))throw Error('V36_PREF_MISMATCH');
   setMenuEdit(next);setMenuPrefs(next);setStatus('ready');setNotice('Настройки питания сохранены для следующих недель. Прежнее меню не изменилось.');
  }catch{if(live.current&&job===epoch.current){setStatus('failed');setNotice('Не удалось подтвердить настройки. Обнови их перед повтором.');}}
  finally{if(live.current&&job===epoch.current)working.current=false;}
 }
 if(!isStagingGoalPreferencesEnabledV18()||status==='denied'&&!hideMenuLink)return null;
 return <section ref={section} id="food-preferences" className={embedded?"w-full max-w-full":"mb-4 w-full max-w-full rounded-2xl border p-3"} aria-label="Предпочтения питания">
  {status==='loading'&&<p role="status" className="text-sm text-gray-500">Загружаем предпочтения питания…</p>}
  {preferences&&<>{!embedded&&<h2 className="mb-2 text-base font-semibold text-gray-900 dark:text-white">Питание</h2>}
    {menuEdit&&<div className="space-y-2 mb-2">
      <GoalMenuPreferenceChoicesV38 menuEdit={menuEdit} drinks={drinks} disabled={status!=='ready'} hasConfirmedTarget={hasConfirmedTarget} onChange={setMenuEdit}/>
      {menuDirty&&<div className="flex flex-wrap gap-2"><button type="button" className="min-h-11 flex-1 rounded-xl bg-emerald-700 px-3 text-sm text-white disabled:opacity-50" disabled={status!=='ready'} onClick={()=>void saveMenu()}>Сохранить</button><button type="button" className="min-h-11 rounded-xl border px-3 text-sm" disabled={status==='busy'} onClick={()=>setMenuEdit(menuPrefs)}>Отменить</button></div>}
    </div>}
    <StagingFoodExclusionsV12 compact key={accountId+':'+preferences.revision} value={preferences} disabled={status!=='ready'} onSave={save} onEditingChange={setEditing}/>
    {!hideMenuLink&&<Link to="/staging-nutrition-personal-goal" className="block min-h-11 text-sm text-emerald-700 py-2">К генератору меню</Link>}</>}
  {hideMenuLink&&editing&&<p className="text-xs text-stone-600">Примени выбор или сверни список, чтобы продолжить.</p>}
 {notice&&<p role="status" className="mt-2 text-xs text-stone-600 dark:text-gray-400">{notice}</p>}
  {status==='denied'&&<p role="alert" className="text-sm text-amber-800">Доступ к предпочтениям не подтверждён.</p>}
  {(status==='failed'||status==='denied')&&<button type="button" className="min-h-11 rounded-xl border px-3 text-sm" onClick={()=>void load()}>Обновить предпочтения питания</button>}
 </section>;
}

/** Multiple allowed drinks; an empty selection disables beverages. */
export function GoalMenuPreferenceChoicesV38({menuEdit,drinks,disabled,hasConfirmedTarget,onChange}:{menuEdit:MenuPreferencesV36;drinks:readonly Pick<MultiGoalRecipe,'id'|'name'>[];disabled:boolean;hasConfirmedTarget:boolean;onChange:(next:MenuPreferencesV36)=>void}){
 const labels:Record<string,string>={V35_BD01:'Чай',V35_BD04:'Чай с молоком',V35_BD02:'Кофе без молока',V35_BD05:'Кофе с молоком',V35_BD03:'Кефир',V35_B07:'Какао с молоком'};
 const order=Object.keys(labels);
 const options:{id:string|null;name:string;fullName?:string}[]=[{id:null,name:'Без напитка'},...[...drinks].sort((a,b)=>order.indexOf(a.id)-order.indexOf(b.id)).map(r=>({id:r.id,name:labels[r.id]??r.name,fullName:r.name}))];
 const selected=selectedBreakfastDrinksV48(menuEdit);
 for(const id of selected)if(!drinks.some(r=>r.id===id))options.push({id,name:(labels[id]??'Прежний напиток')+' (не подходит текущей цели)'});
 const toggle=(id:string|null)=>{const ids=id===null?[]:selected.includes(id)?selected.filter(x=>x!==id):[...selected,id].sort();onChange({...menuEdit,breakfastDrinkId:ids[0]??null,breakfastDrinkIds:ids});};
 const mark=(checked:boolean,round:boolean)=><span aria-hidden="true" className={`w-[18px] h-[18px] flex-shrink-0 border-2 flex items-center justify-center peer-focus-visible:ring-2 peer-focus-visible:ring-green-600 peer-focus-visible:ring-offset-2 ${round?'rounded-full':'rounded-[4px]'} ${checked?'border-green-500 bg-green-500':'border-gray-300 dark:border-gray-600'}`}>{checked&&<Check className="w-3 h-3 text-white" strokeWidth={3}/>}</span>;
 return <fieldset disabled={disabled} className="min-w-0 border-0 p-0 space-y-2 disabled:opacity-60">
  {menuEdit.drinkPolicy?<StagingDrinkPreferencesV49 value={menuEdit.drinkPolicy} disabled={disabled} onChange={drinkPolicy=>onChange({...menuEdit,drinkPolicy})}/>:<>
  <legend className="text-sm font-medium mb-1">Напитки на завтрак</legend>
  <div className="grid grid-cols-2 gap-x-3 gap-y-1">
    {options.map(o=>{const checked=o.id===null?selected.length===0:selected.includes(o.id);return <label key={o.id??'none'} title={o.fullName} className={`flex min-h-10 items-center gap-2 cursor-pointer min-w-0 text-xs min-[376px]:text-sm ${o.id===null?'col-span-2':''}`}>
      <input type="checkbox" name="goal-breakfast-drink" value={o.id??''} checked={checked} onChange={()=>toggle(o.id)} className="peer sr-only"/>
      {mark(checked,false)}<span className="min-w-0 break-words">{o.name}</span>
    </label>;})}
  </div>
  <p className="text-xs text-stone-600 dark:text-gray-400">Отметь напитки, которые можно предлагать. Чай, кофе и какао без сахара; молоко 2%.</p>
  </>}
  {!hasConfirmedTarget&&<p className="text-xs text-stone-600 dark:text-gray-400">Напиток проверим по цели после расчёта.</p>}
  <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-gray-200 pt-1 dark:border-gray-700">
    <label className="flex min-h-11 items-center gap-2 text-sm cursor-pointer"><input type="checkbox" className="peer sr-only" checked={!menuEdit.excludeSoup} onChange={e=>onChange({...menuEdit,excludeSoup:!e.target.checked})}/>{mark(!menuEdit.excludeSoup,false)}Включать супы</label>
    <label className="flex min-h-11 items-center gap-2 text-sm cursor-pointer"><input type="checkbox" className="peer sr-only" checked={!menuEdit.excludeSmoothie} onChange={e=>onChange({...menuEdit,excludeSmoothie:!e.target.checked})}/>{mark(!menuEdit.excludeSmoothie,false)}Включать смузи</label>
  </div>
  <p className="text-xs text-stone-600 dark:text-gray-400">Для новых недель, с учётом цели и КБЖУ.</p>
 </fieldset>;
}
