-- STAGING DRAFT ONLY. No deployment, no catalog/policy activation, no existing data migration.
-- Owner decisions 2026-11-11 and 2026-11-16: +/-50 kcal, +/-10% protein/fat,
-- +/-15% carbs independently for EVERY day; keep already confirmed Free goal.
-- The target policy UUID below identifies that exact decision, NOT publication.
-- Existing authority head must be separately reviewed and published; without it generation remains blocked.
BEGIN;
DO $preflight$
BEGIN
 IF SESSION_USER <> 'postgres' OR CURRENT_USER <> 'postgres'
    OR to_regprocedure('public.adaptive_nutrition_request_generation_v2(text,uuid)') IS NULL
    OR pg_catalog.md5(pg_get_functiondef('public.adaptive_nutrition_request_generation_v2(text,uuid)'::regprocedure))
       <> 'a75102ee9331dabcff785ea068f9381f'
    OR to_regprocedure('potok_nutrition.prepare_confirmed_goal_target_v1(uuid,uuid,uuid)') IS NOT NULL
    OR to_regprocedure('potok_nutrition.publish_candidate_manifest_v2(bytea,uuid,uuid,uuid)') IS NULL
    OR pg_catalog.md5(pg_get_functiondef('potok_nutrition.publish_candidate_manifest_v2(bytea,uuid,uuid,uuid)'::regprocedure))
       <> '181a35f43a9f0f718e921c93ea84eca3'
 THEN RAISE EXCEPTION 'Staging request definition changed; review before applying'; END IF;
END
$preflight$;

CREATE FUNCTION potok_nutrition.prepare_confirmed_goal_target_v1(
  p_account_id uuid, p_goal_revision uuid, p_target_policy_revision uuid
) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog
AS $function$
DECLARE
 v_goal public.user_goals%ROWTYPE;
 v_existing potok_nutrition.adaptive_nutrition_goal_targets_v1%ROWTYPE;
 v_target jsonb;
 v_bytes bytea;
 v_digest bytea;
 v_axis jsonb;
 v_value numeric;
 v_tolerance numeric;
 v_min numeric;
 v_max numeric;
 v_name text;
