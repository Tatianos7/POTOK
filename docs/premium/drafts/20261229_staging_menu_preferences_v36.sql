-- STAGING ONLY; additive preferences and one-slot bidirectional replacement.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
DO $$ BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' OR (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049' OR NOT EXISTS(SELECT FROM potok_nutrition.staging_menu_catalog_cache_v35 WHERE revision='63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63') THEN RAISE EXCEPTION 'V36_WRONG_CLUSTER'; END IF;
 IF EXISTS(SELECT FROM (VALUES
 ('public.staging_personal_calendar_save_v17(uuid,text,text,jsonb,integer,integer,date,text)','04a1afd0ccda9d5b2957967480d8710f'),
 ('public.staging_personal_next_week_v32(uuid,text,text,jsonb,integer,integer,integer,date,text)','9677dbdd19fdcdcd71b92080dc1849ff'),
 ('potok_nutrition.staging_personal_goal_validate_v5(jsonb,jsonb,text,text[],numeric[])','951deea48915c704006351ca894de755'),
 ('potok_nutrition.staging_breakfast_verify_exact_v33(text,jsonb,jsonb)','1eed5aa3a95d42d45240f4775a13083a'),
 ('potok_nutrition.staging_fact_protect_draft_v25()','409145856ac018e32cca93ad4071a66b'),
 ('potok_nutrition.staging_fact_protect_calendar_v25()','674abfb978443143c3d6250eb6a9530b'),
 ('potok_nutrition.staging_personal_goal_actor_v5()','26c84c70835b9bbacae9f8cae6e529a8')
 ) q(sig,h) WHERE (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure(q.sig)) IS DISTINCT FROM q.h) THEN RAISE EXCEPTION 'V36_BASE_CHANGED';END IF;
END $$;
CREATE TABLE potok_nutrition.staging_menu_preferences_v36(
 account_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 revision integer NOT NULL CHECK(revision>0),
 exclude_soup boolean NOT NULL,
 exclude_smoothie boolean NOT NULL,
 breakfast_drink_id text CHECK(breakfast_drink_id ~ '^V35_(BD0[1-5]|B07)$')
);
ALTER TABLE potok_nutrition.staging_menu_preferences_v36 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_menu_preferences_v36 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON potok_nutrition.staging_menu_preferences_v36 FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION potok_nutrition.staging_menu_pref_current_v36(a uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE p potok_nutrition.staging_menu_preferences_v36%ROWTYPE;w jsonb;drink text;
BEGIN
 SELECT * INTO p FROM potok_nutrition.staging_menu_preferences_v36 WHERE account_id=a;
 IF FOUND THEN RETURN jsonb_build_object('contract','potok-staging-menu-preferences-v36','revision',p.revision,'excludeSoup',p.exclude_soup,'excludeSmoothie',p.exclude_smoothie,'breakfastDrinkId',p.breakfast_drink_id);END IF;
 -- Preserve a previously selected uniform beverage, without rewriting the saved plan.
 SELECT week INTO w FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=a AND catalog_digest='63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63' ORDER BY created_at DESC LIMIT 1;
 SELECT CASE WHEN count(*)=7 AND count(DISTINCT x->>'id')=1 THEN min(x->>'id') END INTO drink FROM jsonb_array_elements(w) d CROSS JOIN LATERAL jsonb_array_elements(d->0) x WHERE x->>'id' ~ '^V35_(BD0[1-5]|B07)$';
 RETURN jsonb_build_object('contract','potok-staging-menu-preferences-v36','revision',0,'excludeSoup',false,'excludeSmoothie',false,'breakfastDrinkId',drink);
END $$;
CREATE FUNCTION public.staging_menu_preferences_read_v36() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT potok_nutrition.staging_menu_pref_current_v36(potok_nutrition.staging_personal_goal_actor_v5())
$$;
CREATE FUNCTION public.staging_menu_preferences_set_v36(p_revision int,p_exclude_soup boolean,p_exclude_smoothie boolean,p_breakfast_drink_id text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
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
  INSERT INTO potok_nutrition.staging_menu_preferences_v36 VALUES(a,p_revision+1,p_exclude_soup,p_exclude_smoothie,p_breakfast_drink_id)
  ON CONFLICT(account_id) DO UPDATE SET revision=EXCLUDED.revision,exclude_soup=EXCLUDED.exclude_soup,exclude_smoothie=EXCLUDED.exclude_smoothie,breakfast_drink_id=EXCLUDED.breakfast_drink_id;
 END IF;
 RETURN potok_nutrition.staging_menu_pref_current_v36(a);
END $$;
CREATE FUNCTION potok_nutrition.staging_menu_optional_v36(c jsonb,plate jsonb,s int) RETURNS boolean
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM jsonb_array_elements(plate) x JOIN jsonb_array_elements(c) r ON x->>'id'=r->>'id' WHERE CASE WHEN s=2 THEN r->>'dishKind'='SOUP' OR r->>'id'='OLD066' WHEN s=4 THEN r->>'dishKind'='SMOOTHIE' OR r->>'id'='Q9' ELSE false END)
$$;
CREATE FUNCTION potok_nutrition.staging_menu_preference_check_v36(a uuid,p_revision int,c jsonb,w jsonb,t jsonb,blocked text[]) RETURNS void
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE p jsonb:=potok_nutrition.staging_menu_pref_current_v36(a);d jsonb;drink text:=p->>'breakfastDrinkId';goal text:=t#>>'{snapshot,goal}';
BEGIN
 IF p_revision IS DISTINCT FROM (p->>'revision')::int THEN RAISE EXCEPTION 'V36_STALE_PREF';END IF;
 IF drink IS NOT NULL AND NOT EXISTS(SELECT FROM jsonb_array_elements(c) r WHERE r->>'id'=drink AND r->>'role'='BEVERAGE' AND NOT(drink=ANY(blocked)) AND (goal<>'cut' OR r->>'cutEligible'='true') AND (NOT(r?'allowedGoals') OR r->'allowedGoals'?goal)) THEN drink:=NULL;END IF;
 FOR d IN SELECT value FROM jsonb_array_elements(w) LOOP
  IF (p->>'excludeSoup')::boolean AND potok_nutrition.staging_menu_optional_v36(c,d->1,2) OR (p->>'excludeSmoothie')::boolean AND potok_nutrition.staging_menu_optional_v36(c,d->3,4) THEN RAISE EXCEPTION 'V36_EXCLUDED_CATEGORY';END IF;
  IF (SELECT array_agg(x->>'id') FROM jsonb_array_elements(d->0) x JOIN jsonb_array_elements(c) r ON x->>'id'=r->>'id' WHERE r->>'role'='BEVERAGE') IS DISTINCT FROM (CASE WHEN drink IS NULL THEN NULL::text[] ELSE ARRAY[drink] END) THEN RAISE EXCEPTION 'V36_DRINK_MISMATCH';END IF;
 END LOOP;
END $$;
CREATE FUNCTION public.staging_menu_calendar_save_v36(p_goal_revision uuid,p_target_digest text,p_catalog_digest text,p_week jsonb,p_exclusion_revision int,p_base_version int,p_start_date date,p_time_zone text,p_preference_revision int) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5();t jsonb;c jsonb;b text[];
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||a::text,0));
 t:=potok_nutrition.staging_personal_goal_current_v5(a)->'target';c:=potok_nutrition.staging_breakfast_catalog_v33(p_catalog_digest);
 SELECT ARRAY(SELECT jsonb_array_elements_text(potok_nutrition.staging_exclusion_current_v12(a)->'blocked')) INTO b;
 PERFORM potok_nutrition.staging_menu_preference_check_v36(a,p_preference_revision,c,p_week,t,b);
 RETURN public.staging_personal_calendar_save_v17(p_goal_revision,p_target_digest,p_catalog_digest,p_week,p_exclusion_revision,p_base_version,p_start_date,p_time_zone);
