import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {supabase} from '../lib/supabaseClient';
import {decodeExclusionContextV12,normalizeExclusionsV12,type ExclusionsV12} from '../services/stagingPersonalExclusionsV12';
import {isStagingGoalPreferencesEnabledV18} from '../services/stagingGoalPreferencesV18';
import {decodeMenuPreferencesV36,eligibleBreakfastDrinksV36,type MenuPreferencesV36} from '../services/stagingMenuPreferencesV36';
import type {MultiGoalRecipe} from '../services/stagingMultiGoalPilotV4';
import StagingFoodExclusionsV12 from './StagingFoodExclusionsV12';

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
 useEffect(()=>{if(status==='ready'&&!didScroll.current&&window.location.hash==='#food-preferences'){didScroll.current=true;section.current?.scrollIntoView({block:'start'});}},[status]);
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
   const r=await c.rpc('staging_menu_preferences_set_v36',{p_revision:menuPrefs.revision,p_exclude_soup:menuEdit.excludeSoup,p_exclude_smoothie:menuEdit.excludeSmoothie,p_breakfast_drink_id:menuEdit.breakfastDrinkId});
   await requireOwner();if(!live.current||job!==epoch.current)return;if(r.error)throw Error('V36_PREF_SAVE');
   const next=decodeMenuPreferencesV36(r.data);if(JSON.stringify(next)!==JSON.stringify({...menuEdit,revision:menuPrefs.revision+1}))throw Error('V36_PREF_MISMATCH');
   setMenuEdit(next);setMenuPrefs(next);setStatus('ready');setNotice('Настройки питания сохранены для следующих недель. Прежнее меню не изменилось.');
  }catch{if(live.current&&job===epoch.current){setStatus('failed');setNotice('Не удалось подтвердить настройки. Обнови их перед повтором.');}}
  finally{if(live.current&&job===epoch.current)working.current=false;}
 }
 if(!isStagingGoalPreferencesEnabledV18()||status==='denied'&&!hideMenuLink)return null;
 return <section ref={section} id="food-preferences" className={embedded?"w-full max-w-full":"mb-4 w-full max-w-full rounded-2xl border p-3"} aria-label="Предпочтения питания">
  {status==='loading'&&<p role="status" className="text-sm text-gray-500">Загружаем предпочтения питания…</p>}
  {preferences&&<>{!embedded&&<h2 className="mb-2 text-base font-semibold text-gray-900 dark:text-white">Питание</h2>}<StagingFoodExclusionsV12 key={accountId+':'+preferences.revision} value={preferences} disabled={status!=='ready'} onSave={save} onEditingChange={setEditing}/>{menuEdit&&<fieldset disabled={status!=='ready'} className="my-3 rounded-xl border p-3 space-y-3">
      <legend className="px-1 text-sm font-medium">Предпочтения к меню</legend>
      <label className="block text-sm" htmlFor="goal-breakfast-drink">Напиток на завтрак</label>
      <select id="goal-breakfast-drink" value={menuEdit.breakfastDrinkId??''} onChange={e=>setMenuEdit({...menuEdit,breakfastDrinkId:e.target.value||null})} className="min-h-11 w-full rounded-lg border px-3 text-sm dark:bg-gray-800">
       <option value="">Без напитка</option>{menuEdit.breakfastDrinkId&&!drinks.some(r=>r.id===menuEdit.breakfastDrinkId)&&<option value={menuEdit.breakfastDrinkId}>Прежний напиток (не подходит текущей цели)</option>}{drinks.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
      </select>
      {!hasConfirmedTarget&&<p className="text-xs text-stone-600">Выбранный напиток будет проверен на соответствие цели после расчёта.</p>}
      <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={!menuEdit.excludeSoup} onChange={e=>setMenuEdit({...menuEdit,excludeSoup:!e.target.checked})}/> Включать супы</label>
      <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={!menuEdit.excludeSmoothie} onChange={e=>setMenuEdit({...menuEdit,excludeSmoothie:!e.target.checked})}/> Включать смузи</label>
      <p className="text-xs text-stone-600">Сними галочку, если не хочешь видеть эту категорию в меню. Если включена, блюда подбираются по цели и КБЖУ. Выбор сохраняется для новых недель.</p>
      {menuDirty&&<div className="flex flex-wrap gap-2"><button type="button" className="min-h-11 flex-1 rounded-xl bg-emerald-700 px-3 text-sm text-white" onClick={()=>void saveMenu()}>Сохранить</button><button type="button" className="min-h-11 rounded-xl border px-3 text-sm" onClick={()=>setMenuEdit(menuPrefs)}>Отменить</button></div>}
     </fieldset>}{!hideMenuLink&&<Link to="/staging-nutrition-personal-goal" className="block min-h-11 text-sm text-emerald-700 py-2" >К генератору меню</Link>}</>}
  {hideMenuLink&&editing&&<p className="text-xs text-stone-600">Примени выбор или сверни список, чтобы продолжить.</p>}
 {notice&&<p role="status" className="mb-2 rounded-xl bg-stone-100 p-3 text-sm">{notice}</p>}
  {status==='denied'&&<p role="alert" className="text-sm text-amber-800">Доступ к предпочтениям не подтверждён.</p>}
  {(status==='failed'||status==='denied')&&<button type="button" className="min-h-11 rounded-xl border px-3 text-sm" onClick={()=>void load()}>Обновить предпочтения питания</button>}
 </section>;
}
