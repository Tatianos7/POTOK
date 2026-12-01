import {timingSafeEqual} from 'node:crypto';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runGenerationNodeWorkerOnceV1, type GenerationNodeWorkerAttemptResultV1} from './generationNodeWorkerHostV1';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
type Attempt = typeof runGenerationNodeWorkerOnceV1;
export interface GenerationWorkerHttpInputV1 {
  readonly method?: string;
  readonly authorization?: string;
  readonly body?: unknown;
  readonly invokeToken?: string;
  readonly configJson?: string;
  readonly enabled?: boolean;
  readonly signal: AbortSignal;
}
export interface GenerationWorkerHttpResultV1 {
  readonly httpStatus: number;
  readonly body: {readonly outcome: 'DISABLED' | 'UNAUTHORIZED' | 'INVALID_REQUEST' | 'FAILED' | 'RESPONSE' | 'STOPPED'; readonly status: string | null};
}
function response(httpStatus: number, outcome: GenerationWorkerHttpResultV1['body']['outcome'], status: string | null = null): GenerationWorkerHttpResultV1 {
  return {httpStatus, body: {outcome, status}};
}
function authorized(value: string | undefined, token: string | undefined): boolean {
  if (typeof token !== 'string' || token.length < 32 || token.length > 256 || typeof value !== 'string') return false;
  const expected = Buffer.from(`Bearer ${token}`), supplied = Buffer.from(value);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

/** Private Node 24 invocation boundary. No endpoint, credentials or UUID are selected
 * by the browser; an HTTP adapter may expose it only behind a server-held token.
 * Configuration is written to an exclusive 0600 file for the existing verifier.
 */
export async function handleGenerationWorkerHttpV1(input: GenerationWorkerHttpInputV1,
  attempt: Attempt = runGenerationNodeWorkerOnceV1): Promise<GenerationWorkerHttpResultV1> {
  if (input.enabled !== true) return response(503, 'DISABLED');
  if (!authorized(input.authorization, input.invokeToken)) return response(401, 'UNAUTHORIZED');
  if (input.method !== 'POST' || !input.body || typeof input.body !== 'object' || Array.isArray(input.body)
    || Object.getPrototypeOf(input.body) !== Object.prototype
    || Object.keys(input.body).length !== 1) return response(400, 'INVALID_REQUEST');
  const operationId = (input.body as Record<string, unknown>).requestOperationId;
  if (typeof operationId !== 'string' || !uuid.test(operationId)) return response(400, 'INVALID_REQUEST');
  if (input.signal.aborted || typeof input.configJson !== 'string'
    || Buffer.byteLength(input.configJson) < 1 || Buffer.byteLength(input.configJson) > 48 * 1024) return response(503, 'FAILED');
  let directory: string | undefined;
  let output = response(503, 'FAILED');
  try {
    directory = await mkdtemp(join(tmpdir(), 'potok-generation-worker-'));
    const configPath = join(directory, 'config.json');
    await writeFile(configPath, input.configJson, {flag: 'wx', mode: 0o600});
    if (input.signal.aborted) output = response(503, 'STOPPED');
    else {
      const result: GenerationNodeWorkerAttemptResultV1 = await attempt({
        enabled: true, target: 'PRODUCTION', requestOperationId: operationId,
        configPath, signal: input.signal, dnsMode: 'SYSTEM',
      });
      output = result.outcome === 'RESPONSE'
        ? response(result.status === 'ACTIVE' ? 200 : 202, 'RESPONSE', result.status)
        : response(503, result.outcome === 'STOPPED' ? 'STOPPED' : 'FAILED');
    }
  } catch {output = response(503, 'FAILED');}
  finally {
    if (directory) {
      try {await rm(directory, {recursive: true, force: true});}
      catch {output = response(503, 'FAILED');}
    }
  }
  return output;
}
