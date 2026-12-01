-- POTOK Production Goal/Plan Engine foundation v1.
-- Reused from the applied Staging migration with Production preflight.
-- Creates an idempotent pending weekly PLAN instance. It does not generate meals,
-- create a graph revision/event/FACT/diary row, or activate a plan.

BEGIN;

DO $preflight$
BEGIN
  IF SESSION_USER <> 'postgres' OR CURRENT_USER <> 'postgres' THEN
    RAISE EXCEPTION 'postgres owner SQL session required' USING ERRCODE = '42501';
  END IF;
  IF pg_catalog.to_regclass('public.user_goals') IS NULL
     OR pg_catalog.to_regclass('public.user_premium_plan_selections') IS NULL
     OR pg_catalog.to_regclass('public.adaptive_nutrition_operations') IS NULL
     OR pg_catalog.to_regclass('public.adaptive_nutrition_graph_revisions') IS NULL
     OR pg_catalog.to_regprocedure(
       'potok_control.is_effective_entitlement_v2(uuid,text,timestamp with time zone)'
     ) IS NULL
     OR pg_catalog.to_regprocedure('extensions.digest(bytea,text)') IS NULL THEN
    RAISE EXCEPTION 'trusted entitlement and adaptive persistence v1 are required';
  END IF;
  IF pg_catalog.to_regprocedure(
       'public.adaptive_nutrition_provision_current_week_v1(text,uuid)'
     ) IS NOT NULL THEN
    RAISE EXCEPTION 'plan provisioning v1 already exists; inspect instead of rerunning';
  END IF;
  IF NOT EXISTS (
       SELECT 1 FROM pg_catalog.pg_constraint c
        WHERE c.conrelid = 'public.user_premium_plan_selections'::pg_catalog.regclass
          AND c.conname = 'user_premium_plan_selections_status_check'
     )
     OR NOT EXISTS (
       SELECT 1 FROM pg_catalog.pg_constraint c
        WHERE c.conrelid = 'public.user_premium_plan_selections'::pg_catalog.regclass
          AND c.conname = 'user_premium_plan_selections_contract_check'
     )
     OR pg_catalog.to_regclass(
       'public.user_premium_plan_selections_week_candidate_v1_idx'
     ) IS NULL THEN
    RAISE EXCEPTION 'expected selection constraints/index are missing';
  END IF;
  IF EXISTS (
    SELECT 1
      FROM public.user_premium_plan_selections s
     WHERE s.contract_version = 1
     GROUP BY s.user_id, s.week_anchor
    HAVING pg_catalog.count(*) > 1
  ) THEN
    RAISE EXCEPTION 'existing adaptive week duplicates require review';
  END IF;
END
$preflight$;

ALTER TABLE public.user_premium_plan_selections
  DROP CONSTRAINT user_premium_plan_selections_status_check,
  ADD CONSTRAINT user_premium_plan_selections_status_check CHECK (
    status IN (
      'pending_generation', 'active', 'provisional',
      'paused', 'completed', 'archived'
    )
  ),
  DROP CONSTRAINT user_premium_plan_selections_contract_check,
  ADD CONSTRAINT user_premium_plan_selections_contract_check CHECK (
    (
      contract_version = 0
      AND week_anchor IS NULL AND timezone IS NULL
      AND plan_revision IS NULL AND goal_revision IS NULL
      AND history_revision IS NULL AND diary_revision IS NULL
      AND origin_kind IS NULL AND origin_lineage IS NULL
      AND premium_plan_id IS NOT NULL
    )
    OR
    (
      contract_version = 1
      AND week_anchor IS NOT NULL
      AND EXTRACT(isodow FROM week_anchor) = 1
      AND timezone IS NOT NULL AND timezone <> ''
      AND goal_revision IS NOT NULL
      AND history_revision IS NOT NULL AND diary_revision IS NOT NULL
      AND user_goal_id IS NOT NULL AND user_goal_id = user_id
      AND origin_kind IN ('catalog_template', 'generated')
      AND origin_lineage IS NOT NULL
      AND pg_catalog.jsonb_typeof(origin_lineage) = 'object'
      AND (
        (origin_kind = 'catalog_template' AND premium_plan_id IS NOT NULL)
        OR (origin_kind = 'generated' AND premium_plan_id IS NULL)
      )
      AND (
        (status = 'pending_generation' AND plan_revision IS NULL)
        OR (status IN ('active', 'provisional', 'paused', 'completed')
            AND plan_revision IS NOT NULL)
        OR status = 'archived'
      )
    )
  );

