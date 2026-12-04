import { supabase } from '../lib/supabaseClient';
import type { DiaryMealType } from './diaryCreateService';

const env = (import.meta as unknown as { env?: Record<string, unknown> }).env;
export const freeDiaryForwardEnabled = env?.VITE_FREE_DIARY_FORWARD_COPY === 'true';
export const freeDiaryMaxCopyDays = 31;
export function isFreeDiaryDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return false;
  const date = new Date(value+'T00:00:00Z');
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0,10) === value;
}
export type DiaryAmounts = {calories:number; protein:number; fat:number; carbs:number};
export type FreeDiaryForwardRow = DiaryAmounts & {id:string; name:string; meal:DiaryMealType; unit:string; amount:number};
export class ForwardError extends Error {
  constructor(public readonly code?: string) { super('free_diary_forward_unavailable'); }
}
async function rpc(owner:string, fn:string, args:Record<string,unknown>) {
  if (!freeDiaryForwardEnabled || !supabase) throw new ForwardError();
  const session=await supabase.auth.getSession();
  if (session.error || session.data.session?.user.id!==owner) throw new ForwardError('42501');
  const {data,error}=await supabase.rpc(fn,args);
  if (error) throw new ForwardError(error.code);
  return data as unknown;
}
export async function readForwardDay(owner:string,date:string):Promise<FreeDiaryForwardRow[]> {
  const x=await rpc(owner,'read_free_diary_forward_day_v1',{p_day:date});
  if (!Array.isArray(x)) throw new ForwardError();
  const ids=new Set<string>();
  return x.map(r=>{
    if (!r || r.day!==date || typeof r.id!=='string' || ids.has(r.id) ||
        !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(r.id) ||
        typeof r.name!=='string' || !r.name.trim() || typeof r.unit!=='string' || !r.unit.trim() ||
        !['breakfast','lunch','dinner','snack'].includes(r.meal) ||
        !['amount','calories','protein','fat','carbs'].every(k=>typeof r[k]==='number'&&Number.isFinite(r[k])&&r[k]>=0) ||
        r.amount<=0) throw new ForwardError();
    ids.add(r.id);
    return {id:r.id,name:r.name,meal:r.meal,unit:r.unit,amount:r.amount,calories:r.calories,protein:r.protein,fat:r.fat,carbs:r.carbs};
  });
}
export async function copyForward(owner:string,day:string,meal:DiaryMealType,days:string[],target:DiaryMealType,keys:string[]) {
  if (!days.length || days.length>freeDiaryMaxCopyDays || !days.every(isFreeDiaryDate) || !keys.length) throw new ForwardError('22023');
  const n=await rpc(owner,'copy_free_diary_forward_meal_v1',{p_day:day,p_meal:meal,p_days:days,p_target:target,
    p_keys:keys.map(k=>k.toLowerCase()),p_zone:Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'});
  if (typeof n!=='number' || !Number.isInteger(n) || n<0 || n>days.length*keys.length) throw new ForwardError();
}
export async function removeForwardEntry(owner:string,id:string) {
  if (await rpc(owner,'remove_free_diary_forward_entry_v1',{p_id:id})!==true) throw new ForwardError();
}
export function addForwardTotals(a:DiaryAmounts, rows:readonly FreeDiaryForwardRow[]):DiaryAmounts {
  return rows.reduce((s,r)=>({calories:s.calories+r.calories,protein:s.protein+r.protein,fat:s.fat+r.fat,carbs:s.carbs+r.carbs}),a);
}
