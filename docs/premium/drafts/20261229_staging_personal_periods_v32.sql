-- STAGING ONLY. Explicit next period, immutable historical plan versions, no FACT write.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' OR (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049' THEN RAISE EXCEPTION 'V32_WRONG_CLUSTER'; END IF;
 IF EXISTS(SELECT FROM (VALUES
 ('potok_nutrition.staging_exclusion_blocked_v12(text[])','d38a90b16e23b288d1ec4adcc74349f7'),
 ('potok_nutrition.staging_exclusion_mapping_v12()','8355d61f941404a7afbf023916a88879'),
 ('potok_nutrition.staging_fact_context_v25(uuid, uuid, text, integer, integer, integer)','dce1330ff9a18d561519e2e9077206cd'),
 ('potok_nutrition.staging_fact_protect_calendar_v25()','ee3f9f82c2053f8bc7643e1f04abe6a1'),
 ('potok_nutrition.staging_fact_protect_draft_v25()','07837e23ffdadbdbe8c3fd8e8fe40527'),
 ('potok_nutrition.staging_shopping_facts_v6(jsonb, jsonb, jsonb)','7f4ed4a90115921b921f4850b81d4c58'),
 ('potok_nutrition.staging_shopping_projection_v6(jsonb, jsonb, jsonb, integer, integer)','8dde02520d664c959d480260dd9da3f1'),
 ('public.staging_personal_exclusion_save_v12(uuid, text, text, jsonb, integer, integer)','460c7348bff3ef4bc90f14a8c534d3d5'),
 ('public.staging_personal_exclusion_shopping_v12(uuid, integer, integer, integer, integer)','6c113f2166a7b5aa2b6b14897b8b5d77'),
 ('public.staging_personal_fact_record_v25(uuid, text, integer, integer, integer, integer, integer, uuid)','a52d096cd5da1a484eab0ed7c2122745'),
 ('public.staging_personal_fact_status_v25(uuid, text, integer, integer, integer)','53d6f7ff593ae5295d62d7453b838054'),
 ('public.staging_personal_goal_read_v5()','62d035cc1fdc0c2ea23ed9ac9682b9e3'),
 ('public.staging_personal_goal_save_v5(uuid, text, text, jsonb)','b380337bd5ae853e0285859ff8a353d5'),
 ('public.staging_personal_goal_swap_v5(uuid, text, integer, integer, integer, text)','840e71971a4c6293f67616a8236c7f39'),
 ('public.staging_personal_shopping_read_v6(uuid, integer, integer, integer)','c45fd42f54c1a739ba2daf907fa36699')
 ) expected(sig,digest) WHERE (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure(sig)) IS DISTINCT FROM digest OR (SELECT prosecdef FROM pg_proc WHERE oid=to_regprocedure(sig)) IS DISTINCT FROM (sig LIKE 'public.%')) THEN RAISE EXCEPTION 'V32_STALE_BASE'; END IF;
END $$;
CREATE TABLE potok_nutrition.staging_personal_periods_v32(
 account_id uuid NOT NULL, goal_revision uuid NOT NULL, first_version int NOT NULL CHECK(first_version>1),
 created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
 PRIMARY KEY(account_id,goal_revision,first_version),
 FOREIGN KEY(account_id,goal_revision,first_version)
 REFERENCES potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,version) ON DELETE CASCADE
 DEFERRABLE INITIALLY DEFERRED
);
ALTER TABLE potok_nutrition.staging_personal_periods_v32 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_personal_periods_v32 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON potok_nutrition.staging_personal_periods_v32 FROM PUBLIC,anon,authenticated,service_role;
-- Existing drafts are the first period. A side swap or date correction never
-- creates a new period; only the explicit next-week RPC adds a boundary.
CREATE FUNCTION potok_nutrition.staging_period_first_v32(a uuid,g uuid,v int) RETURNS int
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT coalesce(max(first_version),1) FROM potok_nutrition.staging_personal_periods_v32 WHERE account_id=a AND goal_revision=g AND first_version<=v
$$;
CREATE FUNCTION potok_nutrition.staging_period_head_v32(a uuid,g uuid,v int) RETURNS int
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT max(d.version) FROM potok_nutrition.staging_personal_goal_drafts_v5 d
 WHERE d.account_id=a AND d.goal_revision=g AND potok_nutrition.staging_period_first_v32(a,g,d.version)=potok_nutrition.staging_period_first_v32(a,g,v)
