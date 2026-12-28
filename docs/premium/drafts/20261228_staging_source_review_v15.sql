-- STAGING ONLY: scoped owner review front end for the 57 pinned sources.
-- No grants of admin entitlement, no fake authentication or review evidence.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' OR
 (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049'
 THEN RAISE EXCEPTION 'V15_WRONG_CLUSTER';END IF;
END $$;
CREATE TABLE potok_nutrition.staging_source_review_access_v15(
 account_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL
);
ALTER TABLE potok_nutrition.staging_source_review_access_v15 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_source_review_access_v15 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON potok_nutrition.staging_source_review_access_v15 FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION potok_nutrition.staging_source_review_actor_v15() RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=auth.uid();
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM potok_nutrition.staging_source_review_access_v15 a
 WHERE a.account_id=actor AND a.expires_at>clock_timestamp()) THEN RAISE EXCEPTION 'V15_SCOPE_DENIED' USING ERRCODE='42501';END IF;
 PERFORM potok_food_evidence.authority_v1(); -- real live admin session, checked again by both review RPCs
 RETURN actor;
END $$;

CREATE FUNCTION potok_nutrition.staging_source_review_payload_v15() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE p jsonb;
BEGIN
 SELECT payload INTO STRICT p FROM potok_nutrition.staging_component_reference_v2
 WHERE singleton AND catalog_digest='1102c74f539147d40e29af025a5af96def98e5971ef20cd48a9c967536fac24b';
 IF jsonb_array_length(p->'newSources')<>57 OR potok_food_evidence.digest_v1('potok-staging-component-catalog-reference-v2',p)<>'1102c74f539147d40e29af025a5af96def98e5971ef20cd48a9c967536fac24b'
 THEN RAISE EXCEPTION 'V15_PAYLOAD';END IF;
 RETURN p;
END $$;

