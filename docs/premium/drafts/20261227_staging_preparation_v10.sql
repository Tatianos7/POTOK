-- Isolated Staging preparation notes. Not an inventory, diary or nutrition writer.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' OR (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049' THEN RAISE EXCEPTION 'V10_WRONG_CLUSTER'; END IF;
END $$;
CREATE TABLE potok_nutrition.staging_preparation_v10 (
 account_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 goal_revision uuid NOT NULL, batch_key text NOT NULL, revision int NOT NULL CHECK(revision>0),
 record jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
 PRIMARY KEY(account_id,goal_revision,batch_key,revision));
ALTER TABLE potok_nutrition.staging_preparation_v10 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_preparation_v10 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON potok_nutrition.staging_preparation_v10 FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION potok_nutrition.staging_preparation_key_v10(g jsonb) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT (g->>'recipe')||'|'||string_agg((o->>'day')||':'||(o->>'slot')||':'||(o->>'twelfths'),',' ORDER BY ord)
 FROM jsonb_array_elements(g->'occurrences') WITH ORDINALITY a(o,ord)
$$;
-- Conservative ceilings, not guarantees. Rice/potato: Rospotrebnadzor hot-weather
-- guidance https://39.rospotrebnadzor.ru/content/hranenie-pishchevyh-produktov-v-zharkiy-period-goda
-- General prepared foods: https://62.rospotrebnadzor.ru/content/sroki-godnosti-gotovyh-blyud
-- Rice cooling: https://www.food.gov.uk/print/pdf/node/4286
-- Exact IDs from pinned V4 catalogue. Unreviewed recipes have no multi-day guidance.
CREATE FUNCTION potok_nutrition.staging_preparation_hours_v10(id text) RETURNS int
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT CASE WHEN id IN ('D03','D06','G05') THEN 12
 WHEN id IN ('D07','D08','D09','D10','D11','D12','G10','G11','G13','G16','G17') THEN 18
 WHEN id IN ('D01','D04','D05','D13','D21','D22','D23','D24','D25','D26','D35','D36','P01','P02','P03','P14','P16','P20','G03','G04','G07','G09') THEN 24 ELSE NULL END
$$;
CREATE FUNCTION potok_nutrition.staging_preparation_validate_v10(r jsonb,g jsonb,checked_ms bigint) RETURNS void
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
DECLARE n numeric; cooked bigint; chilled bigint; start_date date; offset_min int; at_ms bigint; i int:=0; o jsonb; times jsonb;
BEGIN
 IF jsonb_typeof(r) IS DISTINCT FROM 'object' OR (SELECT count(*) FROM jsonb_object_keys(r))<>8 OR NOT (r ?& ARRAY['weightGrams','cookedAt','chilledAt','weekStart','offsetMinutes','mealTimes','coldConfirmed','notReheated']) THEN RAISE EXCEPTION 'V10_SHAPE';END IF;
 IF jsonb_typeof(r->'weightGrams') NOT IN ('null','number') OR jsonb_typeof(r->'coldConfirmed')<>'boolean' OR jsonb_typeof(r->'notReheated')<>'boolean' THEN RAISE EXCEPTION 'V10_FIELDS';END IF;
 n:=(r->>'weightGrams')::numeric;
 IF n IS NOT NULL AND (n<1 OR n>100000 OR n<>trunc(n)) THEN RAISE EXCEPTION 'V10_WEIGHT';END IF;
 IF jsonb_typeof(r->'weekStart')<>'string' OR r->>'weekStart' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR jsonb_typeof(r->'offsetMinutes')<>'number' OR r->>'offsetMinutes' !~ '^-?[0-9]{1,3}$' THEN RAISE EXCEPTION 'V10_WEEK';END IF;
 start_date:=(r->>'weekStart')::date;offset_min:=(r->>'offsetMinutes')::int;
 IF offset_min NOT BETWEEN -840 AND 840 OR abs(start_date-(to_timestamp(checked_ms/1000.0) AT TIME ZONE 'UTC')::date)>366 THEN RAISE EXCEPTION 'V10_WEEK';END IF;
 IF jsonb_typeof(r->'cookedAt') NOT IN ('null','number') OR jsonb_typeof(r->'chilledAt') NOT IN ('null','number') OR (r->>'cookedAt' IS NOT NULL AND r->>'cookedAt' !~ '^[0-9]{13}$') OR (r->>'chilledAt' IS NOT NULL AND r->>'chilledAt' !~ '^[0-9]{13}$') THEN RAISE EXCEPTION 'V10_TIME';END IF;
 cooked:=(r->>'cookedAt')::bigint;chilled:=(r->>'chilledAt')::bigint;
 IF cooked>checked_ms OR chilled>checked_ms OR (chilled IS NOT NULL AND (cooked IS NULL OR chilled<cooked)) THEN RAISE EXCEPTION 'V10_TIME';END IF;
 times:=r->'mealTimes';
 IF jsonb_typeof(times) IS DISTINCT FROM 'array' OR jsonb_array_length(times)<>jsonb_array_length(g->'occurrences') THEN RAISE EXCEPTION 'V10_SLOTS';END IF;
 FOR o IN SELECT value FROM jsonb_array_elements(g->'occurrences') LOOP
  IF jsonb_typeof(times->i) NOT IN ('null','number') OR (times->>i IS NOT NULL AND times->>i !~ '^[0-9]{13}$') THEN RAISE EXCEPTION 'V10_SLOTS';END IF;
  at_ms:=(times->>i)::bigint;
  IF at_ms IS NOT NULL AND ((to_timestamp((at_ms+offset_min*60000::bigint)/1000.0) AT TIME ZONE 'UTC')::date IS DISTINCT FROM start_date+((o->>'day')::int-1) OR cooked IS NOT NULL AND at_ms<cooked) THEN RAISE EXCEPTION 'V10_SLOTS';END IF;
  i:=i+1;
 END LOOP;