$$;
CREATE OR REPLACE FUNCTION potok_nutrition.staging_fact_protect_draft_v25() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM potok_nutrition.staging_personal_fact_v25 f
 JOIN potok_nutrition.staging_personal_goal_drafts_v5 d ON d.account_id=f.account_id AND d.goal_revision=f.goal_revision AND d.version=f.version
 WHERE f.account_id=NEW.account_id AND f.goal_revision=NEW.goal_revision AND f.retraction_event_id IS NULL
 AND potok_nutrition.staging_period_first_v32(NEW.account_id,NEW.goal_revision,f.version)=potok_nutrition.staging_period_first_v32(NEW.account_id,NEW.goal_revision,NEW.version)
 AND (NEW.week#>ARRAY[(f.day_index-1)::text,(f.slot_index-1)::text]) IS DISTINCT FROM (d.week#>ARRAY[(f.day_index-1)::text,(f.slot_index-1)::text]))
 THEN RAISE EXCEPTION 'V25_RECORDED_MEAL_CANNOT_CHANGE' USING ERRCODE='40001';END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION potok_nutrition.staging_fact_protect_calendar_v25() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE first_v int:=potok_nutrition.staging_period_first_v32(NEW.account_id,NEW.goal_revision,NEW.version); before_calendar jsonb; before_v int;
BEGIN
 IF EXISTS(SELECT 1 FROM potok_nutrition.staging_personal_fact_v25 f WHERE f.account_id=NEW.account_id AND f.goal_revision=NEW.goal_revision
 AND potok_nutrition.staging_period_first_v32(NEW.account_id,NEW.goal_revision,f.version)=first_v
 AND (f.start_day IS DISTINCT FROM NEW.start_day OR f.time_zone IS DISTINCT FROM NEW.time_zone))
 THEN RAISE EXCEPTION 'V25_DATE_ALREADY_RECORDED' USING ERRCODE='40001';END IF;
 IF first_v>1 THEN
   SELECT max(version) INTO before_v FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=NEW.account_id AND goal_revision=NEW.goal_revision AND version<first_v;
   before_calendar:=potok_nutrition.staging_calendar_binding_v17(NEW.account_id,NEW.goal_revision,before_v);
   IF before_calendar IS NULL OR NEW.start_day<(before_calendar->>'startDate')::date+7 OR NEW.time_zone IS DISTINCT FROM before_calendar->>'timeZone'
   THEN RAISE EXCEPTION 'V32_PERIOD_OVERLAP' USING ERRCODE='40001';END IF;
 END IF;
 -- Stale stored versions may not acquire a new binding after the period closes.
 IF NEW.version IS DISTINCT FROM potok_nutrition.staging_period_head_v32(NEW.account_id,NEW.goal_revision,NEW.version)
 THEN RAISE EXCEPTION 'V32_STALE_PERIOD' USING ERRCODE='40001';END IF;
 RETURN NEW;
END $$;
-- The archive can show every period head (including legacy undated plans).
-- All results are owner scoped. Paging is explicit; nothing is deleted.
CREATE FUNCTION public.staging_personal_periods_v32(p_offset int DEFAULT 0) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5();rows jsonb;total int;
BEGIN
 IF p_offset IS NULL OR p_offset<0 THEN RAISE EXCEPTION 'V32_OFFSET';END IF;
 SELECT count(*) INTO total FROM (SELECT DISTINCT d.goal_revision,potok_nutrition.staging_period_first_v32(a,d.goal_revision,d.version) AS first_v FROM potok_nutrition.staging_personal_goal_drafts_v5 d WHERE d.account_id=a) q;
 SELECT coalesce(jsonb_agg(jsonb_build_object('goalRevision',q.goal_revision,'version',q.version,'firstVersion',q.first_v,'target',q.target,'createdAt',q.created_at,'calendar',potok_nutrition.staging_calendar_binding_v17(a,q.goal_revision,q.version)) ORDER BY q.created_at DESC,q.goal_revision,q.version DESC),'[]'::jsonb) INTO rows
 FROM (SELECT * FROM (SELECT DISTINCT ON(d.goal_revision,potok_nutrition.staging_period_first_v32(a,d.goal_revision,d.version)) d.goal_revision,d.target,d.version,d.created_at,potok_nutrition.staging_period_first_v32(a,d.goal_revision,d.version) AS first_v FROM potok_nutrition.staging_personal_goal_drafts_v5 d WHERE d.account_id=a ORDER BY d.goal_revision,potok_nutrition.staging_period_first_v32(a,d.goal_revision,d.version),d.version DESC) heads ORDER BY created_at DESC,goal_revision,version DESC LIMIT 100 OFFSET p_offset) q;
 RETURN jsonb_build_object('contract','potok-staging-periods-v32','periods',rows,'total',total,'offset',p_offset);
END $$;
CREATE FUNCTION public.staging_personal_period_history_v32(p_goal_revision uuid,p_version int) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5();d jsonb;
BEGIN
 IF p_goal_revision IS NULL OR p_version IS NULL OR p_version<1 OR potok_nutrition.staging_period_head_v32(a,p_goal_revision,p_version) IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'V32_STALE_PERIOD';END IF;
 SELECT draft INTO STRICT d FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=a AND goal_revision=p_goal_revision AND version=p_version;
 RETURN jsonb_build_object('draft',d,'calendar',potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,p_version));
