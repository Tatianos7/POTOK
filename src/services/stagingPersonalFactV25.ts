import {supabase} from '../lib/supabaseClient';
import {isStagingPersonalCalendarEnabledV17,type PersonalCalendarV17} from './stagingPersonalCalendarV17';
import {parseNutritionDate} from '../utils/nutritionWeek';
import type {PersonalDraftV5} from './stagingPersonalGoalPilotV5';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const mealTypes=['breakfast','lunch','dinner','snack'] as const;
export type FactMealV25=typeof mealTypes[number];
export type FactScopeV25={p_goal:string;p_digest:string;p_version:number;p_calendar:number;p_exclusion:number};
type NutritionV25=Record<'calories'|'protein'|'fat'|'carbs'|'fiber',number>;
export type FactPreviewV25={day:number;totals:NutritionV25;meals:{mealType:FactMealV25;nutrition:NutritionV25;parts:{id:string;twelfths:number;nutrition:NutritionV25}[]}[]};
export type FactStatusV25={contract:'potok-staging-fact-status-v25';goalRevision:string;version:number;calendarRevision:number;sourceReady:boolean;today:string;dateLocked:boolean;preview:FactPreviewV25[]|null;recorded:{date:string;mealType:FactMealV25;eventId:string;sameGoal:boolean}[]};
export function isStagingPersonalFactEnabledV25(env:Record<string,string|undefined>=import.meta.env){return isStagingPersonalCalendarEnabledV17(env)&&env.VITE_POTOK_STAGING_FACT==='true';}
export const factScopeV25=(draft:PersonalDraftV5,calendar:PersonalCalendarV17,exclusion:number):FactScopeV25=>{if(calendar.goalRevision!==draft.target.snapshot.goalRevision||calendar.version!==draft.version)throw Error('V25_SCOPE');return {p_goal:draft.target.snapshot.goalRevision,p_digest:draft.target.targetDigest,p_version:draft.version,p_calendar:calendar.revision,p_exclusion:exclusion};};
export function decodeFactStatusV25(raw:unknown,scope:FactScopeV25,dates:string[],draft?:PersonalDraftV5):FactStatusV25{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('V25_STATUS');
 const s=raw as FactStatusV25;
 if(s.contract!=='potok-staging-fact-status-v25'||s.goalRevision!==scope.p_goal||s.version!==scope.p_version||s.calendarRevision!==scope.p_calendar||typeof s.sourceReady!=='boolean'||typeof s.dateLocked!=='boolean'||typeof s.today!=='string'||!Array.isArray(s.recorded)||s.recorded.length>28)throw Error('V25_STATUS');
 parseNutritionDate(s.today);const seen=new Set<string>();
 for(const r of s.recorded){if(!r||!dates.includes(r.date)||r.date>s.today||!mealTypes.includes(r.mealType)||!uuid.test(r.eventId)||typeof r.sameGoal!=='boolean'||seen.has(r.date+':'+r.mealType))throw Error('V25_STATUS_ROW');seen.add(r.date+':'+r.mealType);}
 const axes=['calories','protein','fat','carbs','fiber'] as const;
 const valid=(n:unknown):n is NutritionV25=>!!n&&typeof n==='object'&&axes.every(k=>typeof (n as NutritionV25)[k]==='number'&&Number.isFinite((n as NutritionV25)[k])&&(n as NutritionV25)[k]>=0);
 if(!s.sourceReady){if(s.preview!==null)throw Error('V25_PREVIEW');}
 else{
  if(!Array.isArray(s.preview)||s.preview.length!==7)throw Error('V25_PREVIEW');
  for(const [i,d] of s.preview.entries()){
   if(d.day!==i+1||!valid(d.totals)||!Array.isArray(d.meals)||d.meals.length!==4)throw Error('V25_PREVIEW');
   for(const [j,m] of d.meals.entries()){
    if(m.mealType!==mealTypes[j]||!valid(m.nutrition)||!Array.isArray(m.parts)||m.parts.length<1||m.parts.length>3||m.parts.some(p=>!p||typeof p.id!=='string'||!Number.isInteger(p.twelfths)||!valid(p.nutrition)))throw Error('V25_PREVIEW');
    if(draft&&JSON.stringify(m.parts.map(p=>({id:p.id,twelfths:p.twelfths})))!==JSON.stringify(draft.days[i].meals[j].portions))throw Error('V25_PREVIEW_PLAN');
    for(const k of axes)if(Math.abs(m.parts.reduce((sum,p)=>sum+p.nutrition[k],0)-m.nutrition[k])>1e-8)throw Error('V25_PREVIEW_TOTAL');
   }
   for(const k of axes)if(Math.abs(d.meals.reduce((sum,m)=>sum+m.nutrition[k],0)-d.totals[k])>1e-8)throw Error('V25_PREVIEW_TOTAL');
  }
 }
 return s;
}
export function decodeFactReceiptV25(raw:unknown,date:string,meal:FactMealV25,undoEvent?:string){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('V25_RECEIPT');
 const r=raw as Record<string,unknown>;
 if(r.contract!=='potok-staging-fact-receipt-v25'||r.date!==date||r.mealType!==meal||typeof r.eventId!=='string'||!uuid.test(r.eventId)||!(undoEvent?r.status==='RETRACTED'&&r.eventId===undoEvent:['RECORDED','ALREADY_RECORDED'].includes(String(r.status))))throw Error('V25_RECEIPT');
 if(r.status==='RECORDED'){if(!Array.isArray(r.entryIds)||r.entryIds.length<1||r.entryIds.length>3||new Set(r.entryIds).size!==r.entryIds.length||r.entryIds.some(id=>typeof id!=='string'||!uuid.test(id)))throw Error('V25_RECEIPT');const n=r.nutrition as Record<string,unknown>;if(!n||['calories','protein','fat','carbs','fiber'].some(k=>typeof n[k]!=='number'||!Number.isFinite(n[k])||Number(n[k])<0))throw Error('V25_NUTRITION');}
 return r;
}
async function ownerClient(owner:string){if(!isStagingPersonalFactEnabledV25()||!supabase)throw Error('V25_DISABLED');const s=await supabase.auth.getSession();if(s.error||s.data.session?.user.id!==owner)throw Error('V25_SESSION');return {c:supabase,token:s.data.session.access_token};}
// The diary status RPC is a read. A mobile transport can lose its response
// even when the server completed it; one short retry is safe for this RPC.
// Never retry mutation RPCs, decoded-contract failures or a changed session.
export function isTransientFactStatusTransportV41(status:number|undefined,error:unknown){
 if(status!==undefined)return [0,408,502,503,504].includes(status);
 return error instanceof TypeError||error instanceof Error&&error.name==='NetworkError';
}
async function invoke(owner:string,name:string,args:Record<string,unknown>,readCurrent?:()=>boolean){
 const {c,token}=await ownerClient(owner);
 const check=async()=>{if(readCurrent&&!readCurrent())throw Error('V25_SCOPE_CHANGED');if((await ownerClient(owner)).token!==token)throw Error('V25_SESSION_CHANGED');if(readCurrent&&!readCurrent())throw Error('V25_SCOPE_CHANGED');};
 for(let attempt=0;;attempt++){
  await check();
  let r;
  try{r=await c.rpc(name,args);}
  catch(e){await check();if(!readCurrent||attempt!==0||!isTransientFactStatusTransportV41(undefined,e))throw e;await new Promise(resolve=>setTimeout(resolve,500));continue;}
  await check();
  if(!r.error)return r.data;
  if(!readCurrent||attempt!==0||!isTransientFactStatusTransportV41(r.status,r.error))throw Error('V25_UNCONFIRMED');
  await new Promise(resolve=>setTimeout(resolve,500));
 }
}
export async function readFactStatusV25(owner:string,scope:FactScopeV25,dates:string[],draft:PersonalDraftV5,current:()=>boolean=()=>true){return decodeFactStatusV25(await invoke(owner,'staging_personal_fact_status_v25',scope,current),scope,dates,draft);}
export async function recordFactV25(owner:string,scope:FactScopeV25,calendar:PersonalCalendarV17,day:number,slot:number,request:string){
 if(!Number.isInteger(day)||day<1||day>7||!Number.isInteger(slot)||slot<1||slot>4||!uuid.test(request))throw Error('V25_REQUEST');
 return decodeFactReceiptV25(await invoke(owner,'staging_personal_fact_record_v25',{...scope,p_day:day,p_slot:slot,p_request:request}),calendar.dates[day-1],mealTypes[slot-1]);
}
export async function undoFactV25(owner:string,event:string,date:string,meal:FactMealV25,request:string){
 if(!uuid.test(event)||!uuid.test(request))throw Error('V25_REQUEST');
 return decodeFactReceiptV25(await invoke(owner,'staging_personal_fact_undo_v25',{p_event:event,p_request:request}),date,meal,event);
}
