import {useEffect,useMemo,useRef,useState} from 'react';
import {factScopeV25,isStagingPersonalFactEnabledV25,readFactStatusV25,recordFactV25,undoFactV25,type FactStatusV25,type FactMealV25} from '../services/stagingPersonalFactV25';
import type {PersonalCalendarV17} from '../services/stagingPersonalCalendarV17';
import type {PersonalDraftV5} from '../services/stagingPersonalGoalPilotV5';
export function useStagingPersonalFactV25(owner:string,draft:PersonalDraftV5|null,calendar:PersonalCalendarV17|null,exclusion:number|null,historical:boolean){
 const enabled=isStagingPersonalFactEnabledV25();
 const scope=useMemo(()=>enabled&&draft&&calendar&&exclusion!==null&&!historical?factScopeV25(draft,calendar,exclusion):null,[enabled,draft,calendar,exclusion,historical]);
 const key=scope?owner+JSON.stringify(scope):'';
 const current=useRef(key);current.current=key;
 const sequence=useRef(0),working=useRef(false);
 const [data,setData]=useState<{key:string;status:FactStatusV25}|null>(null),[pending,setPending]=useState(false),[notice,setNotice]=useState('');
 const result=data?.key===key?data.status:null;
 async function refresh(){
  if(!scope||!calendar||!draft||working.current)return;
  working.current=true;const job=++sequence.current;setPending(true);setNotice('');
  try{const x=await readFactStatusV25(owner,scope,calendar.dates,draft,()=>sequence.current===job&&current.current===key);if(sequence.current===job&&current.current===key)setData({key,status:x});}
  catch{if(sequence.current===job&&current.current===key){setData(null);setNotice('Не удалось проверить записи дневника. Обнови статус.');}}
  finally{if(sequence.current===job){working.current=false;setPending(false);}}
 }
 useEffect(()=>{++sequence.current;working.current=false;setData(null);setPending(false);setNotice('');if(scope)void refresh();return()=>{++sequence.current;working.current=false;};},[key]);
 async function act(day:number,slot:number,meal:FactMealV25,undo=false){
  if(!scope||!calendar||!draft||!result||working.current)return;
  const date=calendar.dates[day-1],old=result.recorded.find(r=>r.date===date&&r.mealType===meal);
  if(undo?!old:(!result.sourceReady||!!old||date>result.today))return;
  working.current=true;const job=++sequence.current;setPending(true);setNotice('');
  try {
   // Each user click has a unique request; the server also deduplicates by
   // owner/date/meal, so loss of a response is safe across reloads.
   const request=crypto.randomUUID();
   if(undo&&old)await undoFactV25(owner,old.eventId,date,meal,request);
   else await recordFactV25(owner,scope,calendar,day,slot,request);
   if(sequence.current!==job||current.current!==key)return;
   const next=await readFactStatusV25(owner,scope,calendar.dates,draft,()=>sequence.current===job&&current.current===key);
   if(sequence.current!==job||current.current!==key)return;
   const recorded=next.recorded.some(r=>r.date===date&&r.mealType===meal);
   if(recorded===undo)throw Error('V25_UNCONFIRMED');
   setData({key,status:next});setNotice(undo?'Запись из меню отменена.':'Приём пищи записан в дневник.');
  }catch{if(sequence.current===job&&current.current===key){setData(null);setNotice('Результат не подтверждён. Обнови статус перед повтором.');}}
  finally{if(sequence.current===job){working.current=false;setPending(false);}}
 }
 return {enabled,active:!!scope,result,pending,notice,refresh,act};
}