END $$;
CREATE FUNCTION public.staging_personal_next_week_v32(p_goal_revision uuid,p_target_digest text,p_catalog_digest text,p_week jsonb,p_exclusion_revision int,p_base_version int,p_calendar_revision int,p_start_date date,p_time_zone text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5();cur jsonb;t jsonb;s jsonb;blocked text[];prior potok_nutrition.staging_personal_goal_drafts_v5%ROWTYPE;b jsonb;
 catalog jsonb;validated jsonb;heads jsonb;payload jsonb;manifest jsonb;v int;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||a::text,0));
 cur:=potok_nutrition.staging_personal_goal_current_v5(a);t:=cur->'target';s:=potok_nutrition.staging_exclusion_current_v12(a);
 IF cur->>'status' IS DISTINCT FROM 'CONFIRMED' OR p_goal_revision IS DISTINCT FROM (t#>>'{snapshot,goalRevision}')::uuid OR p_target_digest IS DISTINCT FROM t->>'targetDigest' OR p_exclusion_revision IS DISTINCT FROM (s->>'revision')::int THEN RAISE EXCEPTION 'V32_STALE_TARGET';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-goal-v5:'||a::text||':'||p_goal_revision::text,0));
 SELECT * INTO STRICT prior FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=a AND goal_revision=p_goal_revision ORDER BY version DESC LIMIT 1;
 IF prior.version IS DISTINCT FROM p_base_version OR prior.target IS DISTINCT FROM t THEN RAISE EXCEPTION 'V32_STALE_PERIOD' USING ERRCODE='40001';END IF;
 b:=potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,p_base_version);
 IF b IS NULL OR (b->>'revision')::int IS DISTINCT FROM p_calendar_revision OR b->>'timeZone' IS DISTINCT FROM p_time_zone THEN RAISE EXCEPTION 'V32_STALE_CALENDAR';END IF;
 PERFORM potok_nutrition.staging_calendar_validate_start_v17(p_start_date,p_time_zone);
 IF p_start_date<>greatest((b->>'startDate')::date+7,potok_nutrition.staging_calendar_today_v17(p_time_zone)) THEN RAISE EXCEPTION 'V32_NEXT_START';END IF;
 -- Different portions or reordering alone do not qualify as a new menu.
 IF p_week IS NULL OR p_week=prior.week OR
 (SELECT jsonb_agg(sig ORDER BY sig) FROM (SELECT (SELECT jsonb_agg(p->>'id' ORDER BY p->>'id') FROM jsonb_array_elements(m) p) sig FROM jsonb_array_elements(prior.week) d CROSS JOIN LATERAL jsonb_array_elements(d) m) x)
 IS NOT DISTINCT FROM
 (SELECT jsonb_agg(sig ORDER BY sig) FROM (SELECT (SELECT jsonb_agg(p->>'id' ORDER BY p->>'id') FROM jsonb_array_elements(m) p) sig FROM jsonb_array_elements(p_week) d CROSS JOIN LATERAL jsonb_array_elements(d) m) x)
 THEN RAISE EXCEPTION 'V32_IDENTICAL_MENU';END IF;
 IF p_catalog_digest IS DISTINCT FROM (public.staging_personal_goal_read_v5()->>'catalogDigest') THEN RAISE EXCEPTION 'V5_CATALOG_CHANGED';END IF;
 SELECT array(SELECT jsonb_array_elements_text(s->'blocked')) INTO blocked;
 catalog:=potok_nutrition.staging_snack_catalog_v30(p_catalog_digest);
 heads:=potok_nutrition.staging_snack_heads_v30(p_catalog_digest);payload:=potok_nutrition.staging_snack_payload_v30(p_catalog_digest);
 PERFORM 1 FROM potok_food_evidence.exact_heads_v2 h JOIN jsonb_array_elements(heads) x ON h.canonical_food_id=(x->>'id')::uuid AND h.food_state=x->>'state' ORDER BY h.canonical_food_id,h.food_state FOR SHARE OF h;
 PERFORM 1 FROM potok_food_evidence.current_heads_v1 h JOIN jsonb_array_elements(heads) x ON h.canonical_food_id=(x->>'id')::uuid AND h.food_state=x->>'state' AND h.target_kind='CANONICAL_REVIEWED_REVISION' ORDER BY h.canonical_food_id,h.food_state FOR SHARE OF h;
 IF potok_nutrition.staging_snack_heads_v30(p_catalog_digest) IS DISTINCT FROM heads THEN RAISE EXCEPTION 'V25_SOURCE_REVIEW_CHANGED';END IF;
 validated:=potok_nutrition.staging_personal_goal_validate_v5(p_week,catalog,t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,potok_nutrition.staging_personal_goal_values_v5(t));
 SELECT manifest_snapshot INTO STRICT manifest FROM potok_nutrition.adaptive_nutrition_candidate_manifests_v2 WHERE manifest_revision='74ee605a-eb33-4997-a35e-181573650000' AND publication_state='PUBLISHED' AND encode(canonical_digest,'hex')='46a2848bc3cf0e163b9b6a1a7b969dd72eafc6217c0148711fa1d04c06430be4';
 PERFORM potok_nutrition.staging_fact_week_preview_v25(catalog,payload,manifest,heads,p_week,t);
 v:=prior.version+1;
 validated:=validated||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest',p_catalog_digest,'target',t,'version',v,'createdAt',statement_timestamp());
 -- Deferred FK and transaction ensure the marker and draft are inseparable.
 INSERT INTO potok_nutrition.staging_personal_periods_v32(account_id,goal_revision,first_version) VALUES(a,p_goal_revision,v);
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(a,p_goal_revision,p_target_digest,t,v,p_catalog_digest,p_week,validated);
 INSERT INTO potok_nutrition.staging_personal_calendar_v17(account_id,goal_revision,version,calendar_revision,start_day,time_zone) VALUES(a,p_goal_revision,v,1,p_start_date,p_time_zone);
 RETURN jsonb_build_object('draft',validated,'calendar',potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,v));
