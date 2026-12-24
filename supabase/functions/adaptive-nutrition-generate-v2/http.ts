import {
  GenerationEdgeErrorV2, decodeGenerationRequestV2, decodeGenerationStatusInputV2,
  lookupGenerationStatusV2, requestGenerationV2, type GenerationRpcClientV2,
} from './contracts.ts';

export interface RequestStatusDependenciesV2 {
  createUserClient(authorization: string): RequestStatusRpcClientV2;
  /** Server-owned scheduler. Never accepts client-supplied worker credentials. */
  scheduleAcceptedRequest?(requestOperationId: string): void;
}

/** Preserve HTTP auth status locally without changing the accepted generation contract. */
export interface RequestStatusRpcClientV2 extends GenerationRpcClientV2 {
  rpc<T>(name: string, args: Record<string, unknown>): Promise<{
    data: T | null; error: unknown | null; status?: number;
  }>;
}

const corsHeaders = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
  'cache-control': 'no-store',
};
const clientErrors = new Set([
  'INVALID_JSON', 'DUPLICATE_JSON_KEY', 'INVALID_GENERATION_REQUEST_FIELDS',
  'UNSUPPORTED_PROTOCOL', 'INVALID_IDEMPOTENCY_KEY', 'INVALID_REQUEST_OPERATION_ID',
  'INVALID_STATUS_QUERY', 'AUTH_REQUIRED', 'METHOD_NOT_ALLOWED',
]);
const rpcErrors: Record<string, number> = {
  AUTH_REQUIRED: 401, VERIFIED_PREMIUM_REQUIRED: 403, REQUEST_NOT_FOUND: 404,
  INVALID_REQUEST: 400, UNSUPPORTED_PROTOCOL: 400,
  IDEMPOTENCY_PAYLOAD_MISMATCH: 409, GENERATION_REQUEST_ALREADY_EXISTS: 409,
  PENDING_SELECTION_REQUIRED: 409, AMBIGUOUS_PENDING_SELECTION: 409,
  GOAL_NUTRITION_TARGET_REVIEW_REQUIRED: 422, GOAL_NUTRITION_TARGET_STALE: 409,
  GENERATOR_NOT_READY: 503,
};

function json(status: number, value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status, headers: { ...corsHeaders, 'content-type': 'application/json; charset=utf-8' },
  });
}

/** PostgREST JWT codes, or an explicit unauthorized HTTP status; never message matching. */
function isAuthRejection(error: unknown, status?: number): boolean {
  if (status === 401) return true;
  if (typeof error !== 'object' || error === null) return false;
  if ('status' in error && error.status === 401) return true;
  return 'code' in error && (error.code === 'PGRST301' || error.code === 'PGRST303');
}

/** No retries, replacement keys, identity decoding, or privileged capability. */
export function createRequestStatusHandlerV2(deps: RequestStatusDependenciesV2) {
  return async (request: Request): Promise<Response> => {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
    let validated = false;
    try {
      if (request.method !== 'POST' && request.method !== 'GET') {
        throw new GenerationEdgeErrorV2('METHOD_NOT_ALLOWED', 405);
      }
      const authorization = request.headers.get('authorization') ?? '';
      if (!/^Bearer [^\s,]+$/i.test(authorization)) throw new GenerationEdgeErrorV2('AUTH_REQUIRED', 401);
      const query = new URL(request.url).searchParams;
      if ((request.method === 'GET' && (Array.from(query.keys()).length !== 1
          || !query.has('requestOperationId'))) || (request.method === 'POST' && query.size !== 0)) {
        throw new GenerationEdgeErrorV2('INVALID_STATUS_QUERY', 400);
      }
      const input = request.method === 'POST'
        ? decodeGenerationRequestV2(await request.text())
        : decodeGenerationStatusInputV2(query.get('requestOperationId'));
      validated = true;
      const userClient = deps.createUserClient(authorization);
      const restricted: GenerationRpcClientV2 = {
        async rpc<T>(name: string, args: Record<string, unknown>) {
          if (name !== 'adaptive_nutrition_request_generation_v2'
              && name !== 'adaptive_nutrition_generation_status_v2') {
            throw new GenerationEdgeErrorV2('RPC_FAILED', 502);
          }
          let result: { data: T | null; error: unknown | null; status?: number };
          try { result = await userClient.rpc<T>(name, args); }
          catch (error) {
            if (isAuthRejection(error)) throw new GenerationEdgeErrorV2('AUTH_REQUIRED', 401);
            throw new GenerationEdgeErrorV2('RPC_FAILED', 502);
          }
          if (result.error) {
            const error = result.error;
            if (isAuthRejection(error, result.status)) {
              throw new GenerationEdgeErrorV2('AUTH_REQUIRED', 401);
            }
            const code = typeof error === 'object' && error !== null && 'message' in error
              && typeof error.message === 'string' ? error.message : '';
            const status = Object.prototype.hasOwnProperty.call(rpcErrors, code) ? rpcErrors[code] : undefined;
            throw new GenerationEdgeErrorV2(status ? code : 'RPC_FAILED', status ?? 502);
          }
          return result;
        },
      };
      const response = 'idempotencyKey' in input
        ? await requestGenerationV2(restricted, input)
        : await lookupGenerationStatusV2(restricted, input);
      if (request.method === 'POST' && response.retryable &&
          ['REQUESTED','GENERATING','GENERATED','ACTIVATING','UNKNOWN_RETRYABLE'].includes(response.status)) {
        // A retry with the original key also resumes an interrupted attempt.
        deps.scheduleAcceptedRequest?.(response.requestOperationId);
      }
      return json(request.method === 'POST' ? 202 : 200, response);
    } catch (error) {
      if (error instanceof GenerationEdgeErrorV2) {
        if (!validated && clientErrors.has(error.code)) return json(error.httpStatus, { error: error.code, retryable: false });
        if (error.code === 'SERVER_CONFIGURATION_MISSING') return json(503, { error: error.code, retryable: false });
        if (error.code === 'RPC_FAILED') return json(502, { error: error.code, retryable: true });
        if (validated && Object.prototype.hasOwnProperty.call(rpcErrors, error.code)) {
          return json(rpcErrors[error.code], { error: error.code, retryable: false });
        }
        return json(502, { error: 'INVALID_SERVER_RESPONSE', retryable: true });
      }
      return json(500, { error: 'UNEXPECTED_SERVER_ERROR', retryable: true });
    }
  };
}
