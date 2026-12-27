-- STAGING ONLY: V3 variety policy; retains v2 sources, prior tests and working POTOK.
-- No shared food/recipe publication, old pilot, diary, real goals or plan activation changes.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' OR (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049' THEN RAISE EXCEPTION 'COMPONENT_PILOT_WRONG_CLUSTER'; END IF;
 IF NOT EXISTS(SELECT FROM potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2 h JOIN potok_nutrition.adaptive_nutrition_candidate_manifests_v2 m ON m.manifest_revision=h.current_manifest_revision WHERE m.manifest_revision='74ee605a-eb33-4997-a35e-181573650000' AND encode(m.canonical_digest,'hex')='46a2848bc3cf0e163b9b6a1a7b969dd72eafc6217c0148711fa1d04c06430be4' AND m.publication_state='PUBLISHED') THEN RAISE EXCEPTION 'COMPONENT_PILOT_OLD_MANIFEST_CHANGED'; END IF;
END $$;
CREATE TABLE potok_nutrition.staging_component_variety_reference_v3(singleton boolean PRIMARY KEY CHECK(singleton),catalog_digest text NOT NULL CHECK(catalog_digest='c1461aacd20da8ca0f497ff044e2fbe58eafa7c56ea1d4505662ddde17799c55'),payload jsonb NOT NULL);
CREATE TABLE potok_nutrition.staging_component_variety_access_v3(account_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE, expires_at timestamptz NOT NULL);
CREATE TABLE potok_nutrition.staging_component_variety_drafts_v3(account_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,version int NOT NULL CHECK(version>0),catalog_digest text NOT NULL CHECK(catalog_digest='c1461aacd20da8ca0f497ff044e2fbe58eafa7c56ea1d4505662ddde17799c55'),week jsonb NOT NULL,draft jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT statement_timestamp(),PRIMARY KEY(account_id,version));
ALTER TABLE potok_nutrition.staging_component_variety_reference_v3 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_component_variety_reference_v3 FORCE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_component_variety_access_v3 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_component_variety_access_v3 FORCE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_component_variety_drafts_v3 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_component_variety_drafts_v3 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON potok_nutrition.staging_component_variety_reference_v3,potok_nutrition.staging_component_variety_access_v3,potok_nutrition.staging_component_variety_drafts_v3 FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION potok_nutrition.staging_component_variety_catalog_v3() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE policy jsonb; p jsonb; prior jsonb; expected jsonb; actual jsonb; recipe jsonb; projection jsonb; c jsonb:='[]';
BEGIN
 SELECT payload INTO STRICT policy FROM potok_nutrition.staging_component_variety_reference_v3 WHERE singleton AND catalog_digest='c1461aacd20da8ca0f497ff044e2fbe58eafa7c56ea1d4505662ddde17799c55';
 IF potok_food_evidence.digest_v1('potok-staging-component-variety-reference-v3',policy)<>'c1461aacd20da8ca0f497ff044e2fbe58eafa7c56ea1d4505662ddde17799c55' OR jsonb_array_length(policy)<>47 THEN RAISE EXCEPTION 'VARIETY_POLICY_DRIFT'; END IF;
 SELECT payload INTO STRICT p FROM potok_nutrition.staging_component_reference_v2 WHERE singleton AND catalog_digest='1102c74f539147d40e29af025a5af96def98e5971ef20cd48a9c967536fac24b';
 IF potok_food_evidence.digest_v1('potok-staging-component-catalog-reference-v2',p)<>'1102c74f539147d40e29af025a5af96def98e5971ef20cd48a9c967536fac24b' OR p->>'stageOnly'<>'true' OR p->>'mayPublish'<>'false' THEN RAISE EXCEPTION 'VARIETY_REFERENCE_DRIFT'; END IF;
 prior:=potok_nutrition.staging_component_catalog_v2();
 FOR expected IN SELECT value FROM jsonb_array_elements(policy) LOOP
  SELECT value INTO actual FROM jsonb_array_elements(prior) WHERE value->>'id'=expected->>'id';
  IF NOT FOUND THEN
   SELECT value INTO STRICT recipe FROM jsonb_array_elements(p->'recipes') WHERE value->>'id'=expected->>'id';
   actual:=potok_nutrition.staging_component_compile_v2(p,recipe||jsonb_build_object('repeatFamily',expected->>'repeatFamily','dominantFamily',expected->>'dominantFamily','proteinSource',expected->'proteinSource','produceSource',expected->'produceSource'));
  END IF;
  SELECT jsonb_object_agg(key,value) INTO projection FROM jsonb_each(actual) WHERE expected ? key;
  IF projection IS DISTINCT FROM expected THEN RAISE EXCEPTION 'VARIETY_CATALOG_MISMATCH: %',expected->>'id'; END IF;
  c:=c||jsonb_build_array(actual);
 END LOOP;
 IF jsonb_array_length(c)<>47 OR (SELECT count(DISTINCT value->>'id') FROM jsonb_array_elements(c))<>47 THEN RAISE EXCEPTION 'VARIETY_CATALOG_COUNT'; END IF;
 RETURN c;
