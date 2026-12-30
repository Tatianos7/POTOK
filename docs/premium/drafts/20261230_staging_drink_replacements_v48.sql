-- STAGING ONLY: preserve old drink choices, allow an explicit set and one-meal beverage changes.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' OR (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049'
 OR to_regprocedure('potok_nutrition.staging_portion_choices_v47(jsonb,integer)') IS NULL
 OR NOT EXISTS(SELECT FROM potok_nutrition.staging_menu_catalog_cache_v46 WHERE revision='ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797')
 OR EXISTS(SELECT FROM (VALUES
 ('potok_nutrition.staging_menu_preference_check_v36(uuid,integer,jsonb,jsonb,jsonb,text[])','a563f7c02e8b22f4277a10a6ffecc333'),
 ('public.staging_menu_preferences_set_v36(integer,boolean,boolean,text)','e93469cceae332928d314445f0eb1c79'),
 ('potok_nutrition.staging_menu_pref_current_v36(uuid)','2b41174208e1e7a69c3dd259fe647f63'),
 ('public.staging_menu_replace_v46(uuid,text,integer,integer,integer,jsonb,integer,integer,integer)','09c59a99ddb8fc2de9f9c7e93e8fd0d9')
 ) q(sig,h) WHERE (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure(q.sig)) IS DISTINCT FROM q.h)
 THEN RAISE EXCEPTION 'V48_WRONG_BASE';END IF;
END $$;
ALTER TABLE potok_nutrition.staging_menu_preferences_v36 ADD COLUMN breakfast_drink_ids text[];
ALTER TABLE potok_nutrition.staging_menu_preferences_v36 ADD CONSTRAINT v48_drink_set_check CHECK(
 breakfast_drink_ids IS NULL OR (cardinality(breakfast_drink_ids)<=6 AND array_position(breakfast_drink_ids,NULL) IS NULL
 AND breakfast_drink_ids <@ ARRAY['V35_BD01','V35_BD02','V35_BD03','V35_BD04','V35_BD05','V35_B07']::text[]
 AND breakfast_drink_id IS NOT DISTINCT FROM breakfast_drink_ids[1]));
