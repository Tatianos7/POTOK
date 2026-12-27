-- ISOLATED TEST ONLY. No public RPC, no user data, no production migration.
-- A future migration must bind the catalog independently to exact source heads
-- and owner/session scoped access. This validator must never accept client-supplied catalog.
CREATE OR REPLACE FUNCTION pg_temp.verify_multi_goal_reference_v4(w jsonb, catalog jsonb, goal text, unavailable text[] DEFAULT ARRAY[]::text[])
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog AS $$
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
