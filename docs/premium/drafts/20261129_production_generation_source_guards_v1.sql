-- Proposed Production source-currentness and saved-restriction binding.
-- Only after worker-source migration. No user data migration or activation.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
DO $preflight$ DECLARE actual text; BEGIN
 IF session_user <> 'postgres' OR current_user <> 'postgres' THEN RAISE EXCEPTION 'POSTGRES_REQUIRED'; END IF;
 IF to_regprocedure('potok_nutrition.assert_generation_source_current_v1(uuid,bytea)') IS NULL THEN RAISE EXCEPTION 'WORKER_SOURCE_MISSING'; END IF;
 SELECT md5(p.prosrc) INTO actual FROM pg_proc p WHERE p.oid=to_regprocedure('potok_nutrition.record_generated_week_gateway_v2(uuid,bytea)');
 IF actual IS DISTINCT FROM 'bc354a26e7b84becdc7711f39f646a9d' THEN RAISE EXCEPTION 'FUNCTION_DRIFT: record_generated_week_gateway_v2'; END IF;
 SELECT md5(p.prosrc) INTO actual FROM pg_proc p WHERE p.oid=to_regprocedure('potok_nutrition.activate_generated_week_gateway_v2(uuid)');
 IF actual IS DISTINCT FROM '6e9cf35c74c3c301b4ad86e3425ca05a' THEN RAISE EXCEPTION 'FUNCTION_DRIFT: activate_generated_week_gateway_v2'; END IF;
 SELECT md5(p.prosrc) INTO actual FROM pg_proc p WHERE p.oid=to_regprocedure('public.adaptive_nutrition_read_graph_v2(uuid,uuid,text)');
 IF actual IS DISTINCT FROM '5ba06a9f830157f70f406f78f7e63a76' THEN RAISE EXCEPTION 'FUNCTION_DRIFT: adaptive_nutrition_read_graph_v2'; END IF;
END $preflight$;

CREATE OR REPLACE FUNCTION potok_nutrition.record_generated_week_gateway_v2(p_request_operation_id uuid, p_generated_week_plan_canonical bytea)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  v_state potok_nutrition.adaptive_nutrition_generation_requests_v2%ROWTYPE;
  v_receipt jsonb;
  v_generated_operation_id uuid;
  v_result jsonb;
BEGIN
  SELECT * INTO STRICT v_state FROM potok_nutrition.adaptive_nutrition_generation_requests_v2 r
   WHERE r.request_operation_id=p_request_operation_id FOR UPDATE;
  IF v_state.status IN ('GENERATED','ACTIVATING','ACTIVE') THEN
    RETURN potok_nutrition.generation_request_status_json_v2(
      v_state.request_operation_id,v_state.status,v_state.reason_code);
  END IF;
  IF v_state.status NOT IN ('GENERATING','UNKNOWN_RETRYABLE')
     OR p_generated_week_plan_canonical IS NULL THEN
    RAISE EXCEPTION 'generation request is not recordable' USING ERRCODE='40001';
  END IF;
  BEGIN
    PERFORM potok_nutrition.assert_generation_source_current_v1(p_request_operation_id,p_generated_week_plan_canonical);
    v_receipt:=potok_nutrition.record_generated_week_v2(
      v_state.account_id,v_state.selection_id,v_state.record_idempotency_key,
      v_state.generation_input_canonical,p_generated_week_plan_canonical);
    IF v_receipt->>'outcome'<>'accepted' OR v_receipt->>'operation_id' IS NULL THEN
      UPDATE potok_nutrition.adaptive_nutrition_generation_requests_v2
         SET status='UNKNOWN_RETRYABLE',reason_code='GENERATION_RESULT_UNKNOWN'
       WHERE request_operation_id=p_request_operation_id;
      RETURN potok_nutrition.generation_request_status_json_v2(
        p_request_operation_id,'UNKNOWN_RETRYABLE','GENERATION_RESULT_UNKNOWN');
    END IF;
    v_generated_operation_id:=(v_receipt->>'operation_id')::uuid;
  EXCEPTION WHEN serialization_failure THEN
    RETURN potok_nutrition.settle_generation_request_failure_v2(
      p_request_operation_id,'CONFLICT',SQLERRM);
  WHEN invalid_parameter_value OR data_exception THEN
    RETURN potok_nutrition.settle_generation_request_failure_v2(
      p_request_operation_id,'REJECTED',SQLERRM);
  WHEN insufficient_privilege THEN
    RETURN potok_nutrition.settle_generation_request_failure_v2(
      p_request_operation_id,'REJECTED',SQLERRM);
  END;
  v_result:=potok_nutrition.generation_request_status_json_v2(
    p_request_operation_id,'GENERATED',NULL);
  UPDATE public.adaptive_nutrition_operations
     SET outcome='accepted',result_references=pg_catalog.jsonb_build_object(
           'request_operation_id',p_request_operation_id,
           'generated_operation_id',v_generated_operation_id),
         committed_at=pg_catalog.statement_timestamp()
   WHERE user_id=v_state.account_id AND operation_id=v_state.attempt_operation_id
     AND outcome='in_progress';
  UPDATE potok_nutrition.adaptive_nutrition_generation_requests_v2
     SET status='GENERATED',reason_code=NULL,generated_operation_id=v_generated_operation_id
   WHERE request_operation_id=p_request_operation_id;
  RETURN v_result;
