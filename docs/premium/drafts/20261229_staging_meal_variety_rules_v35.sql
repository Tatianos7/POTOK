-- STAGING ONLY. Meal structure expansion; existing nutritional and repeat rules are retained.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' OR (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049' THEN RAISE EXCEPTION 'V35_WRONG_CLUSTER'; END IF;
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure('potok_nutrition.staging_personal_goal_validate_v5(jsonb,jsonb,text,text[],numeric[])')) IS DISTINCT FROM 'f2bae91b6ece52ed99d51e3e62a2891b' THEN RAISE EXCEPTION 'V35_STALE_BASE'; END IF;
END $$;
CREATE FUNCTION potok_nutrition.staging_salad_companion_v35(r jsonb, meal text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO 'pg_catalog' AS $$
 SELECT COALESCE(r->>'role'='SALAD' AND r->>'anchor'='NONE' AND r->'produceSource'='true'::jsonb AND r->'proteinSource'='false'::jsonb AND r->'porridge'='false'::jsonb AND r->'snackEligible'='false'::jsonb AND r->>'id' NOT IN ('OLD066','Q9') AND COALESCE(r->>'dishKind','') NOT IN ('SOUP','SMOOTHIE') AND r->'allowedMealTypes' ? meal,false)
$$;
CREATE FUNCTION potok_nutrition.staging_smoothie_v35(r jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO 'pg_catalog' AS $$
 SELECT COALESCE(r->>'dishKind'='SMOOTHIE' AND r->>'role'='EXTRA' AND r->>'anchor'='NONE' AND r->'allowedMealTypes'='["snack"]'::jsonb AND r->'porridge'='false'::jsonb AND r->'snackEligible'='true'::jsonb AND r->>'smoothieKind' IN ('fruit','savory') AND jsonb_typeof(r->'companionRequired')='boolean',false)
$$;
CREATE FUNCTION potok_nutrition.staging_meal_structure_v35(rs jsonb,p jsonb,meal text,catalog_size integer) RETURNS void LANGUAGE plpgsql IMMUTABLE SET search_path TO 'pg_catalog' AS $$
DECLARE n integer:=jsonb_array_length(rs); first_r jsonb:=rs->0; second_r jsonb:=rs->1; r jsonb; i integer; s integer:=0; v integer:=0; soups integer:=0; salads integer:=0; prod boolean:=false; main_soup boolean:=false; sm jsonb; companion jsonb;
BEGIN
 IF meal='breakfast' THEN
  -- One trailing drink may enrich a valid food plate, not define its identity.
  IF rs->(n-1)->>'role'='BEVERAGE' THEN
   r:=rs->(n-1);
   IF n<2 OR p->(n-1)->>'twelfths' IS DISTINCT FROM '12' OR r->>'portionKind' IS DISTINCT FROM 'fixed' OR r->>'anchor' IS DISTINCT FROM 'NONE' OR NOT COALESCE(r->'allowedMealTypes' ? 'breakfast',false) OR r->'porridge' IS DISTINCT FROM 'false'::jsonb OR r->'snackEligible' IS DISTINCT FROM 'false'::jsonb OR COALESCE(r->>'dishKind','') IN ('SOUP','SMOOTHIE') THEN RAISE EXCEPTION 'V4_BREAKFAST'; END IF;
   n:=n-1;
  END IF;
  IF EXISTS(SELECT FROM jsonb_array_elements(rs) WITH ORDINALITY a(x,idx) WHERE idx<=n AND x->>'role'='BEVERAGE') THEN RAISE EXCEPTION 'V4_BREAKFAST'; END IF;
  IF first_r->>'role' IS DISTINCT FROM 'MAIN_COMPONENT' OR first_r->>'anchor' IS DISTINCT FROM 'COMPLETE' OR NOT COALESCE(first_r->'allowedMealTypes'?'breakfast',false) THEN RAISE EXCEPTION 'V4_BREAKFAST'; END IF;
  IF first_r->>'porridge'='true' THEN
   IF n<>2 OR second_r->>'breakfastCompanion' IS DISTINCT FROM 'true' OR p#>>'{1,twelfths}' IS DISTINCT FROM '12' THEN RAISE EXCEPTION 'V4_BREAKFAST_COMPANION'; END IF;
  ELSIF n=2 THEN
   IF first_r->'porridge' IS DISTINCT FROM 'false'::jsonb OR first_r->'proteinSource' IS DISTINCT FROM 'true'::jsonb OR NOT (first_r->>'id' IN ('0c4bf1a0-a55f-5b45-a5bc-480c628b5044','a99a71af-9857-5c43-ab95-ea916b2d2ade','ea472747-0761-57c4-8b93-ff5c3e1b370f','225e698e-5029-5b09-b977-cfd8ec4f9335','a5ac2c45-909a-51ce-b91e-885ed1b7ee64','B14','D34','OLD022','OLD024','OLD025') OR COALESCE(first_r->'savoryBreakfast'='true'::jsonb,false)) OR NOT potok_nutrition.staging_salad_companion_v35(second_r,'breakfast') THEN RAISE EXCEPTION 'V4_BREAKFAST'; END IF;
  ELSIF n<>1 OR first_r->>'proteinSource' IS DISTINCT FROM 'true' OR first_r->>'produceSource' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'V4_BREAKFAST'; END IF;
 ELSIF meal='snack' THEN
  IF n=1 THEN
   IF first_r->>'snackEligible' IS DISTINCT FROM 'true' OR NOT COALESCE(first_r->'allowedMealTypes'?'snack',false) OR first_r->>'id'='59718a40-3152-5196-919c-aabeabae2fa7' OR first_r->>'role'='BEVERAGE' THEN RAISE EXCEPTION 'V4_SNACK'; END IF;
   IF first_r->>'dishKind'='SMOOTHIE' AND (NOT potok_nutrition.staging_smoothie_v35(first_r) OR first_r->'companionRequired' IS DISTINCT FROM 'false'::jsonb) THEN RAISE EXCEPTION 'V4_SNACK'; END IF;
  ELSIF n=2 THEN
   IF first_r->>'dishKind'='SMOOTHIE' OR second_r->>'dishKind'='SMOOTHIE' THEN
    IF first_r->>'dishKind'='SMOOTHIE' THEN sm:=first_r;companion:=second_r; ELSE sm:=second_r;companion:=first_r; END IF;
    IF NOT potok_nutrition.staging_smoothie_v35(sm) OR companion->>'id' IN ('OLD066','Q9') OR COALESCE(companion->>'dishKind','') IN ('SOUP','SMOOTHIE') OR NOT COALESCE(companion->'allowedMealTypes'?'snack',false) OR companion->'snackEligible' IS DISTINCT FROM 'true'::jsonb OR companion->'porridge' IS DISTINCT FROM 'false'::jsonb OR NOT COALESCE((companion->>'role'='EXTRA' AND companion->>'anchor'='NONE') OR (companion->>'role'='MAIN_COMPONENT' AND companion->>'anchor'='COMPLETE'),false) OR NOT (CASE sm->>'smoothieKind' WHEN 'fruit' THEN companion->>'id' IN ('Q3','Q4','Q5','Q8','e73bd691-ae63-5583-b4c5-cc00a11c9e1f','448e0ba3-30ab-53ee-b288-99e699d8e23f','REFERENCE_SINGLE_WALNUT_30G','D18') WHEN 'savory' THEN companion->>'id' IN ('D18','OLD122','B14','Q2','Q6','Q10','Q11','REFERENCE_SINGLE_WALNUT_30G') ELSE false END) THEN RAISE EXCEPTION 'V4_SNACK'; END IF;
   ELSE
    IF first_r->>'id' NOT IN ('2625d36f-2671-5f16-b50e-333f87a6b4fb','5bcd8e31-53f4-5f25-a81e-8d1b87c5336b','B14','D18','OLD122','Q2','Q6','Q10','Q11') OR NOT COALESCE(first_r->'allowedMealTypes'?'snack',false) OR first_r->'snackEligible' IS DISTINCT FROM 'true'::jsonb OR first_r->'porridge' IS DISTINCT FROM 'false'::jsonb OR NOT COALESCE((first_r->>'role'='EXTRA' AND first_r->>'anchor'='NONE') OR (first_r->>'role'='MAIN_COMPONENT' AND first_r->>'anchor'='COMPLETE'),false) OR NOT potok_nutrition.staging_salad_companion_v35(second_r,'snack') THEN RAISE EXCEPTION 'V4_SNACK'; END IF;
   END IF;
  ELSE RAISE EXCEPTION 'V4_SNACK'; END IF;
 ELSE
  IF first_r->>'role' IS DISTINCT FROM 'MAIN_COMPONENT' OR first_r->>'proteinSource' IS DISTINCT FROM 'true' OR NOT COALESCE(first_r->'allowedMealTypes'?meal OR first_r->>'id'='59718a40-3152-5196-919c-aabeabae2fa7',false) THEN RAISE EXCEPTION 'V4_MAIN'; END IF;
  main_soup:=COALESCE(first_r->>'dishKind'='SOUP',false);
  IF main_soup AND (meal<>'lunch' OR first_r->'allowedMealTypes' IS DISTINCT FROM '["lunch"]'::jsonb OR first_r->'porridge' IS DISTINCT FROM 'false'::jsonb OR first_r->'snackEligible' IS DISTINCT FROM 'false'::jsonb) THEN RAISE EXCEPTION 'V4_MAIN'; END IF;
  prod:=COALESCE(first_r->'produceSource'='true'::jsonb,false);
  IF n>1 THEN
   FOR i IN 1..n-1 LOOP
    r:=rs->i;
    IF r->>'anchor' IS DISTINCT FROM 'NONE' OR NOT COALESCE(r->'allowedMealTypes'?meal,false) OR r->>'dishKind'='SMOOTHIE' THEN RAISE EXCEPTION 'V4_SIDE'; END IF;
    prod:=prod OR COALESCE(r->'produceSource'='true'::jsonb,false);
    IF r->>'dishKind'='SOUP' THEN
     IF meal<>'lunch' OR main_soup OR first_r->>'id'='OLD066' OR first_r->'porridge' IS DISTINCT FROM 'false'::jsonb OR NOT COALESCE(first_r->'allowedMealTypes'?'lunch',false) OR r->'allowedMealTypes' IS DISTINCT FROM '["lunch"]'::jsonb OR r->>'role' IS DISTINCT FROM 'VEGETABLE_SIDE' OR r->'produceSource' IS DISTINCT FROM 'true'::jsonb OR r->'proteinSource' IS DISTINCT FROM 'false'::jsonb OR r->'porridge' IS DISTINCT FROM 'false'::jsonb OR r->'snackEligible' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'V4_SIDE'; END IF;
     soups:=soups+1; v:=v+1;
    ELSIF r->>'role'='CARB_SIDE' THEN
     IF (main_soup OR EXISTS(SELECT FROM jsonb_array_elements(rs) x WHERE x->>'dishKind'='SOUP')) AND (r->'porridge' IS DISTINCT FROM 'false'::jsonb OR r->'snackEligible' IS DISTINCT FROM 'false'::jsonb OR r->>'id' IN ('OLD066','Q9')) THEN RAISE EXCEPTION 'V4_SIDE'; END IF;
     s:=s+1;
    ELSIF r->>'role' IN ('VEGETABLE_SIDE','SALAD') THEN
     IF main_soup AND NOT potok_nutrition.staging_salad_companion_v35(r,'lunch') THEN RAISE EXCEPTION 'V4_SIDE'; END IF;
     v:=v+1;
    ELSE RAISE EXCEPTION 'V4_SIDE'; END IF;
   END LOOP;
  END IF;
  IF first_r->>'anchor'='COMPLETE' THEN IF n<>1 OR first_r->>'produceSource' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'V4_MAIN'; END IF;
  ELSIF first_r->>'anchor'='PARTIAL' THEN IF n<2 OR s>1 OR v>1 OR soups>1 OR NOT prod THEN RAISE EXCEPTION 'V4_SIDE'; END IF;
  ELSE RAISE EXCEPTION 'V4_MAIN'; END IF;
 END IF;
END $$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_salad_companion_v35(jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION potok_nutrition.staging_smoothie_v35(jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION potok_nutrition.staging_meal_structure_v35(jsonb,jsonb,text,integer) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION potok_nutrition.staging_personal_goal_validate_v5(w jsonb, catalog jsonb, goal text, unavailable text[], confirmed_target numeric[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE target numeric[]; lower_bounds numeric[]; upper_bounds numeric[];
 axes text[]:=ARRAY['calories','protein','fat','carbs','fiber'];types text[]:=ARRAY['breakfast','lunch','dinner','snack'];
 lows numeric[]:=ARRAY[.25,.20,.20,.10];highs numeric[]:=ARRAY[.35,.35,.35,.20];
 d jsonb;p jsonb;c jsonb;r jsonb;first_r jsonb;second_r jsonb;main_id text;main_family text;id text;f integer;
 k text;i integer;j integer:=0;s integer;day_size integer;side_count integer;veg_count integer;usable_produce boolean;
 n numeric[];dayn numeric[];days jsonb:='[]';meals jsonb;plate_sig text;plate_sigs text[];day_sig text;
 used_days text[]:=ARRAY[]::text[];used_plates text[]:=ARRAY[]::text[];used_mains text[]:=ARRAY[]::text[];used_families text[]:=ARRAY[]::text[];
 used_day_ids text[];factor text;expected integer[];fid text; rs jsonb;
BEGIN
 target:=confirmed_target; IF goal IS NULL OR goal NOT IN ('loss','maintain','gain','cut','recomposition') OR target IS NULL OR cardinality(target)<>4 OR EXISTS(SELECT FROM unnest(target) x WHERE x IS NULL OR x::text IN ('NaN','Infinity','-Infinity') OR x<0 OR x>999999999 OR x<>trunc(x)) OR target[1]-50<1000 OR abs(target[1]-4*target[2]-9*target[3]-4*target[4])>2 THEN RAISE EXCEPTION 'GOAL_NUTRITION_TARGET_REVIEW_REQUIRED'; END IF;
 IF target IS NULL OR w IS NULL OR pg_column_size(w)>32768 OR jsonb_typeof(w)<>'array' OR jsonb_array_length(w)<>7 OR jsonb_typeof(catalog)<>'array' OR jsonb_array_length(catalog) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'V4_SCOPE'; END IF;
 IF (SELECT count(DISTINCT value->>'id') FROM jsonb_array_elements(catalog))<>jsonb_array_length(catalog) OR EXISTS(SELECT FROM unnest(unavailable) x WHERE NOT EXISTS(SELECT FROM jsonb_array_elements(catalog) y WHERE y->>'id'=x)) THEN RAISE EXCEPTION 'V4_CATALOG';END IF;
 lower_bounds:=ARRAY[target[1]-50,target[2]*.9,target[3]*.9,target[4]*.85]; upper_bounds:=ARRAY[target[1]+50,target[2]*1.1,target[3]*1.1,target[4]*1.15];
 FOR d IN SELECT value FROM jsonb_array_elements(w) LOOP
  j:=j+1;s:=0;dayn:=ARRAY[0,0,0,0,0]::numeric[];meals:='[]';plate_sigs:=ARRAY[]::text[];used_day_ids:=ARRAY[]::text[];main_family:=NULL;
  IF jsonb_typeof(d)<>'array' OR jsonb_array_length(d)<>4 THEN RAISE EXCEPTION 'V4_DAY';END IF;
  FOR p IN SELECT value FROM jsonb_array_elements(d) LOOP
   s:=s+1;n:=ARRAY[0,0,0,0,0]::numeric[];i:=0;side_count:=0;veg_count:=0;usable_produce:=false;first_r:=NULL;second_r:=NULL;rs:='[]'::jsonb;
   IF jsonb_typeof(p)<>'array' OR jsonb_array_length(p) NOT BETWEEN 1 AND 3 OR (SELECT count(DISTINCT value->>'id') FROM jsonb_array_elements(p))<>jsonb_array_length(p) THEN RAISE EXCEPTION 'V4_PLATE';END IF;
   SELECT string_agg(x.value->>'id','|' ORDER BY x.value->>'id') INTO plate_sig FROM jsonb_array_elements(p) x JOIN LATERAL (SELECT y.value FROM jsonb_array_elements(catalog) y WHERE y.value->>'id'=x.value->>'id') rc ON true WHERE rc.value->>'role' IS DISTINCT FROM 'BEVERAGE';
   IF plate_sig IS NULL THEN RAISE EXCEPTION 'V4_PLATE';END IF;
   IF plate_sig=ANY(plate_sigs) THEN RAISE EXCEPTION 'V4_IDENTICAL_PLATE';END IF;plate_sigs:=array_append(plate_sigs,plate_sig);used_plates:=array_append(used_plates,plate_sig);
   FOR c IN SELECT value FROM jsonb_array_elements(p) LOOP
    i:=i+1;id:=c->>'id';factor:=c->>'twelfths';
    IF id IS NULL OR id=ANY(unavailable) OR factor IS NULL OR factor !~ '^[0-9]{1,2}$' THEN RAISE EXCEPTION 'V4_UNADMITTED_PORTION';END IF;f:=factor::int;
    SELECT value INTO STRICT r FROM jsonb_array_elements(catalog) WHERE value->>'id'=id;
    IF r->>'specialty' IS DISTINCT FROM 'false' OR r->>'expensive' IS DISTINCT FROM 'false' OR goal='cut' AND r->>'cutEligible' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'V4_INELIGIBLE';END IF;
    IF r ? 'allowedGoals' AND (jsonb_typeof(r->'allowedGoals') IS DISTINCT FROM 'array' OR NOT (r->'allowedGoals' ? goal) OR EXISTS(SELECT FROM jsonb_array_elements(r->'allowedGoals') g WHERE jsonb_typeof(g) IS DISTINCT FROM 'string' OR g#>>'{}' NOT IN ('loss','maintain','gain','cut','recomposition'))) THEN RAISE EXCEPTION 'V4_INELIGIBLE'; END IF;
    IF (r->>'dishKind'='SOUP' OR (jsonb_array_length(catalog)>116 AND id='OLD066')) AND s<>2 THEN RAISE EXCEPTION 'V4_MAIN'; END IF;
    IF r->>'dishKind'='SMOOTHIE' AND s<>4 THEN RAISE EXCEPTION 'V4_SNACK'; END IF;
    rs:=rs||jsonb_build_array(r);
    expected:=CASE r->>'portionKind' WHEN 'fixed' THEN ARRAY[12] WHEN 'grain' THEN ARRAY[12,15,18,21,24] WHEN 'fruit' THEN ARRAY[12,15,18] WHEN 'cookedProtein' THEN ARRAY[10,12,14,16] ELSE NULL END;
    IF expected IS NULL OR NOT(f=ANY(expected)) THEN RAISE EXCEPTION 'V4_UNADMITTED_PORTION';END IF;
    IF (SELECT count(*) FROM unnest(used_day_ids) x WHERE x=id)>=2 OR id=ANY(used_day_ids) AND r->>'reusable'<>'true' THEN RAISE EXCEPTION 'V4_SAME_DAY_REPEAT';END IF;
    used_day_ids:=array_append(used_day_ids,id);
    IF i=1 THEN first_r:=r;ELSIF i=2 THEN second_r:=r;END IF;
    usable_produce:=usable_produce OR coalesce((r->>'produceSource')::boolean,false);
    FOR day_size IN 1..5 LOOP
     k:=axes[day_size];IF r#>>ARRAY['nutrition',k] IS NULL OR (r#>>ARRAY['nutrition',k]) !~ '^(0|[1-9][0-9]{0,5})\.[0-9]{3}$' THEN RAISE EXCEPTION 'V4_NUTRIENT';END IF;
     -- Keep exact integer twelfths of milliunits until totals are validated.
     n[day_size]:=n[day_size]+(r#>>ARRAY['nutrition',k])::numeric*1000*f;
    END LOOP;
   END LOOP;
   PERFORM potok_nutrition.staging_meal_structure_v35(rs,p,types[s],jsonb_array_length(catalog));
   IF s IN (2,3) THEN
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
END $function$
;
COMMIT;

