import {decodePersonalGoalTargetV5,type PersonalGoalTargetV5} from './stagingPersonalGoalTargetV5';
import {decodePersonalCalendarV17,type PersonalCalendarV17} from './stagingPersonalCalendarV17';
import {shiftNutritionDate,parseNutritionDate} from '../utils/nutritionWeek';
export type PersonalPeriodV32={goalRevision:string;version:number;firstVersion:number;target:PersonalGoalTargetV5;createdAt:string;calendar:PersonalCalendarV17|null};
export type PersonalPeriodsV32={periods:PersonalPeriodV32[];total:number;offset:number};
export function nextPeriodStartV32(calendar:PersonalCalendarV17,today:string){
 parseNutritionDate(today);const following=shiftNutritionDate(calendar.startDate,7);
 return following>today?following:today;
}
export async function decodePeriodsV32(raw:unknown):Promise<PersonalPeriodsV32>{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('V32_PERIODS');
 const r=raw as Record<string,unknown>;
 if(r.contract!=='potok-staging-periods-v32'||!Array.isArray(r.periods)||r.periods.length>100||!Number.isSafeInteger(r.total)||Number(r.total)<0||!Number.isSafeInteger(r.offset)||Number(r.offset)<0||Number(r.total)<Number(r.offset)+r.periods.length)throw Error('V32_PERIODS');
 const periods:PersonalPeriodV32[]=await Promise.all(r.periods.map(async x=>{
  if(!x||typeof x!=='object'||!Number.isSafeInteger(x.version)||x.version<1||!Number.isSafeInteger(x.firstVersion)||x.firstVersion<1||x.firstVersion>x.version||typeof x.createdAt!=='string')throw Error('V32_PERIOD');
  const target=await decodePersonalGoalTargetV5(x.target);if(x.goalRevision!==target.snapshot.goalRevision)throw Error('V32_PERIOD');
  const calendar=decodePersonalCalendarV17(x.calendar,{target,version:x.version});
  return {goalRevision:x.goalRevision,version:x.version,firstVersion:x.firstVersion,target,createdAt:x.createdAt,calendar};
 }));
 if(new Set(periods.map(x=>x.goalRevision+':'+x.firstVersion)).size!==periods.length)throw Error('V32_PERIODS');
 return {periods,total:Number(r.total),offset:Number(r.offset)};
}
