import assert from 'node:assert/strict';
import test from 'node:test';
import {stat} from 'node:fs/promises';
import {handleGenerationWorkerHttpV1} from '../generationWorkerHttpV1';
import {generationNodeWorkerResultContractV1, type GenerationNodeWorkerAttemptResultV1} from '../generationNodeWorkerHostV1';

const id = '93020000-0000-4000-8000-000000000060';
const token = 'review-only-worker-token-with-over-32-characters';
const input = {method: 'POST', authorization: `Bearer ${token}`, body: {requestOperationId: id},
  invokeToken: token, configJson: '{"contract":"potok-production-node-worker-config-v1"}',
  enabled: true, signal: new AbortController().signal};

test('disabled, unauthorized and malformed calls never reach the Production worker', async () => {
  let calls = 0;
  const attempt = async (): Promise<GenerationNodeWorkerAttemptResultV1> => {
    calls++; return {contract: generationNodeWorkerResultContractV1, outcome: 'RESPONSE', status: 'ACTIVE'};
  };
  assert.equal((await handleGenerationWorkerHttpV1({...input, enabled: false}, attempt)).httpStatus, 503);
  assert.equal((await handleGenerationWorkerHttpV1({...input, authorization: 'Bearer wrong'}, attempt)).httpStatus, 401);
  assert.equal((await handleGenerationWorkerHttpV1({...input, body: {requestOperationId: id, target: 'STAGING'}}, attempt)).httpStatus, 400);
  assert.equal((await handleGenerationWorkerHttpV1({...input, body: {requestOperationId: 'wrong'}}, attempt)).httpStatus, 400);
  assert.equal(calls, 0);
});

test('trusted call selects Production, stores config only in a private transient file and cleans it', async () => {
  let path = '', called = 0;
  const attempt = async (options: {target?: string; configPath: string; requestOperationId: string; dnsMode?: string}): Promise<GenerationNodeWorkerAttemptResultV1> => {
    called++; path = options.configPath;
    assert.equal(options.target, 'PRODUCTION');
    assert.equal(options.dnsMode, 'SYSTEM');
    assert.equal(options.requestOperationId, id);
    assert.equal((await stat(path)).mode & 0o077, 0);
    return {contract: generationNodeWorkerResultContractV1, outcome: 'RESPONSE', status: 'ACTIVE'};
  };
  const result = await handleGenerationWorkerHttpV1(input, attempt);
  assert.deepEqual(result, {httpStatus: 200, body: {outcome: 'RESPONSE', status: 'ACTIVE'}});
  assert.equal(called, 1);
  await assert.rejects(stat(path), {code: 'ENOENT'});
});

test('invalid private Production config cannot activate the real worker', async () => {
  const result = await handleGenerationWorkerHttpV1(input);
  assert.deepEqual(result, {httpStatus: 503, body: {outcome: 'FAILED', status: null}});
});
