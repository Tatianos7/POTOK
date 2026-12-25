-- STAGING ONLY, separately approved installation. No runtime Premium activation,
-- diary writes, real Goal reads, secrets or production service changes.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $guard$ BEGIN
 IF session_user <> 'postgres' OR current_user <> 'postgres' OR (SELECT system_identifier::text FROM pg_control_system()) <> '7642734024280108049' THEN RAISE EXCEPTION 'STAGING_PILOT_WRONG_CLUSTER'; END IF;
 IF NOT EXISTS(SELECT FROM potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2 h JOIN potok_nutrition.adaptive_nutrition_candidate_manifests_v2 m ON m.manifest_revision=h.current_manifest_revision WHERE m.manifest_revision='74ee605a-eb33-4997-a35e-181573650000' AND encode(m.canonical_digest,'hex')='46a2848bc3cf0e163b9b6a1a7b969dd72eafc6217c0148711fa1d04c06430be4' AND m.publication_state='PUBLISHED') THEN RAISE EXCEPTION 'STAGING_PILOT_CATALOG_CHANGED'; END IF;
END $guard$;
CREATE TABLE potok_nutrition.staging_nutrition_pilot_access_v1(
 account_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL,
 granted_at timestamptz NOT NULL DEFAULT statement_timestamp());
CREATE TABLE potok_nutrition.staging_nutrition_pilot_drafts_v1(
 account_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 manifest_digest text NOT NULL CHECK(manifest_digest='46a2848bc3cf0e163b9b6a1a7b969dd72eafc6217c0148711fa1d04c06430be4'),
 recipe_revisions jsonb NOT NULL,
 draft jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
 PRIMARY KEY(account_id,manifest_digest));
ALTER TABLE potok_nutrition.staging_nutrition_pilot_access_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_nutrition_pilot_access_v1 FORCE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_nutrition_pilot_drafts_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_nutrition_pilot_drafts_v1 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON potok_nutrition.staging_nutrition_pilot_access_v1,potok_nutrition.staging_nutrition_pilot_drafts_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION potok_nutrition.staging_nutrition_pilot_actor_v1() RETURNS uuid LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=auth.uid(); sid text:=auth.jwt()->>'session_id';
BEGIN
 IF (SELECT system_identifier::text FROM pg_control_system()) <> '7642734024280108049' THEN RAISE EXCEPTION 'STAGING_PILOT_WRONG_CLUSTER' USING ERRCODE='42501'; END IF;
 IF actor IS NULL OR sid IS NULL OR sid !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RAISE EXCEPTION 'STAGING_PILOT_ACCESS_REQUIRED' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT FROM auth.sessions s WHERE s.id=sid::uuid AND s.user_id=actor) OR NOT EXISTS(SELECT FROM potok_nutrition.staging_nutrition_pilot_access_v1 a WHERE a.account_id=actor AND a.expires_at>statement_timestamp()) THEN RAISE EXCEPTION 'STAGING_PILOT_ACCESS_REQUIRED' USING ERRCODE='42501'; END IF;
 RETURN actor;
