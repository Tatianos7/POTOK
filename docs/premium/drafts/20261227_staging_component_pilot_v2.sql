-- STAGING ONLY: private reference catalog + separate owner-scoped test drafts.
-- No shared food/recipe publication, old pilot, diary, real goals or plan activation changes.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' OR (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049' THEN RAISE EXCEPTION 'COMPONENT_PILOT_WRONG_CLUSTER'; END IF;
 IF NOT EXISTS(SELECT FROM potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2 h JOIN potok_nutrition.adaptive_nutrition_candidate_manifests_v2 m ON m.manifest_revision=h.current_manifest_revision WHERE m.manifest_revision='74ee605a-eb33-4997-a35e-181573650000' AND encode(m.canonical_digest,'hex')='46a2848bc3cf0e163b9b6a1a7b969dd72eafc6217c0148711fa1d04c06430be4' AND m.publication_state='PUBLISHED') THEN RAISE EXCEPTION 'COMPONENT_PILOT_OLD_MANIFEST_CHANGED'; END IF;
END $$;
CREATE TABLE potok_nutrition.staging_component_reference_v2(singleton boolean PRIMARY KEY CHECK(singleton),catalog_digest text NOT NULL CHECK(catalog_digest='__CATALOG_DIGEST__'),payload jsonb NOT NULL);
CREATE TABLE potok_nutrition.staging_component_access_v2(account_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE, expires_at timestamptz NOT NULL);
CREATE TABLE potok_nutrition.staging_component_drafts_v2(account_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,version int NOT NULL CHECK(version>0),catalog_digest text NOT NULL CHECK(catalog_digest='__CATALOG_DIGEST__'),week jsonb NOT NULL,draft jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT statement_timestamp(),PRIMARY KEY(account_id,version));
ALTER TABLE potok_nutrition.staging_component_reference_v2 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_component_reference_v2 FORCE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_component_access_v2 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_component_access_v2 FORCE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_component_drafts_v2 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_component_drafts_v2 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON potok_nutrition.staging_component_reference_v2,potok_nutrition.staging_component_access_v2,potok_nutrition.staging_component_drafts_v2 FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION potok_nutrition.staging_component_source_v2(p jsonb,source_key text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE s jsonb; n jsonb; b bytea; l text; h text; k text; v numeric; state text; kind text;
BEGIN
 SELECT value INTO s FROM jsonb_array_elements(p->'newSources') WHERE value->>'key'=source_key;
 IF FOUND THEN
  IF s->>'stageOnly'<>'true' OR s->>'sourceApproved'<>'false' OR s->>'runtimePublishable'<>'false' OR s#>>'{proposal,foodState}' NOT IN ('raw','dry','frozen','cooked','as-sold') THEN RAISE EXCEPTION 'SOURCE_SCOPE'; END IF;
  b:=decode(s#>>'{nutritionRetainedSource,bytesBase64}','base64'); h:=encode(extensions.digest(b,'sha256'),'hex');
  IF h IS DISTINCT FROM s#>>'{nutritionRetainedSource,sourceBytesSha256}' OR length(b) IS DISTINCT FROM (s#>>'{nutritionRetainedSource,byteLength}')::int OR b IS DISTINCT FROM decode(s#>>'{canonicalRetainedSource,bytesBase64}','base64') OR potok_food_evidence.digest_v1('potok-canonical-food-review-proposal-sha256-v1',s->'proposal') IS DISTINCT FROM s->>'canonicalProposalDigest' OR potok_food_evidence.numeric_input_exact_v2(s->'numericInput',h) IS DISTINCT FROM s->>'numericInputDigest' THEN RAISE EXCEPTION 'SOURCE_DIGEST'; END IF;
  l:=convert_from(b,'UTF8'); IF char_length(l)<>octet_length(l) THEN RAISE EXCEPTION 'TEST_SOURCE_ASCII_REQUIRED'; END IF; n:=s#>'{numericInput,mappedDecimalText}';
  IF trim(both '~' from split_part(l,'^',1)) IS DISTINCT FROM source_key OR trim(both '~' from split_part(l,'^',2)) IS DISTINCT FROM s#>>'{proposal,identitySnapshot,nameOriginal}' OR (n->>'calories')::numeric IS DISTINCT FROM split_part(l,'^',4)::numeric OR (n->>'protein')::numeric IS DISTINCT FROM split_part(l,'^',5)::numeric OR (n->>'fat')::numeric IS DISTINCT FROM split_part(l,'^',6)::numeric OR (n->>'fiber')::numeric IS DISTINCT FROM split_part(l,'^',9)::numeric OR (n->>'carbs')::numeric IS DISTINCT FROM split_part(l,'^',8)::numeric-split_part(l,'^',9)::numeric THEN RAISE EXCEPTION 'SOURCE_ARCHIVE_MISMATCH'; END IF;
  RETURN jsonb_build_object('state',s#>>'{proposal,foodState}','values',n,'kind','TEST_REFERENCE');
 END IF;
 SELECT value INTO STRICT s FROM jsonb_array_elements(p->'linkedSources') WHERE value->>'key'=source_key;
 IF s->>'kind'='WATER' THEN
  SELECT r.snapshot#>'{proposal,nutrition}' INTO STRICT n FROM potok_nonfood.nutrition_v1 r JOIN potok_nonfood.heads_v1 h ON h.revision_id=r.revision_id AND h.definition_id=r.definition_id AND h.kind='NUTRITION' AND h.digest=r.digest JOIN potok_nonfood.heads_v1 d ON d.definition_id=r.definition_id AND d.kind='DEFINITION' AND d.revision_id=r.definition_revision AND d.digest=r.definition_digest WHERE r.revision_id=(s->>'revision')::uuid AND r.definition_id=(s->>'definitionId')::uuid AND r.definition_revision=(s->>'definitionRevision')::uuid AND r.digest=s->>'digest';
 ELSE
  SELECT r.snapshot#>'{sourceProposal,numericInput,mappedDecimalText}' INTO STRICT n FROM potok_food_evidence.exact_heads_v2 h JOIN potok_food_evidence.exact_revisions_v2 r ON r.revision_id=h.revision_id AND r.digest=h.digest JOIN potok_food_evidence.current_heads_v1 c ON c.canonical_food_id=h.canonical_food_id AND c.food_state=h.food_state AND c.target_kind='CANONICAL_REVIEWED_REVISION' WHERE h.canonical_food_id=(s->>'foodId')::uuid AND h.food_state=s->>'state' AND h.revision_id=(s->>'revision')::uuid AND h.digest=s->>'digest' AND c.revision_id=(s->>'canonicalRevision')::uuid AND c.digest=s->>'canonicalDigest';
 END IF;
 FOREACH k IN ARRAY ARRAY['calories','protein','fat','carbs','fiber'] LOOP IF (n->>k)::numeric IS DISTINCT FROM (s#>>ARRAY['values',k])::numeric THEN RAISE EXCEPTION 'SOURCE_HEAD_DRIFT'; END IF; END LOOP;
 RETURN jsonb_build_object('state',s->>'state','values',n,'kind',s->>'kind');
END $$;
CREATE FUNCTION potok_nutrition.staging_component_compile_v2(p jsonb,r jsonb) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a jsonb; s jsonb; k text; grams numeric; base numeric; n jsonb:='{"calories":0,"protein":0,"fat":0,"carbs":0,"fiber":0}'; outn jsonb:='{}'; items jsonb:='[]';
BEGIN
 IF r->>'status' IS DISTINCT FROM 'REFERENCE_REVIEW_ONLY' OR jsonb_array_length(r->'ingredients')<1 THEN RAISE EXCEPTION 'RECIPE_SCOPE'; END IF;
 base:=(r->>'baseServings')::numeric; IF base<=0 THEN RAISE EXCEPTION 'RECIPE_BASE'; END IF;
 FOR a IN SELECT value FROM jsonb_array_elements(r->'ingredients') LOOP
  s:=potok_nutrition.staging_component_source_v2(p,a->>'sourceKey'); grams:=(a->>'grams')::numeric;
  IF grams<=0 OR s->>'state' IS DISTINCT FROM a->>'state' THEN RAISE EXCEPTION 'RECIPE_SOURCE_STATE'; END IF;
  FOREACH k IN ARRAY ARRAY['calories','protein','fat','carbs','fiber'] LOOP n:=jsonb_set(n,ARRAY[k],to_jsonb((n->>k)::numeric+(s#>>ARRAY['values',k])::numeric*grams/100/base)); END LOOP;
  items:=items||jsonb_build_array(jsonb_build_object('name',a->>'name','amount',to_char(round(grams/base,3),'FM9999999990.000'),'unit','g','state',a->>'state','sourceKey',a->>'sourceKey'));
 END LOOP;
 FOREACH k IN ARRAY ARRAY['calories','protein','fat','carbs','fiber'] LOOP
  IF round((n->>k)::numeric,3) IS DISTINCT FROM (r#>>ARRAY['nutrition',k])::numeric THEN RAISE EXCEPTION 'RECIPE_REFERENCE_MISMATCH: % %',r->>'id',k; END IF;
  outn:=jsonb_set(outn,ARRAY[k],to_jsonb(to_char(round((n->>k)::numeric,3),'FM9999999990.000')));
 END LOOP;
 RETURN jsonb_build_object('id',r->>'id','name',r->>'name','allowedMealTypes',r->'allowedMealTypes','role',r->>'role','anchor',r->>'anchor','reusable',r->>'anchor'<>'COMPLETE','repeatFamily',r->>'repeatFamily','dominantFamily',r->>'dominantFamily','specialty',false,'expensive',false,'proteinSource',r->'proteinSource','produceSource',r->'produceSource','nutrition',outn,'ingredients',items,'baseServings',r->>'baseServings','method',r->>'method','referenceOnly',true);
END $$;
CREATE FUNCTION potok_nutrition.staging_component_catalog_v2() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE p jsonb; r jsonb; old jsonb; c jsonb:='[]';
BEGIN
 SELECT payload INTO STRICT p FROM potok_nutrition.staging_component_reference_v2 WHERE singleton AND catalog_digest='__CATALOG_DIGEST__';
 IF potok_food_evidence.digest_v1('potok-staging-component-catalog-reference-v2',p)<>'__CATALOG_DIGEST__' OR p->>'stageOnly'<>'true' OR p->>'mayPublish'<>'false' THEN RAISE EXCEPTION 'REFERENCE_CHANGED'; END IF;
 old:=potok_nutrition.staging_nutrition_pilot_catalog_v1();
 FOR r IN SELECT value FROM jsonb_array_elements(old) LOOP c:=c||jsonb_build_array(r||jsonb_build_object('id',r->>'recipeRevision','role','MAIN_COMPONENT','anchor','COMPLETE','reusable',false,'referenceOnly',false)); END LOOP;
 FOR r IN SELECT value FROM jsonb_array_elements(p->'recipes') WHERE value->>'testEnabled'='true' ORDER BY CASE value->>'id' WHEN 'P02' THEN 0 WHEN 'G03' THEN 1 WHEN 'G04' THEN 2 WHEN 'G09' THEN 3 ELSE 99 END LOOP c:=c||jsonb_build_array(potok_nutrition.staging_component_compile_v2(p,r)); END LOOP;
 IF jsonb_array_length(c)<>28 THEN RAISE EXCEPTION 'PILOT_CATALOG_COUNT'; END IF; RETURN c;
END $$;
CREATE FUNCTION potok_nutrition.staging_component_actor_v2() RETURNS uuid LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=auth.uid(); sid text:=auth.jwt()->>'session_id';
BEGIN
 IF (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049' OR actor IS NULL OR sid IS NULL OR sid !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RAISE EXCEPTION 'COMPONENT_ACCESS' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT FROM auth.sessions s WHERE s.id=sid::uuid AND s.user_id=actor) OR NOT EXISTS(SELECT FROM potok_nutrition.staging_component_access_v2 a WHERE a.account_id=actor AND a.expires_at>statement_timestamp()) THEN RAISE EXCEPTION 'COMPONENT_ACCESS' USING ERRCODE='42501'; END IF; RETURN actor;
END $$;
CREATE FUNCTION potok_nutrition.staging_component_validate_v2(w jsonb,catalog jsonb,ver int) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE d jsonb; p jsonb; r jsonb; id text; k text; n jsonb; daily jsonb; allfacts jsonb:='[]'; dayfacts jsonb; days jsonb:='[]'; meals jsonb; components jsonb; main_count int; side_count int; day_n int:=0; slot_n int; c numeric; low numeric; high numeric; types text[]:=ARRAY['breakfast','lunch','dinner','snack']; signature text; signatures text[]; has_produce boolean; shared boolean:=false;
BEGIN
 IF w IS NULL OR pg_column_size(w)>16384 OR jsonb_typeof(w)<>'array' OR jsonb_array_length(w)<>7 OR ver<1 THEN RAISE EXCEPTION 'INVALID_WEEK'; END IF;
 FOR d IN SELECT value FROM jsonb_array_elements(w) LOOP
  day_n:=day_n+1; slot_n:=0; meals:='[]'; dayfacts:='[]'; signatures:=ARRAY[]::text[]; daily:='{"calories":0,"protein":0,"fat":0,"carbs":0,"fiber":0}';
  IF jsonb_typeof(d)<>'array' OR jsonb_array_length(d)<>4 THEN RAISE EXCEPTION 'INVALID_DAY'; END IF;
  FOR p IN SELECT value FROM jsonb_array_elements(d) LOOP
   slot_n:=slot_n+1; main_count:=0;side_count:=0;has_produce:=false;components:='[]';n:='{"calories":0,"protein":0,"fat":0,"carbs":0,"fiber":0}';
   IF jsonb_typeof(p)<>'array' OR jsonb_array_length(p) NOT BETWEEN 1 AND 2 OR (SELECT count(DISTINCT value) FROM jsonb_array_elements(p))<>jsonb_array_length(p) THEN RAISE EXCEPTION 'INVALID_PLATE'; END IF;
   SELECT string_agg(value,'|' ORDER BY value) INTO signature FROM jsonb_array_elements_text(p); IF signature=ANY(signatures) THEN RAISE EXCEPTION 'IDENTICAL_PLATE'; END IF; signatures:=array_append(signatures,signature);
   FOR id IN SELECT value FROM jsonb_array_elements_text(p) LOOP
    SELECT value INTO STRICT r FROM jsonb_array_elements(catalog) WHERE value->>'id'=id;
    IF NOT (r->'allowedMealTypes') ? types[slot_n] OR (r->>'specialty')::boolean OR (r->>'expensive')::boolean THEN RAISE EXCEPTION 'RECIPE_INELIGIBLE'; END IF;
    IF r->>'role'='MAIN_COMPONENT' AND (r->>'anchor'='COMPLETE' AND jsonb_array_length(p)=1 OR r->>'anchor'='PARTIAL' AND jsonb_array_length(p)=2 AND slot_n IN (2,3)) THEN
     IF slot_n<>4 AND (r->>'proteinSource')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'PROTEIN_MISSING'; END IF;main_count:=main_count+1;
    ELSIF r->>'role'='CARB_SIDE' AND r->>'anchor'='NONE' AND jsonb_array_length(p)=2 AND slot_n IN (2,3) THEN side_count:=side_count+1;
    ELSE RAISE EXCEPTION 'ROLE_INELIGIBLE'; END IF;
    has_produce:=has_produce OR coalesce((r->>'produceSource')::boolean,false);
    FOREACH k IN ARRAY ARRAY['calories','protein','fat','carbs','fiber'] LOOP n:=jsonb_set(n,ARRAY[k],to_jsonb((n->>k)::numeric+(r#>>ARRAY['nutrition',k])::numeric)); END LOOP;
    dayfacts:=dayfacts||jsonb_build_array(jsonb_build_object('day',day_n,'id',id,'repeatFamily',r->>'repeatFamily','dominantFamily',r->>'dominantFamily','reusable',r->>'reusable','role',r->>'role'));
    components:=components||jsonb_build_array(r);
   END LOOP;
   IF main_count<>1 OR side_count<>jsonb_array_length(p)-1 OR NOT has_produce THEN RAISE EXCEPTION 'PLATE_COMPOSITION'; END IF;
   low:=1703*(ARRAY[.25,.20,.20,.10]::numeric[])[slot_n];high:=1703*(ARRAY[.35,.35,.35,.20]::numeric[])[slot_n];c:=(n->>'calories')::numeric;
   IF c<low OR c>high THEN RAISE EXCEPTION 'SLOT_RANGE'; END IF;
   FOREACH k IN ARRAY ARRAY['calories','protein','fat','carbs','fiber'] LOOP daily:=jsonb_set(daily,ARRAY[k],to_jsonb((daily->>k)::numeric+(n->>k)::numeric)); END LOOP;
   meals:=meals||jsonb_build_array(jsonb_build_object('mealType',types[slot_n],'components',components,'nutrition',n));
  END LOOP;
  IF (daily->>'calories')::numeric NOT BETWEEN 1653 AND 1753 OR (daily->>'protein')::numeric NOT BETWEEN 130.5 AND 159.5 OR (daily->>'fat')::numeric NOT BETWEEN 58.5 AND 71.5 OR (daily->>'carbs')::numeric NOT BETWEEN 113.9 AND 154.1 THEN RAISE EXCEPTION 'DAILY_TARGET'; END IF;
  IF EXISTS(SELECT FROM jsonb_array_elements(dayfacts) e GROUP BY e->>'id' HAVING count(*)>2 OR count(*)>1 AND NOT bool_and((e->>'reusable')::boolean)) THEN RAISE EXCEPTION 'DAY_REPEAT'; END IF;
  IF EXISTS(SELECT FROM jsonb_array_elements(dayfacts) e GROUP BY e->>'id' HAVING count(*)=2 AND bool_and(e->>'role'='MAIN_COMPONENT' AND (e->>'reusable')::boolean)) THEN shared:=true; END IF;
  allfacts:=allfacts||(SELECT jsonb_agg(DISTINCT value) FROM jsonb_array_elements(dayfacts));
  days:=days||jsonb_build_array(jsonb_build_object('day',day_n,'meals',meals,'totals',daily));
 END LOOP;
 IF NOT shared THEN RAISE EXCEPTION 'REUSE_CONTROL_NOT_EXERCISED'; END IF;
 IF EXISTS(SELECT FROM jsonb_array_elements(allfacts) e GROUP BY e->>'id' HAVING count(*)>2 OR max((e->>'day')::int)-min((e->>'day')::int)>1) OR EXISTS(SELECT FROM jsonb_array_elements(allfacts) e GROUP BY e->>'repeatFamily' HAVING count(*)>3) OR EXISTS(SELECT FROM jsonb_array_elements(allfacts) e GROUP BY e->>'dominantFamily' HAVING count(*)>4) THEN RAISE EXCEPTION 'WEEK_REPEAT'; END IF;
 RETURN jsonb_build_object('contract','potok-staging-component-pilot-draft-v2','catalogDigest','__CATALOG_DIGEST__','status','TEST_REFERENCE_ONLY','version',ver,'days',days,'mayActivate',false,'createsDiaryFact',false,'createsCookEvent',false,'createdAt',statement_timestamp());
END $$;
CREATE FUNCTION public.staging_component_read_v2() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_component_actor_v2(); saved jsonb;
BEGIN SELECT draft INTO saved FROM potok_nutrition.staging_component_drafts_v2 WHERE account_id=actor ORDER BY version DESC LIMIT 1; RETURN jsonb_build_object('contract','potok-staging-component-pilot-v2','catalogDigest','__CATALOG_DIGEST__','catalog',potok_nutrition.staging_component_catalog_v2(),'draft',saved); END $$;
CREATE FUNCTION public.staging_component_save_v2(p_catalog_digest text,p_week jsonb) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_component_actor_v2(); prior potok_nutrition.staging_component_drafts_v2%ROWTYPE; saved jsonb;
BEGIN
 IF p_catalog_digest IS DISTINCT FROM '__CATALOG_DIGEST__' THEN RAISE EXCEPTION 'CATALOG_CHANGED'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-component-pilot-v2:'||actor::text,0));
 SELECT * INTO prior FROM potok_nutrition.staging_component_drafts_v2 WHERE account_id=actor ORDER BY version DESC LIMIT 1;
 IF FOUND THEN IF prior.week IS DISTINCT FROM p_week THEN RAISE EXCEPTION 'DRAFT_EXISTS'; END IF;RETURN prior.draft;END IF;
 saved:=potok_nutrition.staging_component_validate_v2(p_week,potok_nutrition.staging_component_catalog_v2(),1);
 INSERT INTO potok_nutrition.staging_component_drafts_v2(account_id,version,catalog_digest,week,draft) VALUES(actor,1,p_catalog_digest,p_week,saved);RETURN saved;
END $$;
CREATE FUNCTION public.staging_component_swap_side_v2(p_version int,p_day int,p_slot int,p_new_side text) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_component_actor_v2(); prior potok_nutrition.staging_component_drafts_v2%ROWTYPE; plate jsonb; path text[]; updated jsonb; saved jsonb;
BEGIN
 IF p_day NOT BETWEEN 1 AND 7 OR p_slot NOT IN (2,3) OR p_new_side NOT IN ('G03','G04','G09') THEN RAISE EXCEPTION 'SWAP_SCOPE'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-component-pilot-v2:'||actor::text,0));
 SELECT * INTO STRICT prior FROM potok_nutrition.staging_component_drafts_v2 WHERE account_id=actor ORDER BY version DESC LIMIT 1;
 IF prior.version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'STALE_DRAFT'; END IF;
 path:=ARRAY[(p_day-1)::text,(p_slot-1)::text];plate:=prior.week#>path;
 IF jsonb_typeof(plate)<>'array' OR jsonb_array_length(plate)<>2 OR plate->>0<>'P02' OR plate->>1=p_new_side THEN RAISE EXCEPTION 'SIDE_NOT_REPLACEABLE'; END IF;
 updated:=jsonb_set(prior.week,path||ARRAY['1'],to_jsonb(p_new_side),false);
 saved:=potok_nutrition.staging_component_validate_v2(updated,potok_nutrition.staging_component_catalog_v2(),prior.version+1);
 INSERT INTO potok_nutrition.staging_component_drafts_v2(account_id,version,catalog_digest,week,draft) VALUES(actor,prior.version+1,prior.catalog_digest,updated,saved);RETURN saved;
END $$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_component_source_v2(jsonb,text),potok_nutrition.staging_component_compile_v2(jsonb,jsonb),potok_nutrition.staging_component_catalog_v2(),potok_nutrition.staging_component_actor_v2(),potok_nutrition.staging_component_validate_v2(jsonb,jsonb,int) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.staging_component_read_v2(),public.staging_component_save_v2(text,jsonb),public.staging_component_swap_side_v2(int,int,int,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staging_component_read_v2(),public.staging_component_save_v2(text,jsonb),public.staging_component_swap_side_v2(int,int,int,text) TO authenticated;
-- Payload inserted by the exact stage-only package assembler, not by clients.
__PAYLOAD_INSERT__
DO $$ DECLARE p jsonb; r jsonb; src jsonb; c jsonb; BEGIN
 SELECT payload INTO STRICT p FROM potok_nutrition.staging_component_reference_v2 WHERE singleton;
 IF potok_food_evidence.digest_v1('potok-staging-component-catalog-reference-v2',p)<>'__CATALOG_DIGEST__' OR jsonb_array_length(p->'newSources')<>57 OR jsonb_array_length(p->'recipes')<>74 THEN RAISE EXCEPTION 'CATALOG_PAYLOAD'; END IF;
 FOR src IN SELECT value FROM jsonb_array_elements(p->'newSources') LOOP PERFORM potok_nutrition.staging_component_source_v2(p,src->>'key');END LOOP;
 FOR r IN SELECT value FROM jsonb_array_elements(p->'recipes') LOOP PERFORM potok_nutrition.staging_component_compile_v2(p,r);END LOOP;
 c:=potok_nutrition.staging_component_catalog_v2(); IF jsonb_array_length(c)<>28 THEN RAISE EXCEPTION 'CATALOG_READY'; END IF;
END $$;
INSERT INTO potok_nutrition.staging_component_access_v2(account_id,expires_at) SELECT id,statement_timestamp()+interval '24 hours' FROM auth.users WHERE lower(email)='__TEST_ACCOUNT_EMAIL__';
DO $$ BEGIN IF (SELECT count(*) FROM potok_nutrition.staging_component_access_v2)<>1 THEN RAISE EXCEPTION 'TEST_ACCOUNT_REQUIRED'; END IF; END $$;
COMMIT;
