-- STAGING ONLY: scoped owner review front end for the 2 pinned seafood sources.
-- No grants of admin entitlement, no fake authentication or review evidence.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' OR
 (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049'
 THEN RAISE EXCEPTION 'V62_WRONG_CLUSTER';END IF;
END $$;
CREATE TABLE potok_nutrition.staging_source_review_access_v62(
 account_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL
);
ALTER TABLE potok_nutrition.staging_source_review_access_v62 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_source_review_access_v62 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON potok_nutrition.staging_source_review_access_v62 FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION potok_nutrition.staging_source_review_actor_v62() RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=auth.uid();
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM potok_nutrition.staging_source_review_access_v62 a
 WHERE a.account_id=actor AND a.expires_at>clock_timestamp()) THEN RAISE EXCEPTION 'V62_SCOPE_DENIED' USING ERRCODE='42501';END IF;
 PERFORM potok_food_evidence.authority_v1(); -- real live admin session, checked again by both review RPCs
 RETURN actor;
END $$;

CREATE FUNCTION potok_nutrition.staging_source_review_payload_v62() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE p jsonb:=$data${"contract":"potok-staging-source-review-v62","linkedSources":[],"mayPublish":false,"newSources":[{"canonicalProposalDigest":"0047e5e6db7472582b6efdf5ff1543b0e29980659aa227adec61c9a3fbb44931","canonicalRequestRef":"33ac4884-52e6-534f-af41-841406188ed1","canonicalRetainedSource":{"byteLength":282,"bytesBase64":"fjE1MDY2fl5+RklTSCxQT0xMT0NLLEFMQVNLQSxSQVcgKE1BWSBIQVZFIEJFRU4gUFJFVklPVVNMWSBGUk9aRU4pfl44Ni43NV41Nl4xMi4xOV4wLjQxXjEuMzZeMC4wMF4wLjBeMC4wMF4xNV4wLjIyXjE2XjI4NF4xNjBeMzMzXjAuMzFeMC4wMzFeMC4wMTFeMTUuOV4wLjBeMC4wMzBeMC4wODBeMC42NTNeMC4yMzdeMC4wNjleM14wXjNeM142NS4wXjEuNjNeMTBeM14zXjBeMF4wXjBeMF4wLjQ5XjAuMl44XjAuMF4wLjEyNF4wLjA3OV4wLjE5NV40Nl43N15+MSBmaWxsZXR+Xjg1Xn4zIG96fl4w","capturedAt":"2026-12-31T07:52:00.000Z","documentIdentity":"USDA National Nutrient Database for Standard Reference Release 28, ABBREV.txt","locator":"NDB 15066 in ABBREV.txt","mappings":[{"applicability":{"foodState":"raw","kind":"EXACT_FOOD_STATE"},"field":"identitySnapshot","sourceField":"Shrt_Desc (NDB 15066); exact generic test-only mapping"}],"mediaType":"text/plain; charset=ISO-8859-1","providerIdentity":"USDA Agricultural Research Service FoodData Central","sourceArtifactId":"d4e60627-9d30-5467-9c8f-ec10fd531e5e","sourceBytesSha256":"b0d27179ff03f31ab968d947405f34333115de7573c9bdaee3e9fdcf484c922d","sourceRevision":"SR28; archive sha256:39df5c0516a7d343ffb043bb5542ab8c29f2c9998c93608e7fd3feca82ce1cef"},"key":"15066","numericInput":{"contract":"potok-exact-nutrition-numeric-input-v2","encoding":"potok-exact-nutrition-canonical-json-v2","mappedDecimalText":{"calories":"56.000","carbs":"0.000","fat":"0.410","fiber":"0.000","protein":"12.190"},"reference":{"basis":"PER_100_G_EDIBLE","carbohydrateSemantics":"AVAILABLE_EXCLUDING_FIBER","declaredRetainedArtifactSha256":"b0d27179ff03f31ab968d947405f34333115de7573c9bdaee3e9fdcf484c922d","mappingPolicyRef":"USDA-SR28-ABBREV-exact-mapping: total carbohydrate minus total dietary fiber","sourceRecord":"USDA SR28 / ABBREV.txt / NDB 15066","units":{"calories":"kcal","carbs":"g","fat":"g","fiber":"g","protein":"g"}},"values":{"calories":{"denominator":"1","numerator":"56"},"carbs":{"denominator":"1","numerator":"0"},"fat":{"denominator":"100","numerator":"41"},"fiber":{"denominator":"1","numerator":"0"},"protein":{"denominator":"100","numerator":"1219"}}},"numericInputDigest":"3ab22f6ae5741d6b8c7ba0c772effe3543fc832664cb2386a16c4b5173562699","nutritionRequestRef":"9e5a13fb-7345-5d54-b080-b06f1511eba8","nutritionRetainedSource":{"byteLength":282,"bytesBase64":"fjE1MDY2fl5+RklTSCxQT0xMT0NLLEFMQVNLQSxSQVcgKE1BWSBIQVZFIEJFRU4gUFJFVklPVVNMWSBGUk9aRU4pfl44Ni43NV41Nl4xMi4xOV4wLjQxXjEuMzZeMC4wMF4wLjBeMC4wMF4xNV4wLjIyXjE2XjI4NF4xNjBeMzMzXjAuMzFeMC4wMzFeMC4wMTFeMTUuOV4wLjBeMC4wMzBeMC4wODBeMC42NTNeMC4yMzdeMC4wNjleM14wXjNeM142NS4wXjEuNjNeMTBeM14zXjBeMF4wXjBeMF4wLjQ5XjAuMl44XjAuMF4wLjEyNF4wLjA3OV4wLjE5NV40Nl43N15+MSBmaWxsZXR+Xjg1Xn4zIG96fl4w","capturedAt":"2026-12-31T07:52:00.000Z","documentIdentity":"USDA National Nutrient Database for Standard Reference Release 28, ABBREV.txt","locator":"NDB 15066 in ABBREV.txt","mappings":[{"applicability":{"foodState":"raw","kind":"EXACT_FOOD_STATE"},"field":"calories","sourceField":"Energ_Kcal"},{"applicability":{"foodState":"raw","kind":"EXACT_FOOD_STATE"},"field":"protein","sourceField":"Protein_(g)"},{"applicability":{"foodState":"raw","kind":"EXACT_FOOD_STATE"},"field":"fat","sourceField":"Lipid_Tot_(g)"},{"applicability":{"foodState":"raw","kind":"EXACT_FOOD_STATE"},"field":"carbs","sourceField":"Carbohydrt_(g) minus Fiber_TD_(g), exact decimal subtraction"},{"applicability":{"foodState":"raw","kind":"EXACT_FOOD_STATE"},"field":"fiber","sourceField":"Fiber_TD_(g)"}],"mediaType":"text/plain; charset=ISO-8859-1","providerIdentity":"USDA Agricultural Research Service FoodData Central","sourceArtifactId":"72ca3112-ec85-5481-8ba1-3f9464ce77f8","sourceBytesSha256":"b0d27179ff03f31ab968d947405f34333115de7573c9bdaee3e9fdcf484c922d","sourceRevision":"SR28; archive sha256:39df5c0516a7d343ffb043bb5542ab8c29f2c9998c93608e7fd3feca82ce1cef"},"proposal":{"applicability":{"foodState":"raw","kind":"EXACT_FOOD_STATE"},"canonicalFoodId":"67c16f40-d304-5ae4-b8eb-e2cda565bf6a","contract":"potok-canonical-food-review-proposal-v1","foodStableId":"potok_stage_catalog_v62_ndb_15066","foodState":"raw","identitySnapshot":{"aliases":[],"barcode":null,"brand":null,"name":"[ТЕСТ POTOK] Минтай аляскинский сырой, филе (USDA 15066)","nameOriginal":"FISH,POLLOCK,ALASKA,RAW (MAY HAVE BEEN PREVIOUSLY FROZEN)","normalizedBrand":null,"normalizedName":"тест potok минтай аляскинский сырой филе usda 15066"},"sharedCatalogAccessible":true,"source":"core"},"runtimePublishable":false,"sourceApproved":false,"stageOnly":true},{"canonicalProposalDigest":"e392c01a89182deb2fadfd15ef9ac8e206a666ea5c299853f7211fb49b4989de","canonicalRequestRef":"a8eeb886-f982-51ed-a07c-80c277a246a6","canonicalRetainedSource":{"byteLength":259,"bytesBase64":"fjE1MTc1fl5+U1FVSUQsTUlYRUQgU1BFQ0lFUyxSQVd+Xjc4LjU1XjkyXjE1LjU4XjEuMzheMS40MV4zLjA4XjAuMF4wLjAwXjMyXjAuNjheMzNeMjIxXjI0Nl40NF4xLjUzXjEuODkxXjAuMDM1XjQ0LjheNC43XjAuMDIwXjAuNDEyXjIuMTc1XjAuNTAwXjAuMDU2XjVeMF41XjVeNjUuMF4xLjMwXjMzXjEwXjEwXjBeMF4wXjBeMF4xLjIwXjAuMF4wXjAuMF4wLjM1OF4wLjEwN14wLjUyNF4yMzNeMjguMzVefjEgb3osIGJvbmVsZXNzfl44NV5+MyBven5eMA==","capturedAt":"2026-12-31T07:52:00.000Z","documentIdentity":"USDA National Nutrient Database for Standard Reference Release 28, ABBREV.txt","locator":"NDB 15175 in ABBREV.txt","mappings":[{"applicability":{"foodState":"raw","kind":"EXACT_FOOD_STATE"},"field":"identitySnapshot","sourceField":"Shrt_Desc (NDB 15175); exact generic test-only mapping"}],"mediaType":"text/plain; charset=ISO-8859-1","providerIdentity":"USDA Agricultural Research Service FoodData Central","sourceArtifactId":"bf49c3b4-93bc-5e70-a1fd-c39185897aa3","sourceBytesSha256":"643455491e517c3486b8bd81ade2c20426288d91cea23a2cb78a1c69b4c5985b","sourceRevision":"SR28; archive sha256:39df5c0516a7d343ffb043bb5542ab8c29f2c9998c93608e7fd3feca82ce1cef"},"key":"15175","numericInput":{"contract":"potok-exact-nutrition-numeric-input-v2","encoding":"potok-exact-nutrition-canonical-json-v2","mappedDecimalText":{"calories":"92.000","carbs":"3.080","fat":"1.380","fiber":"0.000","protein":"15.580"},"reference":{"basis":"PER_100_G_EDIBLE","carbohydrateSemantics":"AVAILABLE_EXCLUDING_FIBER","declaredRetainedArtifactSha256":"643455491e517c3486b8bd81ade2c20426288d91cea23a2cb78a1c69b4c5985b","mappingPolicyRef":"USDA-SR28-ABBREV-exact-mapping: total carbohydrate minus total dietary fiber","sourceRecord":"USDA SR28 / ABBREV.txt / NDB 15175","units":{"calories":"kcal","carbs":"g","fat":"g","fiber":"g","protein":"g"}},"values":{"calories":{"denominator":"1","numerator":"92"},"carbs":{"denominator":"25","numerator":"77"},"fat":{"denominator":"50","numerator":"69"},"fiber":{"denominator":"1","numerator":"0"},"protein":{"denominator":"50","numerator":"779"}}},"numericInputDigest":"8cc0dde0a7de5e6d957249cd48e6b832b3ae0f1f9ef953eaa4d86ddb77b8e13d","nutritionRequestRef":"1f475c73-ce58-5bd9-8ac3-c673b8e662db","nutritionRetainedSource":{"byteLength":259,"bytesBase64":"fjE1MTc1fl5+U1FVSUQsTUlYRUQgU1BFQ0lFUyxSQVd+Xjc4LjU1XjkyXjE1LjU4XjEuMzheMS40MV4zLjA4XjAuMF4wLjAwXjMyXjAuNjheMzNeMjIxXjI0Nl40NF4xLjUzXjEuODkxXjAuMDM1XjQ0LjheNC43XjAuMDIwXjAuNDEyXjIuMTc1XjAuNTAwXjAuMDU2XjVeMF41XjVeNjUuMF4xLjMwXjMzXjEwXjEwXjBeMF4wXjBeMF4xLjIwXjAuMF4wXjAuMF4wLjM1OF4wLjEwN14wLjUyNF4yMzNeMjguMzVefjEgb3osIGJvbmVsZXNzfl44NV5+MyBven5eMA==","capturedAt":"2026-12-31T07:52:00.000Z","documentIdentity":"USDA National Nutrient Database for Standard Reference Release 28, ABBREV.txt","locator":"NDB 15175 in ABBREV.txt","mappings":[{"applicability":{"foodState":"raw","kind":"EXACT_FOOD_STATE"},"field":"calories","sourceField":"Energ_Kcal"},{"applicability":{"foodState":"raw","kind":"EXACT_FOOD_STATE"},"field":"protein","sourceField":"Protein_(g)"},{"applicability":{"foodState":"raw","kind":"EXACT_FOOD_STATE"},"field":"fat","sourceField":"Lipid_Tot_(g)"},{"applicability":{"foodState":"raw","kind":"EXACT_FOOD_STATE"},"field":"carbs","sourceField":"Carbohydrt_(g) minus Fiber_TD_(g), exact decimal subtraction"},{"applicability":{"foodState":"raw","kind":"EXACT_FOOD_STATE"},"field":"fiber","sourceField":"Fiber_TD_(g)"}],"mediaType":"text/plain; charset=ISO-8859-1","providerIdentity":"USDA Agricultural Research Service FoodData Central","sourceArtifactId":"b671d07c-551a-591a-b2b3-0aea11f4cf1b","sourceBytesSha256":"643455491e517c3486b8bd81ade2c20426288d91cea23a2cb78a1c69b4c5985b","sourceRevision":"SR28; archive sha256:39df5c0516a7d343ffb043bb5542ab8c29f2c9998c93608e7fd3feca82ce1cef"},"proposal":{"applicability":{"foodState":"raw","kind":"EXACT_FOOD_STATE"},"canonicalFoodId":"36792380-637b-5b25-af98-ed020f05f9c6","contract":"potok-canonical-food-review-proposal-v1","foodStableId":"potok_stage_catalog_v62_ndb_15175","foodState":"raw","identitySnapshot":{"aliases":[],"barcode":null,"brand":null,"name":"[ТЕСТ POTOK] Кальмар сырой, смесь видов (USDA 15175)","nameOriginal":"SQUID,MIXED SPECIES,RAW","normalizedBrand":null,"normalizedName":"тест potok кальмар сырой смесь видов usda 15175"},"sharedCatalogAccessible":true,"source":"core"},"runtimePublishable":false,"sourceApproved":false,"stageOnly":true}],"recipes":[],"stageOnly":true}$data$::jsonb;
BEGIN
 IF jsonb_array_length(p->'newSources')<>2 OR potok_food_evidence.digest_v1('potok-staging-source-review-v62',p)<>'1a74b5b267d3ec1294750a0256ffa99c4dbb8851794f1c4198f8e4a96cee6cd0' THEN RAISE EXCEPTION 'V62_PAYLOAD';END IF;
 IF EXISTS(SELECT FROM jsonb_array_elements(p->'newSources') x WHERE x#>>'{proposal,identitySnapshot,normalizedName}' IS DISTINCT FROM public.normalize_food_text(x#>>'{proposal,identitySnapshot,name}')) THEN RAISE EXCEPTION 'V62_NORMALIZATION';END IF;
 RETURN p;
END $$;

-- Only validated SR28 rows; no new authority.
CREATE FUNCTION potok_nutrition.staging_menu_source_v62(p jsonb,source_key text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF source_key !~ '^[0-9]{5}$' THEN RAISE EXCEPTION 'V62_SOURCE_KEY'; END IF;
 RETURN potok_nutrition.staging_component_source_v2(p,source_key);
END $$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_menu_source_v62(jsonb,text) FROM PUBLIC,anon,authenticated,service_role;

-- Existing real review receipts/heads, not a second authority ledger.
CREATE FUNCTION potok_nutrition.staging_source_review_status_v62(p jsonb) RETURNS jsonb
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
 SELECT jsonb_build_object('contract','potok-staging-source-review-v62','total',2,
   'items',(SELECT jsonb_agg(jsonb_build_object('key',s->>'key','name',s#>>'{proposal,identitySnapshot,name}','state',state,'nutrition',s#>'{numericInput,mappedDecimalText}') ORDER BY s->>'key') FROM items),
   'identities',count(*) FILTER(WHERE identity_ready),'dossiers',count(*) FILTER(WHERE dossier_ready),'nutrition',count(*) FILTER(WHERE nutrition_ready AND dossier_ready AND identity_ready),
   'identityPending',coalesce(jsonb_agg(key ORDER BY key) FILTER(WHERE NOT identity_ready),'[]'),
   'nutritionPending',coalesce(jsonb_agg(key ORDER BY key) FILTER(WHERE identity_ready AND dossier_ready AND NOT nutrition_ready),'[]'))
 FROM states
$$;

CREATE FUNCTION public.staging_source_review_read_v62() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM potok_nutrition.staging_source_review_actor_v62();
 RETURN potok_nutrition.staging_source_review_status_v62(potok_nutrition.staging_source_review_payload_v62());
END $$;

CREATE FUNCTION public.staging_source_review_apply_v62(p_phase text,p_key text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE p jsonb;s jsonb;request jsonb;receipt jsonb;d text;status jsonb; actor uuid;
BEGIN
 actor:=potok_nutrition.staging_source_review_actor_v62();
 IF p_phase IS NULL OR p_key IS NULL OR p_phase NOT IN ('identity','nutrition') OR p_key NOT IN ('15066','15175') THEN RAISE EXCEPTION 'V62_BAD_REQUEST';END IF;
 p:=potok_nutrition.staging_source_review_payload_v62();
 SELECT value INTO STRICT s FROM jsonb_array_elements(p->'newSources') WHERE value->>'key'=p_key;
 PERFORM potok_nutrition.staging_menu_source_v62(p,p_key);
 status:=potok_nutrition.staging_source_review_status_v62(p);
 IF p_phase='identity' THEN
   IF NOT (status->'identityPending' ? p_key) THEN RETURN status;END IF;
   request:=jsonb_build_object('contract','potok-food-evidence-review-request-v1','kind','REVIEW_APPROVED','idempotencyReference',s->>'canonicalRequestRef','proposal',s->'proposal','proposalDigest',s->>'canonicalProposalDigest','retainedSource',s->'canonicalRetainedSource','expectedHead',NULL);
   receipt:=public.food_evidence_review_v1(request::text);
   IF receipt#>>'{event,authorityContext,actorId}' IS DISTINCT FROM actor::text OR receipt#>>'{event,target,canonicalFoodId}' IS DISTINCT FROM s#>>'{proposal,canonicalFoodId}' THEN RAISE EXCEPTION 'V62_BAD_RECEIPT';END IF;
 ELSE
   IF NOT (status->'nutritionPending' ? p_key) THEN RAISE EXCEPTION 'V62_DOSSIER_NOT_READY'; END IF;
   SELECT a.digest INTO STRICT d FROM potok_food_evidence.exact_sources_v2 a JOIN potok_food_evidence.current_heads_v1 h ON h.canonical_food_id=a.canonical_food_id AND h.food_state=a.food_state AND h.target_kind='CANONICAL_REVIEWED_REVISION' AND h.revision_id=a.canonical_revision_id AND h.digest=a.canonical_revision_digest
   WHERE a.canonical_food_id=(s#>>'{proposal,canonicalFoodId}')::uuid AND a.food_state=s#>>'{proposal,foodState}' AND a.proposal->'numericInput'=s->'numericInput' AND a.proposal->'retainedSource'=s->'nutritionRetainedSource';
   request:=jsonb_build_object('contract','potok-exact-food-nutrition-review-request-v2','kind','REVIEW_APPROVED','idempotencyReference',s->>'nutritionRequestRef','sourceProposalDigest',d,'expectedHead',NULL);
   receipt:=public.food_nutrition_review_v2(request::text);
   IF receipt->>'actorId' IS DISTINCT FROM actor::text OR (receipt->>'eventRaw')::jsonb#>>'{target,canonicalFoodId}' IS DISTINCT FROM s#>>'{proposal,canonicalFoodId}' THEN RAISE EXCEPTION 'V62_BAD_RECEIPT';END IF;
 END IF;
 PERFORM potok_nutrition.staging_source_review_actor_v62();
 status:=potok_nutrition.staging_source_review_status_v62(p);
 IF p_phase='identity' AND status->'identityPending' ? p_key OR p_phase='nutrition' AND status->'nutritionPending' ? p_key THEN RAISE EXCEPTION 'V62_NOT_CONFIRMED';END IF;
 RETURN status;
END $$;

REVOKE ALL ON FUNCTION potok_nutrition.staging_source_review_actor_v62(),potok_nutrition.staging_source_review_payload_v62(),potok_nutrition.staging_source_review_status_v62(jsonb),public.staging_source_review_read_v62(),public.staging_source_review_apply_v62(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staging_source_review_read_v62(),public.staging_source_review_apply_v62(text,text) TO authenticated;
COMMIT;