DROP INDEX public.user_premium_plan_selections_week_candidate_v1_idx;
CREATE UNIQUE INDEX user_premium_plan_selections_week_candidate_v1_idx
  ON public.user_premium_plan_selections (user_id, week_anchor)
  WHERE contract_version = 1;

CREATE FUNCTION public.adaptive_nutrition_provision_current_week_v1(
  p_timezone text,
  p_idempotency_key uuid
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_now timestamptz := pg_catalog.statement_timestamp();
  v_week_anchor date;
  v_goal public.user_goals%ROWTYPE;
  v_existing_operation public.adaptive_nutrition_operations%ROWTYPE;
  v_existing_selection public.user_premium_plan_selections%ROWTYPE;
  v_request jsonb;
  v_request_bytes bytea;
  v_request_digest bytea;
  v_operation_id uuid := pg_catalog.gen_random_uuid();
  v_selection_id uuid := pg_catalog.gen_random_uuid();
  v_history_revision uuid := pg_catalog.gen_random_uuid();
  v_diary_revision uuid := pg_catalog.gen_random_uuid();
  v_result jsonb;
BEGIN
  IF v_actor IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('kind', 'denied', 'reason', 'authentication_required');
  END IF;
  IF p_idempotency_key IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('kind', 'invalid_request', 'reason', 'idempotency_key_required');
  END IF;
  IF p_timezone IS NULL OR p_timezone = '' OR p_timezone <> pg_catalog.btrim(p_timezone)
     OR NOT EXISTS (
       SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name = p_timezone
     ) THEN
    RETURN pg_catalog.jsonb_build_object('kind', 'invalid_request', 'reason', 'invalid_timezone');
  END IF;

  v_request := pg_catalog.jsonb_build_object(
    'protocol', 'adaptive-nutrition-plan-provision-v1',
    'account_id', v_actor,
    'timezone', p_timezone
  );
  v_request_bytes := pg_catalog.convert_to(v_request::text, 'UTF8');
  v_request_digest := extensions.digest(v_request_bytes, 'sha256');

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('potok-adaptive-v1:' || v_actor::text, 0)
  );

  SELECT o.* INTO v_existing_operation
    FROM public.adaptive_nutrition_operations o
   WHERE o.user_id = v_actor
     AND o.idempotency_key = p_idempotency_key::text
   FOR UPDATE;
  IF FOUND THEN
    IF v_existing_operation.contract_version <> 'adaptive-nutrition-v1'
       OR v_existing_operation.action_type <> 'PLAN_PROVISIONED'
       OR v_existing_operation.canonical_request <> v_request_bytes
       OR v_existing_operation.digest_version <> 'adaptive-nutrition-plan-provision-v1/sha256'
       OR v_existing_operation.request_digest <> v_request_digest THEN
      RETURN pg_catalog.jsonb_build_object(
        'kind', 'conflict', 'reason', 'idempotency_payload_mismatch'
      );
    END IF;
    IF v_existing_operation.outcome = 'in_progress' THEN
      RETURN pg_catalog.jsonb_build_object('kind', 'unknown', 'reason', 'operation_unresolved');
    END IF;
    RETURN v_existing_operation.result_references;
  END IF;

  IF NOT potok_control.is_effective_entitlement_v2(v_actor, 'premium', v_now) THEN
    RETURN pg_catalog.jsonb_build_object('kind', 'denied', 'reason', 'verified_premium_required');
  END IF;

  SELECT g.* INTO v_goal
    FROM public.user_goals g
   WHERE g.user_id = v_actor
   FOR SHARE;
  IF NOT FOUND OR v_goal.goal_revision IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('kind', 'missing_goal', 'reason', 'active_goal_required');
  END IF;

  v_week_anchor := pg_catalog.date_trunc('week', v_now AT TIME ZONE p_timezone)::date;
  IF EXTRACT(isodow FROM v_week_anchor) <> 1 THEN
    RAISE EXCEPTION 'derived week anchor is not Monday';
  END IF;

  SELECT s.* INTO v_existing_selection
    FROM public.user_premium_plan_selections s
   WHERE s.user_id = v_actor
     AND s.contract_version = 1
     AND s.week_anchor = v_week_anchor
   FOR UPDATE;
  IF FOUND THEN
    IF v_existing_selection.origin_lineage ->> 'source'
         = 'potok-retained-staging-smoke-v1' THEN
      RETURN pg_catalog.jsonb_build_object(
        'kind', 'conflict', 'reason', 'fixture_lineage_blocked'
      );
    END IF;
    IF v_existing_selection.timezone <> p_timezone THEN
      RETURN pg_catalog.jsonb_build_object(
        'kind', 'conflict', 'reason', 'calendar_binding_conflict',
        'selection_id', v_existing_selection.id
      );
    END IF;
    v_result := pg_catalog.jsonb_build_object(
      'kind', 'existing',
      'contract', 'adaptive-nutrition-plan-provision-v1',
      'outcome', 'accepted',
      'operation_id', v_operation_id,
      'selection_id', v_existing_selection.id,
      'contract_version', 1,
      'status', v_existing_selection.status,
      'week_anchor', v_existing_selection.week_anchor,
      'timezone', v_existing_selection.timezone,
      'goal_revision', v_existing_selection.goal_revision,
      'plan_revision', v_existing_selection.plan_revision,
      'history_revision', v_existing_selection.history_revision,
      'diary_revision', v_existing_selection.diary_revision,
      'goal_change_pending', v_existing_selection.goal_revision <> v_goal.goal_revision,
      'event_ids', '[]'::jsonb
    );
    INSERT INTO public.adaptive_nutrition_operations (
      user_id, idempotency_key, operation_id, selection_id,
      contract_version, action_type, canonical_request, digest_version,
      request_digest, outcome, result_references, committed_at
    ) VALUES (
      v_actor, p_idempotency_key::text, v_operation_id, v_existing_selection.id,
      'adaptive-nutrition-v1', 'PLAN_PROVISIONED', v_request_bytes,
      'adaptive-nutrition-plan-provision-v1/sha256', v_request_digest,
      'accepted', v_result, v_now
    );
    RETURN v_result;
  END IF;

  v_result := pg_catalog.jsonb_build_object(
    'kind', 'provisioned',
    'contract', 'adaptive-nutrition-plan-provision-v1',
    'outcome', 'accepted',
    'operation_id', v_operation_id,
    'selection_id', v_selection_id,
    'contract_version', 1,
    'status', 'pending_generation',
    'week_anchor', v_week_anchor,
    'timezone', p_timezone,
    'goal_revision', v_goal.goal_revision,
    'plan_revision', NULL,
    'history_revision', v_history_revision,
    'diary_revision', v_diary_revision,
    'goal_change_pending', false,
    'event_ids', '[]'::jsonb
  );

  INSERT INTO public.user_premium_plan_selections (
    id, user_id, user_goal_id, premium_plan_id, status, start_date,
    contract_version, week_anchor, timezone, plan_revision, goal_revision,
    history_revision, diary_revision, origin_kind, origin_lineage
  ) VALUES (
    v_selection_id, v_actor, v_actor, NULL, 'pending_generation', v_week_anchor,
    1, v_week_anchor, p_timezone, NULL, v_goal.goal_revision,
    v_history_revision, v_diary_revision, 'generated',
    pg_catalog.jsonb_build_object(
      'source', 'potok-goal-plan-engine-v1',
      'foundationVersion', 1,
      'generationState', 'pending_generation',
      'provisionOperationId', v_operation_id,
      'goalRevision', v_goal.goal_revision
    )
  );

  INSERT INTO public.adaptive_nutrition_operations (
    user_id, idempotency_key, operation_id, selection_id,
    contract_version, action_type, canonical_request, digest_version,
    request_digest, outcome, result_references, committed_at
  ) VALUES (
    v_actor, p_idempotency_key::text, v_operation_id, v_selection_id,
    'adaptive-nutrition-v1', 'PLAN_PROVISIONED', v_request_bytes,
    'adaptive-nutrition-plan-provision-v1/sha256', v_request_digest,
    'accepted', v_result, v_now
  );

  RETURN v_result;
END
$function$;

REVOKE ALL ON FUNCTION public.adaptive_nutrition_provision_current_week_v1(text, uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.adaptive_nutrition_provision_current_week_v1(text, uuid)
  TO authenticated;

COMMENT ON FUNCTION public.adaptive_nutrition_provision_current_week_v1(text, uuid) IS
  'Explicit authenticated idempotent provisioning of one own current-week pending PLAN instance; verified Premium and Goal required; no graph, FACT, diary, event, shopping or recipe writes.';

COMMIT;

-- Deliberately absent:
-- * automatic invocation from entitlement, login, discovery or read RPCs;
-- * meal/recipe/canonical IDs or a placeholder graph revision;
-- * activation, next-week generation, Goal rebase or timezone rebinding;
-- * event, FACT, diary, shopping, replacement or legacy meal-selection writes;
-- * service_role, anon or PUBLIC activation.