-- STAGING ONLY; separate private references and drafts, no real goals, diary or activation.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' OR (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049' THEN RAISE EXCEPTION 'V4_WRONG_CLUSTER'; END IF;
 IF NOT EXISTS(SELECT FROM potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2 h JOIN potok_nutrition.adaptive_nutrition_candidate_manifests_v2 m ON m.manifest_revision=h.current_manifest_revision WHERE m.manifest_revision='74ee605a-eb33-4997-a35e-181573650000' AND encode(m.canonical_digest,'hex')='46a2848bc3cf0e163b9b6a1a7b969dd72eafc6217c0148711fa1d04c06430be4' AND m.publication_state='PUBLISHED') THEN RAISE EXCEPTION 'V4_PRIOR_MANIFEST_CHANGED'; END IF;
END $$;
CREATE TABLE potok_nutrition.staging_multi_goal_ref_v4(singleton boolean PRIMARY KEY CHECK(singleton),catalog_digest text NOT NULL CHECK(catalog_digest='4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e'),payload jsonb NOT NULL);
CREATE TABLE potok_nutrition.staging_multi_goal_access_v4(account_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,expires_at timestamptz NOT NULL);
CREATE TABLE potok_nutrition.staging_multi_goal_drafts_v4(account_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,goal text NOT NULL CHECK(goal IN ('loss','maintain','gain','cut')),no_avocado boolean NOT NULL CHECK(NOT no_avocado OR goal='cut'),version int NOT NULL CHECK(version>0),catalog_digest text NOT NULL CHECK(catalog_digest='4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e'),week jsonb NOT NULL,draft jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT statement_timestamp(),PRIMARY KEY(account_id,goal,no_avocado,version));
ALTER TABLE potok_nutrition.staging_multi_goal_ref_v4 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_multi_goal_ref_v4 FORCE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_multi_goal_access_v4 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_multi_goal_access_v4 FORCE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_multi_goal_drafts_v4 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_multi_goal_drafts_v4 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON potok_nutrition.staging_multi_goal_ref_v4,potok_nutrition.staging_multi_goal_access_v4,potok_nutrition.staging_multi_goal_drafts_v4 FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION potok_nutrition.staging_multi_goal_catalog_v4() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE policy jsonb;p jsonb;prior jsonb;expected jsonb;actual jsonb;recipe jsonb;projection jsonb;c jsonb:='[]';
BEGIN
 SELECT payload INTO STRICT policy FROM potok_nutrition.staging_multi_goal_ref_v4 WHERE singleton AND catalog_digest='4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e';
 IF potok_food_evidence.digest_v1('potok-staging-multi-goal-reference-v4',policy)<>'4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e' OR jsonb_array_length(policy)<>99 THEN RAISE EXCEPTION 'V4_POLICY_DRIFT'; END IF;
 SELECT payload INTO STRICT p FROM potok_nutrition.staging_component_reference_v2 WHERE singleton AND catalog_digest='1102c74f539147d40e29af025a5af96def98e5971ef20cd48a9c967536fac24b';
 IF potok_food_evidence.digest_v1('potok-staging-component-catalog-reference-v2',p)<>'1102c74f539147d40e29af025a5af96def98e5971ef20cd48a9c967536fac24b' OR p->>'stageOnly'<>'true' OR p->>'mayPublish'<>'false' THEN RAISE EXCEPTION 'V4_REFERENCE_DRIFT'; END IF;
 prior:=potok_nutrition.staging_component_variety_catalog_v3();
 FOR expected IN SELECT value FROM jsonb_array_elements(policy) LOOP
  SELECT value INTO actual FROM jsonb_array_elements(prior) WHERE value->>'id'=expected->>'id';
  IF NOT FOUND THEN
   IF expected->>'id'='REFERENCE_SINGLE_WALNUT_30G' THEN
    recipe:=jsonb_build_object('id',expected->>'id','status','REFERENCE_REVIEW_ONLY','name',expected->>'name','allowedMealTypes',expected->'allowedMealTypes','anchor','COMPLETE','role','MAIN_COMPONENT','baseServings','1.000','nutrition',expected->'nutrition','ingredients',jsonb_build_array(jsonb_build_object('name','Грецкие орехи, очищенные, без добавок','sourceKey','12155','grams','30.000','state','as-sold')),'method','Взвесить очищенные грецкие орехи без масла, соли и добавок.');
   ELSE
    SELECT value INTO STRICT recipe FROM jsonb_array_elements(p->'recipes') WHERE value->>'id'=expected->>'id';
   END IF;
   actual:=potok_nutrition.staging_component_compile_v2(p,recipe||jsonb_build_object('repeatFamily',expected->>'repeatFamily','dominantFamily',expected->>'dominantFamily','proteinSource',expected->'proteinSource','produceSource',expected->'produceSource'));
  END IF;
  SELECT jsonb_object_agg(key,value) INTO projection FROM jsonb_each(actual) WHERE expected ? key;
  IF projection IS DISTINCT FROM expected - ARRAY['proteinGroup','cutEligible','portionKind','porridge','breakfastCompanion','snackEligible'] THEN RAISE EXCEPTION 'V4_CATALOG_MISMATCH: %',expected->>'id'; END IF;
  c:=c||jsonb_build_array(actual||expected);
 END LOOP;
 IF jsonb_array_length(c)<>99 OR (SELECT count(DISTINCT value->>'id') FROM jsonb_array_elements(c))<>99 THEN RAISE EXCEPTION 'V4_CATALOG_COUNT'; END IF;
 RETURN c;
