import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runGenerationNodeWorkerOnceV1} from '../generationNodeWorkerHostV1';

const requestOperationId = '93020000-0000-4000-8000-000000000060';

test('Production worker requires its own private config contract and never selects Staging pools', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'potok-worker-target-'));
  const configPath = join(dir, 'config.json');
  let staging = 0, production = 0, closed = 0;
  const runtime = async () => ({continue: async () => ({contract: 'potok-adaptive-generation-request-status-v2' as const,
    requestOperationId, status: 'ACTIVE' as const, retryable: false, reasonCode: null}), close: async () => {closed++;}});
  const stagingFactory = async () => {staging++; return runtime();};
  const productionFactory = async () => {production++; return runtime();};
  const options = {enabled: true, target: 'PRODUCTION' as const, configPath, requestOperationId, signal: new AbortController().signal};
  const write = (contract: string) => writeFile(configPath, JSON.stringify({contract,
    secrets: {ca: 'fixture', readerPassword: 'reader', gatewayPassword: 'gateway'},
    optimizationPolicyRaw: '{}', metricPolicyRaw: '{}', comparison: 'ROBUST_CONVENIENCE_BOUNDS', limitsRaw: null}), {mode: 0o600});
  try {
    await write('potok-staging-node-worker-config-v1');
    assert.equal((await runGenerationNodeWorkerOnceV1(options, stagingFactory, stagingFactory, productionFactory)).outcome, 'FAILED');
    await write('potok-production-node-worker-config-v1');
    assert.equal((await runGenerationNodeWorkerOnceV1({...options, dnsMode: 'DNS_AAAA'}, stagingFactory, stagingFactory, productionFactory)).outcome, 'FAILED');
    assert.equal((await runGenerationNodeWorkerOnceV1(options, stagingFactory, stagingFactory, productionFactory)).status, 'ACTIVE');
    assert.deepEqual({staging, production, closed}, {staging: 0, production: 1, closed: 1});
  } finally {await rm(dir, {recursive: true, force: true});}
});
