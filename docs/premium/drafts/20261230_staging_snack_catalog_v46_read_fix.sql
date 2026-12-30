-- STAGING ONLY: correct V46 catalog reader arity. No account data, policies or access changes.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' OR (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049' OR NOT EXISTS(SELECT 1 FROM potok_nutrition.staging_menu_catalog_cache_v46 WHERE revision='ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797') OR (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.staging_personal_goal_read_v5()'::regprocedure) IS DISTINCT FROM 'e19ef7124e7b9cc68d348e4b53e787c3' THEN RAISE EXCEPTION 'V46_READ_FIX_GUARD'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.staging_personal_goal_read_v5()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE actor uuid:=potok_nutrition.staging_personal_goal_actor_v5();cur jsonb:=potok_nutrition.staging_personal_goal_current_v5(actor);t jsonb:=cur->'target';saved jsonb;history jsonb;rev uuid;
BEGIN
 IF cur->>'status'='CONFIRMED' THEN
  rev:=(t#>>'{snapshot,goalRevision}')::uuid;
  SELECT draft INTO saved FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=actor AND goal_revision=rev ORDER BY version DESC LIMIT 1;
 END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('goalRevision',goal_revision,'target',target,'version',version,'createdAt',created_at) ORDER BY created_at DESC),'[]'::jsonb) INTO history
 FROM (SELECT DISTINCT ON(goal_revision) goal_revision,target,version,created_at FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=actor AND goal_revision IS DISTINCT FROM rev ORDER BY goal_revision,version DESC LIMIT 100) q;
 RETURN jsonb_build_object('contract','potok-staging-personal-goal-pilot-v5','catalogDigest','ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797','status',cur->>'status','target',t,'draft',saved,'history',history,'catalog',potok_nutrition.staging_breakfast_catalog_v33('ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797'));
END $function$;
DO $$ DECLARE c jsonb; BEGIN SELECT potok_nutrition.staging_breakfast_catalog_v33('ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797') INTO c; IF jsonb_array_length(c)<>192 OR NOT has_function_privilege('authenticated','public.staging_personal_goal_read_v5()','EXECUTE') OR has_function_privilege('anon','public.staging_personal_goal_read_v5()','EXECUTE') OR has_function_privilege('service_role','public.staging_personal_goal_read_v5()','EXECUTE') THEN RAISE EXCEPTION 'V46_READ_FIX_CONTRACT';END IF; END $$;
COMMIT;
