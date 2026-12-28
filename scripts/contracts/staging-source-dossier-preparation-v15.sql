-- STAGING ONLY. Owner registration of nutrition source proposals, not review.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $body$
DECLARE p jsonb;s jsonb;c jsonb;proposal jsonb;pins jsonb;d text;
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR
 (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049'
 THEN RAISE EXCEPTION 'V15_WRONG_CLUSTER'; END IF;
 p:=potok_nutrition.staging_source_review_payload_v15();
 IF (potok_nutrition.staging_source_review_status_v15(p)->>'identities')::int<>57 THEN
 RAISE EXCEPTION 'V15_IDENTITY_REVIEWS_REQUIRED'; END IF;
 FOR s IN SELECT value FROM jsonb_array_elements(p->'newSources') LOOP
  PERFORM potok_nutrition.staging_component_source_v2(p,s->>'key');
  SELECT r.snapshot INTO STRICT c FROM potok_food_evidence.current_heads_v1 h
  JOIN potok_food_evidence.canonical_revisions_v1 r ON r.revision_id=h.revision_id AND r.digest=h.digest
  JOIN potok_food_evidence.review_events_v1 e ON e.event_id=r.review_event_id
  WHERE h.canonical_food_id=(s#>>'{proposal,canonicalFoodId}')::uuid AND h.food_state=s#>>'{proposal,foodState}' AND h.target_kind='CANONICAL_REVIEWED_REVISION'
  AND e.snapshot->>'idempotencyReference'=s->>'canonicalRequestRef';
  pins:=jsonb_build_object('canonicalRevisionDigest',c->>'digest','numericInputDigest',s->>'numericInputDigest',
    'retainedSnapshotDigest',potok_food_evidence.digest_v1('potok-retained-food-source-snapshot-sha256-v2',s->'nutritionRetainedSource'));
  proposal:=jsonb_build_object('contract','potok-food-nutrition-source-binding-proposal-v2','encoding','potok-food-nutrition-source-binding-json-v2','authority','NONE','status','REVIEW_REQUIRED','canonical',c,'retainedSource',s->'nutritionRetainedSource','numericInput',s->'numericInput');
  proposal:=proposal||jsonb_build_object('digest',potok_food_evidence.digest_v1('potok-food-nutrition-source-binding-proposal-sha256-v2',proposal));
  d:=potok_food_evidence.register_exact_source_v2(proposal::text,pins::text);
  IF d IS DISTINCT FROM proposal->>'digest' THEN RAISE EXCEPTION 'V15_DOSSIER_MISMATCH'; END IF;
 END LOOP;
 IF (potok_nutrition.staging_source_review_status_v15(p)->>'dossiers')::int<>57 THEN RAISE EXCEPTION 'V15_DOSSIER_COUNT'; END IF;
END $body$;
SELECT potok_nutrition.staging_source_review_status_v15(potok_nutrition.staging_source_review_payload_v15())->>'dossiers' as prepared;
COMMIT;
