-- Proposed Production worker source migration from installed Staging structure.
-- No data or login activation. Apply only with Production approval.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
DO $preflight$ BEGIN
 IF session_user <> 'postgres' OR current_user <> 'postgres' THEN RAISE EXCEPTION 'POSTGRES_REQUIRED'; END IF;
 IF to_regclass('potok_nutrition.adaptive_nutrition_generation_requests_v2') IS NULL OR to_regprocedure('potok_nutrition.assert_generation_request_current_v2(uuid)') IS NULL OR to_regprocedure('potok_nutrition.canonical_jsonb_text_v1(jsonb)') IS NULL OR to_regprocedure('public.adaptive_nutrition_read_graph_v2(uuid,uuid,text)') IS NULL THEN RAISE EXCEPTION 'PRODUCTION_BASELINE_MISSING'; END IF;
 IF (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid=to_regprocedure('potok_nutrition.assert_generation_request_current_v2(uuid)')) IS DISTINCT FROM 'd47092345fb1a684eae62bd457ce8a98'
   OR (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid=to_regprocedure('potok_nutrition.acquire_shared_account_gate_v1(uuid)')) IS DISTINCT FROM '0a7fc0c24f7bc22f6792781636ac2387'
   OR (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid=to_regprocedure('potok_nutrition.require_canonical_json_v2(bytea)')) IS DISTINCT FROM '4453774aeecef9584fb2f0312e30ef83'
   OR (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid=to_regprocedure('potok_nutrition.canonical_jsonb_text_v1(jsonb)')) IS DISTINCT FROM '971923fd16799732f89f0f23782f984c'
   THEN RAISE EXCEPTION 'PRODUCTION_SOURCE_BASELINE_DRIFT'; END IF;
 IF to_regclass('potok_nutrition.generation_preparation_source_revocations_v1') IS NOT NULL THEN RAISE EXCEPTION 'SOURCE_TABLE_EXISTS: generation_preparation_source_revocations_v1'; END IF;
 IF to_regclass('potok_nutrition.generation_preparation_sources_v1') IS NOT NULL THEN RAISE EXCEPTION 'SOURCE_TABLE_EXISTS: generation_preparation_sources_v1'; END IF;
 IF to_regclass('potok_nutrition.generation_validation_inputs_v1') IS NOT NULL THEN RAISE EXCEPTION 'SOURCE_TABLE_EXISTS: generation_validation_inputs_v1'; END IF;
 IF to_regclass('potok_nutrition.generation_validation_receipt_bindings_v1') IS NOT NULL THEN RAISE EXCEPTION 'SOURCE_TABLE_EXISTS: generation_validation_receipt_bindings_v1'; END IF;
 IF to_regclass('potok_nutrition.generation_validation_receipt_revocations_v1') IS NOT NULL THEN RAISE EXCEPTION 'SOURCE_TABLE_EXISTS: generation_validation_receipt_revocations_v1'; END IF;
 IF to_regclass('potok_nutrition.generation_validation_warnings_v1') IS NOT NULL THEN RAISE EXCEPTION 'SOURCE_TABLE_EXISTS: generation_validation_warnings_v1'; END IF;
 IF to_regprocedure('potok_nutrition.assert_generation_source_current_v1(uuid,bytea)') IS NOT NULL THEN RAISE EXCEPTION 'SOURCE_FUNCTION_EXISTS: assert_generation_source_current_v1'; END IF;
 IF to_regprocedure('potok_nutrition.generation_producer_context_v1(uuid)') IS NOT NULL THEN RAISE EXCEPTION 'SOURCE_FUNCTION_EXISTS: generation_producer_context_v1'; END IF;
 IF to_regprocedure('potok_nutrition.guard_generation_producer_revocation_v1()') IS NOT NULL THEN RAISE EXCEPTION 'SOURCE_FUNCTION_EXISTS: guard_generation_producer_revocation_v1'; END IF;
 IF to_regprocedure('potok_nutrition.guard_generation_producer_source_v1()') IS NOT NULL THEN RAISE EXCEPTION 'SOURCE_FUNCTION_EXISTS: guard_generation_producer_source_v1'; END IF;
 IF to_regprocedure('potok_nutrition.guard_generation_receipt_insert_v1()') IS NOT NULL THEN RAISE EXCEPTION 'SOURCE_FUNCTION_EXISTS: guard_generation_receipt_insert_v1'; END IF;
 IF to_regprocedure('potok_nutrition.guard_generation_receipt_revocation_v1()') IS NOT NULL THEN RAISE EXCEPTION 'SOURCE_FUNCTION_EXISTS: guard_generation_receipt_revocation_v1'; END IF;
 IF to_regprocedure('potok_nutrition.read_admitted_generation_goal_preparation_source_v1(uuid)') IS NOT NULL THEN RAISE EXCEPTION 'SOURCE_FUNCTION_EXISTS: read_admitted_generation_goal_preparation_source_v1'; END IF;
 IF to_regprocedure('potok_nutrition.read_admitted_generation_preparation_source_v1(uuid)') IS NOT NULL THEN RAISE EXCEPTION 'SOURCE_FUNCTION_EXISTS: read_admitted_generation_preparation_source_v1'; END IF;
 IF to_regprocedure('potok_nutrition.read_admitted_generation_producer_source_v1(uuid,text,bytea,uuid,bytea,bytea,bytea)') IS NOT NULL THEN RAISE EXCEPTION 'SOURCE_FUNCTION_EXISTS: read_admitted_generation_producer_source_v1'; END IF;
 IF to_regprocedure('potok_nutrition.read_admitted_generation_validation_source_v1(uuid,bytea)') IS NOT NULL THEN RAISE EXCEPTION 'SOURCE_FUNCTION_EXISTS: read_admitted_generation_validation_source_v1'; END IF;
 IF to_regprocedure('potok_nutrition.read_generation_validation_source_v1(uuid,bytea)') IS NOT NULL THEN RAISE EXCEPTION 'SOURCE_FUNCTION_EXISTS: read_generation_validation_source_v1'; END IF;
 IF to_regprocedure('potok_nutrition.validation_store_immutable_v1()') IS NOT NULL THEN RAISE EXCEPTION 'SOURCE_FUNCTION_EXISTS: validation_store_immutable_v1'; END IF;
 IF to_regprocedure('potok_nutrition.validation_store_insert_binding_v1()') IS NOT NULL THEN RAISE EXCEPTION 'SOURCE_FUNCTION_EXISTS: validation_store_insert_binding_v1'; END IF;
 IF to_regprocedure('potok_nutrition.validation_store_json_has_duplicates_v1(json)') IS NOT NULL THEN RAISE EXCEPTION 'SOURCE_FUNCTION_EXISTS: validation_store_json_has_duplicates_v1'; END IF;
END $preflight$;
DO $roles$ BEGIN
 IF EXISTS(SELECT FROM pg_roles WHERE rolname IN ('potok_generation_reader_v1','potok_generation_gateway_v1')
   AND (rolcanlogin OR rolinherit OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
   THEN RAISE EXCEPTION 'UNSAFE_EXISTING_WORKER_ROLE'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='potok_generation_reader_v1') THEN CREATE ROLE potok_generation_reader_v1 NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='potok_generation_gateway_v1') THEN CREATE ROLE potok_generation_gateway_v1 NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS; END IF;
END $roles$;
GRANT USAGE ON SCHEMA potok_nutrition TO potok_generation_reader_v1, potok_generation_gateway_v1;

CREATE FUNCTION potok_nutrition.validation_store_json_has_duplicates_v1(value json)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE STRICT
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE child json;
BEGIN
  IF json_typeof(value)='object' THEN
    IF EXISTS(SELECT 1 FROM json_each(value) GROUP BY key HAVING count(*)>1) THEN RETURN true; END IF;
    FOR child IN SELECT v.value FROM json_each(value) v LOOP
      IF potok_nutrition.validation_store_json_has_duplicates_v1(child) THEN RETURN true; END IF;
    END LOOP;
  ELSIF json_typeof(value)='array' THEN
    FOR child IN SELECT v.value FROM json_array_elements(value) v LOOP
      IF potok_nutrition.validation_store_json_has_duplicates_v1(child) THEN RETURN true; END IF;
    END LOOP;
  END IF;
  RETURN false;
END
$function$;
CREATE TABLE potok_nutrition.generation_preparation_source_revocations_v1 (
  source_ref text NOT NULL,
  reason_ref text NOT NULL,
  revoked_by name NOT NULL DEFAULT SESSION_USER,
  revoked_at timestamp with time zone NOT NULL DEFAULT statement_timestamp()
);
ALTER TABLE potok_nutrition.generation_preparation_source_revocations_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.generation_preparation_source_revocations_v1 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE potok_nutrition.generation_preparation_source_revocations_v1 FROM PUBLIC, anon, authenticated;

CREATE TABLE potok_nutrition.generation_preparation_sources_v1 (
  source_ref text NOT NULL,
  request_operation_id uuid NOT NULL,
  account_id uuid NOT NULL,
  source_kind text NOT NULL,
  generation_input_digest bytea NOT NULL,
  validation_evidence_digest bytea NOT NULL,
  validation_policies_digest bytea NOT NULL,
  slot_id uuid,
  meal_snapshot_digest bytea,
  payload_raw text NOT NULL,
  payload_storage_sha256 bytea GENERATED ALWAYS AS (extensions.digest(payload_raw, 'sha256'::text)) STORED,
  admitted_by name NOT NULL DEFAULT SESSION_USER,
  admitted_at timestamp with time zone NOT NULL DEFAULT statement_timestamp()
);
ALTER TABLE potok_nutrition.generation_preparation_sources_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.generation_preparation_sources_v1 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE potok_nutrition.generation_preparation_sources_v1 FROM PUBLIC, anon, authenticated;

