-- STAGING ONLY. Derived, sealed catalog cache. Food authority remains live.
-- No user rows, calorie bands, meal policies, source pins or timeouts changed.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s'; -- one-time migration materialization only
DO $$ BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' OR (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049' THEN RAISE EXCEPTION 'V34_WRONG_CLUSTER'; END IF;
 IF EXISTS(SELECT FROM (VALUES
 ('potok_nutrition.staging_breakfast_catalog_v33(text)','7536839a10da6c7cd91b7a4d182902a9',false),
 ('potok_nutrition.staging_breakfast_payload_v33(text)','e87f9c16a49a71e8955b55ab6e2483ca',false),
 ('potok_nutrition.staging_breakfast_heads_v33(text)','158b0dd8ea32d0cbdcca82684c3395cd',false),
 ('public.staging_personal_next_week_v32(uuid, text, text, jsonb, integer, integer, integer, date, text)','9677dbdd19fdcdcd71b92080dc1849ff',true)
 ) e(sig,digest,definer) WHERE (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure(sig)) IS DISTINCT FROM digest OR (SELECT prosecdef FROM pg_proc WHERE oid=to_regprocedure(sig)) IS DISTINCT FROM definer) THEN RAISE EXCEPTION 'V34_STALE_BASE'; END IF;
