-- STAGING ONLY. Prepare exact labeled food identities; do not approve evidence.
-- This is the owner preparation phase of the existing two-authority workflow.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='55s';
DO $body$
DECLARE p jsonb; s jsonb; proposal jsonb; ident jsonb; n jsonb; food_id uuid; state text; item jsonb; matched integer;
BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres'
 OR (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049'
 THEN RAISE EXCEPTION 'V15_WRONG_CLUSTER'; END IF;
 SELECT payload INTO STRICT p FROM potok_nutrition.staging_component_reference_v2
 WHERE singleton AND catalog_digest='1102c74f539147d40e29af025a5af96def98e5971ef20cd48a9c967536fac24b';
 IF potok_food_evidence.digest_v1('potok-staging-component-catalog-reference-v2',p)<>'1102c74f539147d40e29af025a5af96def98e5971ef20cd48a9c967536fac24b'
 OR jsonb_array_length(p->'newSources')<>57 OR p->>'stageOnly'<>'true' OR p->>'mayPublish'<>'false'
 THEN RAISE EXCEPTION 'V15_SOURCE_CATALOG'; END IF;
 FOR s IN SELECT value FROM jsonb_array_elements(p->'newSources') LOOP
  item:=potok_nutrition.staging_component_source_v2(p,s->>'key'); -- retained bytes, five mapped values and pins
  proposal:=s->'proposal'; ident:=proposal->'identitySnapshot'; n:=item->'values';
  food_id:=(proposal->>'canonicalFoodId')::uuid; state:=item->>'state';
  IF potok_food_evidence.proposal_v1(proposal)<>'CANONICAL_REVIEWED_REVISION'
    OR proposal->>'source'<>'core' OR ident->>'name' NOT LIKE '[ТЕСТ POTOK] %'
    OR proposal->>'foodStableId'<>'potok_stage_catalog_v28_ndb_'||(s->>'key')
    OR proposal->>'foodState'<>state OR ident->'brand'<>'null'::jsonb OR ident->'barcode'<>'null'::jsonb
    OR ident->'aliases'<>'[]'::jsonb OR proposal->>'sharedCatalogAccessible'<>'true'
    THEN RAISE EXCEPTION 'V15_BAD_IDENTITY';END IF;
  PERFORM potok_food_evidence.source_v1(s->'canonicalRetainedSource','CANONICAL_REVIEWED_REVISION',proposal->'applicability');
  PERFORM potok_food_evidence.source_v1(s->'nutritionRetainedSource','NUTRITION_REVIEWED_REVISION',proposal->'applicability');
  IF EXISTS(SELECT 1 FROM public.foods f WHERE f.id<>food_id AND (f.stable_food_id=proposal->>'foodStableId' OR f.normalized_name=ident->>'normalizedName'))
  THEN RAISE EXCEPTION 'V15_EXISTING_IDENTITY_CONFLICT'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.foods f WHERE f.id=food_id) THEN
   INSERT INTO public.foods (id,canonical_food_id,stable_food_id,name,name_original,normalized_name,source,product_scope,data_source,source_version,cooking_state,unit,calories,protein,fat,carbs,fiber,aliases,verified,is_searchable,needs_review,created_by_user_id)
   VALUES(food_id,food_id,proposal->>'foodStableId',ident->>'name',ident->>'nameOriginal',ident->>'normalizedName','core','core','potok_stage_exact_usda_sr28_v15','STAGING_ONLY_USDA_SR28_V15',state,'g',(n->>'calories')::numeric,(n->>'protein')::numeric,(n->>'fat')::numeric,(n->>'carbs')::numeric,(n->>'fiber')::numeric,ARRAY[]::text[],false,true,false,NULL);
  END IF;
  SELECT count(*) INTO matched FROM public.foods f WHERE f.id=food_id AND f.canonical_food_id=food_id
   AND f.stable_food_id=proposal->>'foodStableId' AND f.source='core' AND f.unit='g' AND f.cooking_state=state
   AND f.data_source='potok_stage_exact_usda_sr28_v15' AND f.source_version='STAGING_ONLY_USDA_SR28_V15'
   AND f.created_by_user_id IS NULL AND f.verified=false AND f.is_searchable=true AND f.needs_review=false
   AND f.calories=(n->>'calories')::numeric AND f.protein=(n->>'protein')::numeric
   AND f.fat=(n->>'fat')::numeric AND f.carbs=(n->>'carbs')::numeric AND f.fiber=(n->>'fiber')::numeric
   AND potok_food_evidence.identity_v1(to_jsonb(f))=ident;
  IF matched<>1 THEN RAISE EXCEPTION 'V15_EXISTING_ROW_MISMATCH %',s->>'key';END IF;
 END LOOP;
 -- Old reference week must still compile from the original source heads.
 IF jsonb_array_length(potok_nutrition.staging_multi_goal_catalog_v4())<>99 THEN RAISE EXCEPTION 'V15_PILOT_CHANGED'; END IF;
END $body$;
SELECT count(*) AS prepared_test_foods,
 count(*) FILTER(WHERE verified) AS falsely_verified
 FROM public.foods WHERE data_source='potok_stage_exact_usda_sr28_v15';
COMMIT;
