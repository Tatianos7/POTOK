import test from 'node:test';
import assert from 'node:assert/strict';
import { collectNativeProgressDays } from '../nativeManualDiaryProgressV1';

const fixture = {date:'2026-01-01', entry_count:2, calories:'153.250',protein:'7.000',fat:'10.500',carbs:'14.000'};

test('a range wider than one year splits without duplicate days or missing boundaries', async () => {
  const ranges: string[][] = [];
  const result = await collectNativeProgressDays('2025-01-01','2026-01-03',async(from,to) => {
    ranges.push([from,to]); return fixture.date >= from && fixture.date <= to ? [fixture] : [];
  });
  assert.deepEqual(ranges,[['2025-01-01','2026-01-01'],['2026-01-02','2026-01-03']]);
  assert.deepEqual(result, [{date:'2026-01-01',entryCount:2,calories:153.25,protein:7,fat:10.5,carbs:14}]);
});

test('duplicate, malformed, out-of-range and missing results reject rather than imply zeros', async () => {
  for (const response of [null,[fixture,fixture],[{...fixture,calories:'NaN'}],
    [{...fixture,date:'2026-01-03'}],[{...fixture,entry_count:0}]]) {
    await assert.rejects(collectNativeProgressDays('2026-01-01','2026-01-02',() => Promise.resolve(response)), /native_progress/);
  }
  await assert.rejects(collectNativeProgressDays('2026-02-31','2026-03-01',async()=>[]), /invalid_day/);
});