END $$;
CREATE FUNCTION potok_nutrition.staging_component_variety_actor_v3() RETURNS uuid LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=auth.uid(); sid text:=auth.jwt()->>'session_id';
BEGIN
 IF (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049' OR actor IS NULL OR sid IS NULL OR sid !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RAISE EXCEPTION 'COMPONENT_ACCESS' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT FROM auth.sessions s WHERE s.id=sid::uuid AND s.user_id=actor) OR NOT EXISTS(SELECT FROM potok_nutrition.staging_component_variety_access_v3 a WHERE a.account_id=actor AND a.expires_at>statement_timestamp()) THEN RAISE EXCEPTION 'COMPONENT_ACCESS' USING ERRCODE='42501'; END IF; RETURN actor;
END $$;
-- Local, read-only validator draft. Not a migration or public API.
-- The caller MUST bind the catalog to the independently recompiled reference
-- payload, with an approved version/digest and scoped session. No client catalog.
-- Only distinct lunch/dinner main families accepted here. Repeated-main fallback
-- needs separate, independently verified feasibility evidence before server admission.
CREATE FUNCTION potok_nutrition.staging_component_variety_validate_v3(w jsonb,catalog jsonb,ver int) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE d jsonb; p jsonb; r jsonb; id text; k text; n jsonb; daily jsonb; allfacts jsonb:='[]'; dayfacts jsonb; days jsonb:='[]'; meals jsonb; components jsonb; main_count int; side_count int; day_n int:=0; slot_n int; c numeric; low numeric; high numeric; types text[]:=ARRAY['breakfast','lunch','dinner','snack']; signature text; signatures text[]; has_produce boolean; main_families text[]; week_signatures text[]:=ARRAY[]::text[]; day_signature text;
BEGIN
 IF w IS NULL OR pg_column_size(w)>16384 OR jsonb_typeof(w)<>'array' OR jsonb_array_length(w)<>7 OR ver<1 THEN RAISE EXCEPTION 'INVALID_WEEK'; END IF;
 FOR d IN SELECT value FROM jsonb_array_elements(w) LOOP
  day_n:=day_n+1; slot_n:=0; main_families:=ARRAY[]::text[]; meals:='[]'; dayfacts:='[]'; signatures:=ARRAY[]::text[]; daily:='{"calories":0,"protein":0,"fat":0,"carbs":0,"fiber":0}';
  IF jsonb_typeof(d)<>'array' OR jsonb_array_length(d)<>4 THEN RAISE EXCEPTION 'INVALID_DAY'; END IF;
  FOR p IN SELECT value FROM jsonb_array_elements(d) LOOP
   slot_n:=slot_n+1; main_count:=0;side_count:=0;has_produce:=false;components:='[]';n:='{"calories":0,"protein":0,"fat":0,"carbs":0,"fiber":0}';
   IF jsonb_typeof(p)<>'array' OR jsonb_array_length(p) NOT BETWEEN 1 AND 2 OR (SELECT count(DISTINCT value) FROM jsonb_array_elements(p))<>jsonb_array_length(p) THEN RAISE EXCEPTION 'INVALID_PLATE'; END IF;
   SELECT string_agg(value,'|' ORDER BY value) INTO signature FROM jsonb_array_elements_text(p); IF signature=ANY(signatures) THEN RAISE EXCEPTION 'IDENTICAL_PLATE'; END IF; signatures:=array_append(signatures,signature);
   FOR id IN SELECT value FROM jsonb_array_elements_text(p) LOOP
    SELECT value INTO STRICT r FROM jsonb_array_elements(catalog) WHERE value->>'id'=id;
    IF (r->>'specialty')::boolean OR (r->>'expensive')::boolean OR
      NOT ((r->'allowedMealTypes') ? types[slot_n] OR (id='59718a40-3152-5196-919c-aabeabae2fa7' AND slot_n IN (2,3))) THEN RAISE EXCEPTION 'RECIPE_INELIGIBLE'; END IF;
    IF slot_n=4 AND id NOT IN ('2625d36f-2671-5f16-b50e-333f87a6b4fb','5bcd8e31-53f4-5f25-a81e-8d1b87c5336b','e73bd691-ae63-5583-b4c5-cc00a11c9e1f','448e0ba3-30ab-53ee-b288-99e699d8e23f','D31','B14') THEN RAISE EXCEPTION 'SNACK_INELIGIBLE'; END IF;
    IF r->>'role'='MAIN_COMPONENT' AND (r->>'anchor'='COMPLETE' AND jsonb_array_length(p)=1 OR r->>'anchor'='PARTIAL' AND jsonb_array_length(p)=2 AND slot_n IN (2,3)) THEN
     IF slot_n<>4 AND (r->>'proteinSource')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'PROTEIN_MISSING'; END IF;main_count:=main_count+1; IF slot_n IN (2,3) THEN main_families:=array_append(main_families,r->>'repeatFamily'); END IF; IF p->>0<>id THEN RAISE EXCEPTION 'MAIN_FIRST'; END IF;
    ELSIF r->>'role'='CARB_SIDE' AND r->>'anchor'='NONE' AND jsonb_array_length(p)=2 AND slot_n IN (2,3) THEN side_count:=side_count+1;
    ELSE RAISE EXCEPTION 'ROLE_INELIGIBLE'; END IF;
    has_produce:=has_produce OR coalesce((r->>'produceSource')::boolean,false);
    FOREACH k IN ARRAY ARRAY['calories','protein','fat','carbs','fiber'] LOOP n:=jsonb_set(n,ARRAY[k],to_jsonb((n->>k)::numeric+(r#>>ARRAY['nutrition',k])::numeric)); END LOOP;
    dayfacts:=dayfacts||jsonb_build_array(jsonb_build_object('day',day_n,'id',id,'repeatFamily',r->>'repeatFamily','dominantFamily',r->>'dominantFamily','reusable',r->>'reusable','role',r->>'role'));
    components:=components||jsonb_build_array(r);
   END LOOP;
   IF main_count<>1 OR side_count<>jsonb_array_length(p)-1 OR (slot_n<>4 AND NOT has_produce) THEN RAISE EXCEPTION 'PLATE_COMPOSITION'; END IF;
   low:=1703*(ARRAY[.25,.20,.20,.10]::numeric[])[slot_n];high:=1703*(ARRAY[.35,.35,.35,.20]::numeric[])[slot_n];c:=(n->>'calories')::numeric;
   IF c<low OR c>high THEN RAISE EXCEPTION 'SLOT_RANGE'; END IF;
   FOREACH k IN ARRAY ARRAY['calories','protein','fat','carbs','fiber'] LOOP daily:=jsonb_set(daily,ARRAY[k],to_jsonb((daily->>k)::numeric+(n->>k)::numeric)); END LOOP;
   meals:=meals||jsonb_build_array(jsonb_build_object('mealType',types[slot_n],'components',components,'nutrition',n));
  END LOOP;
  IF (daily->>'calories')::numeric NOT BETWEEN 1653 AND 1753 OR (daily->>'protein')::numeric NOT BETWEEN 130.5 AND 159.5 OR (daily->>'fat')::numeric NOT BETWEEN 58.5 AND 71.5 OR (daily->>'carbs')::numeric NOT BETWEEN 113.9 AND 154.1 THEN RAISE EXCEPTION 'DAILY_TARGET'; END IF;
  IF EXISTS(SELECT FROM jsonb_array_elements(dayfacts) e GROUP BY e->>'id' HAVING count(*)>2 OR count(*)>1 AND NOT bool_and((e->>'reusable')::boolean)) THEN RAISE EXCEPTION 'DAY_REPEAT'; END IF;
  IF cardinality(main_families)<>2 OR main_families[1]=main_families[2] THEN RAISE EXCEPTION 'SAME_MAIN'; END IF;
  SELECT string_agg(x,E'\n' ORDER BY x) INTO day_signature FROM unnest(signatures) x;
  IF day_signature=ANY(week_signatures) THEN RAISE EXCEPTION 'IDENTICAL_DAY'; END IF;
  week_signatures:=array_append(week_signatures,day_signature);
  allfacts:=allfacts||(SELECT jsonb_agg(DISTINCT value) FROM jsonb_array_elements(dayfacts));
  days:=days||jsonb_build_array(jsonb_build_object('day',day_n,'meals',meals,'totals',daily));
 END LOOP;
 IF EXISTS(SELECT FROM jsonb_array_elements(allfacts) e GROUP BY e->>'id' HAVING count(*)>2 OR max((e->>'day')::int)-min((e->>'day')::int)>1) OR EXISTS(SELECT FROM jsonb_array_elements(allfacts) e GROUP BY e->>'repeatFamily' HAVING count(*)>3) OR EXISTS(SELECT FROM jsonb_array_elements(allfacts) e GROUP BY e->>'dominantFamily' HAVING count(*)>4) THEN RAISE EXCEPTION 'WEEK_REPEAT'; END IF;
 RETURN jsonb_build_object('contract','potok-staging-component-variety-draft-v3','catalogDigest','c1461aacd20da8ca0f497ff044e2fbe58eafa7c56ea1d4505662ddde17799c55','status','TEST_REFERENCE_ONLY','version',ver,'days',days,'mayActivate',false,'createsDiaryFact',false,'createsCookEvent',false,'createdAt',statement_timestamp());
END $$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_component_variety_validate_v3(jsonb,jsonb,int) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.staging_component_variety_read_v3() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_component_variety_actor_v3(); saved jsonb;
BEGIN SELECT draft INTO saved FROM potok_nutrition.staging_component_variety_drafts_v3 WHERE account_id=actor ORDER BY version DESC LIMIT 1; RETURN jsonb_build_object('contract','potok-staging-component-variety-pilot-v3','catalogDigest','c1461aacd20da8ca0f497ff044e2fbe58eafa7c56ea1d4505662ddde17799c55','catalog',potok_nutrition.staging_component_variety_catalog_v3(),'draft',saved); END $$;
CREATE FUNCTION public.staging_component_variety_save_v3(p_catalog_digest text,p_week jsonb) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_component_variety_actor_v3(); prior potok_nutrition.staging_component_variety_drafts_v3%ROWTYPE; saved jsonb;
BEGIN
 IF p_catalog_digest IS DISTINCT FROM 'c1461aacd20da8ca0f497ff044e2fbe58eafa7c56ea1d4505662ddde17799c55' THEN RAISE EXCEPTION 'CATALOG_CHANGED'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-component-variety-v3:'||actor::text,0));
 SELECT * INTO prior FROM potok_nutrition.staging_component_variety_drafts_v3 WHERE account_id=actor ORDER BY version DESC LIMIT 1;
 IF FOUND THEN IF prior.week IS DISTINCT FROM p_week THEN RAISE EXCEPTION 'DRAFT_EXISTS'; END IF;RETURN prior.draft;END IF;
 saved:=potok_nutrition.staging_component_variety_validate_v3(p_week,potok_nutrition.staging_component_variety_catalog_v3(),1);
 INSERT INTO potok_nutrition.staging_component_variety_drafts_v3(account_id,version,catalog_digest,week,draft) VALUES(actor,1,p_catalog_digest,p_week,saved);RETURN saved;
END $$;
CREATE FUNCTION public.staging_component_variety_swap_side_v3(p_version int,p_day int,p_slot int,p_new_side text) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_component_variety_actor_v3(); prior potok_nutrition.staging_component_variety_drafts_v3%ROWTYPE; plate jsonb; path text[]; updated jsonb; saved jsonb;
BEGIN
 IF p_day NOT BETWEEN 1 AND 7 OR p_slot NOT IN (2,3) OR p_new_side IS NULL OR p_new_side NOT IN ('G03','G04','G09','G05','G07') THEN RAISE EXCEPTION 'SWAP_SCOPE'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-component-variety-v3:'||actor::text,0));
 SELECT * INTO STRICT prior FROM potok_nutrition.staging_component_variety_drafts_v3 WHERE account_id=actor ORDER BY version DESC LIMIT 1;
 IF prior.version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'STALE_DRAFT'; END IF;
 path:=ARRAY[(p_day-1)::text,(p_slot-1)::text];plate:=prior.week#>path;
 IF jsonb_typeof(plate)<>'array' OR jsonb_array_length(plate)<>2 OR plate->>1=p_new_side THEN RAISE EXCEPTION 'SIDE_NOT_REPLACEABLE'; END IF;
 updated:=jsonb_set(prior.week,path||ARRAY['1'],to_jsonb(p_new_side),false);
 saved:=potok_nutrition.staging_component_variety_validate_v3(updated,potok_nutrition.staging_component_variety_catalog_v3(),prior.version+1);
 INSERT INTO potok_nutrition.staging_component_variety_drafts_v3(account_id,version,catalog_digest,week,draft) VALUES(actor,prior.version+1,prior.catalog_digest,updated,saved);RETURN saved;
END $$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_component_variety_catalog_v3(),potok_nutrition.staging_component_variety_actor_v3() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.staging_component_variety_read_v3(),public.staging_component_variety_save_v3(text,jsonb),public.staging_component_variety_swap_side_v3(int,int,int,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staging_component_variety_read_v3(),public.staging_component_variety_save_v3(text,jsonb),public.staging_component_variety_swap_side_v3(int,int,int,text) TO authenticated;

-- POLICY_PAYLOAD_INSERT: exact approved reference projection, not user data.
__POLICY_INSERT__
DO $$ DECLARE c jsonb; BEGIN c:=potok_nutrition.staging_component_variety_catalog_v3(); IF jsonb_array_length(c)<>47 THEN RAISE EXCEPTION 'VARIETY_CATALOG_READY'; END IF; END $$;
INSERT INTO potok_nutrition.staging_component_variety_access_v3(account_id,expires_at)
SELECT id,statement_timestamp()+interval '24 hours' FROM auth.users WHERE lower(email)='__TEST_ACCOUNT_EMAIL__';
DO $$ BEGIN IF (SELECT count(*) FROM potok_nutrition.staging_component_variety_access_v3)<>1 THEN RAISE EXCEPTION 'TEST_ACCOUNT_REQUIRED'; END IF; END $$;
COMMIT;