END $$;
-- Prior period heads of this same current goal remain usable for diary entries;
-- the current goal, exclusions, owner, version and exact calendar remain fenced.
CREATE OR REPLACE FUNCTION potok_nutrition.staging_fact_context_v25(p_actor uuid,p_goal uuid,p_digest text,p_version int,p_calendar int,p_exclusion int) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE c jsonb;d potok_nutrition.staging_personal_goal_drafts_v5%ROWTYPE;b jsonb;s jsonb;blocked text[];
BEGIN
 IF p_actor IS DISTINCT FROM potok_nutrition.staging_personal_goal_actor_v5() OR p_goal IS NULL THEN RAISE EXCEPTION 'V25_ACCESS' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||p_actor::text,0));
 c:=potok_nutrition.staging_personal_goal_current_v5(p_actor);s:=potok_nutrition.staging_exclusion_current_v12(p_actor);
 IF c->>'status' IS DISTINCT FROM 'CONFIRMED' OR c#>>'{target,snapshot,goalRevision}' IS DISTINCT FROM p_goal::text OR c#>>'{target,targetDigest}' IS DISTINCT FROM p_digest OR (s->>'revision')::int IS DISTINCT FROM p_exclusion OR p_calendar IS NULL OR p_calendar<1 THEN RAISE EXCEPTION 'V25_STALE_PLAN' USING ERRCODE='40001';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-goal-v5:'||p_actor::text||':'||p_goal::text,0));
 IF potok_nutrition.staging_period_head_v32(p_actor,p_goal,p_version) IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'V25_STALE_PLAN' USING ERRCODE='40001';END IF;
 SELECT * INTO STRICT d FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=p_actor AND goal_revision=p_goal AND version=p_version;
 b:=potok_nutrition.staging_calendar_binding_v17(p_actor,p_goal,p_version);
 SELECT array(SELECT jsonb_array_elements_text(s->'blocked')) INTO blocked;
 IF b IS NULL OR (b->>'revision')::int IS DISTINCT FROM p_calendar OR d.target IS DISTINCT FROM c->'target' OR potok_nutrition.staging_exclusion_contains_v12(d.week,blocked) THEN RAISE EXCEPTION 'V25_STALE_PLAN' USING ERRCODE='40001';END IF;
 RETURN c||jsonb_build_object('draft',d.draft,'calendar',b,'exclusions',s);