-- Existing real review receipts/heads, not a second authority ledger.
CREATE FUNCTION potok_nutrition.staging_source_review_status_v15(p jsonb) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 WITH items AS (
  SELECT x AS s,(x#>>'{proposal,canonicalFoodId}')::uuid AS food_id,x#>>'{proposal,foodState}' AS state FROM jsonb_array_elements(p->'newSources') x
 ), states AS (
  SELECT s->>'key' AS key,
    EXISTS(SELECT 1 FROM potok_food_evidence.current_heads_v1 h JOIN potok_food_evidence.canonical_revisions_v1 r ON r.revision_id=h.revision_id AND r.digest=h.digest
      JOIN potok_food_evidence.review_events_v1 e ON e.event_id=r.review_event_id
      WHERE h.canonical_food_id=i.food_id AND h.food_state=i.state AND h.target_kind='CANONICAL_REVIEWED_REVISION'
      AND e.snapshot->>'idempotencyReference'=s->>'canonicalRequestRef'
      AND e.snapshot->'retainedSource'=s->'canonicalRetainedSource'
      AND r.snapshot->'identitySnapshot'=s#>'{proposal,identitySnapshot}'
      AND potok_food_evidence.invalidated_v1('CANONICAL_REVIEWED_REVISION',r.revision_id) IS NULL) AS identity_ready,
    EXISTS(SELECT 1 FROM potok_food_evidence.exact_sources_v2 d JOIN potok_food_evidence.current_heads_v1 h
      ON h.canonical_food_id=d.canonical_food_id AND h.food_state=d.food_state AND h.target_kind='CANONICAL_REVIEWED_REVISION' AND h.revision_id=d.canonical_revision_id AND h.digest=d.canonical_revision_digest
      WHERE d.canonical_food_id=i.food_id AND d.food_state=i.state AND d.proposal->'numericInput'=s->'numericInput' AND d.proposal->'retainedSource'=s->'nutritionRetainedSource') AS dossier_ready,
    EXISTS(SELECT 1 FROM potok_food_evidence.exact_heads_v2 h JOIN potok_food_evidence.exact_revisions_v2 r ON r.revision_id=h.revision_id AND r.digest=h.digest
      JOIN potok_food_evidence.exact_sources_v2 d ON d.digest=r.source_digest JOIN potok_food_evidence.exact_events_v2 e ON e.event_id=r.review_event_id
      WHERE h.canonical_food_id=i.food_id AND h.food_state=i.state AND d.proposal->'numericInput'=s->'numericInput' AND d.proposal->'retainedSource'=s->'nutritionRetainedSource'
      AND e.snapshot->>'idempotencyReference'=s->>'nutritionRequestRef'
      AND NOT EXISTS(SELECT 1 FROM potok_food_evidence.exact_events_v2 z WHERE z.kind='INVALIDATION' AND z.target_revision_id=r.revision_id)) AS nutrition_ready
  FROM items i
 )
 SELECT jsonb_build_object('contract','potok-staging-source-review-v15','total',57,
   'items',(SELECT jsonb_agg(jsonb_build_object('key',s->>'key','name',s#>>'{proposal,identitySnapshot,name}','state',state,'nutrition',s#>'{numericInput,mappedDecimalText}') ORDER BY s->>'key') FROM items),
   'identities',count(*) FILTER(WHERE identity_ready),'dossiers',count(*) FILTER(WHERE dossier_ready),'nutrition',count(*) FILTER(WHERE nutrition_ready AND dossier_ready AND identity_ready),
   'identityPending',coalesce(jsonb_agg(key ORDER BY key) FILTER(WHERE NOT identity_ready),'[]'),
   'nutritionPending',coalesce(jsonb_agg(key ORDER BY key) FILTER(WHERE identity_ready AND dossier_ready AND NOT nutrition_ready),'[]'))
 FROM states
$$;

CREATE FUNCTION public.staging_source_review_read_v15() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM potok_nutrition.staging_source_review_actor_v15();
 RETURN potok_nutrition.staging_source_review_status_v15(potok_nutrition.staging_source_review_payload_v15());
END $$;

CREATE FUNCTION public.staging_source_review_apply_v15(p_phase text,p_key text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE p jsonb;s jsonb;request jsonb;receipt jsonb;d text;status jsonb; actor uuid;
BEGIN
 actor:=potok_nutrition.staging_source_review_actor_v15();
 IF p_phase IS NULL OR p_key IS NULL OR p_phase NOT IN ('identity','nutrition') OR p_key !~ '^[0-9]{5}$' THEN RAISE EXCEPTION 'V15_BAD_REQUEST';END IF;
 p:=potok_nutrition.staging_source_review_payload_v15();
 SELECT value INTO STRICT s FROM jsonb_array_elements(p->'newSources') WHERE value->>'key'=p_key;
 PERFORM potok_nutrition.staging_component_source_v2(p,p_key);
 status:=potok_nutrition.staging_source_review_status_v15(p);
 IF p_phase='identity' THEN
   IF NOT (status->'identityPending' ? p_key) THEN RETURN status;END IF;
   request:=jsonb_build_object('contract','potok-food-evidence-review-request-v1','kind','REVIEW_APPROVED','idempotencyReference',s->>'canonicalRequestRef','proposal',s->'proposal','proposalDigest',s->>'canonicalProposalDigest','retainedSource',s->'canonicalRetainedSource','expectedHead',NULL);
   receipt:=public.food_evidence_review_v1(request::text);
   IF receipt#>>'{event,authorityContext,actorId}' IS DISTINCT FROM actor::text OR receipt#>>'{event,target,canonicalFoodId}' IS DISTINCT FROM s#>>'{proposal,canonicalFoodId}' THEN RAISE EXCEPTION 'V15_BAD_RECEIPT';END IF;
 ELSE
   IF NOT (status->'nutritionPending' ? p_key) THEN RAISE EXCEPTION 'V15_DOSSIER_NOT_READY'; END IF;
   SELECT a.digest INTO STRICT d FROM potok_food_evidence.exact_sources_v2 a JOIN potok_food_evidence.current_heads_v1 h ON h.canonical_food_id=a.canonical_food_id AND h.food_state=a.food_state AND h.target_kind='CANONICAL_REVIEWED_REVISION' AND h.revision_id=a.canonical_revision_id AND h.digest=a.canonical_revision_digest
   WHERE a.canonical_food_id=(s#>>'{proposal,canonicalFoodId}')::uuid AND a.food_state=s#>>'{proposal,foodState}' AND a.proposal->'numericInput'=s->'numericInput' AND a.proposal->'retainedSource'=s->'nutritionRetainedSource';
   request:=jsonb_build_object('contract','potok-exact-food-nutrition-review-request-v2','kind','REVIEW_APPROVED','idempotencyReference',s->>'nutritionRequestRef','sourceProposalDigest',d,'expectedHead',NULL);
   receipt:=public.food_nutrition_review_v2(request::text);
   IF receipt->>'actorId' IS DISTINCT FROM actor::text OR (receipt->>'eventRaw')::jsonb#>>'{target,canonicalFoodId}' IS DISTINCT FROM s#>>'{proposal,canonicalFoodId}' THEN RAISE EXCEPTION 'V15_BAD_RECEIPT';END IF;
 END IF;
 PERFORM potok_nutrition.staging_source_review_actor_v15();
 status:=potok_nutrition.staging_source_review_status_v15(p);
 IF p_phase='identity' AND status->'identityPending' ? p_key OR p_phase='nutrition' AND status->'nutritionPending' ? p_key THEN RAISE EXCEPTION 'V15_NOT_CONFIRMED';END IF;
 RETURN status;
END $$;

REVOKE ALL ON FUNCTION potok_nutrition.staging_source_review_actor_v15(),potok_nutrition.staging_source_review_payload_v15(),potok_nutrition.staging_source_review_status_v15(jsonb),public.staging_source_review_read_v15(),public.staging_source_review_apply_v15(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staging_source_review_read_v15(),public.staging_source_review_apply_v15(text,text) TO authenticated;
COMMIT;
