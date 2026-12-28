-- STAGING ONLY / reference calendar. No activation or diary writes.
DO $$ BEGIN IF (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049' THEN RAISE EXCEPTION 'V17_WRONG_CLUSTER'; END IF; END $$;
CREATE TABLE potok_nutrition.staging_personal_calendar_v17(
 account_id uuid NOT NULL,goal_revision uuid NOT NULL,version int NOT NULL,
 calendar_revision int NOT NULL CHECK(calendar_revision>0),start_day date NOT NULL CHECK(isfinite(start_day)),time_zone text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
 PRIMARY KEY(account_id,goal_revision,version,calendar_revision),
 FOREIGN KEY(account_id,goal_revision,version) REFERENCES potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,version) ON DELETE CASCADE
);
ALTER TABLE potok_nutrition.staging_personal_calendar_v17 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_personal_calendar_v17 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON potok_nutrition.staging_personal_calendar_v17 FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION potok_nutrition.staging_calendar_today_v17(p_zone text) RETURNS date
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF p_zone IS NULL OR length(p_zone)>128 OR NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=p_zone) THEN RAISE EXCEPTION 'V17_TIMEZONE';END IF;
 RETURN (statement_timestamp() AT TIME ZONE p_zone)::date;
END $$;
CREATE FUNCTION potok_nutrition.staging_calendar_validate_start_v17(p_date date,p_zone text) RETURNS void
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE today date:=potok_nutrition.staging_calendar_today_v17(p_zone);
BEGIN
 IF p_date IS NULL OR NOT isfinite(p_date) OR p_date<today OR p_date>today+365 THEN RAISE EXCEPTION 'V17_START_DATE';END IF;
END $$;
CREATE FUNCTION potok_nutrition.staging_calendar_binding_v17(p_actor uuid,p_goal uuid,p_version int) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE b potok_nutrition.staging_personal_calendar_v17%ROWTYPE;
BEGIN
 IF p_actor IS NULL OR p_actor IS DISTINCT FROM potok_nutrition.staging_personal_goal_actor_v5() THEN RAISE EXCEPTION 'V17_ACCESS' USING ERRCODE='42501';END IF;
 SELECT * INTO b FROM potok_nutrition.staging_personal_calendar_v17 WHERE account_id=p_actor AND goal_revision=p_goal AND version=p_version ORDER BY calendar_revision DESC LIMIT 1;
 IF NOT FOUND THEN RETURN NULL;END IF;
 RETURN jsonb_build_object('contract','potok-staging-calendar-v17','goalRevision',b.goal_revision,'version',b.version,'revision',b.calendar_revision,'startDate',to_char(b.start_day,'YYYY-MM-DD'),'timeZone',b.time_zone,'dates',(SELECT jsonb_agg(to_char(b.start_day+i,'YYYY-MM-DD') ORDER BY i) FROM generate_series(0,6) i),'today',to_char(potok_nutrition.staging_calendar_today_v17(b.time_zone),'YYYY-MM-DD'),'mayActivate',false,'createsDiaryFact',false);
