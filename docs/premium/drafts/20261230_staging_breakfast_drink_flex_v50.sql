-- STAGING ONLY: V50, bounded breakfast companion adjustment for drink replacement.
-- No catalog, preference, goal, draft or diary mutation; V49 original generation stays unchanged.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' OR (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049'
 OR NOT EXISTS(SELECT FROM potok_nutrition.staging_menu_catalog_cache_v49 WHERE revision='63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d')
 OR NOT EXISTS(SELECT FROM pg_proc WHERE oid='potok_nutrition.staging_meal_structure_v35(jsonb,jsonb,text,integer)'::regprocedure AND md5(prosrc)='e8a89a32e4d07c7ce98ebb5e70414989')
 THEN RAISE EXCEPTION 'V50_WRONG_BASE'; END IF;
END $$;
CREATE OR REPLACE FUNCTION potok_nutrition.staging_meal_structure_v35(rs jsonb, p jsonb, meal text, catalog_size integer)
 RETURNS void
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE n integer:=jsonb_array_length(rs); first_r jsonb:=rs->0; second_r jsonb:=rs->1; r jsonb; i integer; s integer:=0; v integer:=0; soups integer:=0; salads integer:=0; prod boolean:=false; main_soup boolean:=false; sm jsonb; companion jsonb;
BEGIN
 IF meal='breakfast' THEN
  -- One trailing drink may enrich a valid food plate, not define its identity.
  IF rs->(n-1)->>'role'='BEVERAGE' THEN
   r:=rs->(n-1);
   IF n<2 OR p->(n-1)->>'twelfths' IS DISTINCT FROM '12' OR r->>'portionKind' IS DISTINCT FROM 'fixed' OR r->>'anchor' IS DISTINCT FROM 'NONE' OR NOT COALESCE(r->'allowedMealTypes' ? 'breakfast',false) OR r->'porridge' IS DISTINCT FROM 'false'::jsonb OR r->'snackEligible' IS DISTINCT FROM 'false'::jsonb OR COALESCE(r->>'dishKind','') IN ('SOUP','SMOOTHIE') THEN RAISE EXCEPTION 'V4_BREAKFAST'; END IF;
   n:=n-1;
  END IF;
  IF EXISTS(SELECT FROM jsonb_array_elements(rs) WITH ORDINALITY a(x,idx) WHERE idx<=n AND x->>'role'='BEVERAGE') THEN RAISE EXCEPTION 'V4_BREAKFAST'; END IF;
  IF first_r->>'role' IS DISTINCT FROM 'MAIN_COMPONENT' OR first_r->>'anchor' IS DISTINCT FROM 'COMPLETE' OR NOT COALESCE(first_r->'allowedMealTypes'?'breakfast',false) THEN RAISE EXCEPTION 'V4_BREAKFAST'; END IF;
  IF first_r->>'porridge'='true' THEN
   IF n<>2 OR second_r->>'breakfastCompanion' IS DISTINCT FROM 'true' OR (CASE WHEN catalog_size=205 THEN NOT COALESCE(p#>>'{1,twelfths}'=ANY(ARRAY['9','10','11','12','13','14','15']) AND (p#>>'{1,twelfths}')::integer=ANY(potok_nutrition.staging_portion_choices_v47(second_r,catalog_size)),false) ELSE p#>>'{1,twelfths}' IS DISTINCT FROM '12' END) THEN RAISE EXCEPTION 'V4_BREAKFAST_COMPANION'; END IF;
  ELSIF n=2 THEN
   IF first_r->'porridge' IS DISTINCT FROM 'false'::jsonb OR first_r->'proteinSource' IS DISTINCT FROM 'true'::jsonb OR NOT (first_r->>'id' IN ('0c4bf1a0-a55f-5b45-a5bc-480c628b5044','a99a71af-9857-5c43-ab95-ea916b2d2ade','ea472747-0761-57c4-8b93-ff5c3e1b370f','225e698e-5029-5b09-b977-cfd8ec4f9335','a5ac2c45-909a-51ce-b91e-885ed1b7ee64','B14','D34','OLD022','OLD024','OLD025') OR COALESCE(first_r->'savoryBreakfast'='true'::jsonb,false)) OR NOT potok_nutrition.staging_salad_companion_v35(second_r,'breakfast') THEN RAISE EXCEPTION 'V4_BREAKFAST'; END IF;
  ELSIF n<>1 OR first_r->>'proteinSource' IS DISTINCT FROM 'true' OR first_r->>'produceSource' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'V4_BREAKFAST'; END IF;
 ELSIF meal='snack' THEN
  IF n=1 THEN
   IF first_r->>'snackEligible' IS DISTINCT FROM 'true' OR NOT COALESCE(first_r->'allowedMealTypes'?'snack',false) OR first_r->>'id'='59718a40-3152-5196-919c-aabeabae2fa7' OR first_r->>'role'='BEVERAGE' THEN RAISE EXCEPTION 'V4_SNACK'; END IF;
   IF first_r->>'dishKind'='SMOOTHIE' AND (NOT potok_nutrition.staging_smoothie_v35(first_r) OR first_r->'companionRequired' IS DISTINCT FROM 'false'::jsonb) THEN RAISE EXCEPTION 'V4_SNACK'; END IF;
  ELSIF n=2 THEN
   IF first_r->>'dishKind'='SMOOTHIE' OR second_r->>'dishKind'='SMOOTHIE' THEN
    IF first_r->>'dishKind'='SMOOTHIE' THEN sm:=first_r;companion:=second_r; ELSE sm:=second_r;companion:=first_r; END IF;
    IF NOT potok_nutrition.staging_smoothie_v35(sm) OR companion->>'id' IN ('OLD066','Q9') OR COALESCE(companion->>'dishKind','') IN ('SOUP','SMOOTHIE') OR NOT COALESCE(companion->'allowedMealTypes'?'snack',false) OR companion->'snackEligible' IS DISTINCT FROM 'true'::jsonb OR companion->'porridge' IS DISTINCT FROM 'false'::jsonb OR NOT COALESCE((companion->>'role'='EXTRA' AND companion->>'anchor'='NONE') OR (companion->>'role'='MAIN_COMPONENT' AND companion->>'anchor'='COMPLETE'),false) OR NOT (CASE sm->>'smoothieKind' WHEN 'fruit' THEN companion->>'id' IN ('Q3','Q4','Q5','Q8','V44_SN_PEAR_CURD','V44_SN_KIWI_CURD','V44_SN_ORANGE_CURD','e73bd691-ae63-5583-b4c5-cc00a11c9e1f','448e0ba3-30ab-53ee-b288-99e699d8e23f','REFERENCE_SINGLE_WALNUT_30G','D18') WHEN 'savory' THEN companion->>'id' IN ('D18','OLD122','B14','Q2','Q6','Q10','Q11','REFERENCE_SINGLE_WALNUT_30G') ELSE false END) THEN RAISE EXCEPTION 'V4_SNACK'; END IF;
   ELSIF potok_nutrition.staging_snack_fruit_pair_v44(first_r,second_r) OR potok_nutrition.staging_snack_vegetable_pair_v45(first_r,second_r) OR potok_nutrition.staging_snack_bread_fruit_v46(first_r,second_r) THEN NULL;
   ELSE
    IF first_r->>'id' NOT IN ('2625d36f-2671-5f16-b50e-333f87a6b4fb','5bcd8e31-53f4-5f25-a81e-8d1b87c5336b','B14','D18','OLD122','Q2','Q6','Q10','Q11') OR NOT COALESCE(first_r->'allowedMealTypes'?'snack',false) OR first_r->'snackEligible' IS DISTINCT FROM 'true'::jsonb OR first_r->'porridge' IS DISTINCT FROM 'false'::jsonb OR NOT COALESCE((first_r->>'role'='EXTRA' AND first_r->>'anchor'='NONE') OR (first_r->>'role'='MAIN_COMPONENT' AND first_r->>'anchor'='COMPLETE'),false) OR NOT potok_nutrition.staging_salad_companion_v35(second_r,'snack') THEN RAISE EXCEPTION 'V4_SNACK'; END IF;
   END IF;
  ELSE RAISE EXCEPTION 'V4_SNACK'; END IF;
 ELSE
  IF first_r->>'role' IS DISTINCT FROM 'MAIN_COMPONENT' OR first_r->>'proteinSource' IS DISTINCT FROM 'true' OR NOT COALESCE(first_r->'allowedMealTypes'?meal OR first_r->>'id'='59718a40-3152-5196-919c-aabeabae2fa7',false) THEN RAISE EXCEPTION 'V4_MAIN'; END IF;
  main_soup:=COALESCE(first_r->>'dishKind'='SOUP',false);
  IF main_soup AND (meal<>'lunch' OR first_r->'allowedMealTypes' IS DISTINCT FROM '["lunch"]'::jsonb OR first_r->'porridge' IS DISTINCT FROM 'false'::jsonb OR first_r->'snackEligible' IS DISTINCT FROM 'false'::jsonb) THEN RAISE EXCEPTION 'V4_MAIN'; END IF;
  prod:=COALESCE(first_r->'produceSource'='true'::jsonb,false);
  IF n>1 THEN
   FOR i IN 1..n-1 LOOP
    r:=rs->i;
    IF r->>'anchor' IS DISTINCT FROM 'NONE' OR NOT COALESCE(r->'allowedMealTypes'?meal,false) OR r->>'dishKind'='SMOOTHIE' THEN RAISE EXCEPTION 'V4_SIDE'; END IF;
    prod:=prod OR COALESCE(r->'produceSource'='true'::jsonb,false);
    IF r->>'dishKind'='SOUP' THEN
     IF meal<>'lunch' OR main_soup OR first_r->>'id'='OLD066' OR first_r->'porridge' IS DISTINCT FROM 'false'::jsonb OR NOT COALESCE(first_r->'allowedMealTypes'?'lunch',false) OR r->'allowedMealTypes' IS DISTINCT FROM '["lunch"]'::jsonb OR r->>'role' IS DISTINCT FROM 'VEGETABLE_SIDE' OR r->'produceSource' IS DISTINCT FROM 'true'::jsonb OR r->'proteinSource' IS DISTINCT FROM 'false'::jsonb OR r->'porridge' IS DISTINCT FROM 'false'::jsonb OR r->'snackEligible' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'V4_SIDE'; END IF;
     soups:=soups+1; v:=v+1;
    ELSIF r->>'role'='CARB_SIDE' THEN
     IF (main_soup OR EXISTS(SELECT FROM jsonb_array_elements(rs) x WHERE x->>'dishKind'='SOUP')) AND (r->'porridge' IS DISTINCT FROM 'false'::jsonb OR r->'snackEligible' IS DISTINCT FROM 'false'::jsonb OR r->>'id' IN ('OLD066','Q9')) THEN RAISE EXCEPTION 'V4_SIDE'; END IF;
     s:=s+1;
    ELSIF r->>'role' IN ('VEGETABLE_SIDE','SALAD') THEN
     IF main_soup AND NOT potok_nutrition.staging_salad_companion_v35(r,'lunch') THEN RAISE EXCEPTION 'V4_SIDE'; END IF;
     v:=v+1;
    ELSE RAISE EXCEPTION 'V4_SIDE'; END IF;
   END LOOP;
  END IF;
  IF first_r->>'anchor'='COMPLETE' THEN IF n<>1 OR first_r->>'produceSource' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'V4_MAIN'; END IF;
  ELSIF first_r->>'anchor'='PARTIAL' THEN IF n<2 OR s>1 OR v>1 OR soups>1 OR NOT prod THEN RAISE EXCEPTION 'V4_SIDE'; END IF;
  ELSE RAISE EXCEPTION 'V4_MAIN'; END IF;
 END IF;
END $function$
;
COMMIT;
