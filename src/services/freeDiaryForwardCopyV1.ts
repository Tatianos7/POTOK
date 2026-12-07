import { supabase } from '../lib/supabaseClient';
import type { DiaryMealType } from './diaryCreateService';

const env = (import.meta as unknown as { env?: Record<string, unknown> }).env;
export const freeDiaryForwardEnabled = env?.VITE_FREE_DIARY_FORWARD_COPY === 'true';
// The edit endpoint is deployed separately; do not expose its control before it is verified.
export const freeDiaryForwardQuantityEnabled = freeDiaryForwardEnabled && env?.VITE_FREE_DIARY_FORWARD_QUANTITY === 'true';
export const freeDiaryMaxCopyDays = 31;
export function isFreeDiaryDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return false;
  const date = new Date(value+'T00:00:00Z');
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0,10) === value;
}
export type DiaryAmounts = {calories:number; protein:number; fat:number; carbs:number};
export type FreeDiaryForwardRow = DiaryAmounts & {id:string; name:string; meal:DiaryMealType; unit:string; amount:number; revision:number};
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
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const isMeal = (value: unknown): value is DiaryMealType => typeof value === 'string'
  && ['breakfast','lunch','dinner','snack'].includes(value);

export function normalizeForwardQuantity(raw: string): string | null {
  const value = raw.trim().replace(',', '.');
  if (!/^[0-9]{1,14}(\.[0-9]{1,8})?$/.test(value) || !/[1-9]/.test(value)) return null;
  return value;
}

function readForwardRow(value:unknown,date:string): FreeDiaryForwardRow {
  if (!value || typeof value !== 'object') throw new ForwardError();
  const r=value as Record<string,unknown>;
  const revision=r.revision===undefined?0:r.revision; // Existing copy RPCs omit the field.
  const positive=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
  if (r.day!==date || typeof r.id!=='string' || !uuid.test(r.id) ||
      typeof r.name!=='string' || !r.name.trim() || typeof r.unit!=='string' || !r.unit.trim() ||
      !isMeal(r.meal) || typeof revision!=='number' || !Number.isInteger(revision) || revision<0 || revision>2147483647 ||
      !positive(r.amount) || r.amount<=0 || !positive(r.calories) || !positive(r.protein) || !positive(r.fat) || !positive(r.carbs)) {
    throw new ForwardError();
  }
  return {id:r.id,name:r.name,meal:r.meal,unit:r.unit,amount:r.amount,calories:r.calories,protein:r.protein,fat:r.fat,carbs:r.carbs,revision};
}

export async function readForwardDay(owner:string,date:string):Promise<FreeDiaryForwardRow[]> {
  const x=await rpc(owner,'read_free_diary_forward_day_v1',{p_day:date});
  if (!Array.isArray(x)) throw new ForwardError();
  const ids=new Set<string>();
  return x.map(value=>{
    const row=readForwardRow(value,date);
    if (ids.has(row.id)) throw new ForwardError();
    ids.add(row.id);
    return row;
  });
}

export type EditFreeDiaryForwardQuantity = {
  id:string; day:string; meal:DiaryMealType; expectedRevision:number; amount:string; operationId:string;
};
export async function editFreeDiaryForwardQuantity(owner:string,edit:EditFreeDiaryForwardQuantity):Promise<FreeDiaryForwardRow> {
  const amount=normalizeForwardQuantity(edit.amount);
  if (!amount || !uuid.test(edit.id) || !uuid.test(edit.operationId) || !isFreeDiaryDate(edit.day) || !isMeal(edit.meal) ||
      !Number.isInteger(edit.expectedRevision) || edit.expectedRevision<0 || edit.expectedRevision>2147483646) {
    throw new ForwardError('22023');
  }
  if (!freeDiaryForwardQuantityEnabled) throw new ForwardError();
  const result=readForwardRow(await rpc(owner,'edit_free_diary_forward_quantity_v1',{
    p_id:edit.id,p_day:edit.day,p_meal:edit.meal,p_expected_revision:edit.expectedRevision,
    p_amount:amount,p_operation_id:edit.operationId,
  }),edit.day);
  if (result.id.toLowerCase()!==edit.id.toLowerCase() || result.meal!==edit.meal ||
      result.revision!==edit.expectedRevision+1 || result.amount!==Number(amount)) throw new ForwardError();
  return result;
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
