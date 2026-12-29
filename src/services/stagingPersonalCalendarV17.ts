import {parseNutritionDate,shiftNutritionDate} from '../utils/nutritionWeek';
import type {PersonalDraftV5} from './stagingPersonalGoalPilotV5';
export type PersonalCalendarV17={contract:'potok-staging-calendar-v17';goalRevision:string;version:number;revision:number;startDate:string;timeZone:string;dates:string[];today:string;mayActivate:false;createsDiaryFact:false};
export function isStagingPersonalCalendarEnabledV17(env:Record<string,string|undefined>=import.meta.env){return env.MODE==='staging-preview'&&env.VITE_POTOK_STAGING_PREVIEW==='true'&&env.VITE_SUPABASE_URL==='https://ozidryfvhkcbtpnulakq.supabase.co'&&env.VITE_POTOK_STAGING_PERSONAL_CALENDAR==='true';}
export function localCalendarTodayV17(zone:string,now=new Date()):string{
 const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',calendar:'gregory',numberingSystem:'latn'});
 const p=Object.fromEntries(fmt.formatToParts(now).map(x=>[x.type,x.value]));const day=p.year+'-'+p.month+'-'+p.day;parseNutritionDate(day);return day;
}
export function rollingCalendarDatesV17(start:string){parseNutritionDate(start);return Array.from({length:7},(_,i)=>shiftNutritionDate(start,i));}
export function validateFutureCalendarStartV17(start:string,today:string){parseNutritionDate(today);parseNutritionDate(start);if(start<today||start>shiftNutritionDate(today,365))throw Error('V17_START_DATE');return start;}
export function decodePersonalCalendarV17(raw:unknown,draft:Pick<PersonalDraftV5,'target'|'version'>|null):PersonalCalendarV17|null{
 if(raw===null)return null;
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||!draft)throw Error('V17_CALENDAR');
 const r=raw as Record<string,unknown>,keys=['contract','goalRevision','version','revision','startDate','timeZone','dates','today','mayActivate','createsDiaryFact'];
 if(Object.keys(r).length!==keys.length||keys.some(k=>!Object.prototype.hasOwnProperty.call(r,k))||r.contract!=='potok-staging-calendar-v17'||r.goalRevision!==draft.target.snapshot.goalRevision||r.version!==draft.version||!Number.isSafeInteger(r.revision)||Number(r.revision)<1||typeof r.startDate!=='string'||typeof r.timeZone!=='string'||typeof r.today!=='string'||r.mayActivate!==false||r.createsDiaryFact!==false)throw Error('V17_CALENDAR');
 // Validate zone independently; never re-anchor an existing saved plan if the device changes zone.
 localCalendarTodayV17(r.timeZone);parseNutritionDate(r.today);
 const dates=rollingCalendarDatesV17(r.startDate);
 if(JSON.stringify(r.dates)!==JSON.stringify(dates))throw Error('V17_DATES');
 return {...r,dates} as PersonalCalendarV17;
}
export function calendarFactDateRehearsalV17(calendar:PersonalCalendarV17,day:number){
 if(!Number.isInteger(day)||day<1||day>7)throw Error('V17_DAY');
 return {date:calendar.dates[day-1],isFuture:calendar.dates[day-1]>calendar.today,mayRecord:false as const};
}
export function shortCalendarDateV17(date:string){parseNutritionDate(date);return date.slice(8,10)+'.'+date.slice(5,7);}
