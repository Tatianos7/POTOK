import {useEffect,useRef,useState} from 'react';
import {supabase} from '../lib/supabaseClient';
import {decodePilotDraftV1,isStagingNutritionPilotEnabled,pilotCatalogDigest,type PilotDraftV1} from '../services/stagingNutritionPilotV1';
const labels:Record<string,string>={breakfast:'Завтрак',lunch:'Обед',dinner:'Ужин',snack:'Перекус'};
const units:Record<string,string>={g:'г',ml:'мл',piece:'шт.'};
const fmt=(n:string|number)=>Number(n).toLocaleString('ru-RU',{maximumFractionDigits:2});
export default function StagingNutritionPilot({accountId}:{accountId:string}){
 const [draft,setDraft]=useState<PilotDraftV1|null>(null),[context,setContext]=useState<unknown>(null),[status,setStatus]=useState<'loading'|'ready'|'busy'|'failed'>('loading');
 const [notice,setNotice]=useState(''),[selected,setSelected]=useState(1);
 const live=useRef(false),epoch=useRef(0),working=useRef(false),worker=useRef<Worker|null>(null),timer=useRef<number|null>(null);
 const cancel=()=>{worker.current?.terminate();worker.current=null;if(timer.current!==null)window.clearTimeout(timer.current);timer.current=null;working.current=false;};
 const client=supabase;
 async function requireOwner(){if(!client||!isStagingNutritionPilotEnabled())throw Error('PILOT_DISABLED');const s=await client.auth.getSession();if(s.error||s.data.session?.user.id!==accountId)throw Error('PILOT_ACCOUNT_CHANGED');return client;}
 async function load(){const job=++epoch.current;cancel();setStatus('loading');setNotice('');setContext(null);setDraft(null);
  try{const c=await requireOwner();const r=await c.rpc('staging_nutrition_pilot_read_v1');await requireOwner();if(r.error||!r.data||r.data.contract!=='potok-staging-nutrition-pilot-v1'||r.data.catalogDigest!==pilotCatalogDigest)throw Error('PILOT_ACCESS');if(!live.current||job!==epoch.current)return;setDraft(r.data.draft===null?null:decodePilotDraftV1(r.data.draft));setContext(r.data);setStatus('ready');}
  catch{if(live.current&&job===epoch.current){setStatus('failed');setNotice('Тестовый черновик недоступен. Проверьте вход в тестовый аккаунт и попробуйте снова.');}}
 }
 useEffect(()=>{live.current=true;void load();const sub=client?.auth.onAuthStateChange((_event,session)=>{if(session?.user.id!==accountId){++epoch.current;cancel();setDraft(null);setContext(null);setStatus('failed');setNotice('Аккаунт изменился. Откройте тест заново.');}});return()=>{live.current=false;++epoch.current;cancel();sub?.data.subscription.unsubscribe();};},[accountId]);
 async function generate(){if(working.current||status!=='ready'||draft||!context)return;working.current=true;const job=++epoch.current;setStatus('busy');setNotice('Подбираем блюда на 7 дней…');
  const active=()=>live.current&&job===epoch.current;
  try{await requireOwner();if(!active())return;
   const week=await new Promise<unknown>((resolve,reject)=>{const w=new Worker(new URL('../services/stagingNutritionPilotWorkerV1.ts',import.meta.url),{type:'module'});worker.current=w;w.onmessage=event=>{if(event.data?.kind==='ready')resolve(event.data.week);else reject(Error('PILOT_GENERATION'));};w.onerror=()=>reject(Error('PILOT_WORKER'));timer.current=window.setTimeout(()=>reject(Error('PILOT_TIMEOUT')),60000);w.postMessage(context);});
   if(!active())return;const c=await requireOwner();if(!active())return;setNotice('Проверяем и сохраняем на тестовом сервере…');const r=await c.rpc('staging_nutrition_pilot_save_v1',{p_catalog_digest:pilotCatalogDigest,p_recipe_revisions:week});await requireOwner();if(!active())return;if(r.error)throw Error('PILOT_SAVE');const verified=decodePilotDraftV1(r.data);setDraft(verified);setStatus('ready');setNotice('Черновик сохранён. Его можно открыть повторно.');
  }catch{if(active()){setStatus('failed');setNotice('Не удалось подтвердить сохранение. Нажмите «Обновить», чтобы безопасно проверить результат.');}}
  finally{if(active())cancel();}
 }
 const day=draft?.days.find(d=>d.day===selected);
 return <main className="mx-auto min-h-screen max-w-[560px] px-4 pb-24 pt-6"><div className="rounded-2xl bg-amber-50 p-4 text-amber-900"><div className="text-[11px] font-bold uppercase tracking-wider">ТОЛЬКО ТЕСТ · 1703 ккал</div><h1 className="mt-1 text-xl font-semibold">Черновик недели</h1><p className="mt-2 text-sm">Контрольная цель: 145 г белка, 65 г жиров, 134 г углеводов. Это тест, а не ваш персональный рацион. Не записывается в дневник.</p></div>
 <p className="mt-4 text-sm text-gray-600">Проверяем КБЖУ, порции, распределение и повторы. Время, удобство и сложность покупок пока не оцениваются.</p>
 {notice&&<p role="status" className="my-3 rounded-lg bg-stone-100 p-3 text-sm text-stone-800">{notice}</p>}
 {status==='loading'&&<p role="status" className="my-4">Загружаем тестовый каталог…</p>}
 {status==='ready'&&!draft&&<button type="button" className="mt-4 min-h-12 w-full rounded-xl bg-emerald-700 px-4 font-medium text-white" onClick={()=>void generate()}>Сгенерировать и сохранить неделю</button>}
 {status==='busy'&&<button disabled className="mt-4 min-h-12 w-full rounded-xl bg-stone-200 px-4 text-stone-700">Подождите…</button>}
 {status==='failed'&&<button type="button" className="mt-4 min-h-12 w-full rounded-xl bg-emerald-700 px-4 text-white" onClick={()=>void load()}>Обновить</button>}
 {draft&&<><div className="my-4 flex items-center justify-between"><span className="font-medium text-emerald-700">✓ Сохранён на тестовом сервере</span><button type="button" onClick={()=>void load()} className="min-h-11 rounded-lg border px-3 text-sm">Обновить</button></div><div className="grid grid-cols-7 gap-1" role="group" aria-label="Дни недели">{draft.days.map(d=><button type="button" aria-pressed={selected===d.day} key={d.day} onClick={()=>setSelected(d.day)} className={`min-h-11 rounded-lg text-sm ${selected===d.day?'bg-emerald-700 text-white':'bg-stone-100 text-stone-800'}`}>{d.day}</button>)}</div></>}
 {day&&<section className="mt-4"><h2 className="text-lg font-semibold">День {day.day}</h2><div className="mt-2 grid grid-cols-4 gap-1 rounded-xl bg-emerald-50 p-3 text-xs text-stone-900">{[['calories','ккал'],['protein','Б, г'],['fat','Ж, г'],['carbs','У, г']].map(([key,title])=><div key={key}><span className="block text-xs text-stone-600">{title}</span><strong className="text-sm">{fmt(day.totals[key])}</strong></div>)}</div>
 {day.meals.map(meal=><article key={meal.mealType} className="mt-3 rounded-xl border border-stone-200 p-4"><div className="text-xs font-medium uppercase text-stone-500">{labels[meal.mealType]}</div><div className="mt-1 font-semibold">{meal.name}</div><p className="mt-1 text-sm text-stone-600">1 порция · {fmt(meal.nutrition.calories)} ккал · Б {fmt(meal.nutrition.protein)} · Ж {fmt(meal.nutrition.fat)} · У {fmt(meal.nutrition.carbs)}</p><details className="mt-2 text-sm"><summary className="cursor-pointer text-emerald-700">Состав порции</summary><ul className="mt-2 space-y-1">{meal.ingredients.map((i,j)=><li className="flex justify-between gap-2" key={j}><span>{i.name}</span><span className="shrink-0">{fmt(i.amount)} {units[i.unit]}</span></li>)}</ul></details></article>)}</section>}
 </main>;
}