CREATE OR REPLACE FUNCTION potok_nutrition.staging_menu_pref_current_v36(a uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE p potok_nutrition.staging_menu_preferences_v36%ROWTYPE;w jsonb;drink text;ids text[];
BEGIN
 SELECT * INTO p FROM potok_nutrition.staging_menu_preferences_v36 WHERE account_id=a;
 IF FOUND THEN ids:=coalesce(p.breakfast_drink_ids,CASE WHEN p.breakfast_drink_id IS NULL THEN ARRAY[]::text[] ELSE ARRAY[p.breakfast_drink_id] END);RETURN jsonb_build_object('contract','potok-staging-menu-preferences-v36','revision',p.revision,'excludeSoup',p.exclude_soup,'excludeSmoothie',p.exclude_smoothie,'breakfastDrinkId',p.breakfast_drink_id,'breakfastDrinkIds',to_jsonb(ids));END IF;
 -- Preserve a previously selected uniform beverage, without rewriting the saved plan.
 SELECT d.week INTO w FROM potok_nutrition.staging_personal_goal_drafts_v5 d WHERE d.account_id=a AND d.catalog_digest IN ('63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63','dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a','ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797') AND (EXISTS(SELECT FROM potok_nutrition.staging_personal_periods_v32 i WHERE i.account_id=a AND i.goal_revision=d.goal_revision AND i.first_version=d.version) OR NOT EXISTS(SELECT FROM potok_nutrition.staging_personal_periods_v32 i WHERE i.account_id=a AND i.goal_revision=d.goal_revision)) ORDER BY d.created_at DESC LIMIT 1;
 SELECT CASE WHEN count(*)=7 AND count(DISTINCT x->>'id')=1 THEN min(x->>'id') END INTO drink FROM jsonb_array_elements(w) d CROSS JOIN LATERAL jsonb_array_elements(d->0) x WHERE x->>'id' ~ '^V35_(BD0[1-5]|B07)$';
 RETURN jsonb_build_object('contract','potok-staging-menu-preferences-v36','revision',0,'excludeSoup',false,'excludeSmoothie',false,'breakfastDrinkId',drink,'breakfastDrinkIds',to_jsonb(CASE WHEN drink IS NULL THEN ARRAY[]::text[] ELSE ARRAY[drink] END));
END $function$;
CREATE OR REPLACE FUNCTION public.staging_menu_preferences_set_v36(p_revision integer, p_exclude_soup boolean, p_exclude_smoothie boolean, p_breakfast_drink_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5();p jsonb;c jsonb;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||a::text,0));
 p:=potok_nutrition.staging_menu_pref_current_v36(a);
 IF p_revision IS DISTINCT FROM (p->>'revision')::int OR p_exclude_soup IS NULL OR p_exclude_smoothie IS NULL THEN RAISE EXCEPTION 'V36_STALE_PREF';END IF;
 IF p_breakfast_drink_id IS NOT NULL THEN
  c:=potok_nutrition.staging_breakfast_catalog_v33('63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63');
  IF NOT EXISTS(SELECT FROM jsonb_array_elements(c) r WHERE r->>'id'=p_breakfast_drink_id AND r->>'role'='BEVERAGE') THEN RAISE EXCEPTION 'V36_DRINK';END IF;
 END IF;
 IF p_exclude_soup IS DISTINCT FROM (p->>'excludeSoup')::boolean OR p_exclude_smoothie IS DISTINCT FROM (p->>'excludeSmoothie')::boolean OR p_breakfast_drink_id IS DISTINCT FROM p->>'breakfastDrinkId' THEN
  INSERT INTO potok_nutrition.staging_menu_preferences_v36(account_id,revision,exclude_soup,exclude_smoothie,breakfast_drink_id) VALUES(a,p_revision+1,p_exclude_soup,p_exclude_smoothie,p_breakfast_drink_id)
  ON CONFLICT(account_id) DO UPDATE SET revision=EXCLUDED.revision,exclude_soup=EXCLUDED.exclude_soup,exclude_smoothie=EXCLUDED.exclude_smoothie,breakfast_drink_ids=CASE WHEN staging_menu_preferences_v36.breakfast_drink_id IS NOT DISTINCT FROM EXCLUDED.breakfast_drink_id THEN staging_menu_preferences_v36.breakfast_drink_ids ELSE NULL END,breakfast_drink_id=EXCLUDED.breakfast_drink_id;
 END IF;
 RETURN potok_nutrition.staging_menu_pref_current_v36(a);
END $function$;
CREATE FUNCTION public.staging_menu_preferences_set_v48(p_revision integer,p_exclude_soup boolean,p_exclude_smoothie boolean,p_breakfast_drink_ids text[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5();p jsonb;c jsonb;ids text[];
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||a::text,0));
 p:=potok_nutrition.staging_menu_pref_current_v36(a);
 IF p_revision IS DISTINCT FROM (p->>'revision')::int OR p_exclude_soup IS NULL OR p_exclude_smoothie IS NULL THEN RAISE EXCEPTION 'V48_STALE_PREF';END IF;
 IF p_breakfast_drink_ids IS NULL OR cardinality(p_breakfast_drink_ids)>6 OR array_position(p_breakfast_drink_ids,NULL) IS NOT NULL OR (SELECT count(DISTINCT x) FROM unnest(p_breakfast_drink_ids) x)<>cardinality(p_breakfast_drink_ids) THEN RAISE EXCEPTION 'V48_DRINK_SET';END IF;
 c:=potok_nutrition.staging_breakfast_catalog_v33('ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797');
 IF EXISTS(SELECT FROM unnest(p_breakfast_drink_ids) x WHERE NOT EXISTS(SELECT FROM jsonb_array_elements(c) r WHERE r->>'id'=x AND r->>'role'='BEVERAGE')) THEN RAISE EXCEPTION 'V48_DRINK_SET';END IF;
 SELECT coalesce(array_agg(x ORDER BY x COLLATE "C"),ARRAY[]::text[]) INTO ids FROM unnest(p_breakfast_drink_ids) x;
 IF p_exclude_soup IS DISTINCT FROM (p->>'excludeSoup')::boolean OR p_exclude_smoothie IS DISTINCT FROM (p->>'excludeSmoothie')::boolean OR to_jsonb(ids) IS DISTINCT FROM p->'breakfastDrinkIds' THEN
  INSERT INTO potok_nutrition.staging_menu_preferences_v36(account_id,revision,exclude_soup,exclude_smoothie,breakfast_drink_id,breakfast_drink_ids) VALUES(a,p_revision+1,p_exclude_soup,p_exclude_smoothie,ids[1],ids)
  ON CONFLICT(account_id) DO UPDATE SET revision=EXCLUDED.revision,exclude_soup=EXCLUDED.exclude_soup,exclude_smoothie=EXCLUDED.exclude_smoothie,breakfast_drink_id=EXCLUDED.breakfast_drink_id,breakfast_drink_ids=EXCLUDED.breakfast_drink_ids;
 END IF;
 RETURN potok_nutrition.staging_menu_pref_current_v36(a);