END
$function$;

CREATE OR REPLACE FUNCTION potok_nutrition.activate_generated_week_gateway_v2(p_request_operation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  v_state potok_nutrition.adaptive_nutrition_generation_requests_v2%ROWTYPE;
  v_receipt jsonb;
  v_activation_operation_id uuid;
  v_result jsonb;
BEGIN
  SELECT * INTO STRICT v_state FROM potok_nutrition.adaptive_nutrition_generation_requests_v2 r
   WHERE r.request_operation_id=p_request_operation_id FOR UPDATE;
  IF v_state.status='ACTIVE' THEN
    RETURN potok_nutrition.generation_request_status_json_v2(
      v_state.request_operation_id,'ACTIVE',NULL);
  END IF;
  IF v_state.status NOT IN ('GENERATED','ACTIVATING')
     OR v_state.generated_operation_id IS NULL THEN
    RAISE EXCEPTION 'generation request is not activatable' USING ERRCODE='40001';
  END IF;
  BEGIN
    PERFORM potok_nutrition.assert_generation_source_current_v1(p_request_operation_id,(SELECT o.result_canonical FROM public.adaptive_nutrition_operations o WHERE o.operation_id=v_state.generated_operation_id AND o.user_id=v_state.account_id AND o.selection_id=v_state.selection_id AND o.action_type='PLAN_GENERATED_V2' AND o.outcome='accepted' AND o.canonical_request=v_state.generation_input_canonical AND o.result_digest=extensions.digest(o.result_canonical,'sha256')));
    UPDATE potok_nutrition.adaptive_nutrition_generation_requests_v2
       SET status='ACTIVATING',reason_code=NULL
     WHERE request_operation_id=p_request_operation_id;
    v_receipt:=potok_nutrition.activate_generated_week_v2(
      v_state.generated_operation_id,v_state.activation_idempotency_key,NULL);
    IF v_receipt->>'outcome'<>'accepted' OR v_receipt->>'operation_id' IS NULL THEN
      UPDATE potok_nutrition.adaptive_nutrition_generation_requests_v2
         SET status='UNKNOWN_RETRYABLE',reason_code='ACTIVATION_RESULT_UNKNOWN'
       WHERE request_operation_id=p_request_operation_id;
      RETURN potok_nutrition.generation_request_status_json_v2(
        p_request_operation_id,'UNKNOWN_RETRYABLE','ACTIVATION_RESULT_UNKNOWN');
    END IF;
    v_activation_operation_id:=(v_receipt->>'operation_id')::uuid;
  EXCEPTION WHEN serialization_failure THEN
    RETURN potok_nutrition.settle_generation_request_failure_v2(
      p_request_operation_id,'CONFLICT',SQLERRM);
  WHEN insufficient_privilege THEN
    RETURN potok_nutrition.settle_generation_request_failure_v2(
      p_request_operation_id,'REJECTED',SQLERRM);
  END;
  v_result:=potok_nutrition.generation_request_status_json_v2(
    p_request_operation_id,'ACTIVE',NULL);
  UPDATE potok_nutrition.adaptive_nutrition_generation_requests_v2
     SET status='ACTIVE',reason_code=NULL,activation_operation_id=v_activation_operation_id
   WHERE request_operation_id=p_request_operation_id;
  UPDATE public.adaptive_nutrition_operations
     SET outcome='accepted',result_references=pg_catalog.jsonb_build_object(
           'request_operation_id',p_request_operation_id,
           'activation_operation_id',v_activation_operation_id,
           'selection_id',v_state.selection_id,
           'plan_revision',v_state.proposed_plan_revision),
         committed_at=pg_catalog.statement_timestamp()
   WHERE user_id=v_state.account_id AND operation_id=p_request_operation_id
     AND outcome='in_progress';
  RETURN v_result;
END
$function$;

CREATE OR REPLACE FUNCTION public.adaptive_nutrition_read_graph_v2(p_selection_id uuid, p_plan_revision uuid DEFAULT NULL::uuid, p_graph_digest_hex text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE v_actor uuid:=auth.uid(); v_selection public.user_premium_plan_selections%ROWTYPE;
  v_graph public.adaptive_nutrition_graph_revisions%ROWTYPE;
BEGIN
  IF v_actor IS NULL THEN RETURN pg_catalog.jsonb_build_object('kind','denied'); END IF;
  SELECT * INTO v_selection FROM public.user_premium_plan_selections
   WHERE user_id=v_actor AND id=p_selection_id;
  IF NOT FOUND THEN RETURN pg_catalog.jsonb_build_object('kind','not_found'); END IF;
  IF p_plan_revision IS NULL AND p_graph_digest_hex IS NULL THEN
    IF NOT potok_control.is_effective_entitlement_v2(v_actor,'premium',pg_catalog.statement_timestamp()) THEN
      RETURN pg_catalog.jsonb_build_object('kind','denied','reason','verified_premium_required');
    END IF;
    IF v_selection.status <> 'active' OR v_selection.plan_revision IS NULL THEN
      RETURN pg_catalog.jsonb_build_object('kind','no_active_plan');
    END IF;
    SELECT * INTO v_graph FROM public.adaptive_nutrition_graph_revisions
     WHERE user_id=v_actor AND selection_id=p_selection_id AND plan_revision=v_selection.plan_revision
       AND graph_contract='adaptive_nutrition_graph_v2' AND graph_contract_version=2;
  ELSE
    SELECT * INTO v_graph FROM public.adaptive_nutrition_graph_revisions
     WHERE user_id=v_actor AND selection_id=p_selection_id
       AND graph_contract='adaptive_nutrition_graph_v2' AND graph_contract_version=2
       AND (p_plan_revision IS NULL OR plan_revision=p_plan_revision)
       AND (p_graph_digest_hex IS NULL OR content_digest=pg_catalog.decode(p_graph_digest_hex,'hex'));
  END IF;
  IF NOT FOUND THEN RETURN pg_catalog.jsonb_build_object('kind','not_found'); END IF;
  IF p_plan_revision IS NULL AND p_graph_digest_hex IS NULL
     AND v_graph.generation_operation_id IS NOT NULL
     AND NOT EXISTS (
       SELECT FROM potok_nutrition.nutrition_authority_heads_v1 h
       JOIN potok_nutrition.nutrition_preference_snapshots_v1 p
         ON p.account_id=h.account_id AND p.revision_id=h.current_preference_revision
       JOIN potok_nutrition.nutrition_safety_snapshots_v1 s
         ON s.account_id=h.account_id AND s.revision_id=h.current_safety_revision
       WHERE h.account_id=v_actor AND p.dietary_pattern='UNSPECIFIED'
         AND cardinality(p.excluded_meal_types)=0 AND cardinality(p.excluded_ingredient_ids)=0
         AND cardinality(p.excluded_recipe_ids)=0 AND cardinality(s.declared_allergen_codes)=0
         AND cardinality(s.declared_intolerance_codes)=0 AND cardinality(s.dietary_hard_exclusion_codes)=0
     ) THEN
    RETURN pg_catalog.jsonb_build_object('kind','no_active_plan');
  END IF;
  RETURN pg_catalog.jsonb_build_object('kind','ready','selection_id',v_graph.selection_id,
    'plan_revision',v_graph.plan_revision,'graph_contract',v_graph.graph_contract,
    'graph_contract_version',v_graph.graph_contract_version,
    'graph_digest_hex',pg_catalog.encode(v_graph.content_digest,'hex'),'graph',v_graph.graph_snapshot);
END
$function$;
COMMIT;