BEGIN
 -- Only the existing PostgreSQL-owned verified request boundary may invoke this helper.
 IF CURRENT_USER <> 'postgres' OR auth.uid() IS NULL
    OR auth.uid() IS DISTINCT FROM p_account_id OR p_goal_revision IS NULL
    OR NOT potok_control.is_effective_entitlement_v2(p_account_id,'premium',pg_catalog.statement_timestamp())
 THEN RAISE EXCEPTION 'VERIFIED_PREMIUM_REQUIRED' USING ERRCODE='42501'; END IF;
 -- No policy revision is inferred from arbitrary mutable data or client input.
 IF p_target_policy_revision IS DISTINCT FROM '55b89e33-34dc-5ba9-a356-939de8f1b120'::uuid THEN
   RAISE EXCEPTION 'GENERATOR_NOT_READY' USING ERRCODE='PT503';
 END IF;
 PERFORM 1 FROM potok_nutrition.adaptive_nutrition_generation_policy_head_v2 p
   WHERE p.singleton AND p.publication_state='PUBLISHED'
     AND p.target_policy_revision=p_target_policy_revision FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'GENERATOR_NOT_READY' USING ERRCODE='PT503'; END IF;
 SELECT * INTO v_goal FROM public.user_goals g
    WHERE g.user_id=p_account_id AND g.goal_revision=p_goal_revision FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'GOAL_NUTRITION_TARGET_STALE' USING ERRCODE='PT409'; END IF;
 -- Only the three currently implemented Free goals are supported. Match the existing
 -- whole-gram energy consistency check (+/-2 kcal). Do not fix, round or overwrite goals.
 -- A provisional Staging safety hold refuses a band extending below the existing
 -- automatic recommendation floor (1000); no new clinical policy or target is activated.
 IF v_goal.goal_type IS NULL OR v_goal.goal_type NOT IN
      ('Похудение','weight-loss','Поддержка формы','maintain','Набор массы','gain')
    OR v_goal.age IS NULL OR v_goal.age NOT BETWEEN 18 AND 100
    OR v_goal.calories IS NULL OR v_goal.calories::numeric - 50 < 1000
    OR v_goal.protein IS NULL OR v_goal.fat IS NULL OR v_goal.carbs IS NULL
    OR v_goal.protein::text IN ('NaN','Infinity','-Infinity')
    OR v_goal.fat::text IN ('NaN','Infinity','-Infinity')
    OR v_goal.carbs::text IN ('NaN','Infinity','-Infinity')
    OR least(v_goal.protein,v_goal.fat,v_goal.carbs) < 0
    OR v_goal.protein <> trunc(v_goal.protein) OR v_goal.fat <> trunc(v_goal.fat)
    OR v_goal.carbs <> trunc(v_goal.carbs)
    OR abs(v_goal.calories::numeric - 4*v_goal.protein - 9*v_goal.fat - 4*v_goal.carbs) > 2
 THEN RAISE EXCEPTION 'GOAL_NUTRITION_TARGET_REVIEW_REQUIRED' USING ERRCODE='PT422'; END IF;
 v_target:=jsonb_build_object('contract','potok-adaptive-goal-nutrition-target-v1',
   'goalRevision',p_goal_revision,'targetPolicyRevision',p_target_policy_revision,'fiber',NULL);
 FOR v_name,v_value,v_tolerance IN
   SELECT * FROM (VALUES
     ('calories',v_goal.calories::numeric,50::numeric),
     ('protein',v_goal.protein,v_goal.protein*0.10::numeric),
     ('fat',v_goal.fat,v_goal.fat*0.10::numeric),
     ('carbs',v_goal.carbs,v_goal.carbs*0.15::numeric)
   ) AS axes(name,value,tolerance)
 LOOP
   -- Directed quantization to engine precision: never expand hard bounds.
   v_min:=ceil((v_value-v_tolerance)*1000)/1000;
   v_max:=floor((v_value+v_tolerance)*1000)/1000;
   IF v_value<>trunc(v_value,3) OR v_min<0 OR v_min>v_value OR v_max<v_value
     OR v_max>999999999.999 THEN
     RAISE EXCEPTION 'GOAL_NUTRITION_TARGET_REVIEW_REQUIRED' USING ERRCODE='PT422';
   END IF;
   v_axis:=jsonb_build_object('target', trunc(v_value,3)::text,
     'min',trunc(v_min,3)::text,'max',trunc(v_max,3)::text);
   v_target:=v_target||jsonb_build_object(v_name,v_axis);
 END LOOP;
 v_bytes:=convert_to(potok_nutrition.canonical_jsonb_text_v1(v_target),'UTF8');
 v_digest:=extensions.digest(v_bytes,'sha256');
 INSERT INTO potok_nutrition.adaptive_nutrition_goal_targets_v1
   (account_id,goal_revision,target_policy_revision,canonical_bytes,canonical_snapshot,canonical_digest,evidence_ref)
 VALUES(p_account_id,p_goal_revision,p_target_policy_revision,v_bytes,v_target,v_digest,
   'POTOK_GOAL_ENGINE_NUTRITION_DECISIONS_2026-11-11;POTOK_MASTER_PRODUCT_DECISIONS_2026-11-16;v1')
 ON CONFLICT(account_id,goal_revision,target_policy_revision) DO NOTHING;
 SELECT * INTO STRICT v_existing FROM potok_nutrition.adaptive_nutrition_goal_targets_v1 t
 WHERE t.account_id=p_account_id AND t.goal_revision=p_goal_revision
   AND t.target_policy_revision=p_target_policy_revision FOR SHARE;
 IF v_existing.canonical_bytes IS DISTINCT FROM v_bytes
    OR v_existing.canonical_snapshot IS DISTINCT FROM v_target
    OR v_existing.canonical_digest IS DISTINCT FROM v_digest
 THEN RAISE EXCEPTION 'GOAL_NUTRITION_TARGET_INVALID' USING ERRCODE='40001'; END IF;
