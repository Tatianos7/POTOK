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
 RETURN jsonb_build_object('contract','potok-staging-component-variety-draft-v3','catalogDigest','__VARIETY_CATALOG_DIGEST__','status','TEST_REFERENCE_ONLY','version',ver,'days',days,'mayActivate',false,'createsDiaryFact',false,'createsCookEvent',false,'createdAt',statement_timestamp());
END $$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_component_variety_validate_v3(jsonb,jsonb,int) FROM PUBLIC,anon,authenticated,service_role;
