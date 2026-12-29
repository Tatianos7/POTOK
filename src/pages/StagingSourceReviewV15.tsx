import {useEffect,useRef,useState} from 'react';
import {supabase} from '../lib/supabaseClient';
import {decodeSourceReviewV15,isStagingSourceReviewEnabledV15,sourceReviewTotal,type SourceReviewV15,type SourceReviewVersion} from '../services/stagingSourceReviewV15';

export default function StagingSourceReviewV15({accountId,version='v15'}:{accountId:string;version?:SourceReviewVersion}){
 const total=sourceReviewTotal(version);
 const [state,setState]=useState<SourceReviewV15|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState('Загрузка…');
 const epoch=useRef(0),working=useRef(false),mounted=useRef(false),client=supabase;
 async function requireScope(job:number){
  if(!client||!isStagingSourceReviewEnabledV15()||!mounted.current||epoch.current!==job)throw Error('V15_DISABLED');
  const r=await client.auth.getSession();
  if(r.error||r.data.session?.user.id!==accountId||!mounted.current||epoch.current!==job)throw Error('V15_SESSION');
  return client;
 }
 async function refresh(){
  if(working.current)return;
  working.current=true;const job=++epoch.current;setBusy(true);setNotice('Проверяем доступ…');
  try{const c=await requireScope(job);const r=await c.rpc('staging_source_review_read_'+version);await requireScope(job);
   if(r.error)throw Error('V15_READ');setState(decodeSourceReviewV15(r.data,version));setNotice('');
  }catch{if(mounted.current&&epoch.current===job){setState(null);setNotice('Доступ к подтверждению не открыт или истёк. Войдите в согласованный тестовый аккаунт администратора.');}}
  finally{if(mounted.current&&epoch.current===job){working.current=false;setBusy(false);}}
 }
 useEffect(()=>{mounted.current=true;void refresh();const sub=client?.auth.onAuthStateChange((_e,s)=>{if(s?.user.id!==accountId){++epoch.current;working.current=false;setState(null);setBusy(false);setNotice('Аккаунт изменился. Откройте страницу заново.');}});return()=>{mounted.current=false;++epoch.current;working.current=false;sub?.data.subscription.unsubscribe();};},[accountId,version]);
 async function approve(phase:'identity'|'nutrition'){
  if(!state||working.current)return;
  const keys=phase==='identity'?state.identityPending:state.nutritionPending;if(!keys.length)return;
  working.current=true;const job=++epoch.current;setBusy(true);setNotice('Подтверждаем только согласованные тестовые карточки…');
  try{
   for(const key of keys){
    const c=await requireScope(job);const r=await c.rpc('staging_source_review_apply_'+version,{p_phase:phase,p_key:key});await requireScope(job);
    if(r.error)throw Error('V15_APPLY');
    const next=decodeSourceReviewV15(r.data,version);
    if((phase==='identity'?next.identityPending:next.nutritionPending).includes(key))throw Error('V15_UNCONFIRMED');
    setState(next);
   }
   setNotice('Выбранный этап подтверждён сервером.');
  }catch{if(mounted.current&&epoch.current===job){setState(null);setNotice('Проверка прервалась. Уже подтверждённые записи сохранены. Нажмите «Обновить», чтобы сверить результат; повторов не будет.');}}
  finally{if(mounted.current&&epoch.current===job){working.current=false;setBusy(false);}}
 }
 return <main className="mx-auto max-w-lg space-y-4 px-4 pb-24 pt-6">
 <div className="rounded-2xl bg-amber-50 p-4 text-amber-900"><div className="text-xs font-semibold">ТОЛЬКО ТЕСТ · АДМИНИСТРАТОР</div><h1 className="mt-1 text-xl font-semibold">Подтверждение продуктов</h1><p className="mt-2 text-sm">{total} согласованных справочных продуктов. Рабочий сайт, дневник и APK не изменяются.</p></div>
 {state&&<section className="space-y-3 rounded-xl border p-4"><p>Карточки: <strong>{state.identities} из {total}</strong></p><p>Источники КБЖУ подготовлены: <strong>{state.dossiers} из {total}</strong></p><p>КБЖУ подтверждены: <strong>{state.nutrition} из {total}</strong></p>
 <details className="rounded-lg bg-stone-50 p-3 text-sm"><summary className="font-medium">Список {total} продуктов и КБЖУ на 100 г</summary><ul className="mt-2 space-y-3">{state.items.map(i=><li key={i.key}><span>{i.name.replace('[ТЕСТ POTOK] ','')}</span><span className="block text-stone-600">{Number(i.nutrition.calories)} ккал · Б {Number(i.nutrition.protein)} · Ж {Number(i.nutrition.fat)} · У {Number(i.nutrition.carbs)} · клетчатка {Number(i.nutrition.fiber)}</span></li>)}</ul></details>
 {state.identityPending.length>0&&<button disabled={busy} type="button" className="min-h-12 w-full rounded-xl bg-emerald-700 px-4 text-white disabled:opacity-50" onClick={()=>void approve('identity')}>Подтвердить карточки ({state.identityPending.length})</button>}
 {state.identities===total&&state.dossiers<total&&<p className="text-sm text-stone-600">Карточки подтверждены. После подготовки источников КБЖУ обновите страницу.</p>}
 {state.nutritionPending.length>0&&<button disabled={busy} type="button" className="min-h-12 w-full rounded-xl bg-emerald-700 px-4 text-white disabled:opacity-50" onClick={()=>void approve('nutrition')}>Подтвердить КБЖУ ({state.nutritionPending.length})</button>}
 {state.nutrition===total&&<p className="text-sm text-emerald-700">Все {total} источников подтверждены. Рецепты ещё не опубликованы.</p>}</section>}
 {notice&&<p role="status" className="rounded-lg bg-stone-100 p-3 text-sm">{notice}</p>}
 <button type="button" disabled={busy} onClick={()=>void refresh()} className="min-h-11 w-full rounded-lg border p-3 disabled:opacity-50">Обновить</button>
 </main>;
}
