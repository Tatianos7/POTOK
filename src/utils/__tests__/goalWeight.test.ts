import assert from 'node:assert/strict';
import test from 'node:test';
import { latestRecordedWeight, weightLeftToGoal } from '../goalWeight';
import type { MeasurementHistory } from '../../services/measurementsService';

const row = (date: string, value: string): MeasurementHistory => ({
  id: date,
  date,
  measurements: [{ id: 'weight', name: 'ВЕС', value }],
  photos: [],
  additionalPhotos: [],
});

test('goal uses latest valid recorded weight, without changing history or using a future entry', () => {
  const history = [row('2026-12-01', '71,5'), row('2026-11-29', '72'), row('2099-01-01', '60')];
  assert.equal(latestRecordedWeight(history, '2026-11-30'), 71.5);
  assert.equal(history[0].measurements[0].value, '71,5');
  assert.equal(latestRecordedWeight(history, '2026-12-02'), null);
});

test('invalid recent weight does not hide an earlier valid measurement', () => {
  assert.equal(latestRecordedWeight([row('2026-12-02', '0'), row('2026-12-01', '70')]), 70);
});

test('distance shows zero when a gain or loss target has been passed', () => {
  assert.equal(weightLeftToGoal('weight-loss', 68, 70), 0);
  assert.equal(weightLeftToGoal('gain', 72, 70), 0);
  assert.equal(weightLeftToGoal('maintain', 72, 70), 2);
});
