import test from 'node:test';
import assert from 'node:assert/strict';
import { SearchAnalyticsService, type FoodSearchMetricChannel } from '../searchAnalyticsService';

test('search metrics send only channel and outcome, with no text, barcode, user or product ID', async () => {
  const calls: unknown[] = [];
  const service = new SearchAnalyticsService({
    rpc: async (...args: unknown[]) => { calls.push(args); return { data: null, error: null }; },
  } as never);
  await service.recordOutcome('text', true);
  await service.recordOutcome('barcode', false);
  await service.recordOutcome('private-string' as FoodSearchMetricChannel, true);
  await service.recordOutcome('text', { userId: 'private-id' } as unknown as boolean);
  assert.deepEqual(calls, [
    ['record_food_search_metric_v1', { p_channel: 'text', p_found: true }],
    ['record_food_search_metric_v1', { p_channel: 'barcode', p_found: false }],
  ]);
});

test('missing endpoint or offline mode never retries through raw analytics', async () => {
  let calls = 0;
  const service = new SearchAnalyticsService({
    rpc: async () => { calls += 1; throw new Error('test network failure'); },
  } as never);
  await assert.doesNotReject(() => service.recordOutcome('text', false));
  assert.equal(calls, 1);
  await assert.doesNotReject(() => new SearchAnalyticsService(null).recordOutcome('text', false));
});