END $$;

CREATE FUNCTION potok_nutrition.staging_multi_goal_actor_v4() RETURNS uuid LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=auth.uid();sid text:=auth.jwt()->>'session_id';
BEGIN
 IF (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049' OR actor IS NULL OR sid IS NULL OR sid !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RAISE EXCEPTION 'V4_ACCESS' USING ERRCODE='42501';END IF;
 IF NOT EXISTS(SELECT FROM auth.sessions s WHERE s.id=sid::uuid AND s.user_id=actor) OR NOT EXISTS(SELECT FROM potok_nutrition.staging_multi_goal_access_v4 a WHERE a.account_id=actor AND a.expires_at>statement_timestamp()) THEN RAISE EXCEPTION 'V4_ACCESS' USING ERRCODE='42501';END IF;
 RETURN actor;
END $$;
CREATE FUNCTION potok_nutrition.staging_multi_goal_unavailable_v4(p_goal text,p_no_avocado boolean) RETURNS text[] LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF p_goal IS NULL OR p_goal NOT IN ('loss','maintain','gain','cut') OR p_no_avocado IS NULL OR (p_no_avocado AND p_goal<>'cut') THEN RAISE EXCEPTION 'V4_SCOPE';END IF;
 RETURN CASE WHEN p_no_avocado THEN ARRAY['D34','2625d36f-2671-5f16-b50e-333f87a6b4fb'] ELSE ARRAY['REFERENCE_SINGLE_WALNUT_30G'] END;
END $$;
-- ISOLATED TEST ONLY. No public RPC, no user data, no production migration.
-- A future migration must bind the catalog independently to exact source heads
-- and owner/session scoped access. This validator must never accept client-supplied catalog.
CREATE FUNCTION potok_nutrition.staging_multi_goal_validate_v4(w jsonb, catalog jsonb, goal text, unavailable text[] DEFAULT ARRAY[]::text[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE target numeric[]; lower_bounds numeric[]; upper_bounds numeric[];
 axes text[]:=ARRAY['calories','protein','fat','carbs','fiber'];types text[]:=ARRAY['breakfast','lunch','dinner','snack'];
 lows numeric[]:=ARRAY[.25,.20,.20,.10];highs numeric[]:=ARRAY[.35,.35,.35,.20];
 d jsonb;p jsonb;c jsonb;r jsonb;first_r jsonb;second_r jsonb;main_id text;main_family text;id text;f integer;
 k text;i integer;j integer:=0;s integer;day_size integer;side_count integer;veg_count integer;usable_produce boolean;
 n numeric[];dayn numeric[];days jsonb:='[]';meals jsonb;plate_sig text;plate_sigs text[];day_sig text;
 used_days text[]:=ARRAY[]::text[];used_plates text[]:=ARRAY[]::text[];used_mains text[]:=ARRAY[]::text[];used_families text[]:=ARRAY[]::text[];
 used_day_ids text[];factor text;expected integer[];fid text;
BEGIN
 target:=CASE goal WHEN 'loss' THEN ARRAY[1700,110,60,180]::numeric[] WHEN 'maintain' THEN ARRAY[2100,130,70,237.5]::numeric[] WHEN 'gain' THEN ARRAY[2400,150,75,281.25]::numeric[] WHEN 'cut' THEN ARRAY[1703,145,65,134]::numeric[] ELSE NULL END;
 IF target IS NULL OR w IS NULL OR pg_column_size(w)>32768 OR jsonb_typeof(w)<>'array' OR jsonb_array_length(w)<>7 OR jsonb_typeof(catalog)<>'array' OR jsonb_array_length(catalog) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'V4_SCOPE'; END IF;
 IF (SELECT count(DISTINCT value->>'id') FROM jsonb_array_elements(catalog))<>jsonb_array_length(catalog) OR EXISTS(SELECT FROM unnest(unavailable) x WHERE NOT EXISTS(SELECT FROM jsonb_array_elements(catalog) y WHERE y->>'id'=x)) THEN RAISE EXCEPTION 'V4_CATALOG';END IF;
 lower_bounds:=ARRAY[target[1]-50,target[2]*.9,target[3]*.9,target[4]*.85]; upper_bounds:=ARRAY[target[1]+50,target[2]*1.1,target[3]*1.1,target[4]*1.15];
 FOR d IN SELECT value FROM jsonb_array_elements(w) LOOP
  j:=j+1;s:=0;dayn:=ARRAY[0,0,0,0,0]::numeric[];meals:='[]';plate_sigs:=ARRAY[]::text[];used_day_ids:=ARRAY[]::text[];main_family:=NULL;
  IF jsonb_typeof(d)<>'array' OR jsonb_array_length(d)<>4 THEN RAISE EXCEPTION 'V4_DAY';END IF;
  FOR p IN SELECT value FROM jsonb_array_elements(d) LOOP
   s:=s+1;n:=ARRAY[0,0,0,0,0]::numeric[];i:=0;side_count:=0;veg_count:=0;usable_produce:=false;first_r:=NULL;second_r:=NULL;
   IF jsonb_typeof(p)<>'array' OR jsonb_array_length(p) NOT BETWEEN 1 AND 3 OR (SELECT count(DISTINCT value->>'id') FROM jsonb_array_elements(p))<>jsonb_array_length(p) THEN RAISE EXCEPTION 'V4_PLATE';END IF;
   SELECT string_agg(value->>'id','|' ORDER BY value->>'id') INTO plate_sig FROM jsonb_array_elements(p);
   IF plate_sig=ANY(plate_sigs) THEN RAISE EXCEPTION 'V4_IDENTICAL_PLATE';END IF;plate_sigs:=array_append(plate_sigs,plate_sig);used_plates:=array_append(used_plates,plate_sig);
   FOR c IN SELECT value FROM jsonb_array_elements(p) LOOP
    i:=i+1;id:=c->>'id';factor:=c->>'twelfths';
    IF id IS NULL OR id=ANY(unavailable) OR factor IS NULL OR factor !~ '^[0-9]{1,2}$' THEN RAISE EXCEPTION 'V4_UNADMITTED_PORTION';END IF;f:=factor::int;
    SELECT value INTO STRICT r FROM jsonb_array_elements(catalog) WHERE value->>'id'=id;
    IF r->>'specialty'<>'false' OR r->>'expensive'<>'false' OR goal='cut' AND r->>'cutEligible'<>'true' THEN RAISE EXCEPTION 'V4_INELIGIBLE';END IF;
    expected:=CASE r->>'portionKind' WHEN 'fixed' THEN ARRAY[12] WHEN 'grain' THEN ARRAY[12,15,18,21,24] WHEN 'fruit' THEN ARRAY[12,15,18] WHEN 'cookedProtein' THEN ARRAY[10,12,14,16] ELSE NULL END;
    IF expected IS NULL OR NOT(f=ANY(expected)) THEN RAISE EXCEPTION 'V4_UNADMITTED_PORTION';END IF;
    IF (SELECT count(*) FROM unnest(used_day_ids) x WHERE x=id)>=2 OR id=ANY(used_day_ids) AND r->>'reusable'<>'true' THEN RAISE EXCEPTION 'V4_SAME_DAY_REPEAT';END IF;
    used_day_ids:=array_append(used_day_ids,id);
    IF i=1 THEN first_r:=r;ELSIF i=2 THEN second_r:=r;END IF;
    usable_produce:=usable_produce OR coalesce((r->>'produceSource')::boolean,false);
    IF s IN (2,3) AND i>1 THEN
     IF r->>'anchor'<>'NONE' OR NOT (r->'allowedMealTypes' ? types[s]) THEN RAISE EXCEPTION 'V4_SIDE';END IF;
     IF r->>'role'='CARB_SIDE' THEN side_count:=side_count+1;ELSIF r->>'role' IN ('VEGETABLE_SIDE','SALAD') THEN veg_count:=veg_count+1;ELSE RAISE EXCEPTION 'V4_SIDE';END IF;
    END IF;
    FOR day_size IN 1..5 LOOP
     k:=axes[day_size];IF r#>>ARRAY['nutrition',k] IS NULL OR (r#>>ARRAY['nutrition',k]) !~ '^(0|[1-9][0-9]{0,5})\.[0-9]{3}$' THEN RAISE EXCEPTION 'V4_NUTRIENT';END IF;
     -- Keep exact integer twelfths of milliunits until totals are validated.
     n[day_size]:=n[day_size]+(r#>>ARRAY['nutrition',k])::numeric*1000*f;
    END LOOP;
   END LOOP;
   IF s=4 THEN
    IF i<>1 OR first_r->>'snackEligible'<>'true' OR NOT(first_r->'allowedMealTypes'?'snack') OR first_r->>'id'='59718a40-3152-5196-919c-aabeabae2fa7' THEN RAISE EXCEPTION 'V4_SNACK';END IF;
   ELSIF s=1 THEN
    IF first_r->>'role'<>'MAIN_COMPONENT' OR first_r->>'anchor'<>'COMPLETE' OR NOT(first_r->'allowedMealTypes'?'breakfast') THEN RAISE EXCEPTION 'V4_BREAKFAST';END IF;
    IF first_r->>'porridge'='true' THEN
     IF i<>2 OR second_r->>'breakfastCompanion'<>'true' OR p#>>'{1,twelfths}'<>'12' THEN RAISE EXCEPTION 'V4_BREAKFAST_COMPANION';END IF;
    ELSIF i<>1 OR first_r->>'proteinSource'<>'true' OR first_r->>'produceSource'<>'true' THEN RAISE EXCEPTION 'V4_BREAKFAST';END IF;
   ELSE
    IF first_r->>'role'<>'MAIN_COMPONENT' OR first_r->>'proteinSource'<>'true' OR NOT(first_r->'allowedMealTypes'?types[s] OR first_r->>'id'='59718a40-3152-5196-919c-aabeabae2fa7') THEN RAISE EXCEPTION 'V4_MAIN';END IF;
    IF first_r->>'anchor'='COMPLETE' THEN IF i<>1 OR first_r->>'produceSource'<>'true' THEN RAISE EXCEPTION 'V4_MAIN';END IF;
    ELSIF first_r->>'anchor'='PARTIAL' THEN IF i<2 OR side_count>1 OR veg_count>1 OR NOT usable_produce THEN RAISE EXCEPTION 'V4_SIDE';END IF;
    ELSE RAISE EXCEPTION 'V4_MAIN';END IF;
    main_id:=first_r->>'id';fid:=first_r->>'repeatFamily';IF main_family=fid THEN RAISE EXCEPTION 'V4_SAME_MAIN';END IF;main_family:=fid;
    used_mains:=array_append(used_mains,main_id);used_families:=array_append(used_families,fid);
   END IF;
   IF n[1]<target[1]*12000*lows[s] OR n[1]>target[1]*12000*highs[s] THEN RAISE EXCEPTION 'V4_SLOT_ENERGY';END IF;
   FOR i IN 1..5 LOOP dayn[i]:=dayn[i]+n[i];END LOOP;
   meals:=meals||jsonb_build_array(jsonb_build_object('mealType',types[s],'portions',p,'nutrition',jsonb_build_object('calories',n[1]/12000,'protein',n[2]/12000,'fat',n[3]/12000,'carbs',n[4]/12000,'fiber',n[5]/12000)));
  END LOOP;
  FOR i IN 1..4 LOOP IF dayn[i]<lower_bounds[i]*12000 OR dayn[i]>upper_bounds[i]*12000 THEN RAISE EXCEPTION 'V4_DAILY_KBJU';END IF;END LOOP;
  SELECT string_agg(x,E'\n' ORDER BY x) INTO day_sig FROM unnest(plate_sigs) x;
  IF day_sig=ANY(used_days) THEN RAISE EXCEPTION 'V4_IDENTICAL_DAY';END IF;used_days:=array_append(used_days,day_sig);
  days:=days||jsonb_build_array(jsonb_build_object('day',j,'meals',meals,'totals',jsonb_build_object('calories',dayn[1]/12000,'protein',dayn[2]/12000,'fat',dayn[3]/12000,'carbs',dayn[4]/12000,'fiber',dayn[5]/12000)));
 END LOOP;
 IF EXISTS(SELECT FROM unnest(used_plates) x GROUP BY x HAVING count(*)>2) OR EXISTS(SELECT FROM unnest(used_mains) x GROUP BY x HAVING count(*)>2) OR EXISTS(SELECT FROM unnest(used_families) x GROUP BY x HAVING count(*)>3) THEN RAISE EXCEPTION 'V4_WEEK_REPEAT';END IF;
 RETURN jsonb_build_object('status','REFERENCE_ONLY','goal',goal,'days',days,'mayActivate',false,'createsDiaryFact',false,'createsCookEvent',false,'claimsPreparedBatch',false);
END $$;

CREATE FUNCTION public.staging_multi_goal_read_v4(p_goal text,p_no_avocado boolean) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_multi_goal_actor_v4();unavailable text[]:=potok_nutrition.staging_multi_goal_unavailable_v4(p_goal,p_no_avocado);saved jsonb;
BEGIN
 SELECT draft INTO saved FROM potok_nutrition.staging_multi_goal_drafts_v4 WHERE account_id=actor AND goal=p_goal AND no_avocado=p_no_avocado ORDER BY version DESC LIMIT 1;
 RETURN jsonb_build_object('contract','potok-staging-multi-goal-pilot-v4','catalogDigest','4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e','goal',p_goal,'noAvocado',p_no_avocado,'unavailable',to_jsonb(unavailable),'catalog',potok_nutrition.staging_multi_goal_catalog_v4(),'draft',saved);
END $$;
CREATE FUNCTION public.staging_multi_goal_save_v4(p_goal text,p_no_avocado boolean,p_catalog_digest text,p_week jsonb) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_multi_goal_actor_v4();unavailable text[]:=potok_nutrition.staging_multi_goal_unavailable_v4(p_goal,p_no_avocado);prior potok_nutrition.staging_multi_goal_drafts_v4%ROWTYPE;saved jsonb;
BEGIN
 IF p_catalog_digest IS DISTINCT FROM '4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e' THEN RAISE EXCEPTION 'V4_CATALOG_CHANGED';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-multi-goal-v4:'||actor::text||':'||p_goal||':'||p_no_avocado::text,0));
 SELECT * INTO prior FROM potok_nutrition.staging_multi_goal_drafts_v4 WHERE account_id=actor AND goal=p_goal AND no_avocado=p_no_avocado ORDER BY version DESC LIMIT 1;
 IF FOUND THEN IF prior.week IS DISTINCT FROM p_week THEN RAISE EXCEPTION 'V4_DRAFT_EXISTS';END IF;RETURN prior.draft;END IF;
 saved:=potok_nutrition.staging_multi_goal_validate_v4(p_week,potok_nutrition.staging_multi_goal_catalog_v4(),p_goal,unavailable)||jsonb_build_object('contract','potok-staging-multi-goal-draft-v4','catalogDigest','4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e','goal',p_goal,'noAvocado',p_no_avocado,'version',1,'createdAt',statement_timestamp());
 INSERT INTO potok_nutrition.staging_multi_goal_drafts_v4(account_id,goal,no_avocado,version,catalog_digest,week,draft) VALUES(actor,p_goal,p_no_avocado,1,p_catalog_digest,p_week,saved);RETURN saved;
END $$;
CREATE FUNCTION public.staging_multi_goal_swap_v4(p_goal text,p_no_avocado boolean,p_version int,p_day int,p_slot int,p_new_side text) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_multi_goal_actor_v4();unavailable text[]:=potok_nutrition.staging_multi_goal_unavailable_v4(p_goal,p_no_avocado);prior potok_nutrition.staging_multi_goal_drafts_v4%ROWTYPE;catalog jsonb;plate jsonb;path text[];updated jsonb;saved jsonb;ix int;old_id text;
BEGIN
 IF p_day IS NULL OR p_day NOT BETWEEN 1 AND 7 OR p_slot IS NULL OR p_slot NOT IN (2,3) OR p_new_side IS NULL THEN RAISE EXCEPTION 'V4_SWAP_SCOPE';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-multi-goal-v4:'||actor::text||':'||p_goal||':'||p_no_avocado::text,0));
 SELECT * INTO STRICT prior FROM potok_nutrition.staging_multi_goal_drafts_v4 WHERE account_id=actor AND goal=p_goal AND no_avocado=p_no_avocado ORDER BY version DESC LIMIT 1;
 IF prior.version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'V4_STALE_DRAFT';END IF;
 catalog:=potok_nutrition.staging_multi_goal_catalog_v4();
 IF NOT EXISTS(SELECT FROM jsonb_array_elements(catalog) r WHERE r->>'id'=p_new_side AND r->>'role'='CARB_SIDE') THEN RAISE EXCEPTION 'V4_SWAP_SIDE';END IF;
 path:=ARRAY[(p_day-1)::text,(p_slot-1)::text];plate:=prior.week#>path;
 SELECT (e.ordinality-1)::int,e.value->>'id' INTO STRICT ix,old_id FROM jsonb_array_elements(plate) WITH ORDINALITY e(value,ordinality) JOIN jsonb_array_elements(catalog) r ON r->>'id'=e.value->>'id' WHERE r->>'role'='CARB_SIDE';
 IF old_id=p_new_side THEN RAISE EXCEPTION 'V4_SWAP_SIDE';END IF;
 updated:=jsonb_set(prior.week,path||ARRAY[ix::text,'id'],to_jsonb(p_new_side),false);
 saved:=potok_nutrition.staging_multi_goal_validate_v4(updated,catalog,p_goal,unavailable)||jsonb_build_object('contract','potok-staging-multi-goal-draft-v4','catalogDigest','4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e','goal',p_goal,'noAvocado',p_no_avocado,'version',prior.version+1,'createdAt',statement_timestamp());
 INSERT INTO potok_nutrition.staging_multi_goal_drafts_v4(account_id,goal,no_avocado,version,catalog_digest,week,draft) VALUES(actor,p_goal,p_no_avocado,prior.version+1,prior.catalog_digest,updated,saved);RETURN saved;
END $$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_multi_goal_catalog_v4(),potok_nutrition.staging_multi_goal_actor_v4(),potok_nutrition.staging_multi_goal_unavailable_v4(text,boolean),potok_nutrition.staging_multi_goal_validate_v4(jsonb,jsonb,text,text[]) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.staging_multi_goal_read_v4(text,boolean),public.staging_multi_goal_save_v4(text,boolean,text,jsonb),public.staging_multi_goal_swap_v4(text,boolean,int,int,int,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staging_multi_goal_read_v4(text,boolean),public.staging_multi_goal_save_v4(text,boolean,text,jsonb),public.staging_multi_goal_swap_v4(text,boolean,int,int,int,text) TO authenticated;
__POLICY_INSERT__
DO $$ DECLARE c jsonb;BEGIN c:=potok_nutrition.staging_multi_goal_catalog_v4();IF jsonb_array_length(c)<>99 THEN RAISE EXCEPTION 'V4_CATALOG_READY';END IF;END $$;
INSERT INTO potok_nutrition.staging_multi_goal_access_v4(account_id,expires_at)
SELECT id,statement_timestamp()+interval '24 hours' FROM auth.users WHERE lower(email)='__TEST_ACCOUNT_EMAIL__';
DO $$ BEGIN IF (SELECT count(*) FROM potok_nutrition.staging_multi_goal_access_v4)<>1 THEN RAISE EXCEPTION 'V4_TEST_ACCOUNT_REQUIRED';END IF;END $$;
COMMIT;
