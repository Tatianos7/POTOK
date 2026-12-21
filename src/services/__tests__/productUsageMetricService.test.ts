import test from 'node:test';
import assert from 'node:assert/strict';
import { recordProductUsageMetric } from '../productUsageMetricService.ts';

test('usage metrics transmit only fixed event category, reject private data, never use legacy table', async () => {
  const calls: unknown[] = [];
  const client = {
    rpc: async (name: unknown, payload: unknown) => { calls.push({name,payload}); return { error: null }; },
    from: () => { throw new Error('legacy telemetry access'); },
  } as any;
  await recordProductUsageMetric(client,'add_food');
  await recordProductUsageMetric(client,'save_recipe');
  await recordProductUsageMetric(client,'create_habit');
  await recordProductUsageMetric(client,'complete_habit');
  await recordProductUsageMetric(client,'private meal' as any);
  assert.deepEqual(calls, ['add_food','save_recipe','create_habit','complete_habit'].map(event => ({
    name:'record_product_usage_metric_v1',payload:{p_event_name:event},
  })));
});

test('failed aggregate RPC is nonblocking and does not fall back', async () => {
  let rowAccess = 0;
  const client = {
    rpc: async () => { throw new Error('network down'); },
    from: () => { rowAccess++; throw new Error('legacy telemetry access'); },
  } as any;
  await assert.doesNotReject(() => recordProductUsageMetric(client,'add_food'));
  assert.equal(rowAccess,0);
});
