-- STAGING ONLY DRAFT. Exact reviewed source binding for the existing reference
-- menu, with no change to the production candidate-manifest head.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' OR
 (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049'
 THEN RAISE EXCEPTION 'V25_WRONG_CLUSTER';END IF;
END $$;
CREATE FUNCTION potok_nutrition.staging_fact_heads_v25() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE heads jsonb;
BEGIN
 WITH p AS (SELECT potok_nutrition.staging_source_review_payload_v15() p), ids AS (
  SELECT DISTINCT (x#>>'{identity,canonicalFoodId}')::uuid id,x->>'state' state
  FROM potok_nutrition.adaptive_nutrition_candidate_manifests_v2 m
  CROSS JOIN LATERAL jsonb_array_elements(m.manifest_snapshot->'entries') e
  CROSS JOIN LATERAL jsonb_array_elements(e#>'{recipeSnapshot,ingredients}') x
  WHERE m.manifest_revision='74ee605a-eb33-4997-a35e-181573650000' AND m.publication_state='PUBLISHED'
    AND encode(m.canonical_digest,'hex')='46a2848bc3cf0e163b9b6a1a7b969dd72eafc6217c0148711fa1d04c06430be4'
    AND x#>>'{identity,kind}'='canonical_food'
  UNION SELECT (x#>>'{proposal,canonicalFoodId}')::uuid,x#>>'{proposal,foodState}' FROM p CROSS JOIN LATERAL jsonb_array_elements(p.p->'newSources') x
  UNION SELECT (x->>'foodId')::uuid,x->>'state' FROM p CROSS JOIN LATERAL jsonb_array_elements(p.p->'linkedSources') x WHERE x->>'kind'='LINKED_CURRENT_SOURCE'
 )
 SELECT jsonb_agg(jsonb_build_object('id',i.id,'state',i.state,'revision',e.revision_id,'digest',e.digest,
  'sourceDigest',e.source_digest,'canonicalRevision',c.revision_id,'canonicalDigest',c.digest,
  'per100',e.snapshot#>'{sourceProposal,numericInput,mappedDecimalText}') ORDER BY i.id,i.state)
 INTO heads
 FROM ids i JOIN potok_food_evidence.exact_heads_v2 h ON h.canonical_food_id=i.id AND h.food_state=i.state
 JOIN potok_food_evidence.exact_revisions_v2 e ON e.revision_id=h.revision_id AND h.digest=e.digest
 JOIN potok_food_evidence.current_heads_v1 c ON c.canonical_food_id=i.id AND c.food_state=i.state AND c.target_kind='CANONICAL_REVIEWED_REVISION'
 JOIN potok_food_evidence.exact_sources_v2 x ON x.digest=e.source_digest AND x.canonical_revision_id=c.revision_id AND x.canonical_revision_digest=c.digest
 WHERE potok_food_evidence.invalidated_v1('CANONICAL_REVIEWED_REVISION',c.revision_id) IS NULL
 AND NOT EXISTS(SELECT 1 FROM potok_food_evidence.exact_events_v2 z WHERE z.kind='INVALIDATION' AND z.target_revision_id=e.revision_id);
 IF jsonb_array_length(heads) IS DISTINCT FROM 86 OR
 potok_food_evidence.digest_v1('potok-staging-fact-heads-v25',heads)
 IS DISTINCT FROM '49f3c1494f63347cc9b99cbc45c9edd421b739c9bcedd6cddc1545d1a3f076cd'
 THEN RAISE EXCEPTION 'V25_SOURCE_REVIEW_CHANGED';END IF;
 RETURN heads;
END $$;
CREATE FUNCTION potok_nutrition.staging_fact_nutrition_v25(p_values jsonb,p_grams numeric) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE k text;n numeric;r jsonb:='{}';
BEGIN
 IF p_grams IS NULL OR p_grams<=0 OR p_grams>100000 OR p_grams<>round(p_grams,3) THEN RAISE EXCEPTION 'V25_GRAMS';END IF;
 FOREACH k IN ARRAY ARRAY['calories','protein','fat','carbs','fiber'] LOOP
  IF p_values->>k IS NULL OR p_values->>k !~ '^(0|[1-9][0-9]{0,8})(\.[0-9]{1,6})?$' THEN RAISE EXCEPTION 'V25_NUTRITION';END IF;
  n:=round((p_values->>k)::numeric*p_grams/100,3);
  r:=r||jsonb_build_object(k,n);
 END LOOP;
 RETURN r;
END $$;
-- Server-only compiler. The original source quantities, current reviewed heads,
-- and canonical states are independently bound. No cooked yield is invented.
CREATE FUNCTION potok_nutrition.staging_fact_portion_v25(c jsonb,p jsonb,m jsonb,h jsonb,p_id text,p_factor int) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE ref jsonb;src jsonb;old jsonb;ing jsonb;head jsonb;source_meta jsonb;food_id text;state text;name text;raw_g numeric;g numeric;base numeric;kind text;allowed int[];k text;per100 jsonb;n jsonb;oldn jsonb;total jsonb:='{"calories":0,"protein":0,"fat":0,"carbs":0,"fiber":0}'; ingredients jsonb:='[]'; standalone boolean:=false;source_kind text;old_rev text;position int:=0;
BEGIN
 SELECT value INTO STRICT ref FROM jsonb_array_elements(c) WHERE value->>'id'=p_id;
 allowed:=CASE ref->>'portionKind' WHEN 'fixed' THEN ARRAY[12] WHEN 'grain' THEN ARRAY[12,15,18,21,24] WHEN 'fruit' THEN ARRAY[12,15,18] WHEN 'cookedProtein' THEN ARRAY[10,12,14,16] END;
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
END $$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_fact_heads_v25(),potok_nutrition.staging_fact_nutrition_v25(jsonb,numeric),potok_nutrition.staging_fact_portion_v25(jsonb,jsonb,jsonb,jsonb,text,int) FROM PUBLIC,anon,authenticated,service_role;
-- A reference meal is still not an activated adaptive graph. Explicit owner
-- confirmation records a standalone FACT in the existing protected event
-- ledger; the private receipt binds it to the exact dated reference draft.
-- No synthetic selection, fake recipe collection card, or invented cooked grams.
CREATE TABLE potok_nutrition.staging_personal_fact_v25(
 account_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 event_id uuid NOT NULL,goal_revision uuid NOT NULL,version int NOT NULL,calendar_revision int NOT NULL,
 day_index int NOT NULL CHECK(day_index BETWEEN 1 AND 7),
 slot_index int NOT NULL CHECK(slot_index BETWEEN 1 AND 4),
 start_day date NOT NULL,time_zone text NOT NULL,local_date date NOT NULL,
 meal_type text NOT NULL CHECK(meal_type IN ('breakfast','lunch','dinner','snack')),
 retraction_event_id uuid NULL,
 PRIMARY KEY(account_id,event_id),
 FOREIGN KEY(account_id,event_id) REFERENCES public.adaptive_nutrition_events(user_id,event_id) ON DELETE RESTRICT,
 FOREIGN KEY(account_id,retraction_event_id) REFERENCES public.adaptive_nutrition_events(user_id,event_id) ON DELETE RESTRICT,
 FOREIGN KEY(account_id,goal_revision,version,calendar_revision) REFERENCES potok_nutrition.staging_personal_calendar_v17(account_id,goal_revision,version,calendar_revision) ON DELETE RESTRICT,
 CHECK(local_date=start_day+day_index-1)
);
CREATE UNIQUE INDEX staging_fact_active_slot_v25 ON potok_nutrition.staging_personal_fact_v25(account_id,local_date,meal_type) WHERE retraction_event_id IS NULL;
ALTER TABLE potok_nutrition.staging_personal_fact_v25 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_personal_fact_v25 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON potok_nutrition.staging_personal_fact_v25 FROM PUBLIC,anon,authenticated,service_role;
-- Existing entries stay non-null by constraint. Only a protected recipe fact
-- with an explicit portion unit may omit cooked mass. No change to existing rows.
ALTER TABLE public.food_diary_entries ALTER COLUMN weight DROP NOT NULL;
ALTER TABLE public.food_diary_entries ADD CONSTRAINT staging_fact_recipe_weight_v25 CHECK (
 weight IS NOT NULL OR ((nutrition_event_id IS NOT NULL AND nutrition_component_id IS NOT NULL
 AND canonical_food_id IS NULL AND base_unit='порция' AND display_unit='порция' AND display_amount=1
 AND idempotency_key LIKE 'potok-stage-fact-v25:%') IS TRUE)
);
-- Old preview RPCs also use these tables. Guard their writes, not just the
-- newest UI, so a recorded plate cannot be replaced or its date moved.
CREATE FUNCTION potok_nutrition.staging_fact_protect_calendar_v25() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM potok_nutrition.staging_personal_fact_v25 f WHERE f.account_id=NEW.account_id
 AND f.goal_revision=NEW.goal_revision AND (f.start_day IS DISTINCT FROM NEW.start_day OR f.time_zone IS DISTINCT FROM NEW.time_zone))
 THEN RAISE EXCEPTION 'V25_DATE_ALREADY_RECORDED' USING ERRCODE='40001';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER staging_fact_protect_calendar_v25 BEFORE INSERT ON potok_nutrition.staging_personal_calendar_v17
FOR EACH ROW EXECUTE FUNCTION potok_nutrition.staging_fact_protect_calendar_v25();
CREATE FUNCTION potok_nutrition.staging_fact_protect_draft_v25() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF EXISTS(
 SELECT 1 FROM potok_nutrition.staging_personal_fact_v25 f
 JOIN potok_nutrition.staging_personal_goal_drafts_v5 d
 ON d.account_id=f.account_id AND d.goal_revision=f.goal_revision AND d.version=f.version
 WHERE f.account_id=NEW.account_id AND f.goal_revision=NEW.goal_revision AND f.retraction_event_id IS NULL
 AND (NEW.week#>ARRAY[(f.day_index-1)::text,(f.slot_index-1)::text]) IS DISTINCT FROM
 (d.week#>ARRAY[(f.day_index-1)::text,(f.slot_index-1)::text]))
 THEN RAISE EXCEPTION 'V25_RECORDED_MEAL_CANNOT_CHANGE' USING ERRCODE='40001';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER staging_fact_protect_draft_v25 BEFORE INSERT ON potok_nutrition.staging_personal_goal_drafts_v5
FOR EACH ROW EXECUTE FUNCTION potok_nutrition.staging_fact_protect_draft_v25();

CREATE FUNCTION potok_nutrition.staging_fact_context_v25(p_actor uuid,p_goal uuid,p_digest text,p_version int,p_calendar int,p_exclusion int) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE c jsonb;
BEGIN
 IF p_actor IS DISTINCT FROM potok_nutrition.staging_personal_goal_actor_v5() OR p_goal IS NULL THEN RAISE EXCEPTION 'V25_ACCESS' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||p_actor::text,0));
 c:=public.staging_personal_calendar_read_v17();
 IF c->>'status' IS DISTINCT FROM 'CONFIRMED' OR c#>>'{target,snapshot,goalRevision}' IS DISTINCT FROM p_goal::text
 OR c#>>'{target,targetDigest}' IS DISTINCT FROM p_digest OR (c#>>'{draft,version}')::int IS DISTINCT FROM p_version
 OR (c#>>'{calendar,revision}')::int IS DISTINCT FROM p_calendar OR (c#>>'{exclusions,revision}')::int IS DISTINCT FROM p_exclusion
 OR p_calendar IS NULL OR p_calendar<1 THEN RAISE EXCEPTION 'V25_STALE_PLAN' USING ERRCODE='40001';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-goal-v5:'||p_actor::text||':'||p_goal::text,0));
 IF (SELECT max(version) FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=p_actor AND goal_revision=p_goal) IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'V25_STALE_PLAN' USING ERRCODE='40001';END IF;
 RETURN c;
END $$;

-- Both the diary projection and the displayed menu use the same exact
-- reviewed source snapshot and the database's two-decimal storage precision.
CREATE FUNCTION potok_nutrition.staging_fact_plate_v25(c jsonb,p jsonb,m jsonb,h jsonb,plate jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE portion jsonb;item jsonb;components jsonb:='[]';totals jsonb:='{"calories":0,"protein":0,"fat":0,"carbs":0,"fiber":0}';parts jsonb:='[]';n jsonb;k text;
BEGIN
 IF jsonb_array_length(plate) NOT BETWEEN 1 AND 3 THEN RAISE EXCEPTION 'V25_PLATE';END IF;
 FOR portion IN SELECT value FROM jsonb_array_elements(plate) LOOP
  item:=potok_nutrition.staging_fact_portion_v25(c,p,m,h,portion->>'id',(portion->>'twelfths')::int);
  components:=components||jsonb_build_array(item);n:='{}';
  FOREACH k IN ARRAY ARRAY['calories','protein','fat','carbs','fiber'] LOOP
   n:=n||jsonb_build_object(k,round((item#>>ARRAY['nutrition',k])::numeric,2));
   totals:=jsonb_set(totals,ARRAY[k],to_jsonb((totals->>k)::numeric+(n->>k)::numeric));
  END LOOP;
  parts:=parts||jsonb_build_array(jsonb_build_object('id',portion->>'id','twelfths',(portion->>'twelfths')::int,'nutrition',n));
 END LOOP;
 RETURN jsonb_build_object('components',components,'nutrition',totals,'parts',parts);
END $$;
CREATE FUNCTION potok_nutrition.staging_fact_week_preview_v25(c jsonb,p jsonb,m jsonb,h jsonb,w jsonb,t jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE d jsonb;plate jsonb;calculated jsonb;days jsonb:='[]';meals jsonb;daily jsonb;day_index int:=0;slot_index int;k text;v numeric;target numeric;tol numeric;
BEGIN
 IF jsonb_array_length(w) IS DISTINCT FROM 7 THEN RAISE EXCEPTION 'V25_WEEK';END IF;
 FOR d IN SELECT value FROM jsonb_array_elements(w) LOOP
  day_index:=day_index+1;slot_index:=0;meals:='[]';daily:='{"calories":0,"protein":0,"fat":0,"carbs":0,"fiber":0}';
  IF jsonb_array_length(d) IS DISTINCT FROM 4 THEN RAISE EXCEPTION 'V25_WEEK';END IF;
  FOR plate IN SELECT value FROM jsonb_array_elements(d) LOOP
   slot_index:=slot_index+1;calculated:=potok_nutrition.staging_fact_plate_v25(c,p,m,h,plate);
   FOREACH k IN ARRAY ARRAY['calories','protein','fat','carbs','fiber'] LOOP daily:=jsonb_set(daily,ARRAY[k],to_jsonb((daily->>k)::numeric+(calculated#>>ARRAY['nutrition',k])::numeric));END LOOP;
   meals:=meals||jsonb_build_array(jsonb_build_object('mealType',(ARRAY['breakfast','lunch','dinner','snack'])[slot_index],'nutrition',calculated->'nutrition','parts',calculated->'parts'));
  END LOOP;
  FOREACH k IN ARRAY ARRAY['calories','protein','fat','carbs'] LOOP
   target:=(t#>>ARRAY['snapshot',k])::numeric;v:=(daily->>k)::numeric;
   tol:=CASE k WHEN 'calories' THEN 50 WHEN 'carbs' THEN target*.15 ELSE target*.10 END;
   IF abs(v-target)>tol THEN RAISE EXCEPTION 'V25_EXACT_TARGET_BAND';END IF;
  END LOOP;
  days:=days||jsonb_build_array(jsonb_build_object('day',day_index,'totals',daily,'meals',meals));
 END LOOP;
 RETURN days;
END $$;
-- Validate the actual protected diary projection on read/replay. Do not
-- declare a missing or altered protected row successful.
CREATE FUNCTION potok_nutrition.staging_fact_verify_projection_v25(p_actor uuid,p_event uuid) RETURNS void
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE e public.adaptive_nutrition_events%ROWTYPE;d record;n int;item jsonb;
BEGIN
 SELECT * INTO STRICT e FROM public.adaptive_nutrition_events WHERE user_id=p_actor AND event_id=p_event AND kind='FACT' AND snapshot->>'contract'='potok-staging-fact-v25';
 SELECT count(*) INTO n FROM public.food_diary_entries WHERE user_id=p_actor AND nutrition_event_id=p_event;
 IF n IS DISTINCT FROM jsonb_array_length(e.component_manifest) THEN RAISE EXCEPTION 'V25_PROJECTION_INCOMPLETE';END IF;
 FOR d IN SELECT x.* FROM public.food_diary_entries x WHERE user_id=p_actor AND nutrition_event_id=p_event LOOP
  IF d.nutrition_component_id !~ '^[1-3]$' THEN RAISE EXCEPTION 'V25_PROJECTION_INCOMPLETE';END IF;
  item:=e.component_manifest->(d.nutrition_component_id::int-1);
  IF item IS NULL OR d.date IS DISTINCT FROM e.local_date OR d.meal_type IS DISTINCT FROM e.snapshot->>'mealType'
   OR d.product_name IS DISTINCT FROM item->>'name' OR d.canonical_food_id IS DISTINCT FROM (item->>'canonicalFoodId')::uuid
   OR d.weight IS DISTINCT FROM (item->>'weightGrams')::numeric OR
   ROW(d.calories,d.protein,d.fat,d.carbs,d.fiber) IS DISTINCT FROM
   ROW(round((item#>>'{nutrition,calories}')::numeric,2),round((item#>>'{nutrition,protein}')::numeric,2),round((item#>>'{nutrition,fat}')::numeric,2),round((item#>>'{nutrition,carbs}')::numeric,2),round((item#>>'{nutrition,fiber}')::numeric,2))
   OR (item->>'kind'='recipe' AND ROW(d.base_unit,d.display_unit,d.display_amount) IS DISTINCT FROM ROW('порция'::text,'порция'::text,1::numeric))
   OR (item->>'kind'='canonical_food' AND ROW(d.base_unit,d.display_unit,d.display_amount) IS DISTINCT FROM ROW('г'::text,'г'::text,(item->>'weightGrams')::numeric))
  THEN RAISE EXCEPTION 'V25_PROJECTION_INCOMPLETE';END IF;
 END LOOP;
END $$;
CREATE FUNCTION public.staging_personal_fact_status_v25(p_goal uuid,p_digest text,p_version int,p_calendar int,p_exclusion int) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5();c jsonb;v_start_day date;items jsonb;source_ready boolean:=true;preview jsonb;h jsonb;p jsonb;m jsonb;w jsonb;
BEGIN
 c:=potok_nutrition.staging_fact_context_v25(a,p_goal,p_digest,p_version,p_calendar,p_exclusion);
 v_start_day:=(c#>>'{calendar,startDate}')::date;
 PERFORM potok_nutrition.staging_fact_verify_projection_v25(a,f.event_id) FROM potok_nutrition.staging_personal_fact_v25 f WHERE f.account_id=a AND f.local_date BETWEEN v_start_day AND v_start_day+6 AND f.retraction_event_id IS NULL;
 BEGIN
  h:=potok_nutrition.staging_fact_heads_v25();p:=potok_nutrition.staging_source_review_payload_v15();
  SELECT manifest_snapshot INTO STRICT m FROM potok_nutrition.adaptive_nutrition_candidate_manifests_v2 WHERE manifest_revision='74ee605a-eb33-4997-a35e-181573650000' AND publication_state='PUBLISHED' AND encode(canonical_digest,'hex')='46a2848bc3cf0e163b9b6a1a7b969dd72eafc6217c0148711fa1d04c06430be4';
  SELECT week INTO STRICT w FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=a AND goal_revision=p_goal AND version=p_version;
  preview:=potok_nutrition.staging_fact_week_preview_v25(c->'catalog',p,m,h,w,c->'target');
 EXCEPTION WHEN OTHERS THEN source_ready:=false;preview:=NULL;END;
 SELECT coalesce(jsonb_agg(jsonb_build_object('date',f.local_date,'mealType',f.meal_type,'eventId',f.event_id,'sameGoal',f.goal_revision=p_goal) ORDER BY f.local_date,f.slot_index),'[]') INTO items
 FROM potok_nutrition.staging_personal_fact_v25 f WHERE f.account_id=a AND f.local_date BETWEEN v_start_day AND v_start_day+6 AND f.retraction_event_id IS NULL;
 RETURN jsonb_build_object('contract','potok-staging-fact-status-v25','goalRevision',p_goal,'version',p_version,'calendarRevision',p_calendar,'sourceReady',source_ready,
 'today',c#>>'{calendar,today}','dateLocked',EXISTS(SELECT 1 FROM potok_nutrition.staging_personal_fact_v25 f WHERE f.account_id=a AND f.goal_revision=p_goal),'recorded',items,'preview',preview);
END $$;

CREATE FUNCTION public.staging_personal_fact_record_v25(p_goal uuid,p_digest text,p_version int,p_calendar int,p_exclusion int,p_day int,p_slot int,p_request uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5();c jsonb;heads jsonb;payload jsonb;manifest jsonb;plate jsonb;w jsonb;calculated jsonb;item jsonb;components jsonb:='[]';ids jsonb:='[]';totals jsonb:='{"calories":0,"protein":0,"fat":0,"carbs":0,"fiber":0}';k text;
 start_day date;day_date date;zone text;meal text;prior potok_nutrition.staging_personal_fact_v25%ROWTYPE;op public.adaptive_nutrition_operations%ROWTYPE;req bytea;dig bytea;key text;v_event_id uuid:=gen_random_uuid();v_operation_id uuid:=gen_random_uuid();row_id uuid;seq bigint;pos int:=0;result jsonb;
BEGIN
 IF p_request IS NULL OR p_day IS NULL OR p_day NOT BETWEEN 1 AND 7 OR p_slot IS NULL OR p_slot NOT BETWEEN 1 AND 4 THEN RAISE EXCEPTION 'V25_REQUEST';END IF;
 meal:=(ARRAY['breakfast','lunch','dinner','snack'])[p_slot];
 key:='potok-stage-fact-v25:'||p_request::text;
 req:=convert_to(jsonb_build_object('contract','potok-staging-fact-v25','goal',p_goal,'targetDigest',p_digest,'version',p_version,'calendarRevision',p_calendar,'exclusionRevision',p_exclusion,'day',p_day,'slot',p_slot)::text,'UTF8');
 dig:=extensions.digest(req,'sha256');
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||a::text,0));
 -- Replay of the original request is deliberately read before mutable-plan checks.
 SELECT * INTO op FROM public.adaptive_nutrition_operations WHERE user_id=a AND idempotency_key=key;
 IF FOUND THEN
  IF op.canonical_request IS DISTINCT FROM req OR op.request_digest IS DISTINCT FROM dig OR op.action_type<>'FACT' OR op.contract_version<>'potok-staging-fact-v25' OR op.outcome<>'accepted' THEN RAISE EXCEPTION 'V25_IDEMPOTENCY_CONFLICT' USING ERRCODE='40001';END IF;
  RETURN op.result_references;
 END IF;
 c:=potok_nutrition.staging_fact_context_v25(a,p_goal,p_digest,p_version,p_calendar,p_exclusion);
 start_day:=(c#>>'{calendar,startDate}')::date;zone:=c#>>'{calendar,timeZone}';day_date:=start_day+p_day-1;
 IF day_date>potok_nutrition.staging_calendar_today_v17(zone) THEN RAISE EXCEPTION 'V25_FUTURE_MEAL';END IF;
 SELECT * INTO prior FROM potok_nutrition.staging_personal_fact_v25 WHERE account_id=a AND local_date=day_date AND meal_type=meal AND retraction_event_id IS NULL;
 IF FOUND THEN
  PERFORM potok_nutrition.staging_fact_verify_projection_v25(a,prior.event_id);
  result:=jsonb_build_object('contract','potok-staging-fact-receipt-v25','status','ALREADY_RECORDED','date',day_date,'mealType',meal,'eventId',prior.event_id);
  INSERT INTO public.adaptive_nutrition_operations(user_id,idempotency_key,operation_id,selection_id,contract_version,action_type,canonical_request,digest_version,request_digest,outcome,committed_at,result_references)
  VALUES(a,key,v_operation_id,NULL,'potok-staging-fact-v25','FACT',req,'potok-staging-fact-request-v25',dig,'accepted',statement_timestamp(),result);
  RETURN result;
 END IF;
 heads:=potok_nutrition.staging_fact_heads_v25();
 -- Hold the authoritative current heads during projection, then recheck the full pin.
 PERFORM 1 FROM potok_food_evidence.exact_heads_v2 h JOIN jsonb_array_elements(heads) x
 ON h.canonical_food_id=(x->>'id')::uuid AND h.food_state=x->>'state'
 ORDER BY h.canonical_food_id,h.food_state FOR SHARE OF h;
 PERFORM 1 FROM potok_food_evidence.current_heads_v1 h JOIN jsonb_array_elements(heads) x
 ON h.canonical_food_id=(x->>'id')::uuid AND h.food_state=x->>'state' AND h.target_kind='CANONICAL_REVIEWED_REVISION'
 ORDER BY h.canonical_food_id,h.food_state FOR SHARE OF h;
 heads:=potok_nutrition.staging_fact_heads_v25();payload:=potok_nutrition.staging_source_review_payload_v15();
 SELECT manifest_snapshot INTO STRICT manifest FROM potok_nutrition.adaptive_nutrition_candidate_manifests_v2 WHERE manifest_revision='74ee605a-eb33-4997-a35e-181573650000' AND publication_state='PUBLISHED' AND encode(canonical_digest,'hex')='46a2848bc3cf0e163b9b6a1a7b969dd72eafc6217c0148711fa1d04c06430be4';
 SELECT week INTO STRICT w FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=a AND goal_revision=p_goal AND version=p_version;
 PERFORM potok_nutrition.staging_fact_week_preview_v25(c->'catalog',payload,manifest,heads,w,c->'target');
 plate:=w#>ARRAY[(p_day-1)::text,(p_slot-1)::text];
 calculated:=potok_nutrition.staging_fact_plate_v25(c->'catalog',payload,manifest,heads,plate);
 components:=calculated->'components';totals:=calculated->'nutrition';
 PERFORM pg_advisory_xact_lock(hashtextextended('potok-adaptive-v1:'||a::text,0));
 PERFORM potok_nutrition.staging_personal_goal_actor_v5();
 IF potok_nutrition.staging_fact_heads_v25() IS DISTINCT FROM heads THEN RAISE EXCEPTION 'V25_SOURCE_REVIEW_CHANGED';END IF;
 INSERT INTO public.adaptive_nutrition_operations(user_id,idempotency_key,operation_id,selection_id,contract_version,action_type,canonical_request,digest_version,request_digest,outcome)
 VALUES(a,key,v_operation_id,NULL,'potok-staging-fact-v25','FACT',req,'potok-staging-fact-request-v25',dig,'in_progress');
 SELECT coalesce(max(e.event_sequence),0)+1 INTO seq FROM public.adaptive_nutrition_events e WHERE e.user_id=a;
 INSERT INTO public.adaptive_nutrition_events(user_id,selection_id,event_id,operation_id,stream_id,event_sequence,event_index,kind,local_date,slot_id,source_plan_revision,source_goal_revision,snapshot,component_manifest,supersedes_event_id)
 VALUES(a,NULL,v_event_id,v_operation_id,v_event_id,seq,0,'FACT',day_date,NULL,NULL,NULL,jsonb_build_object('contract','potok-staging-fact-v25','goalRevision',p_goal,'version',p_version,'calendarRevision',p_calendar,'day',p_day,'mealType',meal,'timeZone',zone,'nutrition',totals,'sourceHeadPin','49f3c1494f63347cc9b99cbc45c9edd421b739c9bcedd6cddc1545d1a3f076cd','referenceOnly',true),components,NULL);
 FOR item IN SELECT value FROM jsonb_array_elements(components) LOOP
  pos:=pos+1;
  INSERT INTO public.food_diary_entries(user_id,date,meal_type,product_name,canonical_food_id,weight,protein,fat,carbs,calories,fiber,base_unit,display_unit,display_amount,idempotency_key,nutrition_event_id,nutrition_component_id)
  VALUES(a,day_date,meal,item->>'name',(item->>'canonicalFoodId')::uuid,(item->>'weightGrams')::numeric,
  round((item#>>'{nutrition,protein}')::numeric,2),round((item#>>'{nutrition,fat}')::numeric,2),round((item#>>'{nutrition,carbs}')::numeric,2),round((item#>>'{nutrition,calories}')::numeric,2),round((item#>>'{nutrition,fiber}')::numeric,2),
  CASE WHEN item->>'kind'='recipe' THEN 'порция' ELSE 'г' END,CASE WHEN item->>'kind'='recipe' THEN 'порция' ELSE 'г' END,
  CASE WHEN item->>'kind'='recipe' THEN 1 ELSE (item->>'weightGrams')::numeric END,key||':'||pos,v_event_id,pos::text)
  RETURNING id INTO row_id;
  ids:=ids||jsonb_build_array(row_id);
 END LOOP;
 INSERT INTO potok_nutrition.staging_personal_fact_v25(account_id,event_id,goal_revision,version,calendar_revision,day_index,slot_index,start_day,time_zone,local_date,meal_type)
 VALUES(a,v_event_id,p_goal,p_version,p_calendar,p_day,p_slot,start_day,zone,day_date,meal);
 result:=jsonb_build_object('contract','potok-staging-fact-receipt-v25','status','RECORDED','date',day_date,'mealType',meal,'eventId',v_event_id,'entryIds',ids,'nutrition',totals);
 UPDATE public.adaptive_nutrition_operations SET outcome='accepted',committed_at=statement_timestamp(),result_references=result WHERE user_id=a AND idempotency_key=key;
 RETURN result;
END $$;

CREATE FUNCTION public.staging_personal_fact_undo_v25(p_event uuid,p_request uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5(); f potok_nutrition.staging_personal_fact_v25%ROWTYPE;
 prior public.adaptive_nutrition_events%ROWTYPE;op public.adaptive_nutrition_operations%ROWTYPE;key text;req bytea;dig bytea;v_operation_id uuid:=gen_random_uuid();v_event_id uuid:=gen_random_uuid();seq bigint;n int;result jsonb;
BEGIN
 IF p_event IS NULL OR p_request IS NULL THEN RAISE EXCEPTION 'V25_REQUEST';END IF;
 key:='potok-stage-fact-v25:'||p_request;
 req:=convert_to(jsonb_build_object('contract','potok-staging-fact-undo-v25','eventId',p_event)::text,'UTF8');dig:=extensions.digest(req,'sha256');
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||a::text,0));
 SELECT * INTO op FROM public.adaptive_nutrition_operations WHERE user_id=a AND idempotency_key=key;
 IF FOUND THEN
  IF op.canonical_request IS DISTINCT FROM req OR op.request_digest IS DISTINCT FROM dig OR op.action_type<>'FACT_RETRACTION' OR op.outcome<>'accepted' THEN RAISE EXCEPTION 'V25_IDEMPOTENCY_CONFLICT' USING ERRCODE='40001';END IF;RETURN op.result_references;
 END IF;
 SELECT * INTO f FROM potok_nutrition.staging_personal_fact_v25 WHERE account_id=a AND event_id=p_event FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'V25_ACCESS' USING ERRCODE='42501';END IF;
 IF f.retraction_event_id IS NOT NULL THEN RETURN jsonb_build_object('contract','potok-staging-fact-receipt-v25','status','RETRACTED','date',f.local_date,'mealType',f.meal_type,'eventId',p_event);END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('potok-adaptive-v1:'||a::text,0));
 SELECT * INTO STRICT prior FROM public.adaptive_nutrition_events WHERE user_id=a AND event_id=p_event AND kind='FACT';
 PERFORM potok_nutrition.staging_personal_goal_actor_v5();
 INSERT INTO public.adaptive_nutrition_operations(user_id,idempotency_key,operation_id,selection_id,contract_version,action_type,canonical_request,digest_version,request_digest,outcome)
 VALUES(a,key,v_operation_id,NULL,'potok-staging-fact-v25','FACT_RETRACTION',req,'potok-staging-fact-request-v25',dig,'in_progress');
 SELECT coalesce(max(e.event_sequence),0)+1 INTO seq FROM public.adaptive_nutrition_events e WHERE e.user_id=a;
 INSERT INTO public.adaptive_nutrition_events(user_id,selection_id,event_id,operation_id,stream_id,event_sequence,event_index,kind,local_date,slot_id,source_plan_revision,source_goal_revision,snapshot,component_manifest,supersedes_event_id)
 VALUES(a,NULL,v_event_id,v_operation_id,prior.stream_id,seq,0,'FACT_RETRACTION',f.local_date,NULL,NULL,NULL,jsonb_build_object('contract','potok-staging-fact-v25','retractedEventId',p_event),'[]',p_event);
 DELETE FROM public.food_diary_entries WHERE user_id=a AND nutrition_event_id=p_event;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n IS DISTINCT FROM jsonb_array_length(prior.component_manifest) THEN RAISE EXCEPTION 'V25_PROJECTION_INCOMPLETE';END IF;
 UPDATE potok_nutrition.staging_personal_fact_v25 SET retraction_event_id=v_event_id WHERE account_id=a AND staging_personal_fact_v25.event_id=p_event;
 result:=jsonb_build_object('contract','potok-staging-fact-receipt-v25','status','RETRACTED','date',f.local_date,'mealType',f.meal_type,'eventId',p_event);
 UPDATE public.adaptive_nutrition_operations SET outcome='accepted',committed_at=statement_timestamp(),result_references=result WHERE user_id=a AND idempotency_key=key;
 RETURN result;
END $$;

-- Assert all 99 catalogue positions and 236 allowed portion variants in the
-- exact target database before exposing the new test RPC.
DO $precheck$
DECLARE c jsonb:=potok_nutrition.staging_multi_goal_catalog_v4();p jsonb:=potok_nutrition.staging_source_review_payload_v15();h jsonb:=potok_nutrition.staging_fact_heads_v25();m jsonb;r jsonb;f int;n int:=0;
BEGIN
 SELECT manifest_snapshot INTO STRICT m FROM potok_nutrition.adaptive_nutrition_candidate_manifests_v2 WHERE manifest_revision='74ee605a-eb33-4997-a35e-181573650000' AND publication_state='PUBLISHED' AND encode(canonical_digest,'hex')='46a2848bc3cf0e163b9b6a1a7b969dd72eafc6217c0148711fa1d04c06430be4';
 FOR r IN SELECT value FROM jsonb_array_elements(c) LOOP
  FOREACH f IN ARRAY CASE r->>'portionKind' WHEN 'fixed' THEN ARRAY[12] WHEN 'grain' THEN ARRAY[12,15,18,21,24] WHEN 'fruit' THEN ARRAY[12,15,18] WHEN 'cookedProtein' THEN ARRAY[10,12,14,16] ELSE ARRAY[]::int[] END LOOP
   PERFORM potok_nutrition.staging_fact_portion_v25(c,p,m,h,r->>'id',f);n:=n+1;
  END LOOP;
 END LOOP;
 IF n<>236 THEN RAISE EXCEPTION 'V25_CATALOG_VARIANTS';END IF;
END $precheck$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_fact_verify_projection_v25(uuid,uuid),potok_nutrition.staging_fact_plate_v25(jsonb,jsonb,jsonb,jsonb,jsonb),potok_nutrition.staging_fact_week_preview_v25(jsonb,jsonb,jsonb,jsonb,jsonb,jsonb),potok_nutrition.staging_fact_protect_calendar_v25(),potok_nutrition.staging_fact_protect_draft_v25(),potok_nutrition.staging_fact_context_v25(uuid,uuid,text,int,int,int),public.staging_personal_fact_status_v25(uuid,text,int,int,int),public.staging_personal_fact_record_v25(uuid,text,int,int,int,int,int,uuid),public.staging_personal_fact_undo_v25(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staging_personal_fact_status_v25(uuid,text,int,int,int),public.staging_personal_fact_record_v25(uuid,text,int,int,int,int,int,uuid),public.staging_personal_fact_undo_v25(uuid,uuid) TO authenticated;
COMMIT;
