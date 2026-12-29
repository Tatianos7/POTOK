import test from 'node:test';
import assert from 'node:assert/strict';
import {nextPeriodStartV32,decodePeriodsV32} from '../stagingPersonalPeriodsV32';
import {rollingCalendarDatesV17,type PersonalCalendarV17} from '../stagingPersonalCalendarV17';
import {personalGoalContractV5,personalGoalPolicyRevisionV5,decodePersonalGoalTargetV5} from '../stagingPersonalGoalTargetV5';
import {canonicalJsonV1,adaptiveNutritionSha256HexV1} from '../../utils/adaptiveNutritionWireV1';
const g='a1111111-1111-4111-8111-111111111111';
const c=(version:number,startDate:string):PersonalCalendarV17=>({contract:'potok-staging-calendar-v17',goalRevision:g,version,revision:1,startDate,timeZone:'Europe/Moscow',dates:rollingCalendarDatesV17(startDate),today:'2026-12-29',mayActivate:false,createsDiaryFact:false});
const snapshot={contract:personalGoalContractV5,goalRevision:g,goal:'loss',targetPolicyRevision:personalGoalPolicyRevisionV5,calories:'1712',protein:'118',fat:'52',carbs:'193'};
const target=async()=>({snapshot,targetDigest:await adaptiveNutritionSha256HexV1(new TextEncoder().encode(canonicalJsonV1({domain:personalGoalContractV5,payload:snapshot})))});
test('next period never overlaps and catches up to civil today',()=>{
 assert.equal(nextPeriodStartV32(c(1,'2026-12-29'),'2026-12-29'),'2027-01-05');
 assert.equal(nextPeriodStartV32(c(1,'2026-12-01'),'2026-12-29'),'2026-12-29');
 assert.throws(()=>nextPeriodStartV32(c(1,'2026-12-29'),'2026-02-31'));
});
test('archive distinguishes multiple weeks for one goal and rejects malformed dates and duplicate marker',async()=>{
 const t=await target();await decodePersonalGoalTargetV5(t);
 const one={goalRevision:g,version:2,firstVersion:1,target:t,createdAt:'2026-12-29T00:00:00Z',calendar:c(2,'2026-12-29')};
 const two={...one,version:3,firstVersion:3,calendar:c(3,'2027-01-05')};
 const payload={contract:'potok-staging-periods-v32',periods:[two,one],total:2,offset:0};
 assert.equal((await decodePeriodsV32(payload)).periods.length,2);
 await assert.rejects(decodePeriodsV32({...payload,periods:[one,one]}),/V32_PERIODS/);
 await assert.rejects(decodePeriodsV32({...payload,periods:[{...two,calendar:c(2,'2027-01-05')},one]}),/V17_CALENDAR/);
 await assert.rejects(decodePeriodsV32({...payload,total:1}),/V32_PERIODS/);
});