END $$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_nutrition_pilot_actor_v1() FROM PUBLIC,anon,authenticated,service_role;
-- Independently pinned culinary test facts for the exact shared Stage catalog.
-- All 24 include produce; two fruit/nut snacks do not contain a test protein source.
-- Not clinical classifications or publication/authority evidence.
CREATE FUNCTION potok_nutrition.staging_nutrition_pilot_catalog_v1() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE source jsonb; e jsonb; recipe jsonb; i jsonb; n jsonb; acc jsonb; scaled jsonb; items jsonb; compiled jsonb:='[]'; k text; base numeric; amount numeric; step numeric; rev text;
BEGIN
 SELECT m.manifest_snapshot INTO STRICT source FROM potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2 h JOIN potok_nutrition.adaptive_nutrition_candidate_manifests_v2 m ON m.manifest_revision=h.current_manifest_revision WHERE m.manifest_revision='74ee605a-eb33-4997-a35e-181573650000' AND encode(m.canonical_digest,'hex')='46a2848bc3cf0e163b9b6a1a7b969dd72eafc6217c0148711fa1d04c06430be4' AND m.publication_state='PUBLISHED';
 IF jsonb_array_length(source->'entries')<>24 THEN RAISE EXCEPTION 'STAGING_PILOT_CATALOG_CHANGED'; END IF;
 FOR e IN SELECT value FROM jsonb_array_elements(source->'entries') LOOP
  IF e->>'audience' IS DISTINCT FROM 'STAGING_UNRESTRICTED_ONLY' OR e->>'publicationStatus' IS DISTINCT FROM 'PUBLISHED' OR e#>>'{portionRules,assignedServingsMinimum}' IS DISTINCT FROM '1.000' OR e#>>'{portionRules,assignedServingsMaximum}' IS DISTINCT FROM '1.000' THEN RAISE EXCEPTION 'STAGING_PILOT_RECIPE_SCOPE'; END IF;
  recipe:=e->'recipeSnapshot'; rev:=e->>'recipeRevisionId'; base:=(recipe#>>'{baseYield,servings}')::numeric;
  IF base<=0 OR (recipe->>'recipeRevisionId') IS DISTINCT FROM rev OR jsonb_array_length(recipe->'ingredients')<1 THEN RAISE EXCEPTION 'STAGING_PILOT_RECIPE_SHAPE'; END IF;
  acc:='{"calories":0,"protein":0,"fat":0,"carbs":0,"fiber":0}'; items:='[]';
  FOR i IN SELECT value FROM jsonb_array_elements(recipe->'ingredients') LOOP
   amount:=round((i#>>'{quantity,amount}')::numeric/base,3);
   IF amount<=0 OR i#>>'{quantity,unit}' NOT IN ('g','ml','piece') THEN RAISE EXCEPTION 'STAGING_PILOT_PORTION'; END IF;
   IF i#>>'{scaling,mode}'='discrete' THEN step:=(i#>>'{scaling,increment}')::numeric; IF step<=0 OR mod(amount,step)<>0 THEN RAISE EXCEPTION 'STAGING_PILOT_PORTION'; END IF; END IF;
   n:=i->'nutrition';
   FOREACH k IN ARRAY ARRAY['calories','protein','fat','carbs','fiber'] LOOP
    IF (n->>k) IS NULL OR (n->>k)::numeric<0 THEN RAISE EXCEPTION 'STAGING_PILOT_NUTRITION'; END IF;
    acc:=jsonb_set(acc,ARRAY[k],to_jsonb((acc->>k)::numeric+round((n->>k)::numeric/base,3)));
   END LOOP;
   items:=items||jsonb_build_array(jsonb_build_object('name',i->>'displayNameSnapshot','amount',to_char(amount,'FM9999999990.000'),'unit',i#>>'{quantity,unit}','state',i->>'state'));
  END LOOP;
  scaled:='{}'; FOREACH k IN ARRAY ARRAY['calories','protein','fat','carbs','fiber'] LOOP scaled:=jsonb_set(scaled,ARRAY[k],to_jsonb(to_char((acc->>k)::numeric,'FM9999999990.000'))); END LOOP;
  compiled:=compiled||jsonb_build_array(jsonb_build_object('recipeRevision',rev,'name',recipe->>'displayNameSnapshot','allowedMealTypes',e->'allowedMealTypes','repeatFamily',e->>'repeatFamily','dominantFamily',e->>'dominantIngredientFamily','specialty',e->'specialty','expensive',e->'expensive','proteinSource',rev NOT IN ('e73bd691-ae63-5583-b4c5-cc00a11c9e1f','448e0ba3-30ab-53ee-b288-99e699d8e23f'),'produceSource',true,'nutrition',scaled,'ingredients',items));
 END LOOP;
 RETURN compiled;
END $$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_nutrition_pilot_catalog_v1() FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.staging_nutrition_pilot_read_v1() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_nutrition_pilot_actor_v1(); catalog jsonb:=potok_nutrition.staging_nutrition_pilot_catalog_v1(); saved jsonb;
BEGIN
 SELECT d.draft INTO saved FROM potok_nutrition.staging_nutrition_pilot_drafts_v1 d WHERE d.account_id=actor AND d.manifest_digest='46a2848bc3cf0e163b9b6a1a7b969dd72eafc6217c0148711fa1d04c06430be4';
 RETURN jsonb_build_object('contract','potok-staging-nutrition-pilot-v1','catalogDigest','46a2848bc3cf0e163b9b6a1a7b969dd72eafc6217c0148711fa1d04c06430be4','catalog',catalog,'draft',saved);
END $$;
REVOKE ALL ON FUNCTION public.staging_nutrition_pilot_read_v1() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staging_nutrition_pilot_read_v1() TO authenticated;
CREATE FUNCTION public.staging_nutrition_pilot_save_v1(p_catalog_digest text,p_recipe_revisions jsonb) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_nutrition_pilot_actor_v1(); catalog jsonb:=potok_nutrition.staging_nutrition_pilot_catalog_v1(); prior potok_nutrition.staging_nutrition_pilot_drafts_v1%ROWTYPE; day jsonb; meal jsonb; meals jsonb; totals jsonb; days jsonb:='[]'; all_meals jsonb:='[]'; rev text; k text; day_n int:=0; slot_n int; c numeric; low numeric; high numeric; types text[]:=ARRAY['breakfast','lunch','dinner','snack']; saved jsonb;
BEGIN
 IF p_catalog_digest IS DISTINCT FROM '46a2848bc3cf0e163b9b6a1a7b969dd72eafc6217c0148711fa1d04c06430be4' OR p_recipe_revisions IS NULL OR pg_column_size(p_recipe_revisions)>4096 OR jsonb_typeof(p_recipe_revisions)<>'array' OR jsonb_array_length(p_recipe_revisions)<>7 THEN RAISE EXCEPTION 'STAGING_PILOT_INVALID_WEEK' USING ERRCODE='22023'; END IF;
 -- Concurrent retries share the same test owner lock; never touch normal plan history.
 PERFORM pg_advisory_xact_lock(hashtextextended('potok-stage-nutrition-pilot-v1:'||actor::text,0));
 SELECT * INTO prior FROM potok_nutrition.staging_nutrition_pilot_drafts_v1 WHERE account_id=actor AND manifest_digest=p_catalog_digest;
 IF FOUND THEN IF prior.recipe_revisions<>p_recipe_revisions THEN RAISE EXCEPTION 'STAGING_PILOT_DRAFT_EXISTS' USING ERRCODE='40001'; END IF; RETURN prior.draft; END IF;
 FOR day IN SELECT value FROM jsonb_array_elements(p_recipe_revisions) LOOP
  day_n:=day_n+1; slot_n:=0; meals:='[]'; totals:='{"calories":0,"protein":0,"fat":0,"carbs":0,"fiber":0}';
  IF jsonb_typeof(day)<>'array' OR jsonb_array_length(day)<>4 OR (SELECT count(DISTINCT value) FROM jsonb_array_elements(day))<>4 THEN RAISE EXCEPTION 'STAGING_PILOT_DAY_SLOTS' USING ERRCODE='22023'; END IF;
  FOR rev IN SELECT value FROM jsonb_array_elements_text(day) LOOP
   slot_n:=slot_n+1;
   IF rev IS NULL OR rev !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RAISE EXCEPTION 'STAGING_PILOT_RECIPE_ID' USING ERRCODE='22023'; END IF;
   SELECT value INTO meal FROM jsonb_array_elements(catalog) WHERE value->>'recipeRevision'=rev;
   IF NOT FOUND OR NOT (meal->'allowedMealTypes') ? types[slot_n] OR (meal->>'specialty')::boolean OR (meal->>'expensive')::boolean OR (meal->>'produceSource')::boolean IS DISTINCT FROM true OR (slot_n<>4 AND (meal->>'proteinSource')::boolean IS DISTINCT FROM true) THEN RAISE EXCEPTION 'STAGING_PILOT_RECIPE_NOT_ELIGIBLE' USING ERRCODE='22023'; END IF;
   low:=1703*(ARRAY[.25,.20,.20,.10]::numeric[])[slot_n]; high:=1703*(ARRAY[.35,.35,.35,.20]::numeric[])[slot_n]; c:=(meal#>>'{nutrition,calories}')::numeric;
   IF c<low OR c>high THEN RAISE EXCEPTION 'STAGING_PILOT_SLOT_RANGE' USING ERRCODE='22023'; END IF;
   FOREACH k IN ARRAY ARRAY['calories','protein','fat','carbs','fiber'] LOOP totals:=jsonb_set(totals,ARRAY[k],to_jsonb((totals->>k)::numeric+(meal#>>ARRAY['nutrition',k])::numeric)); END LOOP;
   all_meals:=all_meals||jsonb_build_array(jsonb_build_object('day',day_n,'recipe',rev,'repeatFamily',meal->>'repeatFamily','dominantFamily',meal->>'dominantFamily'));
   meals:=meals||jsonb_build_array(jsonb_build_object('mealType',types[slot_n],'recipeRevision',rev,'name',meal->>'name','servings','1.000','nutrition',meal->'nutrition','ingredients',meal->'ingredients'));
  END LOOP;
  IF (totals->>'calories')::numeric NOT BETWEEN 1653 AND 1753 OR (totals->>'protein')::numeric NOT BETWEEN 130.5 AND 159.5 OR (totals->>'fat')::numeric NOT BETWEEN 58.5 AND 71.5 OR (totals->>'carbs')::numeric NOT BETWEEN 113.9 AND 154.1 THEN RAISE EXCEPTION 'STAGING_PILOT_DAILY_TARGET' USING ERRCODE='22023'; END IF;
  days:=days||jsonb_build_array(jsonb_build_object('day',day_n,'meals',meals,'totals',totals));
 END LOOP;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(all_meals) e GROUP BY e->>'recipe' HAVING count(*)>2 OR max((e->>'day')::int)-min((e->>'day')::int)>1) OR EXISTS(SELECT 1 FROM jsonb_array_elements(all_meals) e GROUP BY e->>'repeatFamily' HAVING count(*)>3) OR EXISTS(SELECT 1 FROM jsonb_array_elements(all_meals) e GROUP BY e->>'dominantFamily' HAVING count(*)>4) THEN RAISE EXCEPTION 'STAGING_PILOT_REPEAT_LIMIT' USING ERRCODE='22023'; END IF;
 saved:=jsonb_build_object('contract','potok-staging-nutrition-pilot-draft-v1','status','TEST_DRAFT_ONLY','catalogDigest',p_catalog_digest,'target',jsonb_build_object('calories',1703,'protein',145,'fat',65,'carbs',134),'days',days,'unassessed',jsonb_build_array('preparation_time','convenience','shopping_burden','soft_target_fit','near_repetition_limit'),'mayActivate',false,'createsDiaryFact',false,'createdAt',statement_timestamp());
 INSERT INTO potok_nutrition.staging_nutrition_pilot_drafts_v1(account_id,manifest_digest,recipe_revisions,draft) VALUES(actor,p_catalog_digest,p_recipe_revisions,saved);
 RETURN saved;
END $$;
REVOKE ALL ON FUNCTION public.staging_nutrition_pilot_save_v1(text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staging_nutrition_pilot_save_v1(text,jsonb) TO authenticated;
COMMIT;
