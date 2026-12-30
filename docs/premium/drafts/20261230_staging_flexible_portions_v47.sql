-- STAGING ONLY: finer weighed servings for V46 replacements. No catalogue or user-data writes.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' OR (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049'
 OR NOT EXISTS(SELECT 1 FROM potok_nutrition.staging_menu_catalog_cache_v46 WHERE revision='ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797')
 OR (SELECT md5(prosrc) FROM pg_proc WHERE oid='potok_nutrition.staging_personal_goal_validate_v5(jsonb,jsonb,text,text[],numeric[])'::regprocedure) IS DISTINCT FROM 'ee9704dd905004e1ea9feeca09885b84'
 OR (SELECT md5(prosrc) FROM pg_proc WHERE oid='potok_nutrition.staging_fact_portion_v25(jsonb,jsonb,jsonb,jsonb,text,integer)'::regprocedure) IS DISTINCT FROM 'e4923155ac2ba476069508f3dcf93961'
 OR (SELECT md5(prosrc) FROM pg_proc WHERE oid='potok_nutrition.staging_meal_structure_v35(jsonb,jsonb,text,integer)'::regprocedure) IS DISTINCT FROM 'e8a89a32e4d07c7ce98ebb5e70414989'
 OR (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.staging_personal_goal_read_v5()'::regprocedure) IS DISTINCT FROM '174c47fdcfb39fd7fc36905d4d933b9e'
 THEN RAISE EXCEPTION 'V47_WRONG_BASE'; END IF;
END $$;
CREATE FUNCTION potok_nutrition.staging_portion_choices_v47(r jsonb,catalog_size integer)
RETURNS integer[] LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $fn$
 SELECT CASE
  WHEN r->>'role'='BEVERAGE' THEN ARRAY[12]
  WHEN catalog_size=192 THEN CASE r->>'portionKind'
   WHEN 'fixed' THEN ARRAY(SELECT generate_series(6,18))
   WHEN 'grain' THEN ARRAY(SELECT generate_series(6,24))
   WHEN 'fruit' THEN ARRAY(SELECT generate_series(6,18))
   WHEN 'cookedProtein' THEN ARRAY(SELECT generate_series(8,18))
  END
  ELSE CASE r->>'portionKind' WHEN 'fixed' THEN ARRAY[12] WHEN 'grain' THEN ARRAY[12,15,18,21,24] WHEN 'fruit' THEN ARRAY[12,15,18] WHEN 'cookedProtein' THEN ARRAY[10,12,14,16] END
 END
$fn$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_portion_choices_v47(jsonb,integer) FROM PUBLIC,anon,authenticated,service_role;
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
 -- New excluded ids must not block reading an immutable old catalogue revision. All other unknown ids still fail.
 IF jsonb_array_length(catalog) NOT IN (182,192) THEN SELECT coalesce(array_agg(x),ARRAY[]::text[]) INTO unavailable FROM unnest(unavailable) x WHERE x NOT IN ('V44_FR_APPLE','V44_FR_PEAR','V44_FR_ORANGE','V44_FR_KIWI','V44_FR_BANANA','V44_FR_STRAWBERRY','V44_SN_PEAR_CURD','V44_SN_KIWI_CURD','V44_SN_ORANGE_CURD');END IF;
 IF jsonb_array_length(catalog)<>192 THEN SELECT coalesce(array_agg(x),ARRAY[]::text[]) INTO unavailable FROM unnest(unavailable) x WHERE x NOT IN ('V45_VEG_CARROT','V45_VEG_CUCUMBER','V45_VEG_CELERY','V45_VEG_MIX','V45_TOAST_GUAC','V45_OMELET_ROLL','V46_FIBER_BREAD','V46_BEAN_ROLL','V46_TUNA_TOAST','V46_CHEESE_WAFFLE');END IF;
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
    expected:=potok_nutrition.staging_portion_choices_v47(r,jsonb_array_length(catalog));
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
END $function$;
CREATE OR REPLACE FUNCTION potok_nutrition.staging_fact_portion_v25(c jsonb, p jsonb, m jsonb, h jsonb, p_id text, p_factor integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE ref jsonb;src jsonb;old jsonb;ing jsonb;head jsonb;source_meta jsonb;food_id text;state text;name text;raw_g numeric;g numeric;base numeric;kind text;allowed int[];k text;per100 jsonb;n jsonb;oldn jsonb;total jsonb:='{"calories":0,"protein":0,"fat":0,"carbs":0,"fiber":0}'; ingredients jsonb:='[]'; standalone boolean:=false;source_kind text;old_rev text;position int:=0;
BEGIN
 SELECT value INTO STRICT ref FROM jsonb_array_elements(c) WHERE value->>'id'=p_id;
 allowed:=potok_nutrition.staging_portion_choices_v47(ref,jsonb_array_length(c));
 IF p_factor IS NULL OR allowed IS NULL OR NOT(p_factor=ANY(allowed)) THEN RAISE EXCEPTION 'V25_PORTION';END IF;
 IF ref->>'referenceOnly'='false' THEN
  SELECT value INTO STRICT old FROM jsonb_array_elements(m->'entries') WHERE value->>'recipeRevisionId'=p_id;
  src:=old->'recipeSnapshot';base:=(src#>>'{baseYield,servings}')::numeric;old_rev:=p_id;
  IF src#>'{baseYield,totalYieldGrams}' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'V25_UNEXPECTED_YIELD';END IF;
 ELSIF p_id='REFERENCE_SINGLE_WALNUT_30G' THEN
  standalone:=true;base:=1;src:=jsonb_build_object('ingredients',jsonb_build_array(jsonb_build_object('name','Грецкие орехи, очищенные, без добавок','sourceKey','12155','grams','30.000','state','as-sold')));
 ELSE
  SELECT value INTO STRICT src FROM jsonb_array_elements(p->'recipes') WHERE value->>'id'=p_id;
  base:=(src->>'baseServings')::numeric;
 END IF;
 IF base IS NULL OR base<=0 OR jsonb_array_length(src->'ingredients')<1 THEN RAISE EXCEPTION 'V25_RECIPE';END IF;
 FOR ing IN SELECT value FROM jsonb_array_elements(src->'ingredients') LOOP
  position:=position+1; state:=ing->>'state';head:=NULL;food_id:=NULL;source_kind:='food';
  IF old_rev IS NOT NULL THEN
   name:=ing->>'displayNameSnapshot';raw_g:=(ing->>'normalizedGrams')::numeric;
   IF ing#>>'{identity,kind}'='canonical_food' THEN food_id:=ing#>>'{identity,canonicalFoodId}';
   ELSIF ing#>>'{identity,kind}'='approved_non_food' AND ing#>>'{identity,componentDefinitionId}'='35ff5028-1446-4066-a3e1-80363b627a70' THEN source_kind:='water';
   ELSE RAISE EXCEPTION 'V25_UNKNOWN_COMPONENT';END IF;
  ELSE
   name:=ing->>'name';raw_g:=(ing->>'grams')::numeric;
   SELECT value INTO source_meta FROM jsonb_array_elements(p->'newSources') WHERE value->>'key'=ing->>'sourceKey';
   IF FOUND THEN food_id:=source_meta#>>'{proposal,canonicalFoodId}';
    IF source_meta#>>'{proposal,foodState}' IS DISTINCT FROM state THEN RAISE EXCEPTION 'V25_STATE';END IF;
   ELSE
    SELECT value INTO STRICT source_meta FROM jsonb_array_elements(p->'linkedSources') WHERE value->>'key'=ing->>'sourceKey';
    IF source_meta->>'state' IS DISTINCT FROM state THEN RAISE EXCEPTION 'V25_STATE';END IF;
    IF source_meta->>'kind'='WATER' THEN source_kind:='water';
    ELSIF source_meta->>'kind'='LINKED_CURRENT_SOURCE' THEN food_id:=source_meta->>'foodId';
    ELSE RAISE EXCEPTION 'V25_UNKNOWN_COMPONENT';END IF;
   END IF;
  END IF;
  IF name IS NULL OR length(name)>500 OR raw_g IS NULL OR raw_g<=0 OR state NOT IN ('raw','dry','frozen','cooked','as-sold') THEN RAISE EXCEPTION 'V25_INGREDIENT';END IF;
  IF source_kind='water' THEN
   SELECT value INTO STRICT source_meta FROM jsonb_array_elements(p->'linkedSources') WHERE value->>'kind'='WATER';
   per100:=potok_nutrition.staging_component_source_v2(p,source_meta->>'key')->'values';
   IF EXISTS(SELECT 1 FROM jsonb_each_text(per100) v WHERE v.value::numeric<>0) THEN RAISE EXCEPTION 'V25_WATER';END IF;
   head:=jsonb_build_object('definitionId',source_meta->>'definitionId','definitionRevision',source_meta->>'definitionRevision','revision',source_meta->>'revision','digest',source_meta->>'digest','state',state,'per100',per100);
  ELSE
   SELECT value INTO STRICT head FROM jsonb_array_elements(h) WHERE value->>'id'=food_id AND value->>'state'=state;
   per100:=head->'per100';
  END IF;
  IF old_rev IS NOT NULL THEN
   oldn:=potok_nutrition.staging_fact_nutrition_v25(per100,raw_g);
   FOREACH k IN ARRAY ARRAY['calories','protein','fat','carbs','fiber'] LOOP
    IF (ing#>>ARRAY['nutrition',k])::numeric IS DISTINCT FROM (oldn->>k)::numeric THEN RAISE EXCEPTION 'V25_OLD_SNAPSHOT_MISMATCH';END IF;
   END LOOP;
  END IF;
  g:=round(raw_g*p_factor/(base*12),3);
  n:=potok_nutrition.staging_fact_nutrition_v25(per100,g);
  FOREACH k IN ARRAY ARRAY['calories','protein','fat','carbs','fiber'] LOOP
   total:=jsonb_set(total,ARRAY[k],to_jsonb((total->>k)::numeric+(n->>k)::numeric));
  END LOOP;
  ingredients:=ingredients||jsonb_build_array(jsonb_build_object('position',position,'name',name,'state',state,'grams',g,'sourceKind',source_kind,'source',head,'nutrition',n));
 END LOOP;
 FOREACH k IN ARRAY ARRAY['calories','protein','fat','carbs','fiber'] LOOP
  IF abs((total->>k)::numeric-(ref#>>ARRAY['nutrition',k])::numeric*p_factor/12)>.010 THEN RAISE EXCEPTION 'V25_REFERENCE_MISMATCH: % %',p_id,k;END IF;
 END LOOP;
 IF standalone AND (jsonb_array_length(ingredients)<>1 OR ingredients#>>'{0,sourceKind}'<>'food') THEN RAISE EXCEPTION 'V25_STANDALONE';END IF;
 RETURN jsonb_build_object('referenceId',p_id,'name',ref->>'name','twelfths',p_factor,'kind',CASE WHEN standalone THEN 'canonical_food' ELSE 'recipe' END,
 'publishedRecipeRevision',old_rev,'calculationScope','STAGING_EXACT_REVIEWED_SOURCE','weightGrams',CASE WHEN standalone THEN (ingredients#>>'{0,grams}')::numeric ELSE NULL END,
 'canonicalFoodId',CASE WHEN standalone THEN ingredients#>>'{0,source,id}' ELSE NULL END,'portionAmount',1,'ingredients',ingredients,'nutrition',total);
END $function$;

DO $$ DECLARE b record; BEGIN
 SELECT * INTO STRICT b FROM potok_nutrition.staging_menu_cache_read_v46('ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797',true);
 IF jsonb_array_length(b.catalog)<>192 OR jsonb_array_length(b.heads)<>171
 OR potok_nutrition.staging_portion_choices_v47('{"role":"BEVERAGE","portionKind":"fixed"}'::jsonb,192) IS DISTINCT FROM ARRAY[12]
 OR potok_nutrition.staging_portion_choices_v47('{"role":"EXTRA","portionKind":"fixed"}'::jsonb,182) IS DISTINCT FROM ARRAY[12]
 OR potok_nutrition.staging_portion_choices_v47('{"role":"EXTRA","portionKind":"fixed"}'::jsonb,192) IS DISTINCT FROM ARRAY(SELECT generate_series(6,18))
 OR has_function_privilege('anon','potok_nutrition.staging_portion_choices_v47(jsonb,integer)','EXECUTE') OR has_function_privilege('authenticated','potok_nutrition.staging_portion_choices_v47(jsonb,integer)','EXECUTE')
 THEN RAISE EXCEPTION 'V47_PORTION_CONTRACT';END IF;
END $$;
COMMIT;