END $$;
CREATE FUNCTION public.staging_preparation_read_v10(p_goal_revision uuid,p_version int) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_personal_goal_actor_v5(); projection jsonb; groups jsonb; extras int; anchor jsonb;
BEGIN
 projection:=public.staging_personal_shopping_read_v6(p_goal_revision,p_version,1,7);
 SELECT coalesce(jsonb_agg(g||jsonb_build_object('key',k,'hours',potok_nutrition.staging_preparation_hours_v10(g->>'recipe'),'revision',coalesce(n.revision,0),'record',n.record) ORDER BY ord),'[]'::jsonb) INTO groups
 FROM jsonb_array_elements(projection->'prepCandidates') WITH ORDINALITY a(g,ord)
 CROSS JOIN LATERAL (SELECT potok_nutrition.staging_preparation_key_v10(g) k) b
 LEFT JOIN LATERAL (SELECT revision,record FROM potok_nutrition.staging_preparation_v10 WHERE account_id=actor AND goal_revision=p_goal_revision AND batch_key=k ORDER BY revision DESC LIMIT 1) n ON true;
 SELECT count(DISTINCT batch_key) INTO extras FROM potok_nutrition.staging_preparation_v10 t WHERE account_id=actor AND goal_revision=p_goal_revision AND NOT EXISTS(SELECT FROM jsonb_array_elements(groups) g WHERE g->>'key'=t.batch_key);
 SELECT jsonb_build_object('weekStart',record->'weekStart','offsetMinutes',record->'offsetMinutes') INTO anchor FROM potok_nutrition.staging_preparation_v10 WHERE account_id=actor AND goal_revision=p_goal_revision ORDER BY created_at LIMIT 1;
 RETURN jsonb_build_object('goalRevision',p_goal_revision,'version',p_version,'groups',groups,'unassigned',extras,'anchor',anchor,'checkedAt',floor(extract(epoch from statement_timestamp())*1000)::bigint);
END $$;
CREATE FUNCTION public.staging_preparation_save_v10(p_goal_revision uuid,p_version int,p_batch_key text,p_revision int,p_record jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_personal_goal_actor_v5(); cur jsonb:=potok_nutrition.staging_personal_goal_current_v5(actor); view_data jsonb; g jsonb;
BEGIN
 IF cur->>'status' IS DISTINCT FROM 'CONFIRMED' OR cur#>>'{target,snapshot,goalRevision}' IS DISTINCT FROM p_goal_revision::text THEN RAISE EXCEPTION 'V10_OLD_GOAL';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-goal-v5:'||actor::text||':'||p_goal_revision::text,0));
 view_data:=public.staging_preparation_read_v10(p_goal_revision,p_version);
 SELECT value INTO STRICT g FROM jsonb_array_elements(view_data->'groups') WHERE value->>'key'=p_batch_key;
 IF p_revision IS DISTINCT FROM (g->>'revision')::int THEN RAISE EXCEPTION 'V10_STALE_NOTE';END IF;
 PERFORM potok_nutrition.staging_preparation_validate_v10(p_record,g,(view_data->>'checkedAt')::bigint);
 IF view_data->'anchor'<>'null'::jsonb AND (view_data#>'{anchor,weekStart}' IS DISTINCT FROM p_record->'weekStart' OR view_data#>'{anchor,offsetMinutes}' IS DISTINCT FROM p_record->'offsetMinutes') THEN RAISE EXCEPTION 'V10_ANCHOR';END IF;
 INSERT INTO potok_nutrition.staging_preparation_v10(account_id,goal_revision,batch_key,revision,record) VALUES(actor,p_goal_revision,p_batch_key,p_revision+1,p_record);
 RETURN public.staging_preparation_read_v10(p_goal_revision,p_version);
END $$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_preparation_key_v10(jsonb),potok_nutrition.staging_preparation_hours_v10(text),potok_nutrition.staging_preparation_validate_v10(jsonb,jsonb,bigint),public.staging_preparation_read_v10(uuid,int),public.staging_preparation_save_v10(uuid,int,text,int,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staging_preparation_read_v10(uuid,int),public.staging_preparation_save_v10(uuid,int,text,int,jsonb) TO authenticated;
COMMIT;