END $fn$;
REVOKE ALL ON FUNCTION public.staging_menu_preferences_set_v48(integer,boolean,boolean,text[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staging_menu_preferences_set_v48(integer,boolean,boolean,text[]) TO authenticated;
CREATE FUNCTION potok_nutrition.staging_drink_plate_allowed_v48(c jsonb,plate jsonb,p jsonb,goal text,blocked text[],optional boolean) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $fn$
 WITH allowed AS (SELECT r->>'id' id FROM jsonb_array_elements(c) r WHERE r->>'role'='BEVERAGE' AND p->'breakfastDrinkIds'?(r->>'id') AND NOT((r->>'id')=ANY(blocked)) AND (goal<>'cut' OR r->>'cutEligible'='true') AND (NOT(r?'allowedGoals') OR (r->'allowedGoals')?goal)),
 actual AS (SELECT x->>'id' id FROM jsonb_array_elements(plate) x JOIN jsonb_array_elements(c) r ON x->>'id'=r->>'id' WHERE r->>'role'='BEVERAGE')
 SELECT CASE WHEN (SELECT count(*) FROM actual)=0 THEN optional OR NOT EXISTS(SELECT FROM allowed)
 ELSE (SELECT count(*) FROM actual)=1 AND EXISTS(SELECT FROM actual JOIN allowed USING(id)) END;
$fn$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_drink_plate_allowed_v48(jsonb,jsonb,jsonb,text,text[],boolean) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION potok_nutrition.staging_menu_preference_check_v36(a uuid, p_revision integer, c jsonb, w jsonb, t jsonb, blocked text[])
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE p jsonb:=potok_nutrition.staging_menu_pref_current_v36(a);d jsonb;goal text:=t#>>'{snapshot,goal}';
BEGIN
 IF p_revision IS DISTINCT FROM (p->>'revision')::int THEN RAISE EXCEPTION 'V36_STALE_PREF';END IF;
 FOR d IN SELECT value FROM jsonb_array_elements(w) LOOP
  IF (p->>'excludeSoup')::boolean AND potok_nutrition.staging_menu_optional_v36(c,d->1,2) OR (p->>'excludeSmoothie')::boolean AND potok_nutrition.staging_menu_optional_v36(c,d->3,4) THEN RAISE EXCEPTION 'V36_EXCLUDED_CATEGORY';END IF;
  IF NOT potok_nutrition.staging_drink_plate_allowed_v48(c,d->0,p,goal,blocked,false) THEN RAISE EXCEPTION 'V36_DRINK_MISMATCH';END IF;
 END LOOP;
END $function$;
CREATE OR REPLACE FUNCTION public.staging_menu_replace_v46(p_goal_revision uuid, p_target_digest text, p_version integer, p_day integer, p_slot integer, p_plate jsonb, p_exclusion_revision integer, p_calendar_revision integer, p_preference_revision integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5();cur jsonb;t jsonb;s jsonb;p jsonb;b jsonb;prior potok_nutrition.staging_personal_goal_drafts_v5%ROWTYPE;c jsonb;blocked text[];path text[];updated jsonb;d jsonb;v int;old_ids text[];new_ids text[];
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||a::text,0));
 cur:=potok_nutrition.staging_personal_goal_current_v5(a);t:=cur->'target';s:=potok_nutrition.staging_exclusion_current_v12(a);p:=potok_nutrition.staging_menu_pref_current_v36(a);
 IF cur->>'status' IS DISTINCT FROM 'CONFIRMED' OR p_goal_revision IS DISTINCT FROM (t#>>'{snapshot,goalRevision}')::uuid OR p_target_digest IS DISTINCT FROM t->>'targetDigest' OR p_exclusion_revision IS DISTINCT FROM (s->>'revision')::int OR p_preference_revision IS DISTINCT FROM (p->>'revision')::int THEN RAISE EXCEPTION 'V46_STALE_TARGET';END IF;
 IF p_day IS NULL OR p_day NOT BETWEEN 1 AND 7 OR p_slot IS NULL OR p_slot NOT BETWEEN 1 AND 4 OR p_plate IS NULL OR jsonb_typeof(p_plate)<>'array' OR jsonb_array_length(p_plate) NOT BETWEEN 1 AND 3 OR pg_column_size(p_plate)>2048 THEN RAISE EXCEPTION 'V46_SWAP_SCOPE';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-goal-v5:'||a::text||':'||p_goal_revision::text,0));
 SELECT * INTO STRICT prior FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=a AND goal_revision=p_goal_revision ORDER BY version DESC LIMIT 1;
 IF prior.version IS DISTINCT FROM p_version OR prior.target IS DISTINCT FROM t OR prior.catalog_digest NOT IN ('63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63','dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a','ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797') THEN RAISE EXCEPTION 'V46_STALE_DRAFT';END IF;
 b:=potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,p_version);
 IF b IS NULL OR (b->>'revision')::int IS DISTINCT FROM p_calendar_revision OR (b->>'startDate')::date+p_day-1<potok_nutrition.staging_calendar_today_v17(b->>'timeZone') THEN RAISE EXCEPTION 'V46_STALE_CALENDAR';END IF;
 IF EXISTS(SELECT FROM potok_nutrition.staging_personal_fact_v25 f WHERE f.account_id=a AND f.local_date=(b->>'startDate')::date+p_day-1 AND f.meal_type=(ARRAY['breakfast','lunch','dinner','snack'])[p_slot] AND f.retraction_event_id IS NULL) THEN RAISE EXCEPTION 'V46_RECORDED';END IF;
 c:=potok_nutrition.staging_breakfast_catalog_v33('ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797');
 PERFORM potok_nutrition.staging_breakfast_heads_v33('ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797');
 SELECT ARRAY(SELECT jsonb_array_elements_text(s->'blocked')) INTO blocked;
 path:=ARRAY[(p_day-1)::text,(p_slot-1)::text];
 -- Require an actual change of dish identity, not a reordered or rescaled copy.
 SELECT array_agg(x->>'id' ORDER BY x->>'id') INTO old_ids FROM jsonb_array_elements(prior.week#>path) x;
 SELECT array_agg(x->>'id' ORDER BY x->>'id') INTO new_ids FROM jsonb_array_elements(p_plate) x;
 IF new_ids IS NOT DISTINCT FROM old_ids THEN RAISE EXCEPTION 'V46_NO_CHANGE';END IF;
 -- Current preferences govern only the selected replacement, not historical meals.
 IF (p->>'excludeSoup')::boolean AND potok_nutrition.staging_menu_optional_v36(c,p_plate,2)
 OR (p->>'excludeSmoothie')::boolean AND potok_nutrition.staging_menu_optional_v36(c,p_plate,4) THEN RAISE EXCEPTION 'V46_EXCLUDED_CATEGORY';END IF;
 IF p_slot=1 AND NOT potok_nutrition.staging_drink_plate_allowed_v48(c,p_plate,p,t#>>'{snapshot,goal}',blocked,true) THEN RAISE EXCEPTION 'V46_DRINK_MISMATCH';END IF;
 updated:=jsonb_set(prior.week,path,p_plate,false);v:=prior.version+1;
 d:=potok_nutrition.staging_personal_goal_validate_v5(updated,c,t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,potok_nutrition.staging_personal_goal_values_v5(t))||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest','ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797','target',t,'version',v,'createdAt',statement_timestamp());
 PERFORM potok_nutrition.staging_breakfast_verify_exact_v33('ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797',updated,t);
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(a,p_goal_revision,p_target_digest,t,v,'ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797',updated,d);
 INSERT INTO potok_nutrition.staging_personal_calendar_v17(account_id,goal_revision,version,calendar_revision,start_day,time_zone) VALUES(a,p_goal_revision,v,1,(b->>'startDate')::date,b->>'timeZone');
 RETURN jsonb_build_object('draft',d,'calendar',potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,v));
END $function$;
COMMIT;