END $$;
CREATE FUNCTION public.staging_menu_next_week_v36(p_goal_revision uuid,p_target_digest text,p_catalog_digest text,p_week jsonb,p_exclusion_revision int,p_base_version int,p_calendar_revision int,p_start_date date,p_time_zone text,p_preference_revision int) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5();t jsonb;c jsonb;b text[];
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||a::text,0));
 t:=potok_nutrition.staging_personal_goal_current_v5(a)->'target';c:=potok_nutrition.staging_breakfast_catalog_v33(p_catalog_digest);
 SELECT ARRAY(SELECT jsonb_array_elements_text(potok_nutrition.staging_exclusion_current_v12(a)->'blocked')) INTO b;
 PERFORM potok_nutrition.staging_menu_preference_check_v36(a,p_preference_revision,c,p_week,t,b);
 RETURN public.staging_personal_next_week_v32(p_goal_revision,p_target_digest,p_catalog_digest,p_week,p_exclusion_revision,p_base_version,p_calendar_revision,p_start_date,p_time_zone);
END $$;
CREATE FUNCTION public.staging_menu_replace_v36(p_goal_revision uuid,p_target_digest text,p_version int,p_day int,p_slot int,p_plate jsonb,p_exclusion_revision int,p_calendar_revision int,p_preference_revision int) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5();cur jsonb;t jsonb;s jsonb;p jsonb;b jsonb;prior potok_nutrition.staging_personal_goal_drafts_v5%ROWTYPE;c jsonb;blocked text[];path text[];updated jsonb;d jsonb;v int;new_optional boolean;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||a::text,0));
 cur:=potok_nutrition.staging_personal_goal_current_v5(a);t:=cur->'target';s:=potok_nutrition.staging_exclusion_current_v12(a);p:=potok_nutrition.staging_menu_pref_current_v36(a);
 IF cur->>'status' IS DISTINCT FROM 'CONFIRMED' OR p_goal_revision IS DISTINCT FROM (t#>>'{snapshot,goalRevision}')::uuid OR p_target_digest IS DISTINCT FROM t->>'targetDigest' OR p_exclusion_revision IS DISTINCT FROM (s->>'revision')::int OR p_preference_revision IS DISTINCT FROM (p->>'revision')::int THEN RAISE EXCEPTION 'V36_STALE_TARGET';END IF;
 IF p_day IS NULL OR p_day NOT BETWEEN 1 AND 7 OR p_slot IS NULL OR p_slot NOT IN (2,4) OR p_plate IS NULL OR jsonb_typeof(p_plate)<>'array' OR jsonb_array_length(p_plate) NOT BETWEEN 1 AND 3 OR pg_column_size(p_plate)>2048 THEN RAISE EXCEPTION 'V36_SWAP_SCOPE';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-goal-v5:'||a::text||':'||p_goal_revision::text,0));
 SELECT * INTO STRICT prior FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=a AND goal_revision=p_goal_revision ORDER BY version DESC LIMIT 1;
 IF prior.version IS DISTINCT FROM p_version OR prior.target IS DISTINCT FROM t OR prior.catalog_digest<>'63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63' THEN RAISE EXCEPTION 'V36_STALE_DRAFT';END IF;
 b:=potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,p_version);
 IF b IS NULL OR (b->>'revision')::int IS DISTINCT FROM p_calendar_revision OR (b->>'startDate')::date+p_day-1<potok_nutrition.staging_calendar_today_v17(b->>'timeZone') THEN RAISE EXCEPTION 'V36_STALE_CALENDAR';END IF;
 IF EXISTS(SELECT FROM potok_nutrition.staging_personal_fact_v25 f WHERE f.account_id=a AND f.local_date=(b->>'startDate')::date+p_day-1 AND f.meal_type=CASE WHEN p_slot=2 THEN 'lunch' ELSE 'snack' END AND f.retraction_event_id IS NULL) THEN RAISE EXCEPTION 'V36_RECORDED';END IF;
 c:=potok_nutrition.staging_breakfast_catalog_v33(prior.catalog_digest);
 PERFORM potok_nutrition.staging_breakfast_heads_v33(prior.catalog_digest);
 SELECT ARRAY(SELECT jsonb_array_elements_text(s->'blocked')) INTO blocked;
 path:=ARRAY[(p_day-1)::text,(p_slot-1)::text];
 new_optional:=potok_nutrition.staging_menu_optional_v36(c,p_plate,p_slot);
 IF new_optional=potok_nutrition.staging_menu_optional_v36(c,prior.week#>path,p_slot) OR new_optional AND (CASE WHEN p_slot=2 THEN (p->>'excludeSoup')::boolean ELSE (p->>'excludeSmoothie')::boolean END) THEN RAISE EXCEPTION 'V36_SWAP_CATEGORY';END IF;
 updated:=jsonb_set(prior.week,path,p_plate,false);v:=prior.version+1;
 d:=potok_nutrition.staging_personal_goal_validate_v5(updated,c,t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,potok_nutrition.staging_personal_goal_values_v5(t))||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest',prior.catalog_digest,'target',t,'version',v,'createdAt',statement_timestamp());
 PERFORM potok_nutrition.staging_breakfast_verify_exact_v33(prior.catalog_digest,updated,t);
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(a,p_goal_revision,p_target_digest,t,v,prior.catalog_digest,updated,d);
 INSERT INTO potok_nutrition.staging_personal_calendar_v17(account_id,goal_revision,version,calendar_revision,start_day,time_zone) VALUES(a,p_goal_revision,v,1,(b->>'startDate')::date,b->>'timeZone');
 RETURN jsonb_build_object('draft',d,'calendar',potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,v));
END $$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_menu_pref_current_v36(uuid),potok_nutrition.staging_menu_optional_v36(jsonb,jsonb,int),potok_nutrition.staging_menu_preference_check_v36(uuid,int,jsonb,jsonb,jsonb,text[]),public.staging_menu_preferences_read_v36(),public.staging_menu_preferences_set_v36(int,boolean,boolean,text),public.staging_menu_calendar_save_v36(uuid,text,text,jsonb,int,int,date,text,int),public.staging_menu_next_week_v36(uuid,text,text,jsonb,int,int,int,date,text,int),public.staging_menu_replace_v36(uuid,text,int,int,int,jsonb,int,int,int) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staging_menu_preferences_read_v36(),public.staging_menu_preferences_set_v36(int,boolean,boolean,text),public.staging_menu_calendar_save_v36(uuid,text,text,jsonb,int,int,date,text,int),public.staging_menu_next_week_v36(uuid,text,text,jsonb,int,int,int,date,text,int),public.staging_menu_replace_v36(uuid,text,int,int,int,jsonb,int,int,int) TO authenticated;
COMMIT;
