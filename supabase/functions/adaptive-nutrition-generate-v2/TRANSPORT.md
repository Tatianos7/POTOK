# Request/status HTTP adapter

The deployed entrypoint is not enabled or deployed by this change. Its only
capability is a user JWT client calling public request/status RPCs. Authorization
is forwarded unchanged; the database derives account identity from auth.uid().
The adapter does not decode identity, generate keys or retry internally.

POST accepts the exact existing protocolVersion/idempotencyKey DTO. GET accepts
exactly one requestOperationId query field. OPTIONS returns unauthenticated CORS
preflight without constructing a client. Wildcard CORS supports bearer clients;
cookies and Access-Control-Allow-Credentials are not enabled. CORS is not auth.

POST returns 202 with the existing status DTO, including on replay; GET returns
200. An ambiguous transport failure returns RPC_FAILED/retryable=true. Retry POST
with the original key, or GET with the known original requestOperationId.
Do not infer success, rotate keys or rebase authorities. Only exact allowlisted
RPC reason messages become typed public errors; raw errors/details are suppressed.

The request RPC may create a durable request/projection in the database when
deployed and separately authorized. “Disabled” means no generation, Graph writes,
record/activation or privileged client, not that request RPC is SELECT-only.
Tests use mocks and do not query or mutate Supabase.

## Future protected gateway transport (unproven)

The existing pure orchestration contract names three RPCs in potok_nutrition:

- load_generation_request_v2(uuid)
- record_generated_week_gateway_v2(uuid,bytea)
- activate_generated_week_gateway_v2(uuid)

Any future runtime binding must select an explicitly reviewed schema transport,
verify API exposure/schema-cache behavior and confirm the exact gateway allowlist.
Schema USAGE/EXECUTE alone does not prove PostgREST reachability. A default public
RPC client is not a proven transport for these functions. No fallback to internal
writers, direct tables or owner credentials is permitted.

This HTTP adapter has no such binding or privileged factory. It does not change
SQL, grants, exposed schemas or secrets. Generator and validator remain null;
the existing continueGenerationV2 contract is unreachable from the entrypoint.

## Explicit Edge worker candidate (not deployed)

`enabled-index.ts` is a separate deployment entrypoint; the existing `index.ts`
remains request/status only. Run `node scripts/contracts/build-generation-edge-runtime.mjs`
before packaging this entrypoint. Its ignored bundle contains the same restricted
SQL worker used by the Node host; package versions are pinned in `deno.json`.
There is no user-controlled host, role, or SQL statement. An accepted POST schedules
one background attempt in the isolate. Retrying the original POST key can resume
nonterminal states; GET only reads status. Supabase Edge's CPU/wall limits and the
exact driver/TLS connection must be measured on Staging before any deployment to
Production. An isolate termination may leave a durable retryable request.

Deployment needs separately installed restricted LOGIN roles, independent
credentials and root CA, published catalog/target/policies, and the server-only
environment values `POTOK_GENERATION_TARGET`, `POTOK_GENERATION_ENABLED`,
`POTOK_GENERATION_ROOT_CA`, `POTOK_GENERATION_READER_PASSWORD`,
`POTOK_GENERATION_GATEWAY_PASSWORD`, `POTOK_GENERATION_OPTIMIZATION_POLICY_RAW`,
and `POTOK_GENERATION_METRIC_POLICY_RAW`. Setting target to `STAGING` or
`PRODUCTION` chooses a fixed database host; the module fails closed unless the
enabled value is exactly `true`. Never expose these values in a mobile build.