CREATE TABLE potok_nutrition.generation_validation_inputs_v1 (
  request_operation_id uuid NOT NULL,
  account_id uuid NOT NULL,
  generation_input_digest bytea NOT NULL,
  validation_evidence_raw text NOT NULL,
  policies_raw text NOT NULL,
  evidence_storage_sha256 bytea GENERATED ALWAYS AS (extensions.digest(validation_evidence_raw, 'sha256'::text)) STORED,
  policies_storage_sha256 bytea GENERATED ALWAYS AS (extensions.digest(policies_raw, 'sha256'::text)) STORED,
  source_receipt_ref text NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT statement_timestamp()
);
ALTER TABLE potok_nutrition.generation_validation_inputs_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.generation_validation_inputs_v1 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE potok_nutrition.generation_validation_inputs_v1 FROM PUBLIC, anon, authenticated;

CREATE TABLE potok_nutrition.generation_validation_receipt_bindings_v1 (
  receipt_ref text NOT NULL,
  request_operation_id uuid NOT NULL,
  account_id uuid NOT NULL,
  source_kind text NOT NULL,
  proposal_raw_sha256 bytea,
  source_storage_sha256 bytea NOT NULL,
  policies_storage_sha256 bytea,
  registered_at timestamp with time zone NOT NULL DEFAULT statement_timestamp(),
  registered_by name NOT NULL DEFAULT SESSION_USER
);
ALTER TABLE potok_nutrition.generation_validation_receipt_bindings_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.generation_validation_receipt_bindings_v1 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE potok_nutrition.generation_validation_receipt_bindings_v1 FROM PUBLIC, anon, authenticated;

CREATE TABLE potok_nutrition.generation_validation_receipt_revocations_v1 (
  receipt_ref text NOT NULL,
  revoked_at timestamp with time zone NOT NULL DEFAULT statement_timestamp(),
  revoked_by name NOT NULL DEFAULT SESSION_USER,
  reason_ref text NOT NULL
);
ALTER TABLE potok_nutrition.generation_validation_receipt_revocations_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.generation_validation_receipt_revocations_v1 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE potok_nutrition.generation_validation_receipt_revocations_v1 FROM PUBLIC, anon, authenticated;

CREATE TABLE potok_nutrition.generation_validation_warnings_v1 (
  request_operation_id uuid NOT NULL,
  proposal_raw_sha256 bytea NOT NULL,
  warning_evidence_raw text NOT NULL,
  warning_storage_sha256 bytea GENERATED ALWAYS AS (extensions.digest(warning_evidence_raw, 'sha256'::text)) STORED,
  source_receipt_ref text NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT statement_timestamp()
);
ALTER TABLE potok_nutrition.generation_validation_warnings_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.generation_validation_warnings_v1 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE potok_nutrition.generation_validation_warnings_v1 FROM PUBLIC, anon, authenticated;

ALTER TABLE potok_nutrition.generation_preparation_source_revocations_v1 ADD CONSTRAINT generation_preparation_source_revocations_v1_pkey PRIMARY KEY (source_ref);
ALTER TABLE potok_nutrition.generation_preparation_source_revocations_v1 ADD CONSTRAINT generation_preparation_source_revocations_v1_reason_ref_check CHECK ((length(btrim(reason_ref)) > 0));
ALTER TABLE potok_nutrition.generation_preparation_source_revocations_v1 ADD CONSTRAINT generation_preparation_source_revocations_v1_revoked_by_check CHECK ((revoked_by = 'postgres'::name));
ALTER TABLE potok_nutrition.generation_preparation_sources_v1 ADD CONSTRAINT generation_preparation_source_request_operation_id_source_k_key UNIQUE NULLS NOT DISTINCT (request_operation_id, source_kind, slot_id, meal_snapshot_digest);
ALTER TABLE potok_nutrition.generation_preparation_sources_v1 ADD CONSTRAINT generation_preparation_sources_v1_admitted_by_check CHECK ((admitted_by = 'postgres'::name));
ALTER TABLE potok_nutrition.generation_preparation_sources_v1 ADD CONSTRAINT generation_preparation_sources_v1_check CHECK ((((source_kind = 'METADATA'::text) AND (slot_id IS NULL) AND (meal_snapshot_digest IS NULL)) OR ((source_kind = 'MEAL_WARNING'::text) AND (slot_id IS NOT NULL) AND (meal_snapshot_digest IS NOT NULL) AND (octet_length(meal_snapshot_digest) = 32))));
ALTER TABLE potok_nutrition.generation_preparation_sources_v1 ADD CONSTRAINT generation_preparation_sources_v1_generation_input_digest_check CHECK ((octet_length(generation_input_digest) = 32));
ALTER TABLE potok_nutrition.generation_preparation_sources_v1 ADD CONSTRAINT generation_preparation_sources_v1_payload_raw_check CHECK (((octet_length(payload_raw) >= 2) AND (octet_length(payload_raw) <= 8000000)));
ALTER TABLE potok_nutrition.generation_preparation_sources_v1 ADD CONSTRAINT generation_preparation_sources_v1_payload_raw_check1 CHECK (((json_typeof((payload_raw)::json) = 'object'::text) AND (NOT potok_nutrition.validation_store_json_has_duplicates_v1((payload_raw)::json))));
ALTER TABLE potok_nutrition.generation_preparation_sources_v1 ADD CONSTRAINT generation_preparation_sources_v1_pkey PRIMARY KEY (source_ref);
ALTER TABLE potok_nutrition.generation_preparation_sources_v1 ADD CONSTRAINT generation_preparation_sources_v1_source_kind_check CHECK ((source_kind = ANY (ARRAY['METADATA'::text, 'MEAL_WARNING'::text])));
ALTER TABLE potok_nutrition.generation_preparation_sources_v1 ADD CONSTRAINT generation_preparation_sources_v1_source_ref_check CHECK ((length(btrim(source_ref)) > 0));
ALTER TABLE potok_nutrition.generation_preparation_sources_v1 ADD CONSTRAINT generation_preparation_sources_validation_evidence_digest_check CHECK ((octet_length(validation_evidence_digest) = 32));
ALTER TABLE potok_nutrition.generation_preparation_sources_v1 ADD CONSTRAINT generation_preparation_sources_validation_policies_digest_check CHECK ((octet_length(validation_policies_digest) = 32));
ALTER TABLE potok_nutrition.generation_validation_inputs_v1 ADD CONSTRAINT generation_validation_inputs_v1_check CHECK (COALESCE((((validation_evidence_raw)::jsonb ->> 'generationInputDigest'::text) = encode(generation_input_digest, 'hex'::text)), false));
ALTER TABLE potok_nutrition.generation_validation_inputs_v1 ADD CONSTRAINT generation_validation_inputs_v1_check1 CHECK (COALESCE((((policies_raw)::jsonb ->> 'generationInputDigest'::text) = encode(generation_input_digest, 'hex'::text)), false));
ALTER TABLE potok_nutrition.generation_validation_inputs_v1 ADD CONSTRAINT generation_validation_inputs_v1_check2 CHECK (COALESCE((((policies_raw)::jsonb ->> 'validationEvidenceDigest'::text) = ((validation_evidence_raw)::jsonb ->> 'digest'::text)), false));
ALTER TABLE potok_nutrition.generation_validation_inputs_v1 ADD CONSTRAINT generation_validation_inputs_v1_generation_input_digest_check CHECK ((octet_length(generation_input_digest) = 32));
ALTER TABLE potok_nutrition.generation_validation_inputs_v1 ADD CONSTRAINT generation_validation_inputs_v1_pkey PRIMARY KEY (request_operation_id);
ALTER TABLE potok_nutrition.generation_validation_inputs_v1 ADD CONSTRAINT generation_validation_inputs_v1_policies_raw_check CHECK (((json_typeof((policies_raw)::json) = 'object'::text) AND (NOT potok_nutrition.validation_store_json_has_duplicates_v1((policies_raw)::json))));
ALTER TABLE potok_nutrition.generation_validation_inputs_v1 ADD CONSTRAINT generation_validation_inputs_v1_source_receipt_ref_check CHECK ((length(btrim(source_receipt_ref)) > 0));
ALTER TABLE potok_nutrition.generation_validation_inputs_v1 ADD CONSTRAINT generation_validation_inputs_v1_validation_evidence_raw_check CHECK (((json_typeof((validation_evidence_raw)::json) = 'object'::text) AND (NOT potok_nutrition.validation_store_json_has_duplicates_v1((validation_evidence_raw)::json))));
ALTER TABLE potok_nutrition.generation_validation_receipt_bindings_v1 ADD CONSTRAINT generation_validation_receipt_bindi_source_storage_sha256_check CHECK ((octet_length(source_storage_sha256) = 32));
ALTER TABLE potok_nutrition.generation_validation_receipt_bindings_v1 ADD CONSTRAINT generation_validation_receipt_bindings_v1_check CHECK ((((source_kind = 'INPUTS'::text) AND (proposal_raw_sha256 IS NULL) AND (policies_storage_sha256 IS NOT NULL) AND (octet_length(policies_storage_sha256) = 32)) OR ((source_kind = 'WARNINGS'::text) AND (proposal_raw_sha256 IS NOT NULL) AND (octet_length(proposal_raw_sha256) = 32) AND (policies_storage_sha256 IS NULL))));
ALTER TABLE potok_nutrition.generation_validation_receipt_bindings_v1 ADD CONSTRAINT generation_validation_receipt_bindings_v1_pkey PRIMARY KEY (receipt_ref);
ALTER TABLE potok_nutrition.generation_validation_receipt_bindings_v1 ADD CONSTRAINT generation_validation_receipt_bindings_v1_receipt_ref_check CHECK ((length(btrim(receipt_ref)) > 0));
ALTER TABLE potok_nutrition.generation_validation_receipt_bindings_v1 ADD CONSTRAINT generation_validation_receipt_bindings_v1_registered_by_check CHECK ((registered_by = 'postgres'::name));
ALTER TABLE potok_nutrition.generation_validation_receipt_bindings_v1 ADD CONSTRAINT generation_validation_receipt_bindings_v1_source_kind_check CHECK ((source_kind = ANY (ARRAY['INPUTS'::text, 'WARNINGS'::text])));
ALTER TABLE potok_nutrition.generation_validation_receipt_bindings_v1 ADD CONSTRAINT generation_validation_receipt_request_operation_id_source_k_key UNIQUE NULLS NOT DISTINCT (request_operation_id, source_kind, proposal_raw_sha256);
ALTER TABLE potok_nutrition.generation_validation_receipt_revocations_v1 ADD CONSTRAINT generation_validation_receipt_revocations_v1_pkey PRIMARY KEY (receipt_ref);
ALTER TABLE potok_nutrition.generation_validation_receipt_revocations_v1 ADD CONSTRAINT generation_validation_receipt_revocations_v1_reason_ref_check CHECK ((length(btrim(reason_ref)) > 0));
ALTER TABLE potok_nutrition.generation_validation_receipt_revocations_v1 ADD CONSTRAINT generation_validation_receipt_revocations_v1_revoked_by_check CHECK ((revoked_by = 'postgres'::name));
ALTER TABLE potok_nutrition.generation_validation_warnings_v1 ADD CONSTRAINT generation_validation_warnings_v1_pkey PRIMARY KEY (request_operation_id, proposal_raw_sha256);
ALTER TABLE potok_nutrition.generation_validation_warnings_v1 ADD CONSTRAINT generation_validation_warnings_v1_proposal_raw_sha256_check CHECK ((octet_length(proposal_raw_sha256) = 32));
ALTER TABLE potok_nutrition.generation_validation_warnings_v1 ADD CONSTRAINT generation_validation_warnings_v1_source_receipt_ref_check CHECK ((length(btrim(source_receipt_ref)) > 0));
ALTER TABLE potok_nutrition.generation_validation_warnings_v1 ADD CONSTRAINT generation_validation_warnings_v1_warning_evidence_raw_check CHECK (((json_typeof((warning_evidence_raw)::json) = 'object'::text) AND (NOT potok_nutrition.validation_store_json_has_duplicates_v1((warning_evidence_raw)::json))));
ALTER TABLE potok_nutrition.generation_preparation_source_revocations_v1 ADD CONSTRAINT generation_preparation_source_revocations_v1_source_ref_fkey FOREIGN KEY (source_ref) REFERENCES potok_nutrition.generation_preparation_sources_v1(source_ref) ON DELETE RESTRICT;
ALTER TABLE potok_nutrition.generation_preparation_sources_v1 ADD CONSTRAINT generation_preparation_sources_v1_request_operation_id_fkey FOREIGN KEY (request_operation_id) REFERENCES potok_nutrition.generation_validation_inputs_v1(request_operation_id) ON DELETE RESTRICT;
ALTER TABLE potok_nutrition.generation_validation_inputs_v1 ADD CONSTRAINT generation_validation_inputs_v1_request_operation_id_fkey FOREIGN KEY (request_operation_id) REFERENCES potok_nutrition.adaptive_nutrition_generation_requests_v2(request_operation_id) ON DELETE RESTRICT;
ALTER TABLE potok_nutrition.generation_validation_receipt_bindings_v1 ADD CONSTRAINT generation_validation_receipt_binding_request_operation_id_fkey FOREIGN KEY (request_operation_id) REFERENCES potok_nutrition.adaptive_nutrition_generation_requests_v2(request_operation_id) ON DELETE RESTRICT;
ALTER TABLE potok_nutrition.generation_validation_receipt_revocations_v1 ADD CONSTRAINT generation_validation_receipt_revocations_v1_receipt_ref_fkey FOREIGN KEY (receipt_ref) REFERENCES potok_nutrition.generation_validation_receipt_bindings_v1(receipt_ref) ON DELETE RESTRICT;
ALTER TABLE potok_nutrition.generation_validation_warnings_v1 ADD CONSTRAINT generation_validation_warnings_v1_request_operation_id_fkey FOREIGN KEY (request_operation_id) REFERENCES potok_nutrition.generation_validation_inputs_v1(request_operation_id) ON DELETE RESTRICT;

