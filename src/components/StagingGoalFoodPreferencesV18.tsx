import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {supabase} from '../lib/supabaseClient';
import {decodeExclusionContextV12,normalizeExclusionsV12,type ExclusionsV12} from '../services/stagingPersonalExclusionsV12';
import {isStagingGoalPreferencesEnabledV18} from '../services/stagingGoalPreferencesV18';
import StagingFoodExclusionsV12 from './StagingFoodExclusionsV12';

export default function StagingGoalFoodPreferencesV18({accountId,hideMenuLink=false,onPendingChange}:{accountId:string;hideMenuLink?:boolean;onPendingChange?:(pending:boolean)=>void}){
 const [preferences,setPreferences]=useState<ExclusionsV12|null>(null);
 const [status,setStatus]=useState<'loading'|'ready'|'busy'|'failed'|'denied'>('loading');
 const [notice,setNotice]=useState('');
 const [editing,setEditing]=useState(false);
 const pending=status!=='ready'||editing;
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
  const job=++epoch.current;working.current=true;setEditing(false);setPreferences(null);setStatus('loading');setNotice('');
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
   setPreferences(decoded.exclusions);setStatus('ready');
  }catch{if(live.current&&job===epoch.current){setPreferences(null);setStatus('failed');}}
  finally{if(live.current&&job===epoch.current)working.current=false;}
 }
 useEffect(()=>{
  live.current=true;void load();
  const subscription=currentClient?.auth.onAuthStateChange((_event,session)=>{
   if(session?.user.id!==accountId){++epoch.current;working.current=false;setPreferences(null);setNotice('');setStatus('denied');}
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
   setPreferences(decoded.exclusions);setStatus('ready');
   setNotice(decoded.previousPlanIncompatible?'Предпочтения сохранены. Прежнее меню не удалено; в генераторе можно подобрать новое.':'Предпочтения сохранены. Цель не изменена.');
  }catch{if(live.current&&job===epoch.current){setPreferences(null);setStatus('failed');setNotice('Сохранение не подтверждено. Обнови список перед повтором.');}}
  finally{if(live.current&&job===epoch.current)working.current=false;}
 }
 if(!isStagingGoalPreferencesEnabledV18()||status==='denied'&&!hideMenuLink)return null;
 return <section ref={section} id="food-preferences" className="mb-4 w-full max-w-full" aria-label="Предпочтения питания">
  {status==='loading'&&<p role="status" className="text-sm text-gray-500">Загружаем предпочтения питания…</p>}
  {preferences&&<><h2 className="text-xs min-[376px]:text-sm text-gray-600 dark:text-gray-400">Предпочтения питания</h2><StagingFoodExclusionsV12 key={accountId+':'+preferences.revision} value={preferences} disabled={status!=='ready'} onSave={save} onEditingChange={setEditing}/>{!hideMenuLink&&<Link to="/staging-nutrition-personal-goal" className="block min-h-11 text-sm text-emerald-700 py-2" >К генератору меню</Link>}</>}
  {hideMenuLink&&editing&&<p className="text-xs text-stone-600">Примени выбор или сверни список, чтобы продолжить.</p>}
 {notice&&<p role="status" className="mb-2 rounded-xl bg-stone-100 p-3 text-sm">{notice}</p>}
  {status==='denied'&&<p role="alert" className="text-sm text-amber-800">Доступ к предпочтениям не подтверждён.</p>}
  {(status==='failed'||status==='denied')&&<button type="button" className="min-h-11 rounded-xl border px-3 text-sm" onClick={()=>void load()}>Обновить предпочтения питания</button>}
 </section>;
}