END $$;
CREATE TABLE potok_nutrition.staging_menu_catalog_cache_v34(
 revision text PRIMARY KEY CHECK(revision IN (
 '4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e',
 'c5f2c3db6176c13ad3203f28292f3bd9a3461dc6cece591b8ded8c05f9cf428f',
 '13771aeb4d11477608f877233cd2fd24c22d91ca9ca81e92f824ed347765cd4e',
 '7966ff4d464c920ce98ad7fadaf8e5f12a933f4460a0acc0822130bb8749837d')),
 catalog jsonb NOT NULL CHECK(jsonb_typeof(catalog)='array'),
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
 expected_heads jsonb NOT NULL CHECK(jsonb_typeof(expected_heads)='array'),
 inputs_fingerprint jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
ALTER TABLE potok_nutrition.staging_menu_catalog_cache_v34 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_menu_catalog_cache_v34 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON potok_nutrition.staging_menu_catalog_cache_v34 FROM PUBLIC,anon,authenticated,service_role;
-- A cheap equality/sha guard for the input bytes, not a replacement of the
-- existing canonical digest protocol. Original compiler and canonical digests
-- are run before materializing any row; subsequent drift fails closed.
CREATE FUNCTION potok_nutrition.staging_menu_cache_inputs_v34() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE component jsonb;variety jsonb;policy jsonb;manifest jsonb;defs jsonb;
BEGIN
 SELECT payload INTO STRICT component FROM potok_nutrition.staging_component_reference_v2 WHERE singleton AND catalog_digest='1102c74f539147d40e29af025a5af96def98e5971ef20cd48a9c967536fac24b';
 SELECT payload INTO STRICT variety FROM potok_nutrition.staging_component_variety_reference_v3 WHERE singleton AND catalog_digest='c1461aacd20da8ca0f497ff044e2fbe58eafa7c56ea1d4505662ddde17799c55';
 SELECT payload INTO STRICT policy FROM potok_nutrition.staging_multi_goal_ref_v4 WHERE singleton AND catalog_digest='4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e';
 SELECT m.manifest_snapshot INTO STRICT manifest FROM potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2 h JOIN potok_nutrition.adaptive_nutrition_candidate_manifests_v2 m ON m.manifest_revision=h.current_manifest_revision WHERE m.manifest_revision='74ee605a-eb33-4997-a35e-181573650000' AND encode(m.canonical_digest,'hex')='46a2848bc3cf0e163b9b6a1a7b969dd72eafc6217c0148711fa1d04c06430be4' AND m.publication_state='PUBLISHED';
 SELECT jsonb_object_agg(p.proname,jsonb_build_object('body',md5(p.prosrc),'definer',p.prosecdef,'volatility',p.provolatile,'config',p.proconfig) ORDER BY p.proname) INTO defs FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='potok_nutrition' AND p.proname IN (
 'staging_nutrition_pilot_catalog_v1','staging_component_source_v2','staging_component_compile_v2','staging_component_catalog_v2','staging_component_variety_catalog_v3','staging_multi_goal_catalog_v4',
 'staging_source_review_payload_v15','staging_source_review_payload_v27','staging_source_review_payload_v29','staging_fact_heads_v25',
 'staging_snack_additions_v28','staging_snack_additions_v30','staging_breakfast_additions_v33','staging_snack_catalog_v28','staging_snack_catalog_v30','staging_snack_payload_v28','staging_snack_payload_v30','staging_snack_heads_v28','staging_snack_heads_v30');
 IF defs IS NULL OR (SELECT count(*) FROM jsonb_object_keys(defs))<>19 THEN RAISE EXCEPTION 'V34_COMPILER_INPUT'; END IF;
 RETURN jsonb_build_object('component',encode(extensions.digest(convert_to(component::text,'UTF8'),'sha256'),'hex'),
 'variety',encode(extensions.digest(convert_to(variety::text,'UTF8'),'sha256'),'hex'),
 'policy',encode(extensions.digest(convert_to(policy::text,'UTF8'),'sha256'),'hex'),
 'manifest',encode(extensions.digest(convert_to(manifest::text,'UTF8'),'sha256'),'hex'),'definitions',defs);
END $$;
-- Materialize only the fully verified reference data. Not a source review,
-- not a user plan, and not a new authority ledger.
DO $$
DECLARE v text;c jsonb;p jsonb;h jsonb;f jsonb:=potok_nutrition.staging_menu_cache_inputs_v34();n int;pin text;
BEGIN
 FOR v,n,pin IN SELECT * FROM (VALUES
 ('4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e',99,'49f3c1494f63347cc9b99cbc45c9edd421b739c9bcedd6cddc1545d1a3f076cd'),
 ('c5f2c3db6176c13ad3203f28292f3bd9a3461dc6cece591b8ded8c05f9cf428f',104,'9f221859213a83997a5f7ee91bc7f3b7aaf2f54af037586e46f4ba1a63bfc159'),
 ('13771aeb4d11477608f877233cd2fd24c22d91ca9ca81e92f824ed347765cd4e',110,'1e4181ddde74cb204b96adbf15dbc1c64530a3bd407482d565e781bad31f7d4e'),
 ('7966ff4d464c920ce98ad7fadaf8e5f12a933f4460a0acc0822130bb8749837d',116,'1e4181ddde74cb204b96adbf15dbc1c64530a3bd407482d565e781bad31f7d4e')
 ) as expected(revision,n,pin) LOOP
  c:=potok_nutrition.staging_breakfast_catalog_v33(v);
  p:=potok_nutrition.staging_breakfast_payload_v33(v);
  h:=potok_nutrition.staging_breakfast_heads_v33(v);
  IF jsonb_array_length(c) IS DISTINCT FROM n OR jsonb_array_length(h) IS DISTINCT FROM (CASE n WHEN 99 THEN 86 WHEN 104 THEN 90 ELSE 95 END)
   OR potok_food_evidence.digest_v1(CASE n WHEN 99 THEN 'potok-staging-fact-heads-v25' WHEN 104 THEN 'potok-staging-fact-heads-v28' ELSE 'potok-staging-fact-heads-v30' END,h) IS DISTINCT FROM pin
  THEN RAISE EXCEPTION 'V34_CACHE_BUILD'; END IF;
  INSERT INTO potok_nutrition.staging_menu_catalog_cache_v34(revision,catalog,payload,expected_heads,inputs_fingerprint) VALUES(v,c,p,h,f);
 END LOOP;
 IF potok_nutrition.staging_menu_cache_inputs_v34() IS DISTINCT FROM f THEN RAISE EXCEPTION 'V34_INPUT_DRIFT'; END IF;
END $$;
CREATE FUNCTION potok_nutrition.staging_menu_cache_seal_v34() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN RAISE EXCEPTION 'V34_CACHE_IMMUTABLE'; END $$;
CREATE TRIGGER staging_menu_cache_seal_v34 BEFORE INSERT OR UPDATE OR DELETE ON potok_nutrition.staging_menu_catalog_cache_v34 FOR EACH ROW EXECUTE FUNCTION potok_nutrition.staging_menu_cache_seal_v34();
CREATE TRIGGER staging_menu_cache_no_truncate_v34 BEFORE TRUNCATE ON potok_nutrition.staging_menu_catalog_cache_v34 FOR EACH STATEMENT EXECUTE FUNCTION potok_nutrition.staging_menu_cache_seal_v34();
-- Check live reviewed heads with the same joins and invalidation predicates
-- as V25/V28/V30. Compare every identity, state, revision, digest and per100
-- value to the pinned snapshot. Return LIVE heads, not cache heads.
CREATE FUNCTION potok_nutrition.staging_menu_cache_read_v34(p_revision text,p_verify_heads boolean)
RETURNS TABLE(catalog jsonb,payload jsonb,heads jsonb)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE r potok_nutrition.staging_menu_catalog_cache_v34%ROWTYPE;live_heads jsonb;water jsonb;
BEGIN
 SELECT * INTO r FROM potok_nutrition.staging_menu_catalog_cache_v34 x WHERE x.revision=p_revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'V33_CATALOG_REVISION'; END IF;
 IF potok_nutrition.staging_menu_cache_inputs_v34() IS DISTINCT FROM r.inputs_fingerprint THEN RAISE EXCEPTION 'V34_INPUT_DRIFT'; END IF;
 IF p_verify_heads IS NULL THEN RAISE EXCEPTION 'V34_SCOPE'; END IF;
 -- Preserve V33 read semantics: historic reference descriptions remain
 -- viewable when a newly reviewed source is invalidated. Only live exact
 -- projection/writes require the full current source pin. The baseline linked
 -- definitions and values, which the old catalog compiler checked, still
 -- must match. This set-based check is equivalent to those individual lookups.
 IF EXISTS(SELECT FROM jsonb_array_elements(r.payload->'linkedSources') x
 WHERE x->>'kind'='LINKED_CURRENT_SOURCE' AND NOT EXISTS(
 SELECT FROM potok_food_evidence.exact_heads_v2 h JOIN potok_food_evidence.exact_revisions_v2 e ON e.revision_id=h.revision_id AND e.digest=h.digest
 JOIN potok_food_evidence.current_heads_v1 c ON c.canonical_food_id=h.canonical_food_id AND c.food_state=h.food_state AND c.target_kind='CANONICAL_REVIEWED_REVISION'
 WHERE h.canonical_food_id=(x->>'foodId')::uuid AND h.food_state=x->>'state' AND h.revision_id=(x->>'revision')::uuid AND h.digest=x->>'digest' AND c.revision_id=(x->>'canonicalRevision')::uuid AND c.digest=x->>'canonicalDigest'
 AND NOT EXISTS(SELECT FROM unnest(ARRAY['calories','protein','fat','carbs','fiber']) k WHERE (e.snapshot#>>ARRAY['sourceProposal','numericInput','mappedDecimalText',k])::numeric IS DISTINCT FROM (x#>>ARRAY['values',k])::numeric)
 )) THEN RAISE EXCEPTION 'V34_LINKED_SOURCE_DRIFT'; END IF;
 IF p_verify_heads THEN
 WITH ids AS (SELECT (x->>'id')::uuid id,x->>'state' state FROM jsonb_array_elements(r.expected_heads) x)
 SELECT jsonb_agg(jsonb_build_object('id',i.id,'state',i.state,'revision',e.revision_id,'digest',e.digest,'sourceDigest',e.source_digest,'canonicalRevision',c.revision_id,'canonicalDigest',c.digest,'per100',e.snapshot#>'{sourceProposal,numericInput,mappedDecimalText}') ORDER BY i.id,i.state)
 INTO live_heads FROM ids i
 JOIN potok_food_evidence.exact_heads_v2 h ON h.canonical_food_id=i.id AND h.food_state=i.state
 JOIN potok_food_evidence.exact_revisions_v2 e ON e.revision_id=h.revision_id AND h.digest=e.digest
 JOIN potok_food_evidence.current_heads_v1 c ON c.canonical_food_id=i.id AND c.food_state=i.state AND c.target_kind='CANONICAL_REVIEWED_REVISION'
 JOIN potok_food_evidence.exact_sources_v2 x ON x.digest=e.source_digest AND x.canonical_revision_id=c.revision_id AND x.canonical_revision_digest=c.digest
 WHERE potok_food_evidence.invalidated_v1('CANONICAL_REVIEWED_REVISION',c.revision_id) IS NULL
 AND NOT EXISTS(SELECT 1 FROM potok_food_evidence.exact_events_v2 z WHERE z.kind='INVALIDATION' AND z.target_revision_id=e.revision_id);
 IF live_heads IS DISTINCT FROM r.expected_heads THEN RAISE EXCEPTION 'V34_SOURCE_CHANGED'; END IF;
 END IF;
 water:=potok_nutrition.staging_component_source_v2(r.payload,'14411');
 IF water->>'kind' IS DISTINCT FROM 'WATER' OR EXISTS(SELECT FROM jsonb_each_text(water->'values') v WHERE v.value::numeric<>0) THEN RAISE EXCEPTION 'V25_WATER'; END IF;
 RETURN QUERY SELECT r.catalog,r.payload,live_heads;
END $$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_menu_cache_inputs_v34(),potok_nutrition.staging_menu_cache_seal_v34(),potok_nutrition.staging_menu_cache_read_v34(text,boolean) FROM PUBLIC,anon,authenticated,service_role;
-- Keep the existing RPCs, validation, locks, date and history behavior.
-- Only change how their versioned reference inputs are resolved.
CREATE OR REPLACE FUNCTION potok_nutrition.staging_breakfast_catalog_v33(revision text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT catalog FROM potok_nutrition.staging_menu_cache_read_v34(revision,false)
$$;
CREATE OR REPLACE FUNCTION potok_nutrition.staging_breakfast_payload_v33(revision text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT payload FROM potok_nutrition.staging_menu_cache_read_v34(revision,false)
$$;
CREATE OR REPLACE FUNCTION potok_nutrition.staging_breakfast_heads_v33(revision text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT heads FROM potok_nutrition.staging_menu_cache_read_v34(revision,true)
$$;
-- Verify each cache row with live authority before committing.
DO $$ DECLARE n int;BEGIN
 SELECT count(*) INTO n FROM potok_nutrition.staging_menu_catalog_cache_v34 r CROSS JOIN LATERAL potok_nutrition.staging_menu_cache_read_v34(r.revision,true) c WHERE c.catalog=r.catalog AND c.payload=r.payload AND c.heads=r.expected_heads;
 IF n<>4 THEN RAISE EXCEPTION 'V34_CACHE_READY'; END IF;
END $$;
COMMIT;
