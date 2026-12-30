-- STAGING ONLY: V52 corrects the preference projection, without changing any saved plan or catalogue.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' OR (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049'
 OR NOT EXISTS(SELECT FROM potok_nutrition.staging_menu_catalog_cache_v51 WHERE revision='3d3862e71a444d7428b7a17f40afc0a98a75b85780df808195cbccfb773bb78e')
 OR md5(pg_get_functiondef('potok_nutrition.staging_drink_policy_ids_v49(jsonb,jsonb)'::regprocedure)) IS DISTINCT FROM 'fd6bcba997091004bf5dd019ea80e093'
 THEN RAISE EXCEPTION 'V52_WRONG_BASE'; END IF;
END $$;
CREATE OR REPLACE FUNCTION potok_nutrition.staging_drink_policy_ids_v49(c jsonb, p jsonb)
 RETURNS text[]
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
 SELECT coalesce(array_agg(r->>'id' ORDER BY r->>'id' COLLATE "C"),ARRAY[]::text[])
 FROM jsonb_array_elements(c) r JOIN (VALUES
 ('V35_BD01',false,false,false,'regular'),('V35_BD02',false,false,false,'regular'),('V35_BD03',false,true,false,'none'),
 ('V35_BD04',true,true,false,'regular'),('V35_BD05',true,true,false,'regular'),('V35_B07',true,true,false,'regular'),
 ('V49_COCOA_WATER',false,false,false,'regular'),('V49_DECAF',false,false,false,'decaf'),('V49_DECAF_MILK',true,true,false,'decaf'),
 ('V49_CHAMOMILE',false,false,false,'none'),('V51_GREEN_TEA',false,false,false,'regular'),('V49_RYAZHENKA',false,true,false,'none'),('V49_YOGURT',false,true,false,'none'),
 ('V49_TEA_LF',true,true,true,'regular'),('V49_COFFEE_LF',true,true,true,'regular'),('V49_DECAF_LF',true,true,true,'decaf'),
 ('V49_COCOA_LF',true,true,true,'regular'),('V49_KEFIR_LF',false,true,true,'none'),('V49_RYAZHENKA_LF',false,true,true,'none'),('V49_YOGURT_LF',false,true,true,'none')
 ) as tr(id,added_milk,dairy,lactose_free,caffeine) ON tr.id=r->>'id'
 WHERE r->>'role'='BEVERAGE' AND potok_nutrition.staging_drink_policy_valid_v49(p) AND (p->>'enabled')::boolean
 AND (NOT (p->>'noAddedMilk')::boolean OR NOT added_milk)
 AND (caffeine='none' OR caffeine=CASE WHEN (p->>'avoidCaffeine')::boolean THEN 'decaf' ELSE 'regular' END)
 AND (NOT dairy OR lactose_free=(p->>'lactoseFree')::boolean)
$function$;
COMMIT;
