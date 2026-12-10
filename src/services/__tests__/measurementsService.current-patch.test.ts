import test from 'node:test';
import assert from 'node:assert/strict';
import { measurementsService, mergeCurrentMeasurements, projectCurrentMeasurementValues } from '../measurementsService';
import { parseRecordedMeasurement } from '../../utils/measurementValues';

test('history and photo reads do not expose another account cache when session scope fails', async () => {
  const service = measurementsService as unknown as { getSessionUserId(userId: string): Promise<string | null> };
  const original = service.getSessionUserId;
  service.getSessionUserId = async () => null;
  measurementsService.setMeasurementHistoryCache('old-account', [
    { id: 'old', date: '2026-12-01', measurements: [{ id: 'weight', name: 'ВЕС', value: '72' }], photos: [], additionalPhotos: [] },
  ]);
  try {
    assert.deepEqual(await measurementsService.getMeasurementHistory('old-account'), []);
    assert.deepEqual(await measurementsService.getPhotoHistory('old-account'), []);
  } finally {
    service.getSessionUserId = original;
  }
});

test('recording waist alone retains the latest saved weight and hips', () => {
  const current = [
    { id: 'weight', name: 'ВЕС', value: '72.0' },
    { id: 'waist', name: 'ТАЛИЯ', value: '80.0' },
    { id: 'hips', name: 'БЕДРА', value: '100.0' },
  ];
  const result = mergeCurrentMeasurements(current, [
    { id: 'weight', name: 'ВЕС', value: '' },
    { id: 'waist', name: 'ТАЛИЯ', value: '79.0' },
  ]);
  assert.deepEqual(result, [
    current[0],
    { id: 'waist', name: 'ТАЛИЯ', value: '79.0' },
    current[2],
  ]);
});

test('correcting a current weight replaces only that measurement', () => {
  const result = mergeCurrentMeasurements(
    [{ id: 'weight', name: 'ВЕС', value: '72.0' }],
    [{ id: 'weight', name: 'ВЕС', value: '71.5' }]
  );
  assert.equal(result[0].value, '71.5');
  assert.equal(result.length, 1);
});

test('editing an older weight does not replace a more recent weight', () => {
  const older = {
    id: 'old', date: '2026-11-30',
    measurements: [{ id: 'weight', name: 'ВЕС', value: '72' }, { id: 'waist', name: 'ТАЛИЯ', value: '79' }],
    photos: [], additionalPhotos: [],
  };
  const newer = {
    id: 'new', date: '2026-12-01',
    measurements: [{ id: 'weight', name: 'ВЕС', value: '71' }], photos: [], additionalPhotos: [],
  };
  assert.deepEqual(projectCurrentMeasurementValues(older.measurements, [older, newer], newer.date),
    [newer.measurements[0], older.measurements[1]]);
});

test('clearing the newest weight restores the previous measured weight, preserving other fields', () => {
  const weight = { id: 'weight', name: 'ВЕС', value: '72,25' };
  const waist = { id: 'waist', name: 'ТАЛИЯ', value: '78' };
  const cleared = { ...weight, value: '' };
  const row = (date: string, measurements: typeof weight[]) =>
    ({ id: date, date, measurements, photos: [], additionalPhotos: [] });
  assert.deepEqual(projectCurrentMeasurementValues([cleared, waist], [
    row('2026-12-11', [{ ...weight, value: '99' }]),
    row('2026-12-10', [cleared, waist]),
    row('2026-12-09', [weight]),
  ], '2026-12-10'), [weight, waist]);
  assert.deepEqual(projectCurrentMeasurementValues([cleared], [], '2026-12-10'), [cleared]);
});

test('recorded numeric values never treat blanks and zero as real readings', () => {
  assert.equal(parseRecordedMeasurement(' 72,25 '), 72.25);
  for (const invalid of ['', ' ', null, undefined, 0, '0', '-1', 'ошибка']) {
    assert.equal(parseRecordedMeasurement(invalid), null);
  }
});
