-- DRAFT ONLY: read-only shopping and prep projection for V5 reference pilot.
-- No inserts, inventory events, plan activation, user goal writes or diary writes.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' OR (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049' THEN RAISE EXCEPTION 'V6_WRONG_CLUSTER'; END IF;
END $$;
-- Source identities are derived from independently pinned recipe/source heads, never from display names.
CREATE FUNCTION potok_nutrition.staging_shopping_facts_v6(catalog jsonb, manifest jsonb, sources jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE r jsonb; e jsonb; i jsonb; a jsonb; s jsonb; ident text; kind text; result jsonb:='[]'; items jsonb; idx int; n numeric; st text; u text; nm text; source_count int;
BEGIN
 IF jsonb_array_length(catalog)<>99 OR jsonb_array_length(manifest->'entries')<>24 THEN RAISE EXCEPTION 'V6_CATALOG';END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(catalog) LOOP
  items:='[]';idx:=0;
  IF r->>'referenceOnly'='false' THEN
   SELECT value INTO STRICT e FROM jsonb_array_elements(manifest->'entries') WHERE value->>'recipeRevisionId'=r->>'id';
   IF jsonb_array_length(e#>'{recipeSnapshot,ingredients}')<>jsonb_array_length(r->'ingredients') THEN RAISE EXCEPTION 'V6_OLD_COMPOSITION';END IF;
  ELSIF r->>'referenceOnly'<>'true' THEN RAISE EXCEPTION 'V6_CATALOG';END IF;
  FOR a IN SELECT value FROM jsonb_array_elements(r->'ingredients') LOOP
   nm:=a->>'name'; st:=a->>'state';u:=a->>'unit';n:=(a->>'amount')::numeric;
   IF nm IS NULL OR st NOT IN ('raw','dry','frozen','cooked','as-sold') OR u NOT IN ('g','ml','piece') OR n<=0 OR n>100000 OR n<>round(n,3) THEN RAISE EXCEPTION 'V6_PORTION';END IF;
   IF r->>'referenceOnly'='false' THEN
    i:=e#>ARRAY['recipeSnapshot','ingredients',idx::text];
    IF i->>'displayNameSnapshot' IS DISTINCT FROM nm OR i->>'state' IS DISTINCT FROM st OR i#>>'{quantity,unit}' IS DISTINCT FROM u OR round((i#>>'{quantity,amount}')::numeric/(e#>>'{recipeSnapshot,baseYield,servings}')::numeric,3) IS DISTINCT FROM n THEN RAISE EXCEPTION 'V6_OLD_COMPOSITION'; END IF;
    IF i#>>'{identity,kind}'='canonical_food' THEN ident:='canonical:'||(i#>>'{identity,canonicalFoodId}');kind:='food';
    ELSIF i#>>'{identity,kind}'='approved_non_food' AND i#>>'{identity,componentDefinitionId}'='35ff5028-1446-4066-a3e1-80363b627a70' THEN ident:='water:35ff5028-1446-4066-a3e1-80363b627a70';kind:='water';
    ELSE RAISE EXCEPTION 'V6_IDENTITY';END IF;
   ELSE
    SELECT count(*) INTO source_count FROM jsonb_array_elements(sources->'linkedSources') WHERE value->>'key'=a->>'sourceKey';
    IF source_count=1 THEN
     SELECT value INTO STRICT s FROM jsonb_array_elements(sources->'linkedSources') WHERE value->>'key'=a->>'sourceKey';
     IF s->>'state' IS DISTINCT FROM st THEN RAISE EXCEPTION 'V6_SOURCE_STATE'; END IF;
     IF s->>'kind'='WATER' THEN ident:='water:'||(s->>'definitionId');kind:='water';
     ELSIF s->>'kind'='LINKED_CURRENT_SOURCE' THEN ident:='canonical:'||(s->>'foodId');kind:='food';ELSE RAISE EXCEPTION 'V6_SOURCE_KIND';END IF;
    ELSIF source_count=0 THEN
     SELECT value INTO STRICT s FROM jsonb_array_elements(sources->'newSources') WHERE value->>'key'=a->>'sourceKey';
     IF s#>>'{proposal,foodState}' IS DISTINCT FROM st OR s->>'stageOnly'<>'true' OR s->>'runtimePublishable'<>'false' THEN RAISE EXCEPTION 'V6_SOURCE_STATE';END IF;
     ident:='reference:'||(a->>'sourceKey');kind:='food';
    ELSE RAISE EXCEPTION 'V6_SOURCE_DUPLICATE';END IF;
   END IF;
   IF ident IS NULL OR ident !~ '^(canonical|water):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$|^reference:[0-9]{5}$' THEN RAISE EXCEPTION 'V6_IDENTITY'; END IF;
   items:=items||jsonb_build_array(jsonb_build_object('identity',ident,'name',nm,'kind',kind,'state',st,'unit',u,'milli',(n*1000)::bigint));idx:=idx+1;
  END LOOP;
  IF idx=0 THEN RAISE EXCEPTION 'V6_COMPOSITION';END IF;
  result:=result||jsonb_build_array(jsonb_build_object('id',r->>'id','ingredients',items));
 END LOOP;
 RETURN result;
END $$;
-- Integer twelfths of milliunits: no rounding before aggregation; no source-key/name guess.
CREATE FUNCTION potok_nutrition.staging_shopping_projection_v6(w jsonb,catalog jsonb,facts jsonb,from_day int,day_count int) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE lines jsonb; prep jsonb; cnt int;
BEGIN
 IF from_day NOT BETWEEN 1 AND 7 OR day_count NOT IN (1,2,3,7) OR from_day+day_count-1>7 OR from_day IS NULL OR day_count IS NULL OR jsonb_array_length(w)<>7 OR jsonb_array_length(facts)<>99 THEN RAISE EXCEPTION 'V6_PERIOD';END IF;
 WITH occurrence AS (
  SELECT d.di::int AS day_no,m.mi::int AS slot_no,p.pi::int AS component_no,p.v->>'id' recipe,(p.v->>'twelfths')::int factor
  FROM jsonb_array_elements(w) WITH ORDINALITY d(v,di) CROSS JOIN LATERAL jsonb_array_elements(d.v) WITH ORDINALITY m(v,mi) CROSS JOIN LATERAL jsonb_array_elements(m.v) WITH ORDINALITY p(v,pi)
  WHERE d.di BETWEEN from_day AND from_day+day_count-1), exact AS (
  SELECT o.*,a.v->>'identity' ident,a.v->>'name' name,a.v->>'kind' kind,a.v->>'state' state,a.v->>'unit' unit,(a.v->>'milli')::bigint*o.factor amount12
  FROM occurrence o JOIN jsonb_array_elements(facts) f(v) ON f.v->>'id'=o.recipe CROSS JOIN LATERAL jsonb_array_elements(f.v->'ingredients') a(v)), grouped AS (
  SELECT ident,kind,state,unit,min(name COLLATE "C") name,sum(amount12)::bigint amount12,count(*) occurrence_count,array_agg(DISTINCT recipe COLLATE "C" ORDER BY recipe COLLATE "C") recipe_ids FROM exact GROUP BY ident,kind,state,unit)
 SELECT coalesce(jsonb_agg(jsonb_build_object('identity',ident,'kind',kind,'state',state,'unit',unit,'name',name,'amount12',amount12,'occurrences',occurrence_count,'recipeIds',to_jsonb(recipe_ids)) ORDER BY ident COLLATE "C",state COLLATE "C",unit COLLATE "C"),'[]') INTO lines FROM grouped;
 WITH RECURSIVE occurrence AS (
  SELECT d.di::int AS day_no,m.mi::int AS slot_no,p.pi::int AS component_no,p.v->>'id' recipe,(p.v->>'twelfths')::int factor
  FROM jsonb_array_elements(w) WITH ORDINALITY d(v,di) CROSS JOIN LATERAL jsonb_array_elements(d.v) WITH ORDINALITY m(v,mi) CROSS JOIN LATERAL jsonb_array_elements(m.v) WITH ORDINALITY p(v,pi)
  JOIN LATERAL jsonb_array_elements(catalog) c(v) ON c.v->>'id'=p.v->>'id' AND c.v->>'reusable'='true'
  WHERE d.di BETWEEN from_day AND from_day+day_count-1), starts AS (
  SELECT recipe,min(day_no) AS start_day FROM occurrence GROUP BY recipe
  UNION ALL SELECT g.recipe,n.start_day FROM starts g CROSS JOIN LATERAL (SELECT min(o.day_no) AS start_day FROM occurrence o WHERE o.recipe=g.recipe AND o.day_no>g.start_day+1) n WHERE n.start_day IS NOT NULL), candidates AS (
  SELECT o.recipe,g.start_day,min(c.v->>'name') name,sum(o.factor)::int portions12,jsonb_agg(jsonb_build_object('day',o.day_no,'slot',o.slot_no,'twelfths',o.factor) ORDER BY o.day_no,o.slot_no,o.component_no) occurrences
  FROM occurrence o JOIN starts g ON g.recipe=o.recipe AND o.day_no BETWEEN g.start_day AND g.start_day+1 JOIN jsonb_array_elements(catalog) c(v) ON c.v->>'id'=o.recipe GROUP BY o.recipe,g.start_day HAVING count(*)>=2)
 SELECT coalesce(jsonb_agg(jsonb_build_object('recipe',recipe,'startDay',start_day,'name',name,'portions12',portions12,'occurrences',occurrences) ORDER BY recipe COLLATE "C",start_day),'[]') INTO prep FROM candidates;
 SELECT count(*) INTO cnt FROM jsonb_array_elements(lines) v WHERE v->>'state'='cooked';
 RETURN jsonb_build_object('fromDay',from_day,'dayCount',day_count,'mealCount',day_count*4,'lines',lines,'prepCandidates',prep,'rawConversionRequired',cnt,'mayActivate',false,'createsDiaryFact',false,'createsCookEvent',false,'claimsPreparedBatch',false,'purchaseListComplete',false,'rawQuantitiesComplete',cnt=0);
END $$;
CREATE FUNCTION public.staging_personal_shopping_read_v6(p_goal_revision uuid,p_version int,p_from_day int,p_day_count int) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_personal_goal_actor_v5();saved potok_nutrition.staging_personal_goal_drafts_v5%ROWTYPE;c jsonb;m jsonb;s jsonb;facts jsonb;
BEGIN
 SELECT * INTO STRICT saved FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=actor AND goal_revision=p_goal_revision ORDER BY version DESC LIMIT 1;
 IF saved.version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'V6_STALE_PLAN';END IF;
 c:=potok_nutrition.staging_multi_goal_catalog_v4();
 SELECT a.manifest_snapshot INTO STRICT m FROM potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2 h JOIN potok_nutrition.adaptive_nutrition_candidate_manifests_v2 a ON a.manifest_revision=h.current_manifest_revision WHERE a.manifest_revision='74ee605a-eb33-4997-a35e-181573650000' AND encode(a.canonical_digest,'hex')='46a2848bc3cf0e163b9b6a1a7b969dd72eafc6217c0148711fa1d04c06430be4' AND a.publication_state='PUBLISHED';
 SELECT payload INTO STRICT s FROM potok_nutrition.staging_component_reference_v2 WHERE singleton AND catalog_digest='1102c74f539147d40e29af025a5af96def98e5971ef20cd48a9c967536fac24b';
 PERFORM potok_nutrition.staging_personal_goal_validate_v5(saved.week,c,saved.target#>>'{snapshot,goal}',ARRAY['REFERENCE_SINGLE_WALNUT_30G'],potok_nutrition.staging_personal_goal_values_v5(saved.target));
 facts:=potok_nutrition.staging_shopping_facts_v6(c,m,s);
 RETURN potok_nutrition.staging_shopping_projection_v6(saved.week,c,facts,p_from_day,p_day_count)||jsonb_build_object('contract','potok-staging-personal-shopping-v6','goalRevision',saved.goal_revision,'version',saved.version,'catalogDigest',saved.catalog_digest,'targetDigest',saved.target_digest,'facts',facts);
END $$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_shopping_facts_v6(jsonb,jsonb,jsonb),potok_nutrition.staging_shopping_projection_v6(jsonb,jsonb,jsonb,int,int),public.staging_personal_shopping_read_v6(uuid,int,int,int) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staging_personal_shopping_read_v6(uuid,int,int,int) TO authenticated;
COMMIT;