CREATE FUNCTION potok_nutrition.assert_generation_source_current_v1(request_id uuid, plan_raw bytea)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE r record; sources record; input jsonb; plan jsonb; metadata jsonb; final_warnings jsonb;
 evidence_digest bytea; policies_digest bytea; slot_count bigint;
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'GENERATION_FENCE_CHANNEL_REQUIRED' USING ERRCODE='42501'; END IF;
 -- A pre-lock transaction snapshot must never hide a newly committed revocation.
 IF current_setting('transaction_isolation')<>'read committed' THEN
  RAISE EXCEPTION 'GENERATION_FENCE_READ_COMMITTED_REQUIRED' USING ERRCODE='22023'; END IF;
 IF request_id IS NULL OR plan_raw IS NULL OR octet_length(plan_raw) NOT BETWEEN 2 AND 8000000 THEN
  RAISE EXCEPTION 'GENERATION_FENCE_INVALID_PROPOSAL' USING ERRCODE='22023'; END IF;
 -- Existing order: request row -> common exclusive account gate -> current heads.
 -- Both append-only revocation triggers take this same account gate. Locks live
 -- until this record/activation transaction commits, not merely until this call.
 PERFORM potok_nutrition.assert_generation_request_current_v2(request_id);
 SELECT * INTO STRICT r FROM potok_nutrition.adaptive_nutrition_generation_requests_v2 WHERE request_operation_id=request_id;
 input:=potok_nutrition.require_canonical_json_v2(r.generation_input_canonical);
 plan:=potok_nutrition.require_canonical_json_v2(plan_raw);
 IF r.status NOT IN('GENERATING','UNKNOWN_RETRYABLE','GENERATED','ACTIVATING')
  OR input->>'accountId' IS DISTINCT FROM r.account_id::text
  OR input#>>'{operation,requestId}' IS DISTINCT FROM request_id::text
  OR input#>>'{selection,selectionId}' IS DISTINCT FROM r.selection_id::text
  OR plan->>'accountId' IS DISTINCT FROM r.account_id::text
  OR plan->>'selectionId' IS DISTINCT FROM r.selection_id::text
  OR plan->>'generationInputDigest' IS DISTINCT FROM encode(r.generation_input_digest,'hex')
  OR plan->>'proposedPlanRevision' IS DISTINCT FROM input#>>'{selection,proposedPlanRevision}'
  OR jsonb_typeof(plan#>'{graph,days}') IS DISTINCT FROM 'array'
  OR jsonb_array_length(plan#>'{graph,days}')<>7 THEN
  RAISE EXCEPTION 'GENERATION_FENCE_PROPOSAL_BINDING_MISMATCH' USING ERRCODE='22023'; END IF;
 -- Null-safe lineage checks supplement the retained gate's legacy comparisons.
 IF NOT EXISTS(SELECT FROM public.user_premium_plan_selections s
   JOIN public.user_goals g ON g.user_id=s.user_id AND g.goal_revision=s.goal_revision
   WHERE s.id=r.selection_id AND s.user_id=r.account_id AND s.status='pending_generation' AND s.plan_revision IS NULL
    AND s.week_anchor::text=input->>'weekStartLocal' AND s.timezone=input->>'timezone'
    AND s.goal_revision::text=input#>>'{goalNutritionTarget,goalRevision}'
    AND s.origin_lineage->>'provisionOperationId'=input#>>'{selection,planSelectionRevision}'
    AND input->>'entitlementEvidenceRevision'=(SELECT a.attestation_id::text FROM potok_control.access_attestations a
      WHERE a.account_id=r.account_id AND a.capability='premium' AND a.issued_at<=statement_timestamp()
      ORDER BY a.lineage_sequence DESC LIMIT 1)) THEN
  RAISE EXCEPTION 'GENERATION_FENCE_SELECTION_UNAVAILABLE' USING ERRCODE='42501'; END IF;
 SELECT v.validation_evidence_raw,v.policies_raw,w.warning_evidence_raw,
   v.evidence_storage_sha256,v.policies_storage_sha256,w.warning_storage_sha256
 INTO sources
 FROM potok_nutrition.generation_validation_inputs_v1 v
 JOIN potok_nutrition.generation_validation_warnings_v1 w ON w.request_operation_id=v.request_operation_id
   AND w.proposal_raw_sha256=extensions.digest(plan_raw,'sha256')
 JOIN potok_nutrition.generation_validation_receipt_bindings_v1 vi ON vi.receipt_ref=v.source_receipt_ref
   AND vi.request_operation_id=v.request_operation_id AND vi.account_id=v.account_id AND vi.source_kind='INPUTS'
   AND vi.proposal_raw_sha256 IS NULL AND vi.source_storage_sha256=v.evidence_storage_sha256 AND vi.policies_storage_sha256=v.policies_storage_sha256
 JOIN potok_nutrition.generation_validation_receipt_bindings_v1 wi ON wi.receipt_ref=w.source_receipt_ref
   AND wi.request_operation_id=v.request_operation_id AND wi.account_id=v.account_id AND wi.source_kind='WARNINGS'
   AND wi.proposal_raw_sha256=w.proposal_raw_sha256 AND wi.source_storage_sha256=w.warning_storage_sha256
 WHERE v.request_operation_id=request_id AND v.account_id=r.account_id AND v.generation_input_digest=r.generation_input_digest
  AND NOT EXISTS(SELECT FROM potok_nutrition.generation_validation_receipt_revocations_v1 x WHERE x.receipt_ref IN(vi.receipt_ref,wi.receipt_ref));
 IF NOT FOUND THEN RAISE EXCEPTION 'GENERATION_SOURCE_PROVENANCE_UNAVAILABLE' USING ERRCODE='42501'; END IF;
 IF extensions.digest(sources.validation_evidence_raw,'sha256') IS DISTINCT FROM sources.evidence_storage_sha256
   OR extensions.digest(sources.policies_raw,'sha256') IS DISTINCT FROM sources.policies_storage_sha256
   OR extensions.digest(sources.warning_evidence_raw,'sha256') IS DISTINCT FROM sources.warning_storage_sha256 THEN
  RAISE EXCEPTION 'GENERATION_SOURCE_STORAGE_CORRUPT' USING ERRCODE='42501'; END IF;
 evidence_digest:=decode(sources.validation_evidence_raw::jsonb->>'digest','hex');
 policies_digest:=decode(sources.policies_raw::jsonb->>'digest','hex');
 final_warnings:=sources.warning_evidence_raw::jsonb;
 IF evidence_digest IS NULL OR octet_length(evidence_digest)<>32 OR policies_digest IS NULL OR octet_length(policies_digest)<>32
  OR final_warnings->>'validationEvidenceDigest' IS DISTINCT FROM encode(evidence_digest,'hex')
  OR final_warnings->>'validationPoliciesDigest' IS DISTINCT FROM encode(policies_digest,'hex')
  OR jsonb_typeof(final_warnings->'entries') IS DISTINCT FROM 'array' THEN
  RAISE EXCEPTION 'GENERATION_SOURCE_CONTEXT_MISMATCH' USING ERRCODE='42501'; END IF;
 SELECT s.payload_raw::jsonb INTO metadata FROM potok_nutrition.generation_preparation_sources_v1 s
 WHERE s.request_operation_id=request_id AND s.account_id=r.account_id AND s.source_kind='METADATA'
  AND s.generation_input_digest=r.generation_input_digest AND s.validation_evidence_digest=evidence_digest AND s.validation_policies_digest=policies_digest
  AND s.payload_storage_sha256=extensions.digest(s.payload_raw,'sha256')
  AND NOT EXISTS(SELECT FROM potok_nutrition.generation_preparation_source_revocations_v1 x WHERE x.source_ref=s.source_ref);
 IF metadata IS NULL OR jsonb_typeof(metadata->'slotRevisions') IS DISTINCT FROM 'array' THEN
  RAISE EXCEPTION 'GENERATION_METADATA_PROVENANCE_UNAVAILABLE' USING ERRCODE='42501'; END IF;
 SELECT count(*) INTO slot_count FROM jsonb_array_elements(plan#>'{graph,days}') d,LATERAL jsonb_array_elements(d.value->'slots') s;
 IF slot_count=0 OR slot_count<>jsonb_array_length(metadata->'slotRevisions') OR slot_count<>jsonb_array_length(final_warnings->'entries')
  OR EXISTS(SELECT FROM jsonb_array_elements(plan#>'{graph,days}') d,LATERAL jsonb_array_elements(d.value->'slots') s
    GROUP BY s.value->>'slotId' HAVING count(*)<>1) THEN
  RAISE EXCEPTION 'GENERATION_SOURCE_SLOT_COVERAGE_MISMATCH' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT FROM jsonb_array_elements(plan#>'{graph,days}') d,LATERAL jsonb_array_elements(d.value->'slots') slot
  WHERE NOT EXISTS(SELECT FROM jsonb_array_elements(metadata->'slotRevisions') m
    WHERE m.value->>'slotId'=slot.value->>'slotId' AND m.value->>'mealSnapshotRevision'=slot.value->>'mealSnapshotRevision')
   OR (SELECT count(*) FROM jsonb_array_elements(final_warnings->'entries') w
     JOIN potok_nutrition.generation_preparation_sources_v1 s ON s.request_operation_id=request_id AND s.account_id=r.account_id
       AND s.source_kind='MEAL_WARNING' AND s.slot_id::text=slot.value->>'slotId'
       AND encode(s.meal_snapshot_digest,'hex')=slot.value#>>'{mealSnapshot,digest}'
       AND s.generation_input_digest=r.generation_input_digest AND s.validation_evidence_digest=evidence_digest AND s.validation_policies_digest=policies_digest
       AND s.payload_storage_sha256=extensions.digest(s.payload_raw,'sha256') AND s.payload_raw::jsonb=w.value
     WHERE w.value->>'slotId'=slot.value->>'slotId' AND w.value->>'mealSnapshotDigest'=slot.value#>>'{mealSnapshot,digest}'
      AND NOT EXISTS(SELECT FROM potok_nutrition.generation_preparation_source_revocations_v1 x WHERE x.source_ref=s.source_ref))<>1) THEN
  RAISE EXCEPTION 'GENERATION_MEAL_SOURCE_PROVENANCE_UNAVAILABLE' USING ERRCODE='42501'; END IF;
END $function$;

CREATE FUNCTION potok_nutrition.generation_producer_context_v1(request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE result jsonb;
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'PROTECTED_PRODUCER_CONTEXT_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM potok_nutrition.assert_generation_request_current_v2(request_id);
 SELECT jsonb_build_object('accountId',r.account_id,'generationInputDigest',encode(r.generation_input_digest,'hex'),
   'validationEvidenceDigest',v.validation_evidence_raw::jsonb->>'digest','validationPoliciesDigest',v.policies_raw::jsonb->>'digest',
   'validationPolicyRevision',j.body->>'validationPolicyRevision','distributionPolicy',v.validation_evidence_raw::jsonb->'distributionPolicy')
 INTO result FROM potok_nutrition.adaptive_nutrition_generation_requests_v2 r
 CROSS JOIN LATERAL(SELECT convert_from(r.generation_input_canonical,'UTF8')::jsonb AS body) j
 JOIN potok_nutrition.generation_validation_inputs_v1 v ON v.request_operation_id=r.request_operation_id
   AND v.account_id=r.account_id AND v.generation_input_digest=r.generation_input_digest
 JOIN public.user_premium_plan_selections selection ON selection.id=r.selection_id AND selection.user_id=r.account_id
 JOIN public.user_goals goal ON goal.user_id=r.account_id AND goal.goal_revision=selection.goal_revision
 JOIN potok_nutrition.generation_validation_receipt_bindings_v1 receipt ON receipt.receipt_ref=v.source_receipt_ref
   AND receipt.request_operation_id=r.request_operation_id AND receipt.account_id=r.account_id AND receipt.source_kind='INPUTS'
   AND receipt.proposal_raw_sha256 IS NULL AND receipt.source_storage_sha256=v.evidence_storage_sha256 AND receipt.policies_storage_sha256=v.policies_storage_sha256
 WHERE r.request_operation_id=request_id AND r.status IN('REQUESTED','GENERATING')
   AND r.account_id=(j.body->>'accountId')::uuid AND r.request_operation_id=(j.body#>>'{operation,requestId}')::uuid
   AND r.selection_id=(j.body#>>'{selection,selectionId}')::uuid
   AND selection.status='pending_generation' AND selection.plan_revision IS NULL
   AND selection.week_anchor::text=j.body->>'weekStartLocal' AND selection.timezone=j.body->>'timezone'
   AND selection.goal_revision=(j.body#>>'{goalNutritionTarget,goalRevision}')::uuid
   AND selection.origin_lineage->>'provisionOperationId'=j.body#>>'{selection,planSelectionRevision}'
   AND (j.body->>'entitlementEvidenceRevision')::uuid=(SELECT a.attestation_id FROM potok_control.access_attestations a
      WHERE a.account_id=r.account_id AND a.capability='premium' AND a.issued_at<=statement_timestamp() ORDER BY a.lineage_sequence DESC LIMIT 1)
   AND NOT EXISTS(SELECT FROM potok_nutrition.generation_validation_receipt_revocations_v1 x WHERE x.receipt_ref=receipt.receipt_ref);
 IF result IS NULL THEN RAISE EXCEPTION 'SOURCE_PROVENANCE_UNAVAILABLE' USING ERRCODE='42501'; END IF;
 RETURN result;
END
$function$;

CREATE FUNCTION potok_nutrition.guard_generation_producer_revocation_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE account uuid;
BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' THEN RAISE EXCEPTION 'OWNER_PRODUCER_ADMISSION_NOT_BOUND' USING ERRCODE='42501'; END IF;
 SELECT account_id INTO STRICT account FROM potok_nutrition.generation_preparation_sources_v1 WHERE source_ref=NEW.source_ref;
 PERFORM potok_nutrition.acquire_shared_account_gate_v1(account);
 IF NEW.revoked_at>statement_timestamp() THEN RAISE EXCEPTION 'FUTURE_SOURCE_REVOCATION_NOT_ALLOWED' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END
$function$;

CREATE FUNCTION potok_nutrition.guard_generation_producer_source_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE context jsonb; body jsonb:=NEW.payload_raw::jsonb; item jsonb; expected_count integer; uuid_pattern text:='^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';
BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' THEN RAISE EXCEPTION 'OWNER_PRODUCER_ADMISSION_NOT_BOUND' USING ERRCODE='42501'; END IF;
 context:=potok_nutrition.generation_producer_context_v1(NEW.request_operation_id);
 IF NEW.account_id::text IS DISTINCT FROM context->>'accountId'
   OR encode(NEW.generation_input_digest,'hex') IS DISTINCT FROM context->>'generationInputDigest'
   OR encode(NEW.validation_evidence_digest,'hex') IS DISTINCT FROM context->>'validationEvidenceDigest'
   OR encode(NEW.validation_policies_digest,'hex') IS DISTINCT FROM context->>'validationPoliciesDigest'
   OR NEW.admitted_at>statement_timestamp() THEN RAISE EXCEPTION 'GENERATION_PRODUCER_SOURCE_BINDING_MISMATCH' USING ERRCODE='23514'; END IF;
 IF NEW.source_kind='METADATA' THEN
  IF (SELECT count(*) FROM jsonb_object_keys(body))<>5 OR NOT body ?& ARRAY['contract','requestOperationId','generationInputDigest','goalProfile','slotRevisions']
    OR body->>'contract' IS DISTINCT FROM 'potok-generation-preparation-metadata-v1'
    OR body->>'requestOperationId' IS DISTINCT FROM NEW.request_operation_id::text
    OR body->>'generationInputDigest' IS DISTINCT FROM encode(NEW.generation_input_digest,'hex')
    OR NOT COALESCE(body->>'goalProfile' IN('WEIGHT_LOSS','CUT','MAINTENANCE','MASS_GAIN'),false)
    OR jsonb_typeof(body->'slotRevisions') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'INVALID_STORED_PREPARATION_METADATA' USING ERRCODE='23514'; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(body->'slotRevisions') LOOP
   IF jsonb_typeof(item) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'INVALID_STORED_SLOT_METADATA' USING ERRCODE='23514'; END IF;
   IF (SELECT count(*) FROM jsonb_object_keys(item))<>2 OR NOT item ?& ARRAY['slotId','mealSnapshotRevision']
    OR jsonb_typeof(item->'slotId') IS DISTINCT FROM 'string' OR NOT COALESCE(item->>'slotId'~uuid_pattern,false)
    OR jsonb_typeof(item->'mealSnapshotRevision') IS DISTINCT FROM 'string' OR NOT COALESCE(item->>'mealSnapshotRevision'~uuid_pattern,false)
    THEN RAISE EXCEPTION 'INVALID_STORED_SLOT_METADATA' USING ERRCODE='23514'; END IF;
  END LOOP;
  SELECT count(*) INTO expected_count FROM jsonb_array_elements(context#>'{distributionPolicy,days}') d,
    LATERAL jsonb_array_elements(d.value->'requiredSlots') s;
  IF jsonb_array_length(body->'slotRevisions')<>expected_count
   OR EXISTS(SELECT FROM jsonb_array_elements(body->'slotRevisions') GROUP BY value->>'slotId' HAVING count(*)>1)
   OR EXISTS(SELECT FROM jsonb_array_elements(context#>'{distributionPolicy,days}') d,LATERAL jsonb_array_elements(d.value->'requiredSlots') s
     WHERE NOT EXISTS(SELECT FROM jsonb_array_elements(body->'slotRevisions') a WHERE a.value->>'slotId'=s.value->>'slotId'))
   THEN RAISE EXCEPTION 'STORED_PREPARATION_SLOT_COVERAGE_MISMATCH' USING ERRCODE='23514'; END IF;
 ELSIF NEW.source_kind='MEAL_WARNING' THEN
  IF (SELECT count(*) FROM jsonb_object_keys(body))<>8 OR NOT body ?& ARRAY['contract','slotId','validationPolicyRevision','validationEvidenceDigest','mealSnapshotDigest','signals','evidenceRevision','digest']
    OR body->>'contract' IS DISTINCT FROM 'potok-meal-warning-evidence-v1'
    OR body->>'slotId' IS DISTINCT FROM NEW.slot_id::text
    OR body->>'mealSnapshotDigest' IS DISTINCT FROM encode(NEW.meal_snapshot_digest,'hex')
    OR body->>'validationEvidenceDigest' IS DISTINCT FROM encode(NEW.validation_evidence_digest,'hex')
    OR body->>'validationPolicyRevision' IS DISTINCT FROM context->>'validationPolicyRevision'
    OR NOT COALESCE(body->>'evidenceRevision'~uuid_pattern,false)
    OR jsonb_typeof(body->'signals') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'INVALID_STORED_MEAL_WARNING' USING ERRCODE='23514'; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(body->'signals'))<>5
    OR NOT (body->'signals') ?& ARRAY['softTargetFitDeviation','longPreparationBurden','shoppingListBurden','lowerConvenienceScore','repetitionApproachingLimit']
    OR EXISTS(SELECT FROM jsonb_each(body->'signals') WHERE jsonb_typeof(value) IS DISTINCT FROM 'boolean')
    THEN RAISE EXCEPTION 'INVALID_STORED_MEAL_WARNING_SIGNALS' USING ERRCODE='23514'; END IF;
  IF NOT EXISTS(SELECT FROM jsonb_array_elements(context#>'{distributionPolicy,days}') d,LATERAL jsonb_array_elements(d.value->'requiredSlots') s
    WHERE s.value->>'slotId'=NEW.slot_id::text) THEN RAISE EXCEPTION 'STORED_MEAL_WARNING_SLOT_UNKNOWN' USING ERRCODE='23514'; END IF;
  IF body->>'digest' IS DISTINCT FROM encode(extensions.digest(convert_to(potok_nutrition.canonical_jsonb_text_v1(jsonb_build_object(
    'contract','potok-meal-warning-evidence-v1','encoding','potok-meal-warning-evidence-canonical-json-v1','evidence',body-'digest')),'UTF8'),'sha256'),'hex')
    THEN RAISE EXCEPTION 'STORED_MEAL_WARNING_DIGEST_MISMATCH' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END
$function$;

CREATE FUNCTION potok_nutrition.guard_generation_receipt_insert_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE request_record record; matched boolean;
BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' THEN
  RAISE EXCEPTION 'OWNER_REVIEW_CHANNEL_NOT_BOUND' USING ERRCODE='42501';
 END IF;
 SELECT account_id,status INTO STRICT request_record FROM potok_nutrition.adaptive_nutrition_generation_requests_v2
  WHERE request_operation_id=NEW.request_operation_id FOR SHARE;
 PERFORM potok_nutrition.acquire_shared_account_gate_v1(request_record.account_id);
 IF request_record.account_id<>NEW.account_id OR request_record.status NOT IN ('REQUESTED','GENERATING') THEN
  RAISE EXCEPTION 'SOURCE_RECEIPT_BINDING_MISMATCH' USING ERRCODE='23514';
 END IF;
 IF NEW.source_kind='INPUTS' THEN
  SELECT EXISTS(SELECT FROM potok_nutrition.generation_validation_inputs_v1 v
   WHERE v.request_operation_id=NEW.request_operation_id AND v.account_id=NEW.account_id AND v.source_receipt_ref=NEW.receipt_ref
    AND v.evidence_storage_sha256=NEW.source_storage_sha256 AND v.policies_storage_sha256=NEW.policies_storage_sha256) INTO matched;
 ELSE
  SELECT EXISTS(SELECT FROM potok_nutrition.generation_validation_warnings_v1 w
   WHERE w.request_operation_id=NEW.request_operation_id AND w.proposal_raw_sha256=NEW.proposal_raw_sha256
    AND w.source_receipt_ref=NEW.receipt_ref AND w.warning_storage_sha256=NEW.source_storage_sha256) INTO matched;
 END IF;
 IF matched IS DISTINCT FROM true THEN RAISE EXCEPTION 'SOURCE_RECEIPT_BINDING_MISMATCH' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END
$function$;

CREATE FUNCTION potok_nutrition.guard_generation_receipt_revocation_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE owner_account uuid;
BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' THEN
  RAISE EXCEPTION 'OWNER_REVIEW_CHANNEL_NOT_BOUND' USING ERRCODE='42501';
 END IF;
 SELECT account_id INTO STRICT owner_account FROM potok_nutrition.generation_validation_receipt_bindings_v1 WHERE receipt_ref=NEW.receipt_ref;
 PERFORM potok_nutrition.acquire_shared_account_gate_v1(owner_account);
 IF NEW.revoked_at>statement_timestamp() THEN RAISE EXCEPTION 'FUTURE_SOURCE_REVOCATION_NOT_ALLOWED' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END
$function$;

CREATE FUNCTION potok_nutrition.read_admitted_generation_goal_preparation_source_v1(request_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE context_raw text; context_body jsonb; input_body jsonb; goal_type_value text;
BEGIN
 IF session_user<>'potok_generation_reader_v1' OR current_user<>'postgres' THEN
  RAISE EXCEPTION 'GENERATION_READER_IDENTITY_REQUIRED' USING ERRCODE='42501';
 END IF;
 IF request_id IS NULL THEN RAISE EXCEPTION 'INVALID_GOAL_PREPARATION_LOOKUP' USING ERRCODE='22023'; END IF;
 -- Existing admitted reader verifies current Premium, request/selection, input receipt,
 -- manifest/policies/goal heads and revocation, and holds the shared account gate.
 context_raw:=potok_nutrition.read_admitted_generation_preparation_source_v1(request_id);
 IF context_raw IS NULL THEN RAISE EXCEPTION 'SOURCE_PROVENANCE_UNAVAILABLE' USING ERRCODE='42501'; END IF;
 context_body:=context_raw::jsonb;
 input_body:=convert_from(decode(context_body#>>'{input,canonicalHex}','hex'),'UTF8')::jsonb;
 SELECT g.goal_type INTO STRICT goal_type_value FROM public.user_goals g
  WHERE g.user_id=(context_body->>'accountId')::uuid
   AND g.goal_revision=(input_body#>>'{goalNutritionTarget,goalRevision}')::uuid;
 RETURN jsonb_build_object('contract','potok-generation-goal-preparation-source-v1',
  'contextRaw',context_raw,'goalType',goal_type_value)::text;
END
$function$;

CREATE FUNCTION potok_nutrition.read_admitted_generation_preparation_source_v1(request_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE result text;
BEGIN
 IF session_user<>'potok_generation_reader_v1' OR current_user<>'postgres' THEN
  RAISE EXCEPTION 'GENERATION_READER_IDENTITY_REQUIRED' USING ERRCODE='42501';
 END IF;
 IF request_id IS NULL THEN RAISE EXCEPTION 'INVALID_PREPARATION_LOOKUP' USING ERRCODE='22023'; END IF;
 PERFORM potok_nutrition.assert_generation_request_current_v2(request_id);
 SELECT jsonb_build_object('contract','potok-generation-preparation-context-source-v1',
    'requestOperationId',r.request_operation_id,'accountId',r.account_id,
    'input',jsonb_build_object('canonicalHex',encode(r.generation_input_canonical,'hex'),'generationInputDigest',encode(r.generation_input_digest,'hex')),
    'manifest',jsonb_build_object('canonicalHex',encode(m.canonical_bytes,'hex'),'storageSha256',encode(m.canonical_digest,'hex')),
    'preference',jsonb_build_object('canonicalHex',encode(p.canonical_bytes,'hex'),'storageSha256',encode(p.canonical_digest,'hex')),
    'safety',jsonb_build_object('canonicalHex',encode(s.canonical_bytes,'hex'),'storageSha256',encode(s.canonical_digest,'hex')),
    'validationEvidenceRaw',v.validation_evidence_raw,'policiesRaw',v.policies_raw)::text
 INTO result
  FROM potok_nutrition.adaptive_nutrition_generation_requests_v2 r
  CROSS JOIN LATERAL (SELECT convert_from(r.generation_input_canonical,'UTF8')::jsonb AS body) j
  JOIN potok_nutrition.generation_validation_inputs_v1 v ON v.request_operation_id=r.request_operation_id
    AND v.account_id=r.account_id AND v.generation_input_digest=r.generation_input_digest
  JOIN potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2 mh ON mh.singleton
    AND mh.current_manifest_revision=(j.body->>'candidateManifestRevision')::uuid
  JOIN potok_nutrition.adaptive_nutrition_candidate_manifests_v2 m ON m.manifest_revision=mh.current_manifest_revision AND m.publication_state='PUBLISHED'
  JOIN potok_nutrition.nutrition_authority_heads_v1 a ON a.account_id=r.account_id
    AND a.current_preference_revision=(j.body->>'preferenceRevision')::uuid AND a.current_safety_revision=(j.body->>'safetyRevision')::uuid
  JOIN potok_nutrition.nutrition_preference_snapshots_v1 p ON p.account_id=r.account_id AND p.revision_id=a.current_preference_revision
  JOIN potok_nutrition.nutrition_safety_snapshots_v1 s ON s.account_id=r.account_id AND s.revision_id=a.current_safety_revision
  JOIN potok_nutrition.adaptive_nutrition_generation_policy_head_v2 ph ON ph.singleton AND ph.publication_state='PUBLISHED'
    AND ph.target_policy_revision=(j.body#>>'{goalNutritionTarget,targetPolicyRevision}')::uuid
    AND ph.composition_policy_revision=(j.body->>'compositionPolicyRevision')::uuid
    AND ph.validation_policy_revision=(j.body->>'validationPolicyRevision')::uuid
    AND ph.optimization_policy_revision=(j.body->>'optimizationPolicyRevision')::uuid
    AND ph.generation_policy_revision=(j.body->>'generationPolicyRevision')::uuid
  JOIN public.user_premium_plan_selections selection ON selection.id=r.selection_id AND selection.user_id=r.account_id
  JOIN public.user_goals goal ON goal.user_id=r.account_id AND goal.goal_revision=selection.goal_revision
  JOIN potok_nutrition.generation_validation_receipt_bindings_v1 receipt ON receipt.receipt_ref=v.source_receipt_ref
    AND receipt.request_operation_id=r.request_operation_id AND receipt.account_id=r.account_id AND receipt.source_kind='INPUTS'
    AND receipt.proposal_raw_sha256 IS NULL AND receipt.source_storage_sha256=v.evidence_storage_sha256
    AND receipt.policies_storage_sha256=v.policies_storage_sha256
  WHERE r.request_operation_id=request_id AND r.status IN ('REQUESTED','GENERATING')
    AND r.account_id=(j.body->>'accountId')::uuid AND r.request_operation_id=(j.body#>>'{operation,requestId}')::uuid
    AND r.selection_id=(j.body#>>'{selection,selectionId}')::uuid
    AND selection.status='pending_generation' AND selection.plan_revision IS NULL
    AND selection.week_anchor::text=j.body->>'weekStartLocal' AND selection.timezone=j.body->>'timezone'
    AND selection.goal_revision=(j.body#>>'{goalNutritionTarget,goalRevision}')::uuid
    AND selection.origin_lineage->>'provisionOperationId'=j.body#>>'{selection,planSelectionRevision}'
    AND (j.body->>'entitlementEvidenceRevision')::uuid=(SELECT a.attestation_id FROM potok_control.access_attestations a
      WHERE a.account_id=r.account_id AND a.capability='premium' AND a.issued_at<=statement_timestamp()
      ORDER BY a.lineage_sequence DESC LIMIT 1)
    AND NOT EXISTS(SELECT FROM potok_nutrition.generation_validation_receipt_revocations_v1 x WHERE x.receipt_ref=receipt.receipt_ref);

 IF result IS NULL THEN RAISE EXCEPTION 'SOURCE_PROVENANCE_UNAVAILABLE' USING ERRCODE='42501'; END IF;
 RETURN result;
END
$function$;

CREATE FUNCTION potok_nutrition.read_admitted_generation_producer_source_v1(request_id uuid, kind text, input_sha bytea, meal_slot uuid, meal_sha bytea, evidence_sha bytea, policies_sha bytea)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE context jsonb; result text;
BEGIN
 IF session_user<>'potok_generation_reader_v1' OR current_user<>'postgres' THEN RAISE EXCEPTION 'GENERATION_READER_IDENTITY_REQUIRED' USING ERRCODE='42501'; END IF;
 IF request_id IS NULL OR kind NOT IN('METADATA','MEAL_WARNING') OR kind IS NULL
  OR NOT ((kind='METADATA' AND input_sha IS NOT NULL AND octet_length(input_sha)=32 AND meal_slot IS NULL AND meal_sha IS NULL AND evidence_sha IS NULL AND policies_sha IS NULL)
   OR(kind='MEAL_WARNING' AND input_sha IS NULL AND meal_slot IS NOT NULL AND meal_sha IS NOT NULL AND octet_length(meal_sha)=32
    AND evidence_sha IS NOT NULL AND octet_length(evidence_sha)=32 AND policies_sha IS NOT NULL AND octet_length(policies_sha)=32)) THEN
  RAISE EXCEPTION 'INVALID_GENERATION_PRODUCER_LOOKUP' USING ERRCODE='22023';
 END IF;
 context:=potok_nutrition.generation_producer_context_v1(request_id);
 SELECT jsonb_build_object('contract','potok-generation-producer-source-v1','requestOperationId',s.request_operation_id,'sourceKind',s.source_kind,
   'generationInputDigest',encode(s.generation_input_digest,'hex'),'validationEvidenceDigest',encode(s.validation_evidence_digest,'hex'),
   'validationPoliciesDigest',encode(s.validation_policies_digest,'hex'),'slotId',s.slot_id,'mealSnapshotDigest',encode(s.meal_snapshot_digest,'hex'),
   'payloadRaw',s.payload_raw,'storageSha256',encode(s.payload_storage_sha256,'hex'),'sourceRef',s.source_ref)::text
 INTO result FROM potok_nutrition.generation_preparation_sources_v1 s
 WHERE s.request_operation_id=request_id AND s.source_kind=kind AND s.account_id::text=context->>'accountId'
   AND encode(s.generation_input_digest,'hex')=context->>'generationInputDigest'
   AND encode(s.validation_evidence_digest,'hex')=context->>'validationEvidenceDigest' AND encode(s.validation_policies_digest,'hex')=context->>'validationPoliciesDigest'
   AND ((kind='METADATA' AND s.generation_input_digest=input_sha AND s.slot_id IS NULL AND s.meal_snapshot_digest IS NULL)
     OR(kind='MEAL_WARNING' AND s.slot_id=meal_slot AND s.meal_snapshot_digest=meal_sha AND s.validation_evidence_digest=evidence_sha AND s.validation_policies_digest=policies_sha))
   AND NOT EXISTS(SELECT FROM potok_nutrition.generation_preparation_source_revocations_v1 x WHERE x.source_ref=s.source_ref);
 RETURN result;
END
$function$;

CREATE FUNCTION potok_nutrition.read_admitted_generation_validation_source_v1(request_id uuid, proposal_sha bytea)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
BEGIN
 IF session_user<>'potok_generation_reader_v1' OR current_user<>'postgres' THEN
  RAISE EXCEPTION 'GENERATION_READER_IDENTITY_REQUIRED' USING ERRCODE='42501';
 END IF;
 IF request_id IS NULL OR proposal_sha IS NULL OR octet_length(proposal_sha)<>32 THEN
  RAISE EXCEPTION 'INVALID_VALIDATION_LOOKUP' USING ERRCODE='22023';
 END IF;
 -- Reuse the exact existing Premium/selection/Goal/authority/manifest/policy gate.
 -- It locks the request and common account gate; it does not create an attempt.
 PERFORM potok_nutrition.assert_generation_request_current_v2(request_id);
 -- Missing JSON lineage/identity must also fail closed: SQL IF comparisons with
 -- NULL alone do not establish equality. The existing gate holds these rows.
 IF NOT EXISTS(
  SELECT FROM potok_nutrition.adaptive_nutrition_generation_requests_v2 r
  CROSS JOIN LATERAL (SELECT convert_from(r.generation_input_canonical,'UTF8')::jsonb AS body) j
  JOIN public.user_premium_plan_selections s ON s.id=r.selection_id AND s.user_id=r.account_id
  JOIN public.user_goals g ON g.user_id=r.account_id AND g.goal_revision=s.goal_revision
  WHERE r.request_operation_id=request_id AND r.status IN('REQUESTED','GENERATING')
   AND r.account_id=(j.body->>'accountId')::uuid AND r.request_operation_id=(j.body#>>'{operation,requestId}')::uuid
   AND r.selection_id=(j.body#>>'{selection,selectionId}')::uuid
   AND s.status='pending_generation' AND s.plan_revision IS NULL
   AND s.week_anchor::text=j.body->>'weekStartLocal' AND s.timezone=j.body->>'timezone'
   AND s.goal_revision=(j.body#>>'{goalNutritionTarget,goalRevision}')::uuid
   AND s.origin_lineage->>'provisionOperationId'=j.body#>>'{selection,planSelectionRevision}'
   AND (j.body->>'entitlementEvidenceRevision')::uuid=(SELECT a.attestation_id FROM potok_control.access_attestations a
     WHERE a.account_id=r.account_id AND a.capability='premium' AND a.issued_at<=statement_timestamp()
     ORDER BY a.lineage_sequence DESC LIMIT 1)
 ) THEN RAISE EXCEPTION 'GENERATION_REQUEST_STALE_SELECTION' USING ERRCODE='40001'; END IF;
 IF NOT EXISTS(
  SELECT FROM potok_nutrition.adaptive_nutrition_generation_requests_v2 r
  JOIN potok_nutrition.generation_validation_inputs_v1 v ON v.request_operation_id=r.request_operation_id AND v.account_id=r.account_id
  JOIN potok_nutrition.generation_validation_warnings_v1 w ON w.request_operation_id=r.request_operation_id AND w.proposal_raw_sha256=proposal_sha
  JOIN potok_nutrition.generation_validation_receipt_bindings_v1 vi ON vi.receipt_ref=v.source_receipt_ref
    AND vi.source_kind='INPUTS' AND vi.request_operation_id=r.request_operation_id AND vi.account_id=r.account_id
    AND vi.source_storage_sha256=v.evidence_storage_sha256 AND vi.policies_storage_sha256=v.policies_storage_sha256
  JOIN potok_nutrition.generation_validation_receipt_bindings_v1 wi ON wi.receipt_ref=w.source_receipt_ref
    AND wi.source_kind='WARNINGS' AND wi.request_operation_id=r.request_operation_id AND wi.account_id=r.account_id
    AND wi.proposal_raw_sha256=w.proposal_raw_sha256 AND wi.source_storage_sha256=w.warning_storage_sha256
  WHERE r.request_operation_id=request_id
    AND NOT EXISTS(SELECT FROM potok_nutrition.generation_validation_receipt_revocations_v1 x WHERE x.receipt_ref IN(vi.receipt_ref,wi.receipt_ref))
 ) THEN RAISE EXCEPTION 'SOURCE_PROVENANCE_UNAVAILABLE' USING ERRCODE='42501'; END IF;
 RETURN potok_nutrition.read_generation_validation_source_v1(request_id,proposal_sha);
END
$function$;

CREATE FUNCTION potok_nutrition.read_generation_validation_source_v1(request_id uuid, proposal_sha bytea)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE result text;
BEGIN
  IF current_user<>'postgres' THEN
    RAISE EXCEPTION 'PROTECTED_VALIDATION_READER_NOT_BOUND' USING ERRCODE='42501';
  END IF;
  IF request_id IS NULL OR proposal_sha IS NULL OR octet_length(proposal_sha)<>32 THEN
    RAISE EXCEPTION 'INVALID_VALIDATION_LOOKUP' USING ERRCODE='22023';
  END IF;
  SELECT jsonb_build_object('contract','potok-generation-validation-source-v1',
    'requestOperationId',r.request_operation_id,'accountId',r.account_id,
    'evaluatedPlanRawSha256',encode(w.proposal_raw_sha256,'hex'),
    'input',jsonb_build_object('canonicalHex',encode(r.generation_input_canonical,'hex'),'generationInputDigest',encode(r.generation_input_digest,'hex')),
    'manifest',jsonb_build_object('canonicalHex',encode(m.canonical_bytes,'hex'),'storageSha256',encode(m.canonical_digest,'hex')),
    'preference',jsonb_build_object('canonicalHex',encode(p.canonical_bytes,'hex'),'storageSha256',encode(p.canonical_digest,'hex')),
    'safety',jsonb_build_object('canonicalHex',encode(s.canonical_bytes,'hex'),'storageSha256',encode(s.canonical_digest,'hex')),
    'validationEvidenceRaw',v.validation_evidence_raw,'policiesRaw',v.policies_raw,'warningEvidenceRaw',w.warning_evidence_raw)::text
  INTO result
  FROM potok_nutrition.adaptive_nutrition_generation_requests_v2 r
  CROSS JOIN LATERAL (SELECT convert_from(r.generation_input_canonical,'UTF8')::jsonb AS body) j
  JOIN potok_nutrition.generation_validation_inputs_v1 v ON v.request_operation_id=r.request_operation_id
    AND v.account_id=r.account_id AND v.generation_input_digest=r.generation_input_digest
  JOIN potok_nutrition.generation_validation_warnings_v1 w ON w.request_operation_id=r.request_operation_id AND w.proposal_raw_sha256=proposal_sha
  JOIN potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2 mh ON mh.singleton
    AND mh.current_manifest_revision=(j.body->>'candidateManifestRevision')::uuid
  JOIN potok_nutrition.adaptive_nutrition_candidate_manifests_v2 m ON m.manifest_revision=mh.current_manifest_revision AND m.publication_state='PUBLISHED'
  JOIN potok_nutrition.nutrition_authority_heads_v1 a ON a.account_id=r.account_id
    AND a.current_preference_revision=(j.body->>'preferenceRevision')::uuid AND a.current_safety_revision=(j.body->>'safetyRevision')::uuid
  JOIN potok_nutrition.nutrition_preference_snapshots_v1 p ON p.account_id=r.account_id AND p.revision_id=a.current_preference_revision
  JOIN potok_nutrition.nutrition_safety_snapshots_v1 s ON s.account_id=r.account_id AND s.revision_id=a.current_safety_revision
  JOIN potok_nutrition.adaptive_nutrition_generation_policy_head_v2 ph ON ph.singleton AND ph.publication_state='PUBLISHED'
    AND ph.target_policy_revision=(j.body#>>'{goalNutritionTarget,targetPolicyRevision}')::uuid
    AND ph.composition_policy_revision=(j.body->>'compositionPolicyRevision')::uuid
    AND ph.validation_policy_revision=(j.body->>'validationPolicyRevision')::uuid
    AND ph.optimization_policy_revision=(j.body->>'optimizationPolicyRevision')::uuid
    AND ph.generation_policy_revision=(j.body->>'generationPolicyRevision')::uuid
  WHERE r.request_operation_id=request_id AND r.status IN ('REQUESTED','GENERATING');
  RETURN result;
END
$function$;

CREATE FUNCTION potok_nutrition.validation_store_immutable_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
BEGIN RAISE EXCEPTION 'VALIDATION_HISTORY_IMMUTABLE' USING ERRCODE='42501'; END
$function$;

CREATE FUNCTION potok_nutrition.validation_store_insert_binding_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE request_record record; input_record record;
BEGIN
  -- Serialize inserts against request status changes; not an Auth/closure fence.
  SELECT account_id,generation_input_digest,status INTO STRICT request_record
    FROM potok_nutrition.adaptive_nutrition_generation_requests_v2
    WHERE request_operation_id=NEW.request_operation_id FOR SHARE;
  IF request_record.status NOT IN ('REQUESTED','GENERATING') THEN
    RAISE EXCEPTION 'VALIDATION_REQUEST_BINDING_MISMATCH' USING ERRCODE='23514';
  END IF;
  IF TG_TABLE_NAME='generation_validation_inputs_v1' THEN
    IF request_record.account_id<>NEW.account_id OR request_record.generation_input_digest<>NEW.generation_input_digest THEN
      RAISE EXCEPTION 'VALIDATION_REQUEST_BINDING_MISMATCH' USING ERRCODE='23514';
    END IF;
  ELSE
    SELECT account_id,generation_input_digest,validation_evidence_raw,policies_raw INTO STRICT input_record
      FROM potok_nutrition.generation_validation_inputs_v1 WHERE request_operation_id=NEW.request_operation_id;
    IF input_record.account_id<>request_record.account_id OR input_record.generation_input_digest<>request_record.generation_input_digest
       OR NOT COALESCE(NEW.warning_evidence_raw::jsonb->>'validationEvidenceDigest'=input_record.validation_evidence_raw::jsonb->>'digest',false)
       OR NOT COALESCE(NEW.warning_evidence_raw::jsonb->>'validationPoliciesDigest'=input_record.policies_raw::jsonb->>'digest',false) THEN
      RAISE EXCEPTION 'VALIDATION_WARNING_BINDING_MISMATCH' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END
$function$;
REVOKE ALL ON FUNCTION potok_nutrition.assert_generation_source_current_v1(uuid,bytea) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION potok_nutrition.generation_producer_context_v1(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION potok_nutrition.guard_generation_producer_revocation_v1() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION potok_nutrition.guard_generation_producer_source_v1() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION potok_nutrition.guard_generation_receipt_insert_v1() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION potok_nutrition.guard_generation_receipt_revocation_v1() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION potok_nutrition.read_admitted_generation_goal_preparation_source_v1(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION potok_nutrition.read_admitted_generation_preparation_source_v1(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION potok_nutrition.read_admitted_generation_producer_source_v1(uuid,text,bytea,uuid,bytea,bytea,bytea) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION potok_nutrition.read_admitted_generation_validation_source_v1(uuid,bytea) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION potok_nutrition.read_generation_validation_source_v1(uuid,bytea) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION potok_nutrition.validation_store_immutable_v1() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION potok_nutrition.validation_store_insert_binding_v1() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION potok_nutrition.validation_store_json_has_duplicates_v1(json) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION potok_nutrition.read_admitted_generation_goal_preparation_source_v1(uuid) TO potok_generation_reader_v1;
GRANT EXECUTE ON FUNCTION potok_nutrition.read_admitted_generation_preparation_source_v1(uuid) TO potok_generation_reader_v1;
GRANT EXECUTE ON FUNCTION potok_nutrition.read_admitted_generation_producer_source_v1(uuid,text,bytea,uuid,bytea,bytea,bytea) TO potok_generation_reader_v1;
GRANT EXECUTE ON FUNCTION potok_nutrition.read_admitted_generation_validation_source_v1(uuid,bytea) TO potok_generation_reader_v1;
GRANT EXECUTE ON FUNCTION potok_nutrition.load_generation_request_v2(uuid) TO potok_generation_gateway_v1;
GRANT EXECUTE ON FUNCTION potok_nutrition.record_generated_week_gateway_v2(uuid,bytea) TO potok_generation_gateway_v1;
GRANT EXECUTE ON FUNCTION potok_nutrition.activate_generated_week_gateway_v2(uuid) TO potok_generation_gateway_v1;
CREATE TRIGGER preparation_revocation_immutable BEFORE DELETE OR UPDATE ON potok_nutrition.generation_preparation_source_revocations_v1 FOR EACH ROW EXECUTE FUNCTION potok_nutrition.validation_store_immutable_v1();
CREATE TRIGGER preparation_revocation_insert BEFORE INSERT ON potok_nutrition.generation_preparation_source_revocations_v1 FOR EACH ROW EXECUTE FUNCTION potok_nutrition.guard_generation_producer_revocation_v1();
CREATE TRIGGER preparation_revocation_no_truncate BEFORE TRUNCATE ON potok_nutrition.generation_preparation_source_revocations_v1 FOR EACH STATEMENT EXECUTE FUNCTION potok_nutrition.validation_store_immutable_v1();
CREATE TRIGGER preparation_source_immutable BEFORE DELETE OR UPDATE ON potok_nutrition.generation_preparation_sources_v1 FOR EACH ROW EXECUTE FUNCTION potok_nutrition.validation_store_immutable_v1();
CREATE TRIGGER preparation_source_insert BEFORE INSERT ON potok_nutrition.generation_preparation_sources_v1 FOR EACH ROW EXECUTE FUNCTION potok_nutrition.guard_generation_producer_source_v1();
CREATE TRIGGER preparation_source_no_truncate BEFORE TRUNCATE ON potok_nutrition.generation_preparation_sources_v1 FOR EACH STATEMENT EXECUTE FUNCTION potok_nutrition.validation_store_immutable_v1();
CREATE TRIGGER validation_inputs_bind BEFORE INSERT ON potok_nutrition.generation_validation_inputs_v1 FOR EACH ROW EXECUTE FUNCTION potok_nutrition.validation_store_insert_binding_v1();
CREATE TRIGGER validation_inputs_immutable BEFORE DELETE OR UPDATE ON potok_nutrition.generation_validation_inputs_v1 FOR EACH ROW EXECUTE FUNCTION potok_nutrition.validation_store_immutable_v1();
CREATE TRIGGER validation_inputs_no_truncate BEFORE TRUNCATE ON potok_nutrition.generation_validation_inputs_v1 FOR EACH STATEMENT EXECUTE FUNCTION potok_nutrition.validation_store_immutable_v1();
CREATE TRIGGER receipt_binding_immutable BEFORE DELETE OR UPDATE ON potok_nutrition.generation_validation_receipt_bindings_v1 FOR EACH ROW EXECUTE FUNCTION potok_nutrition.validation_store_immutable_v1();
CREATE TRIGGER receipt_binding_insert BEFORE INSERT ON potok_nutrition.generation_validation_receipt_bindings_v1 FOR EACH ROW EXECUTE FUNCTION potok_nutrition.guard_generation_receipt_insert_v1();
CREATE TRIGGER receipt_binding_no_truncate BEFORE TRUNCATE ON potok_nutrition.generation_validation_receipt_bindings_v1 FOR EACH STATEMENT EXECUTE FUNCTION potok_nutrition.validation_store_immutable_v1();
CREATE TRIGGER receipt_revocation_immutable BEFORE DELETE OR UPDATE ON potok_nutrition.generation_validation_receipt_revocations_v1 FOR EACH ROW EXECUTE FUNCTION potok_nutrition.validation_store_immutable_v1();
CREATE TRIGGER receipt_revocation_insert BEFORE INSERT ON potok_nutrition.generation_validation_receipt_revocations_v1 FOR EACH ROW EXECUTE FUNCTION potok_nutrition.guard_generation_receipt_revocation_v1();
CREATE TRIGGER receipt_revocation_no_truncate BEFORE TRUNCATE ON potok_nutrition.generation_validation_receipt_revocations_v1 FOR EACH STATEMENT EXECUTE FUNCTION potok_nutrition.validation_store_immutable_v1();
CREATE TRIGGER validation_warnings_bind BEFORE INSERT ON potok_nutrition.generation_validation_warnings_v1 FOR EACH ROW EXECUTE FUNCTION potok_nutrition.validation_store_insert_binding_v1();
CREATE TRIGGER validation_warnings_immutable BEFORE DELETE OR UPDATE ON potok_nutrition.generation_validation_warnings_v1 FOR EACH ROW EXECUTE FUNCTION potok_nutrition.validation_store_immutable_v1();
CREATE TRIGGER validation_warnings_no_truncate BEFORE TRUNCATE ON potok_nutrition.generation_validation_warnings_v1 FOR EACH STATEMENT EXECUTE FUNCTION potok_nutrition.validation_store_immutable_v1();
COMMIT;
