import test from 'node:test';
import assert from 'node:assert/strict';

test('search metrics send exactly channel and found, never a user/session/search/product ID', async () => {
  const calls: unknown[] = [];
  const { SearchAnalyticsService } = await import('../searchAnalyticsService.ts');
  const service = new SearchAnalyticsService({
    rpc: async (name: string, payload: unknown) => { calls.push({ name, payload }); return { error: null }; },
    from: () => { throw new Error('row telemetry forbidden'); },
  } as any);
  await service.recordOutcome('text', true);
  await service.recordOutcome('text', false);
  await service.recordOutcome('barcode', true);
  assert.deepEqual(calls, [
    {name:'record_food_search_metric_v1',payload:{p_channel:'text',p_found:true}},
    {name:'record_food_search_metric_v1',payload:{p_channel:'text',p_found:false}},
    {name:'record_food_search_metric_v1',payload:{p_channel:'barcode',p_found:true}},
  ]);
});

test('rejects invalid runtime dimensions and errors non-blocking, with no row fallback', async () => {
  const { SearchAnalyticsService } = await import('../searchAnalyticsService.ts');
  let calls = 0;
  let rowAccess = 0;
  const service = new SearchAnalyticsService({
    rpc: async () => { calls++; throw new Error('network failed'); },
    from: () => { rowAccess++; throw new Error('row telemetry forbidden'); },
  } as any);
  await service.recordOutcome('private query' as any, true);
  await service.recordOutcome('text', 'private product' as any);
  await assert.doesNotReject(() => service.recordOutcome('barcode', false));
  assert.equal(calls, 1);
  assert.equal(rowAccess, 0);
});

test('no client does not create analytics identity or throw', async () => {
  const { SearchAnalyticsService } = await import('../searchAnalyticsService.ts');
  await assert.doesNotReject(() => new SearchAnalyticsService(null).recordOutcome('text', false));
});