END $$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_period_first_v32(uuid,uuid,int),potok_nutrition.staging_period_head_v32(uuid,uuid,int),public.staging_personal_periods_v32(int),public.staging_personal_period_history_v32(uuid,int),public.staging_personal_next_week_v32(uuid,text,text,jsonb,int,int,int,date,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staging_personal_periods_v32(int),public.staging_personal_period_history_v32(uuid,int),public.staging_personal_next_week_v32(uuid,text,text,jsonb,int,int,int,date,text) TO authenticated;
CREATE OR REPLACE FUNCTION public.staging_personal_shopping_read_v6(p_goal_revision uuid,p_version int,p_from_day int,p_day_count int) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_personal_goal_actor_v5();saved potok_nutrition.staging_personal_goal_drafts_v5%ROWTYPE;c jsonb;m jsonb;s jsonb;facts jsonb;
BEGIN
 SELECT * INTO STRICT saved FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=actor AND goal_revision=p_goal_revision AND version=p_version;
 IF potok_nutrition.staging_period_head_v32(actor,p_goal_revision,p_version) IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'V6_STALE_PLAN';END IF;
 c:=potok_nutrition.staging_snack_catalog_v30(saved.catalog_digest);
 SELECT a.manifest_snapshot INTO STRICT m FROM potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2 h JOIN potok_nutrition.adaptive_nutrition_candidate_manifests_v2 a ON a.manifest_revision=h.current_manifest_revision WHERE a.manifest_revision='74ee605a-eb33-4997-a35e-181573650000' AND encode(a.canonical_digest,'hex')='46a2848bc3cf0e163b9b6a1a7b969dd72eafc6217c0148711fa1d04c06430be4' AND a.publication_state='PUBLISHED';
 SELECT payload INTO STRICT s FROM potok_nutrition.staging_component_reference_v2 WHERE singleton AND catalog_digest='1102c74f539147d40e29af025a5af96def98e5971ef20cd48a9c967536fac24b';
 PERFORM potok_nutrition.staging_personal_goal_validate_v5(saved.week,c,saved.target#>>'{snapshot,goal}',CASE WHEN saved.target#>>'{snapshot,goal}'='cut' THEN ARRAY[]::text[] ELSE ARRAY['REFERENCE_SINGLE_WALNUT_30G'] END,potok_nutrition.staging_personal_goal_values_v5(saved.target));
 IF saved.catalog_digest IN ('c5f2c3db6176c13ad3203f28292f3bd9a3461dc6cece591b8ded8c05f9cf428f','13771aeb4d11477608f877233cd2fd24c22d91ca9ca81e92f824ed347765cd4e') THEN PERFORM potok_nutrition.staging_snack_heads_v30(saved.catalog_digest); s:=potok_nutrition.staging_snack_payload_v30(saved.catalog_digest);END IF;
 facts:=potok_nutrition.staging_shopping_facts_v6(c,m,s);
 RETURN potok_nutrition.staging_shopping_projection_v6(saved.week,c,facts,p_from_day,p_day_count)||jsonb_build_object('contract','potok-staging-personal-shopping-v6','goalRevision',saved.goal_revision,'version',saved.version,'catalogDigest',saved.catalog_digest,'targetDigest',saved.target_digest,'facts',facts);
END $$;
CREATE OR REPLACE FUNCTION public.staging_personal_exclusion_shopping_v12(p_goal_revision uuid,p_version int,p_from_day int,p_day_count int,p_exclusion_revision int) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_personal_goal_actor_v5();state jsonb;cur jsonb;prior potok_nutrition.staging_personal_goal_drafts_v5%ROWTYPE;blocked text[];
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||actor::text,0));
 state:=potok_nutrition.staging_exclusion_current_v12(actor);
 IF p_exclusion_revision IS DISTINCT FROM (state->>'revision')::int THEN RAISE EXCEPTION 'V12_STALE_EXCLUSIONS';END IF;
 cur:=potok_nutrition.staging_personal_goal_current_v5(actor);
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-goal-v5:'||actor::text||':'||p_goal_revision::text,0));
 SELECT * INTO STRICT prior FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=actor AND goal_revision=p_goal_revision AND version=p_version;
 IF potok_nutrition.staging_period_head_v32(actor,p_goal_revision,p_version) IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'V12_STALE_PLAN';END IF;
 SELECT array(SELECT jsonb_array_elements_text(state->'blocked')) INTO blocked;
 IF cur#>>'{target,snapshot,goalRevision}'=p_goal_revision::text AND potok_nutrition.staging_exclusion_contains_v12(prior.week,blocked) THEN RAISE EXCEPTION 'V12_EXCLUDED_RECIPE';END IF;
 RETURN public.staging_personal_shopping_read_v6(p_goal_revision,p_version,p_from_day,p_day_count);