END $$;
CREATE FUNCTION potok_nutrition.staging_calendar_context_v17(p_actor uuid,p_ctx jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 RETURN p_ctx||jsonb_build_object('calendar',CASE WHEN p_ctx->'draft' IS NULL OR p_ctx->'draft'='null'::jsonb THEN NULL ELSE potok_nutrition.staging_calendar_binding_v17(p_actor,(p_ctx#>>'{draft,target,snapshot,goalRevision}')::uuid,(p_ctx#>>'{draft,version}')::int) END);
END $$;
CREATE FUNCTION public.staging_personal_calendar_read_v17() RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5();c jsonb;
BEGIN c:=public.staging_personal_exclusion_read_v12();RETURN potok_nutrition.staging_calendar_context_v17(a,c);END $$;
CREATE FUNCTION public.staging_personal_calendar_exclusions_v17(p_revision int,p_keys text[]) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5();c jsonb;
BEGIN c:=public.staging_personal_exclusion_set_v12(p_revision,p_keys);RETURN potok_nutrition.staging_calendar_context_v17(a,c);END $$;
CREATE FUNCTION public.staging_personal_calendar_history_v17(p_goal_revision uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5();d jsonb;
BEGIN d:=public.staging_personal_goal_history_v5(p_goal_revision);RETURN jsonb_build_object('draft',d,'calendar',potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,(d->>'version')::int));END $$;
-- Existing saved reference drafts have no date. Never infer one from creation time.
-- Explicit owner action only; CAS against current saved menu, current goal and date revision.
CREATE FUNCTION public.staging_personal_calendar_set_v17(p_goal_revision uuid,p_target_digest text,p_version int,p_exclusion_revision int,p_calendar_revision int,p_start_date date,p_time_zone text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5();c jsonb;b jsonb;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||a::text,0));
 c:=public.staging_personal_exclusion_read_v12();
 IF c->>'status' IS DISTINCT FROM 'CONFIRMED' OR c#>>'{target,snapshot,goalRevision}' IS DISTINCT FROM p_goal_revision::text OR c#>>'{target,targetDigest}' IS DISTINCT FROM p_target_digest OR (c#>>'{draft,version}')::int IS DISTINCT FROM p_version OR (c#>>'{exclusions,revision}')::int IS DISTINCT FROM p_exclusion_revision THEN RAISE EXCEPTION 'V17_STALE_PLAN';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-goal-v5:'||a::text||':'||p_goal_revision::text,0));
 -- Legacy V5 may race through a different entry point. Recheck latest inside lock.
 IF (SELECT max(version) FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=a AND goal_revision=p_goal_revision) IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'V17_STALE_PLAN';END IF;
 b:=potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,p_version);
 IF coalesce((b->>'revision')::int,0) IS DISTINCT FROM p_calendar_revision THEN RAISE EXCEPTION 'V17_STALE_CALENDAR';END IF;
 IF b IS NOT NULL AND b->>'timeZone' IS DISTINCT FROM p_time_zone THEN RAISE EXCEPTION 'V17_TIMEZONE_CHANGE_REQUIRES_NEW_PLAN';END IF;
 IF b IS NOT NULL AND (b->>'startDate')::date < potok_nutrition.staging_calendar_today_v17(p_time_zone) THEN RAISE EXCEPTION 'V17_STARTED_PLAN';END IF;
 PERFORM potok_nutrition.staging_calendar_validate_start_v17(p_start_date,p_time_zone);
 IF b IS NULL OR b->>'startDate' IS DISTINCT FROM to_char(p_start_date,'YYYY-MM-DD') THEN
  INSERT INTO potok_nutrition.staging_personal_calendar_v17(account_id,goal_revision,version,calendar_revision,start_day,time_zone) VALUES(a,p_goal_revision,p_version,p_calendar_revision+1,p_start_date,p_time_zone);
 END IF;
 RETURN potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,p_version);
END $$;
-- Same transaction: validate/save existing V12 week then bind the chosen civil date.
CREATE FUNCTION public.staging_personal_calendar_save_v17(p_goal_revision uuid,p_target_digest text,p_catalog_digest text,p_week jsonb,p_exclusion_revision int,p_base_version int,p_start_date date,p_time_zone text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5();d jsonb;b jsonb;v int;
BEGIN
 PERFORM potok_nutrition.staging_calendar_validate_start_v17(p_start_date,p_time_zone);
 d:=public.staging_personal_exclusion_save_v12(p_goal_revision,p_target_digest,p_catalog_digest,p_week,p_exclusion_revision,p_base_version);v:=(d->>'version')::int;
 IF v IS DISTINCT FROM p_base_version+1 THEN RAISE EXCEPTION 'V17_STALE_PLAN';END IF;
 INSERT INTO potok_nutrition.staging_personal_calendar_v17(account_id,goal_revision,version,calendar_revision,start_day,time_zone) VALUES(a,p_goal_revision,v,1,p_start_date,p_time_zone);
 b:=potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,v);RETURN jsonb_build_object('draft',d,'calendar',b);
END $$;
-- The calendar follows an actual side-only replacement; previous versions keep exact dates.
CREATE FUNCTION public.staging_personal_calendar_swap_v17(p_goal_revision uuid,p_target_digest text,p_version int,p_day int,p_slot int,p_new_side text,p_exclusion_revision int,p_calendar_revision int) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5();d jsonb;b jsonb;v int;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||a::text,0));
 b:=potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,p_version);
 IF b IS NULL OR (b->>'revision')::int IS DISTINCT FROM p_calendar_revision THEN RAISE EXCEPTION 'V17_STALE_CALENDAR';END IF;
 IF p_day IS NULL OR p_day NOT BETWEEN 1 AND 7 OR (b->>'startDate')::date+p_day-1<potok_nutrition.staging_calendar_today_v17(b->>'timeZone') THEN RAISE EXCEPTION 'V17_PAST_DAY';END IF;
 d:=public.staging_personal_exclusion_swap_v12(p_goal_revision,p_target_digest,p_version,p_day,p_slot,p_new_side,p_exclusion_revision);v:=(d->>'version')::int;
 IF v IS DISTINCT FROM p_version+1 THEN RAISE EXCEPTION 'V17_STALE_PLAN';END IF;
 INSERT INTO potok_nutrition.staging_personal_calendar_v17(account_id,goal_revision,version,calendar_revision,start_day,time_zone) VALUES(a,p_goal_revision,v,1,(b->>'startDate')::date,b->>'timeZone');
 RETURN jsonb_build_object('draft',d,'calendar',potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,v));
END $$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_calendar_today_v17(text),potok_nutrition.staging_calendar_validate_start_v17(date,text),potok_nutrition.staging_calendar_binding_v17(uuid,uuid,int),potok_nutrition.staging_calendar_context_v17(uuid,jsonb),public.staging_personal_calendar_read_v17(),public.staging_personal_calendar_exclusions_v17(int,text[]),public.staging_personal_calendar_history_v17(uuid),public.staging_personal_calendar_set_v17(uuid,text,int,int,int,date,text),public.staging_personal_calendar_save_v17(uuid,text,text,jsonb,int,int,date,text),public.staging_personal_calendar_swap_v17(uuid,text,int,int,int,text,int,int) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staging_personal_calendar_read_v17(),public.staging_personal_calendar_exclusions_v17(int,text[]),public.staging_personal_calendar_history_v17(uuid),public.staging_personal_calendar_set_v17(uuid,text,int,int,int,date,text),public.staging_personal_calendar_save_v17(uuid,text,text,jsonb,int,int,date,text),public.staging_personal_calendar_swap_v17(uuid,text,int,int,int,text,int,int) TO authenticated;