END
$function$;
REVOKE ALL ON FUNCTION potok_nutrition.prepare_confirmed_goal_target_v1(uuid,uuid,uuid)
 FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.adaptive_nutrition_request_generation_v2(p_protocol_version text, p_idempotency_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  v_actor uuid:=auth.uid();
  v_request jsonb;
  v_request_canonical bytea;
  v_existing public.adaptive_nutrition_operations%ROWTYPE;
  v_state potok_nutrition.adaptive_nutrition_generation_requests_v2%ROWTYPE;
  v_selection public.user_premium_plan_selections%ROWTYPE;
  v_goal public.user_goals%ROWTYPE;
  v_authority potok_nutrition.nutrition_authority_heads_v1%ROWTYPE;
  v_manifest potok_nutrition.adaptive_nutrition_candidate_manifests_v2%ROWTYPE;
  v_manifest_head potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2%ROWTYPE;
  v_policy potok_nutrition.adaptive_nutrition_generation_policy_head_v2%ROWTYPE;
  v_goal_target potok_nutrition.adaptive_nutrition_goal_targets_v1%ROWTYPE;
  v_entitlement_revision uuid;
  v_request_operation_id uuid:=pg_catalog.gen_random_uuid();
  v_attempt_operation_id uuid:=pg_catalog.gen_random_uuid();
  v_attempt_key uuid:=pg_catalog.gen_random_uuid();
  v_record_key uuid:=pg_catalog.gen_random_uuid();
  v_activation_key uuid:=pg_catalog.gen_random_uuid();
  v_plan_revision uuid:=pg_catalog.gen_random_uuid();
  v_input jsonb;
  v_input_canonical bytea;
  v_target jsonb;
  v_count integer;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE='42501';
  END IF;
  IF p_idempotency_key IS NULL OR p_protocol_version IS NULL
     OR p_protocol_version='' OR p_protocol_version<>pg_catalog.btrim(p_protocol_version) THEN
    RAISE EXCEPTION 'INVALID_REQUEST' USING ERRCODE='22023';
  END IF;
  v_request:=pg_catalog.jsonb_build_object(
    'contract','potok-adaptive-generation-request-v2',
    'protocolVersion',p_protocol_version,'idempotencyKey',p_idempotency_key
  );
  v_request_canonical:=pg_catalog.convert_to(
    potok_nutrition.canonical_jsonb_text_v1(v_request),'UTF8');
  PERFORM potok_nutrition.acquire_shared_account_gate_v1(v_actor);
  SELECT * INTO v_existing FROM public.adaptive_nutrition_operations o
   WHERE o.user_id=v_actor AND o.idempotency_key=p_idempotency_key::text FOR UPDATE;
  IF FOUND THEN
    IF v_existing.action_type<>'GENERATION_REQUESTED_V2'
       OR v_existing.canonical_request<>v_request_canonical
       OR v_existing.request_digest<>extensions.digest(v_request_canonical,'sha256') THEN
      RAISE EXCEPTION 'IDEMPOTENCY_PAYLOAD_MISMATCH' USING ERRCODE='40001';
    END IF;
    SELECT * INTO STRICT v_state
      FROM potok_nutrition.adaptive_nutrition_generation_requests_v2 r
     WHERE r.account_id=v_actor AND r.request_operation_id=v_existing.operation_id;
    RETURN potok_nutrition.generation_request_status_json_v2(
      v_state.request_operation_id,v_state.status,v_state.reason_code);
  END IF;
  IF p_protocol_version<>'potok-adaptive-generation-request-v2' THEN
    RAISE EXCEPTION 'UNSUPPORTED_PROTOCOL' USING ERRCODE='22023';
  END IF;
  IF NOT potok_control.is_effective_entitlement_v2(
       v_actor,'premium',pg_catalog.statement_timestamp()) THEN
    RAISE EXCEPTION 'VERIFIED_PREMIUM_REQUIRED' USING ERRCODE='42501';
  END IF;
  SELECT a.attestation_id INTO v_entitlement_revision
    FROM potok_control.access_attestations a
   WHERE a.account_id=v_actor AND a.capability='premium'
     AND a.issued_at<=pg_catalog.statement_timestamp()
   ORDER BY a.lineage_sequence DESC LIMIT 1;
  SELECT pg_catalog.count(*) INTO v_count
    FROM public.user_premium_plan_selections s
   WHERE s.user_id=v_actor AND s.contract_version=1 AND s.status='pending_generation'
     AND s.plan_revision IS NULL
     AND s.week_anchor=pg_catalog.date_trunc(
       'week',pg_catalog.statement_timestamp() AT TIME ZONE s.timezone)::date
     AND COALESCE(s.origin_lineage->>'source','')<>'potok-retained-staging-smoke-v1';
  IF v_count<>1 THEN
    RAISE EXCEPTION '%',CASE WHEN v_count=0 THEN 'PENDING_SELECTION_REQUIRED'
                             ELSE 'AMBIGUOUS_PENDING_SELECTION' END USING ERRCODE='40001';
  END IF;
  SELECT * INTO STRICT v_selection FROM public.user_premium_plan_selections s
   WHERE s.user_id=v_actor AND s.contract_version=1 AND s.status='pending_generation'
     AND s.plan_revision IS NULL
     AND s.week_anchor=pg_catalog.date_trunc(
       'week',pg_catalog.statement_timestamp() AT TIME ZONE s.timezone)::date
     AND COALESCE(s.origin_lineage->>'source','')<>'potok-retained-staging-smoke-v1'
   FOR UPDATE;
  IF EXISTS (SELECT 1 FROM potok_nutrition.adaptive_nutrition_generation_requests_v2 r
              WHERE r.account_id=v_actor AND r.selection_id=v_selection.id) THEN
    RAISE EXCEPTION 'GENERATION_REQUEST_ALREADY_EXISTS' USING ERRCODE='40001';
  END IF;
  SELECT * INTO v_goal FROM public.user_goals g
   WHERE g.user_id=v_actor AND g.goal_revision=v_selection.goal_revision FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'GOAL_NUTRITION_TARGET_STALE' USING ERRCODE='PT409';
  END IF;
  SELECT * INTO STRICT v_authority FROM potok_nutrition.nutrition_authority_heads_v1 h
   WHERE h.account_id=v_actor FOR SHARE;
  IF NOT EXISTS (
    SELECT FROM potok_nutrition.nutrition_preference_snapshots_v1 p
      JOIN potok_nutrition.nutrition_safety_snapshots_v1 s ON s.account_id=p.account_id
     WHERE p.account_id=v_actor AND p.revision_id=v_authority.current_preference_revision
       AND s.revision_id=v_authority.current_safety_revision
       AND p.dietary_pattern='UNSPECIFIED'
       AND cardinality(p.excluded_meal_types)=0 AND cardinality(p.excluded_ingredient_ids)=0
       AND cardinality(p.excluded_recipe_ids)=0 AND cardinality(s.declared_allergen_codes)=0
       AND cardinality(s.declared_intolerance_codes)=0 AND cardinality(s.dietary_hard_exclusion_codes)=0
  ) THEN
    RAISE EXCEPTION 'FOOD_RESTRICTIONS_UNSUPPORTED' USING ERRCODE='PT422';
  END IF;
  BEGIN
  SELECT * INTO STRICT v_manifest_head
    FROM potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2 h
   WHERE h.singleton FOR SHARE;
  SELECT * INTO STRICT v_manifest
    FROM potok_nutrition.adaptive_nutrition_candidate_manifests_v2 m
   WHERE m.manifest_revision=v_manifest_head.current_manifest_revision
     AND m.publication_state='PUBLISHED' FOR SHARE;
  EXCEPTION WHEN NO_DATA_FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'PT503', MESSAGE = 'GENERATOR_NOT_READY';
  END;
  IF extensions.digest(v_manifest.canonical_bytes,'sha256')<>v_manifest.canonical_digest THEN
    RAISE EXCEPTION 'CANDIDATE_MANIFEST_DIGEST_MISMATCH' USING ERRCODE='40001';
  END IF;
  -- Necessary coverage, not a proof of feasibility. V1 reference distribution has
  -- breakfast, lunch, dinner, snack. Independent worker validation still checks
  -- portions, repeat/cost rules and every macro for each day.
  IF NOT ARRAY['breakfast','lunch','dinner','snack']::text[] <@ ARRAY(
    SELECT DISTINCT mt
    FROM potok_nutrition.adaptive_nutrition_candidate_manifest_entries_v2 e
    CROSS JOIN LATERAL unnest(e.allowed_meal_types) AS mt
    WHERE e.manifest_revision=v_manifest.manifest_revision
  ) THEN
    RAISE EXCEPTION 'GENERATOR_NOT_READY' USING ERRCODE='PT503';
  END IF;
  SELECT * INTO v_policy
    FROM potok_nutrition.adaptive_nutrition_generation_policy_head_v2 p
   WHERE p.singleton AND p.publication_state='PUBLISHED' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'GENERATOR_NOT_READY' USING ERRCODE='PT503';
  END IF;
  PERFORM potok_nutrition.prepare_confirmed_goal_target_v1(v_actor,v_goal.goal_revision,v_policy.target_policy_revision);
  SELECT * INTO STRICT v_goal_target
    FROM potok_nutrition.adaptive_nutrition_goal_targets_v1 t
   WHERE t.account_id=v_actor AND t.goal_revision=v_goal.goal_revision
     AND t.target_policy_revision=v_policy.target_policy_revision FOR SHARE;
  IF extensions.digest(v_goal_target.canonical_bytes,'sha256')<>v_goal_target.canonical_digest
     OR v_goal_target.canonical_snapshot<>
        potok_nutrition.require_canonical_json_v2(v_goal_target.canonical_bytes)
     OR v_goal_target.canonical_snapshot->>'contract'<>'potok-adaptive-goal-nutrition-target-v1'
     OR (v_goal_target.canonical_snapshot->>'goalRevision')::uuid<>v_goal.goal_revision
     OR (v_goal_target.canonical_snapshot->>'targetPolicyRevision')::uuid<>
        v_policy.target_policy_revision THEN
    RAISE EXCEPTION 'GOAL_NUTRITION_TARGET_INVALID' USING ERRCODE='40001';
  END IF;
  v_target:=v_goal_target.canonical_snapshot;
  v_input:=pg_catalog.jsonb_build_object(
    'contract','potok-adaptive-trusted-generation-input-v1',
    'accountGateContract','potok-shared-account-gate-v1','accountId',v_actor,
    'selection',pg_catalog.jsonb_build_object(
      'selectionId',v_selection.id,
      'planSelectionRevision',(v_selection.origin_lineage->>'provisionOperationId')::uuid,
      'expectedStatus','pending_generation','expectedPlanRevision',NULL,
      'proposedPlanRevision',v_plan_revision),
    'weekStartLocal',v_selection.week_anchor,'timezone',v_selection.timezone,
    'goalNutritionTarget',v_target,
    'preferenceRevision',v_authority.current_preference_revision,
    'safetyRevision',v_authority.current_safety_revision,
    'entitlementEvidenceRevision',v_entitlement_revision,
    'candidateManifestRevision',v_manifest.manifest_revision,
    'candidateManifestDigest',pg_catalog.encode(v_manifest.canonical_digest,'hex'),
    'compositionPolicyRevision',v_policy.composition_policy_revision,
    'validationPolicyRevision',v_policy.validation_policy_revision,
    'optimizationPolicyRevision',v_policy.optimization_policy_revision,
    'generationPolicyRevision',v_policy.generation_policy_revision,
    'operation',pg_catalog.jsonb_build_object(
      'requestId',v_request_operation_id,'idempotencyKey',v_record_key)
  );
  v_input_canonical:=pg_catalog.convert_to(
    potok_nutrition.canonical_jsonb_text_v1(v_input),'UTF8');
  INSERT INTO public.adaptive_nutrition_operations(
    user_id,idempotency_key,operation_id,selection_id,contract_version,action_type,
    canonical_request,digest_version,request_digest,outcome
  ) VALUES (
    v_actor,p_idempotency_key::text,v_request_operation_id,v_selection.id,
    'adaptive-nutrition-v2','GENERATION_REQUESTED_V2',v_request_canonical,
    'potok-adaptive-generation-request-v2/sha256',
    extensions.digest(v_request_canonical,'sha256'),'in_progress'
  );
  INSERT INTO potok_nutrition.adaptive_nutrition_generation_requests_v2(
    account_id,request_operation_id,selection_id,request_idempotency_key,
    attempt_operation_id,attempt_idempotency_key,record_idempotency_key,
    activation_idempotency_key,proposed_plan_revision,generation_input_canonical,
    generation_input_digest,status
  ) VALUES (
    v_actor,v_request_operation_id,v_selection.id,p_idempotency_key,
    v_attempt_operation_id,v_attempt_key,v_record_key,v_activation_key,v_plan_revision,
    v_input_canonical,extensions.digest(pg_catalog.convert_to(
      potok_nutrition.canonical_jsonb_text_v1(pg_catalog.jsonb_build_object(
        'contract','potok-adaptive-trusted-generation-input-v1','input',v_input)),'UTF8'),'sha256'),
    'REQUESTED'
  );
  RETURN potok_nutrition.generation_request_status_json_v2(
    v_request_operation_id,'REQUESTED',NULL);
END
$function$
;

-- Preserve the existing request boundary; the helper is not a new exposed API.
REVOKE ALL ON FUNCTION public.adaptive_nutrition_request_generation_v2(text,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.adaptive_nutrition_request_generation_v2(text,uuid) TO authenticated;
-- Existing scoped Stage catalog publication pins the OLD request definition.
-- Roll that single pin forward atomically, retaining cluster ID, graph-read
-- fingerprint, restricted audience, owner-only execution, CAS and all review checks.
-- Do not publish a manifest here. Any unexpected publisher or request rolls back.
DO $stage_catalog_guard$
DECLARE
 v_old text := pg_get_functiondef('potok_nutrition.publish_candidate_manifest_v2(bytea,uuid,uuid,uuid)'::regprocedure);
 v_next text;
 v_before_acl aclitem[];
 v_before_owner oid;
BEGIN
 IF pg_catalog.md5(v_old) <> '181a35f43a9f0f718e921c93ea84eca3'
    OR pg_catalog.md5(pg_get_functiondef('public.adaptive_nutrition_request_generation_v2(text,uuid)'::regprocedure))
       <> '60c7029db85d3b19292935ff2c6b2466'
 THEN RAISE EXCEPTION 'Staging catalog/request compatibility drift'; END IF;
 SELECT proacl,proowner INTO STRICT v_before_acl,v_before_owner
 FROM pg_catalog.pg_proc WHERE oid='potok_nutrition.publish_candidate_manifest_v2(bytea,uuid,uuid,uuid)'::regprocedure;
 IF v_before_owner <> 'postgres'::regrole::oid OR v_before_acl IS DISTINCT FROM ARRAY['postgres=X/postgres'::aclitem]
 THEN RAISE EXCEPTION 'Staging catalog publisher ACL/owner drift'; END IF;
 v_next:=replace(v_old,'a75102ee9331dabcff785ea068f9381f','60c7029db85d3b19292935ff2c6b2466');
 IF pg_catalog.md5(v_next) <> 'dc12c748ca704e47ae060b2d959b50a0'
 THEN RAISE EXCEPTION 'Staging catalog publisher candidate drift'; END IF;
 EXECUTE v_next;
 IF pg_catalog.md5(pg_get_functiondef('potok_nutrition.publish_candidate_manifest_v2(bytea,uuid,uuid,uuid)'::regprocedure))
       <> 'dc12c748ca704e47ae060b2d959b50a0'
    OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc WHERE oid='potok_nutrition.publish_candidate_manifest_v2(bytea,uuid,uuid,uuid)'::regprocedure
        AND proacl IS NOT DISTINCT FROM v_before_acl AND proowner=v_before_owner AND prosecdef)
 THEN RAISE EXCEPTION 'Staging catalog publisher postcondition failed'; END IF;
END
$stage_catalog_guard$;
COMMIT;

