import test from 'node:test';
import assert from 'node:assert/strict';
import {localCalendarTodayV17,rollingCalendarDatesV17,validateFutureCalendarStartV17,decodePersonalCalendarV17,calendarFactDateRehearsalV17,isStagingPersonalCalendarEnabledV17} from '../stagingPersonalCalendarV17';
import type {PersonalDraftV5} from '../stagingPersonalGoalPilotV5';
const draft={version:3,target:{snapshot:{goalRevision:'test-goal'}}} as unknown as PersonalDraftV5;
const input={contract:'potok-staging-calendar-v17',goalRevision:'test-goal',version:3,revision:1,startDate:'2026-12-30',timeZone:'Europe/Moscow',dates:['2026-12-30','2026-12-31','2027-01-01','2027-01-02','2027-01-03','2027-01-04','2027-01-05'],today:'2026-12-30',mayActivate:false,createsDiaryFact:false};
test('today is local civil day not UTC; no weekday normalization',()=>{
 assert.equal(localCalendarTodayV17('Europe/Moscow',new Date('2026-12-29T22:30:00Z')),'2026-12-30');
 assert.equal(localCalendarTodayV17('America/Los_Angeles',new Date('2026-12-30T00:01:00Z')),'2026-12-29');
 assert.deepEqual(rollingCalendarDatesV17('2026-12-30'),input.dates);
 assert.deepEqual(rollingCalendarDatesV17('2028-02-27'),['2028-02-27','2028-02-28','2028-02-29','2028-03-01','2028-03-02','2028-03-03','2028-03-04']);
 assert.deepEqual(rollingCalendarDatesV17('2026-10-24'),['2026-10-24','2026-10-25','2026-10-26','2026-10-27','2026-10-28','2026-10-29','2026-10-30']);
});
test('date selection only today or future, rejects invalid date',()=>{
 assert.equal(validateFutureCalendarStartV17('2026-12-30','2026-12-30'),'2026-12-30');
 assert.equal(validateFutureCalendarStartV17('2027-01-04','2026-12-30'),'2027-01-04');
 assert.throws(()=>validateFutureCalendarStartV17('2026-12-29','2026-12-30'),/V17_START_DATE/);
 assert.throws(()=>validateFutureCalendarStartV17('2026-02-30','2026-12-30'));
});
test('old undated drafts remain undated, future meals never become fact',()=>{
 assert.equal(decodePersonalCalendarV17(null,draft),null);
 const c=decodePersonalCalendarV17(input,draft)!;assert.equal(c.timeZone,'Europe/Moscow');
 assert.deepEqual(calendarFactDateRehearsalV17(c,1),{date:'2026-12-30',isFuture:false,mayRecord:false});
 assert.deepEqual(calendarFactDateRehearsalV17(c,2),{date:'2026-12-31',isFuture:true,mayRecord:false});
 assert.throws(()=>calendarFactDateRehearsalV17(c,8));
});
test('foreign version, changed date, missing or tampered approval rejected',()=>{
 for(const patch of [{goalRevision:'other'},{version:4},{dates:[...input.dates].reverse()},{mayActivate:true},{createsDiaryFact:true},{timeZone:'bad-zone'},{revision:0}])assert.throws(()=>decodePersonalCalendarV17({...input,...patch},draft));
 assert.throws(()=>decodePersonalCalendarV17(input,null));
});
test('feature requires exact Staging origin and explicit build flag',()=>{
 const env={MODE:'staging-preview',VITE_POTOK_STAGING_PREVIEW:'true',VITE_SUPABASE_URL:'https://ozidryfvhkcbtpnulakq.supabase.co',VITE_POTOK_STAGING_PERSONAL_CALENDAR:'true'};
 assert(isStagingPersonalCalendarEnabledV17(env));assert(!isStagingPersonalCalendarEnabledV17({...env,MODE:'production'}));assert(!isStagingPersonalCalendarEnabledV17({...env,VITE_SUPABASE_URL:'https://dtsdnhbcwpbfrhcazqkb.supabase.co'}));assert(!isStagingPersonalCalendarEnabledV17({...env,VITE_POTOK_STAGING_PERSONAL_CALENDAR:'false'}));
});