END $$;
CREATE OR REPLACE FUNCTION public.staging_personal_fact_status_v25(p_goal uuid,p_digest text,p_version int,p_calendar int,p_exclusion int) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5();c jsonb;v_start_day date;items jsonb;source_ready boolean:=true;preview jsonb;h jsonb;p jsonb;m jsonb;w jsonb;
BEGIN
 c:=potok_nutrition.staging_fact_context_v25(a,p_goal,p_digest,p_version,p_calendar,p_exclusion);
 v_start_day:=(c#>>'{calendar,startDate}')::date;
 PERFORM potok_nutrition.staging_fact_verify_projection_v25(a,f.event_id) FROM potok_nutrition.staging_personal_fact_v25 f WHERE f.account_id=a AND f.local_date BETWEEN v_start_day AND v_start_day+6 AND f.retraction_event_id IS NULL;
 BEGIN
  h:=potok_nutrition.staging_snack_heads_v30(c#>>'{draft,catalogDigest}');p:=potok_nutrition.staging_snack_payload_v30(c#>>'{draft,catalogDigest}');
  SELECT manifest_snapshot INTO STRICT m FROM potok_nutrition.adaptive_nutrition_candidate_manifests_v2 WHERE manifest_revision='74ee605a-eb33-4997-a35e-181573650000' AND publication_state='PUBLISHED' AND encode(canonical_digest,'hex')='46a2848bc3cf0e163b9b6a1a7b969dd72eafc6217c0148711fa1d04c06430be4';
  SELECT week INTO STRICT w FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=a AND goal_revision=p_goal AND version=p_version;
  preview:=potok_nutrition.staging_fact_week_preview_v25(potok_nutrition.staging_snack_catalog_v30(c#>>'{draft,catalogDigest}'),p,m,h,w,c->'target');
 EXCEPTION WHEN OTHERS THEN source_ready:=false;preview:=NULL;END;
 SELECT coalesce(jsonb_agg(jsonb_build_object('date',f.local_date,'mealType',f.meal_type,'eventId',f.event_id,'sameGoal',f.goal_revision=p_goal) ORDER BY f.local_date,f.slot_index),'[]') INTO items
 FROM potok_nutrition.staging_personal_fact_v25 f WHERE f.account_id=a AND f.local_date BETWEEN v_start_day AND v_start_day+6 AND f.retraction_event_id IS NULL;
 RETURN jsonb_build_object('contract','potok-staging-fact-status-v25','goalRevision',p_goal,'version',p_version,'calendarRevision',p_calendar,'sourceReady',source_ready,
 'today',c#>>'{calendar,today}','dateLocked',EXISTS(SELECT 1 FROM potok_nutrition.staging_personal_fact_v25 f WHERE f.account_id=a AND f.goal_revision=p_goal AND potok_nutrition.staging_period_first_v32(a,p_goal,f.version)=potok_nutrition.staging_period_first_v32(a,p_goal,p_version)),'recorded',items,'preview',preview);
END $$;
COMMIT;
